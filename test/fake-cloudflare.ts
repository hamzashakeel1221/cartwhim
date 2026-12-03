// In-memory stand-ins for the Cloudflare bindings the store uses, so the database code runs in tests against
// the real migrations: D1 (on Node's built-in SQLite, which is what D1 is) and R2 (a Map).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import type { DatabaseSync as Db, SQLInputValue } from "node:sqlite";

// Loaded with require so Vite's browser environment (jsdom test files) doesn't try to bundle node:sqlite.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as {
  DatabaseSync: typeof Db;
};

type Row = Record<string, unknown>;

// D1 hands BLOB columns back as arrays of numbers; node:sqlite gives Uint8Array.
const fromSqlite = (row: Row | undefined): Row | undefined => {
  if (!row) return row;
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Uint8Array ? Array.from(v) : v;
  return out;
};

const toSqlite = (v: unknown): SQLInputValue => {
  if (v === undefined)
    throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (typeof v === "boolean") return v ? 1 : 0;
  return v as SQLInputValue;
};

export class FakeStatement {
  constructor(
    private db: FakeD1,
    readonly sql: string,
    private params: unknown[] = [],
  ) {}
  bind(...params: unknown[]) {
    return new FakeStatement(this.db, this.sql, params);
  }
  private stmt() {
    this.db.queries.push(this.sql);
    if (this.db.failNext > 0) {
      this.db.failNext--;
      throw new Error("D1_ERROR: simulated failure");
    }
    return this.db.sqlite.prepare(this.sql);
  }
  async first<T = Row>(col?: string): Promise<T | null> {
    const row = fromSqlite(this.stmt().get(...this.params.map(toSqlite)) as Row | undefined);
    if (!row) return null;
    return (col ? row[col] : row) as T;
  }
  async all<T = Row>() {
    const results = (this.stmt().all(...this.params.map(toSqlite)) as Row[]).map((r) =>
      fromSqlite(r)!,
    ) as T[];
    return { results, success: true, meta: { rows_read: results.length } };
  }
  async run() {
    const r = this.stmt().run(...this.params.map(toSqlite));
    return {
      results: [],
      success: true,
      meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) },
    };
  }
  /** Rows as arrays in column order, like D1 (keeps both columns when a join selects two with the same name). */
  async raw<T = unknown[]>() {
    const stmt = this.stmt();
    stmt.setReturnArrays(true);
    return (stmt.all(...this.params.map(toSqlite)) as unknown as unknown[][]).map((r) =>
      r.map((v) => (v instanceof Uint8Array ? Array.from(v) : v)),
    ) as T[];
  }
  /** Used by batch: reads return rows, writes return an empty list, like D1. */
  async exec() {
    return /^\s*(select|with)\b/i.test(this.sql) || /\breturning\b/i.test(this.sql)
      ? this.all()
      : this.run();
  }
}

export class FakeD1 {
  sqlite = new DatabaseSync(":memory:");
  queries: string[] = [];
  /** Make the next N queries throw, to test how the store copes with a database error. */
  failNext = 0;

  constructor() {
    const dir = join(__dirname, "..", "migrations");
    for (const f of readdirSync(dir)
      .filter((x) => x.endsWith(".sql"))
      .sort())
      this.sqlite.exec(readFileSync(join(dir, f), "utf8"));
  }
  prepare(sql: string) {
    return new FakeStatement(this, sql);
  }
  async batch(stmts: FakeStatement[]) {
    this.sqlite.exec("BEGIN");
    try {
      const out = [];
      for (const s of stmts) out.push(await s.exec());
      this.sqlite.exec("COMMIT");
      return out;
    } catch (e) {
      this.sqlite.exec("ROLLBACK");
      throw e;
    }
  }
  async exec(sql: string) {
    this.sqlite.exec(sql);
    return { count: 1, duration: 0 };
  }
}

type R2Obj = { body: Uint8Array; contentType?: string };

export class FakeR2 {
  files = new Map<string, R2Obj>();
  private obj(key: string, o: R2Obj, slice?: { offset: number; length: number }) {
    const bytes = slice ? o.body.slice(slice.offset, slice.offset + slice.length) : o.body;
    return {
      key,
      size: o.body.byteLength,
      httpEtag: `"${key}"`,
      httpMetadata: { contentType: o.contentType },
      body: new Response(bytes as BodyInit).body!,
      arrayBuffer: async () => bytes.slice().buffer,
      text: async () => new TextDecoder().decode(bytes),
      json: async () => JSON.parse(new TextDecoder().decode(bytes)),
    };
  }
  async put(
    key: string,
    value: ArrayBuffer | Uint8Array | string | ReadableStream,
    opts?: { httpMetadata?: { contentType?: string } },
  ) {
    const body =
      typeof value === "string"
        ? new TextEncoder().encode(value)
        : value instanceof ArrayBuffer
          ? new Uint8Array(value)
          : value instanceof Uint8Array
            ? value
            : new Uint8Array(await new Response(value).arrayBuffer());
    this.files.set(key, { body, contentType: opts?.httpMetadata?.contentType });
    return { key };
  }
  async get(key: string, opts?: { range?: { offset: number; length: number } }) {
    const o = this.files.get(key);
    return o ? this.obj(key, o, opts?.range) : null;
  }
  async head(key: string) {
    const o = this.files.get(key);
    return o
      ? { key, size: o.body.byteLength, httpMetadata: { contentType: o.contentType } }
      : null;
  }
  async delete(keys: string | string[]) {
    for (const k of Array.isArray(keys) ? keys : [keys]) this.files.delete(k);
  }
}

export type FakeEnv = { DB: FakeD1; MEDIA?: FakeR2; IMAGES?: unknown };

export const cf: { env: FakeEnv; waitUntil: Promise<unknown>[] } = {
  env: { DB: new FakeD1(), MEDIA: new FakeR2() },
  waitUntil: [],
};

/** A fresh, empty database and bucket. Call in beforeEach. */
export function resetCloudflare(env: Partial<FakeEnv> = {}) {
  cf.env = { DB: new FakeD1(), MEDIA: new FakeR2(), ...env };
  cf.waitUntil = [];
  return cf.env;
}
