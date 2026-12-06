// A tiny Sentry client that speaks Sentry's HTTP "envelope" format directly, used by both the Worker and the browser.
// Why not @sentry/nextjs: it adds hundreds of KB to the Worker bundle (free plan limit 3 MB), wraps every request
// (CPU time, free plan limit 10 ms), and needs build changes OpenNext does not fully support. This file has no
// dependencies, costs nothing until an error happens, and sends at most a few events per minute.

export type Dsn = { endpoint: string; publicKey: string; dsn: string };

/** https://<key>@o123.ingest.sentry.io/456 → where to send events. Returns null for an empty or malformed DSN. */
export function parseDsn(dsn: string | undefined | null): Dsn | null {
  if (!dsn) return null;
  try {
    const u = new URL(dsn.trim());
    const projectId = u.pathname.split("/").filter(Boolean).pop();
    if (u.protocol !== "https:" || !u.username || !projectId || !/^\d+$/.test(projectId))
      return null;
    return {
      endpoint: `https://${u.host}/api/${projectId}/envelope/?sentry_version=7&sentry_key=${u.username}`,
      publicKey: u.username,
      dsn: dsn.trim(),
    };
  } catch {
    return null;
  }
}

export type Frame = {
  filename?: string;
  function?: string;
  lineno?: number;
  colno?: number;
  in_app?: boolean;
};

/** V8 ("    at fn (file:1:2)") and Firefox/Safari ("fn@file:1:2") stack lines → Sentry frames, oldest call first. */
export function parseStack(stack: string | undefined): Frame[] {
  if (!stack) return [];
  const frames: Frame[] = [];
  for (const line of stack.split("\n").slice(0, 60)) {
    const v8 = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line);
    const gecko = v8 ? null : /^([^@]*)@(.*):(\d+):(\d+)$/.exec(line.trim());
    const m = v8 ?? gecko;
    if (!m) continue;
    const filename = m[2];
    frames.push({
      function: m[1] || "?",
      filename,
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !/node_modules|^node:|^native|\/next\/dist\//.test(filename),
    });
  }
  return frames.reverse();
}

export type EventInput = {
  error: unknown;
  platform: "javascript" | "node";
  environment?: string;
  release?: string;
  level?: "error" | "warning";
  /** What was happening, e.g. "POST /api/orders" or "order.save_failed". */
  transaction?: string;
  request?: { url?: string; method?: string; headers?: Record<string, string> };
  tags?: Record<string, string>;
  /** Already redacted context. */
  extra?: Record<string, unknown>;
};

const hex = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

function asError(e: unknown): { type: string; value: string; stack?: string } {
  if (e instanceof Error)
    return { type: e.name || "Error", value: e.message.slice(0, 1000), stack: e.stack };
  return { type: "Error", value: (typeof e === "string" ? e : safeJson(e)).slice(0, 1000) };
}

function safeJson(v: unknown) {
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
}

/** The envelope body for one error event (three newline-separated JSON lines). */
export function buildEnvelope(dsn: Dsn, input: EventInput, now = new Date()) {
  const eventId = hex(16);
  const err = asError(input.error);
  // Strip query strings: they can hold order ids, phone numbers or tokens.
  const url = input.request?.url?.split("?")[0];
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: input.platform,
    level: input.level ?? "error",
    environment: input.environment ?? "production",
    release: input.release,
    transaction: input.transaction,
    request: input.request
      ? { url, method: input.request.method, headers: input.request.headers }
      : undefined,
    tags: input.tags,
    extra: input.extra,
    exception: {
      values: [{ type: err.type, value: err.value, stacktrace: { frames: parseStack(err.stack) } }],
    },
    sdk: { name: "cartwhim.minimal", version: "1.0.0" },
  };
  const body = [
    JSON.stringify({ event_id: eventId, sent_at: now.toISOString(), dsn: dsn.dsn }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
  return { eventId, body };
}

/** Lets through the first report of each distinct error, at most `max` per minute, so a crash loop can't burn the free quota. */
export function makeThrottle(max: number, windowMs = 60_000, now = () => Date.now()) {
  let windowStart = 0;
  let count = 0;
  const seen = new Map<string, number>();
  return (fingerprint: string) => {
    const t = now();
    if (t - windowStart > windowMs) {
      windowStart = t;
      count = 0;
    }
    const last = seen.get(fingerprint);
    if (last !== undefined && t - last < windowMs) return false;
    if (count >= max) return false;
    count++;
    if (seen.size > 200) seen.clear();
    seen.set(fingerprint, t);
    return true;
  };
}

export const fingerprintOf = (e: unknown) => {
  const { type, value, stack } = asError(e);
  return `${type}:${value}:${stack?.split("\n")[1] ?? ""}`.slice(0, 300);
};

/** Fire-and-forget POST. text/plain keeps the browser from sending a CORS preflight. Never throws. */
export async function sendEnvelope(dsn: Dsn, body: string, fetcher: typeof fetch = fetch) {
  try {
    const res = await fetcher(dsn.endpoint, {
      method: "POST",
      body,
      headers: { "content-type": "text/plain;charset=UTF-8" },
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}
