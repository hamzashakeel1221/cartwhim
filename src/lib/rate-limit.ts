import { db } from "./db";

// Simple fixed-window limiter on the login_attempts table (key, at). Keys are namespaced, e.g. "order:ip:1.2.3.4".
export async function overLimit(key: string, max: number, windowMs: number) {
  const since = new Date(Date.now() - windowMs).toISOString();
  const row = await (
    await db()
  )
    .prepare(`SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?`)
    .bind(key, since)
    .first<{ n: number }>();
  return (row?.n ?? 0) >= max;
}

export async function hit(key: string) {
  await (
    await db()
  )
    .prepare(`INSERT INTO login_attempts (key, at) VALUES (?, ?)`)
    .bind(key, new Date().toISOString())
    .run();
}

/** The visitor's IP as Cloudflare reports it. */
export function clientIp(req: Request | Headers) {
  const h = req instanceof Headers ? req : req.headers;
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
