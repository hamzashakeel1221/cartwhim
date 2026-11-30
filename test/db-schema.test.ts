// The Drizzle schema (src/db/schema.ts) must match the database the SQL migrations build, column for column.
// If this fails after a new migration, update src/db/schema.ts to match it.
import { is } from "drizzle-orm";
import { getTableConfig, SQLiteTable } from "drizzle-orm/sqlite-core";
import { describe, expect, it } from "vitest";
import * as schema from "@/db/schema";
import { FakeD1 } from "./fake-cloudflare";

const tables: SQLiteTable[] = Object.values(schema).filter((v): v is never => is(v, SQLiteTable));
const sqlite = new FakeD1().sqlite;

type Col = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number };

const fromMigrations = (table: string) =>
  (sqlite.prepare(`PRAGMA table_info(${table})`).all() as Col[]).map((c) => ({
    name: c.name,
    type: c.type.toLowerCase(),
    notNull: c.notnull === 1 || c.pk > 0,
    hasDefault: c.dflt_value !== null,
    pk: c.pk > 0,
  }));

const fromDrizzle = (t: SQLiteTable) => {
  const cfg = getTableConfig(t);
  const pkCols = new Set(cfg.primaryKeys.flatMap((k) => k.columns.map((c) => c.name)));
  return cfg.columns.map((c) => ({
    name: c.name,
    type: c.getSQLType().toLowerCase(),
    notNull: c.notNull || c.primary || pkCols.has(c.name),
    hasDefault: c.hasDefault,
    pk: c.primary || pkCols.has(c.name),
  }));
};

describe("Drizzle schema matches the migrations", () => {
  it("describes every table the migrations create", () => {
    const real = (
      sqlite
        .prepare(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    expect(tables.map((t) => getTableConfig(t).name).sort()).toEqual(real);
  });

  for (const t of tables) {
    const name = getTableConfig(t).name;
    it(`${name}: same columns, types, NOT NULL, defaults and primary key`, () => {
      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
      expect(fromDrizzle(t).sort(byName)).toEqual(fromMigrations(name).sort(byName));
    });

    it(`${name}: same indexes`, () => {
      const real = (
        sqlite.prepare(`PRAGMA index_list(${name})`).all() as { name: string; origin: string }[]
      )
        .filter((i) => i.origin === "c")
        .map((i) => i.name)
        .sort();
      const ours = getTableConfig(t)
        .indexes.map((i) => i.config.name)
        .sort();
      expect(ours).toEqual(real);
    });
  }
});
