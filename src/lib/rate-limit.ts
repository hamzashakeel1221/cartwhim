import { and, count, eq, gt } from "drizzle-orm";
import { loginAttempts } from "@/db/schema";
import { orm } from "./db";

// Simple fixed-window limiter on the login_attempts table (key, at). Keys are namespaced, e.g. "order:ip:1.2.3.4".
export async function overLimit(key: string, max: number, windowMs: number) {
  const since = new Date(Date.now() - windowMs).toISOString();
  const row = await (
    await orm()
  )
    .select({ n: count() })
    .from(loginAttempts)
    .where(and(eq(loginAttempts.key, key), gt(loginAttempts.at, since)))
    .get();
  return (row?.n ?? 0) >= max;
}

export async function hit(key: string) {
  await (await orm()).insert(loginAttempts).values({ key, at: new Date().toISOString() }).run();
}

/** The visitor's IP as Cloudflare reports it. */
export function clientIp(req: Request | Headers) {
  const h = req instanceof Headers ? req : req.headers;
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
