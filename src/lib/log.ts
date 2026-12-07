// Structured JSON logging for API routes, server actions and background jobs, plus error reporting to Sentry.
//
// Why not Pino: Pino's Node build writes through worker threads and file descriptors that Cloudflare Workers don't
// have, and its browser build is just console.log with extra weight. On Workers, one JSON line per console call is
// exactly what Workers Logs (observability in wrangler.jsonc) indexes, so every field below is searchable and
// filterable in the Cloudflare dashboard. Same idea as Pino: one JSON object per event, levels, child-style context.
//
// Never log secrets or customer details: keys that look like passwords, tokens, cookies, card numbers, phone numbers,
// emails or addresses are replaced with "[redacted]" before anything is written or sent.
import { getCloudflareContext } from "@opennextjs/cloudflare";
import {
  buildEnvelope,
  fingerprintOf,
  makeThrottle,
  parseDsn,
  sendEnvelope,
} from "./sentry-envelope";

type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

// Any key containing one of these (case, "-" and "_" ignored) is redacted.
const SECRET_WORDS = [
  "pass",
  "secret",
  "token",
  "auth",
  "cookie",
  "session",
  "apikey",
  "appkey",
  "dsn",
  "card",
  "cvv",
  "cvc",
  "iban",
  "accountno",
  "accountnumber",
  "phone",
  "mobile",
  "email",
  "address",
  "cnic",
];
const isSecretKey = (k: string) => {
  const key = k.toLowerCase().replaceAll(/[-_]/g, "");
  return SECRET_WORDS.some((w) => key.includes(w));
};
// Our own reference numbers (Next.js error digests, order and event ids) are kept as they are.
const ID_KEY = /^(digest|.*Id)$/;
const EMAIL = /[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/g;
const LONG_DIGITS = /\b\d[\d -]{8,}\d\b/g; // phone, card and CNIC numbers that slip into free text

/** Masks emails and long digit runs (phones, cards) inside free text such as error messages. */
export const scrubText = (s: string) =>
  s.replace(EMAIL, "[email]").replace(LONG_DIGITS, "[number]");

/** A copy of `value` that is safe to log: secret-looking keys redacted, text scrubbed, depth and size capped. */
export function redact(value: unknown, depth = 0): unknown {
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string")
    return scrubText(value.length > 500 ? value.slice(0, 500) + "…" : value);
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Error) {
    return {
      type: value.name,
      message: scrubText(value.message.slice(0, 500)),
      stack: value.stack?.split("\n").slice(0, 8).join("\n"),
    };
  }
  if (depth >= 4) return "[…]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return redactObject(value as Fields, depth);
  if (typeof value === "symbol") return value.toString();
  return "[function]";
}

function redactField(k: string, v: unknown, depth: number): unknown {
  if (isSecretKey(k)) return "[redacted]";
  if (ID_KEY.test(k) && typeof v === "string") return v.slice(0, 100);
  return redact(v, depth + 1);
}

function redactObject(value: Fields, depth: number): Fields {
  const out: Fields = {};
  for (const [k, v] of Object.entries(value).slice(0, 40)) out[k] = redactField(k, v, depth);
  return out;
}

function env(): Record<string, unknown> {
  try {
    return (getCloudflareContext().env as unknown as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}
const setting = (name: string) => {
  const v = env()[name] ?? (typeof process !== "undefined" ? process.env?.[name] : undefined);
  return typeof v === "string" ? v : undefined;
};

/** The deployed Worker version (wrangler.jsonc version_metadata), so errors show which deploy they came from. */
export function release(): string | undefined {
  const meta = env().CF_VERSION_METADATA as { id?: string; tag?: string } | undefined;
  return meta?.tag || meta?.id || undefined;
}

function minLevel(): number {
  const l = setting("LOG_LEVEL") as Level | undefined;
  return ORDER[l ?? "info"] ?? ORDER.info;
}

function write(level: Level, event: string, fields?: Fields) {
  if (ORDER[level] < minLevel()) return;
  const line = JSON.stringify({
    level,
    event,
    time: new Date().toISOString(),
    ...(redact(fields ?? {}) as Fields),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

// Per Worker isolate: at most 10 Sentry events a minute, and each distinct error once a minute.
const allow = makeThrottle(10);

/** Keeps the Worker alive until `p` finishes without making the visitor wait for it. */
function background(p: Promise<unknown>) {
  try {
    getCloudflareContext().ctx.waitUntil(p);
  } catch {
    void p; // Outside a request (tests, build): let it run.
  }
}

export type ErrorContext = {
  event?: string;
  request?: Request | { url?: string; method?: string };
  fields?: Fields;
  level?: "error" | "warning";
};

/** Sends an error to Sentry (if SENTRY_DSN is set) in the background. Returns the Sentry event id, if sent. */
export function reportError(error: unknown, ctx: ErrorContext = {}): string | undefined {
  const dsn = parseDsn(setting("SENTRY_DSN"));
  if (!dsn || !allow(fingerprintOf(error))) return undefined;
  const scrubbed =
    error instanceof Error
      ? Object.assign(new Error(scrubText(error.message)), {
          name: error.name,
          stack: error.stack && scrubText(error.stack),
        })
      : redact(error);
  const { eventId, body } = buildEnvelope(dsn, {
    error: scrubbed,
    platform: "node",
    level: ctx.level,
    environment: setting("SENTRY_ENVIRONMENT") ?? "production",
    release: release(),
    transaction: ctx.event,
    request: ctx.request ? { url: ctx.request.url, method: ctx.request.method } : undefined,
    tags: { runtime: "worker", ...(ctx.event ? { event: ctx.event } : {}) },
    extra: ctx.fields ? (redact(ctx.fields) as Fields) : undefined,
  });
  background(sendEnvelope(dsn, body));
  return eventId;
}

/** What the browser needs to report errors itself. A Sentry DSN is public by design (it can only send events). */
export function browserSentryConfig() {
  const dsn = setting("SENTRY_DSN");
  return parseDsn(dsn)
    ? { dsn: dsn!, environment: setting("SENTRY_ENVIRONMENT") ?? "production", release: release() }
    : null;
}

export const log = {
  debug: (event: string, fields?: Fields) => write("debug", event, fields),
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  /** Logs the error and reports it to Sentry. */
  error(event: string, error?: unknown, fields?: Fields, request?: ErrorContext["request"]) {
    const sentryId =
      error === undefined ? undefined : reportError(error, { event, fields, request });
    write("error", event, { ...fields, error, sentryId });
  },
};
