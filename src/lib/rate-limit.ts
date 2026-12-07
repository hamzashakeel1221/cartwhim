import { getCloudflareContext } from "@opennextjs/cloudflare";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis/cloudflare";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { loginAttempts } from "@/db/schema";
import { orm } from "./db";
import { log } from "./log";

// Rate limits for login, sign-up, orders, reviews and order tracking. Keys are namespaced, e.g. "order:ip:1.2.3.4".
// overLimit() only checks; hit() counts one attempt. Callers count what matters (failed logins, placed orders),
// so a customer who logs in correctly is never slowed down by their own successful attempts.
//
// Backend:
//  - Upstash Redis (sliding window, @upstash/ratelimit) when the secrets UPSTASH_REDIS_REST_URL and
//    UPSTASH_REDIS_REST_TOKEN are set. Counting in Redis keeps D1's free daily write limit for orders.
//  - Otherwise, or if Upstash can't be reached, a fixed window on D1's login_attempts table (key, at).

/** How many attempts a key may make in a window. */
export type Limit = { max: number; windowMs: number };

const MIN = 60_000;
const HOUR = 60 * MIN;
export const LIMITS = {
  /** Failed logins for one email/phone (locks the account for everyone, so it is kept low). */
  loginAccount: { max: 8, windowMs: 15 * MIN },
  /** Failed logins from one network. */
  loginIp: { max: 30, windowMs: 15 * MIN },
  /** New accounts from one network. */
  register: { max: 5, windowMs: HOUR },
  /** Orders from one network / to one phone number (each can be sent to HHC automatically). */
  orderIp: { max: 10, windowMs: HOUR },
  orderPhone: { max: 5, windowMs: HOUR },
  /** Reviews submitted from one network. */
  review: { max: 10, windowMs: HOUR },
  /** Wrong order number + phone guesses on /track-order from one network. */
  track: { max: 20, windowMs: 15 * MIN },
} satisfies Record<string, Limit>;

async function upstashConfig() {
  let url = process.env.UPSTASH_REDIS_REST_URL;
  let token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    try {
      const env = (await getCloudflareContext({ async: true })).env as unknown as Record<
        string,
        string | undefined
      >;
      url ||= env.UPSTASH_REDIS_REST_URL;
      token ||= env.UPSTASH_REDIS_REST_TOKEN;
    } catch {
      // Not running on Cloudflare (build, scripts): use D1.
    }
  }
  return url && token ? { url, token } : null;
}

let redis: { url: string; client: Redis } | null = null;
const limiters = new Map<string, Ratelimit>();

async function upstash({ max, windowMs }: Limit) {
  const cfg = await upstashConfig();
  if (!cfg) return null;
  if (redis?.url !== cfg.url) {
    redis = { url: cfg.url, client: new Redis({ url: cfg.url, token: cfg.token }) };
    limiters.clear();
  }
  const id = `${max}:${windowMs}`;
  let rl = limiters.get(id);
  if (!rl) {
    rl = new Ratelimit({
      redis: redis.client,
      limiter: Ratelimit.slidingWindow(max, `${windowMs} ms`),
      prefix: `cw:rl:${id}`,
      analytics: false,
      ephemeralCache: false,
    });
    limiters.set(id, rl);
  }
  return rl;
}

/** True when `key` has already used up its attempts in the window. */
export async function overLimit(key: string, { max, windowMs }: Limit) {
  const rl = await upstash({ max, windowMs }).catch(() => null);
  if (rl) {
    try {
      return (await rl.getRemaining(key)).remaining <= 0;
    } catch (e) {
      log.warn("ratelimit.upstash_failed", { op: "check", error: e });
    }
  }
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

/** Count one attempt for `key` (pass the same limit you check it with). */
export async function hit(key: string, limit: Limit) {
  const rl = await upstash(limit).catch(() => null);
  if (rl) {
    try {
      await rl.limit(key);
      return;
    } catch (e) {
      log.warn("ratelimit.upstash_failed", { op: "count", error: e });
    }
  }
  const d = await orm();
  await d.insert(loginAttempts).values({ key, at: new Date().toISOString() }).run();
  // Nothing is limited over more than a day: keep the table small.
  await d
    .delete(loginAttempts)
    .where(lt(loginAttempts.at, new Date(Date.now() - 86_400_000).toISOString()))
    .run()
    .catch(() => {});
}

/** The visitor's IP as Cloudflare reports it. */
export function clientIp(req: Request | Headers) {
  const h = req instanceof Headers ? req : req.headers;
  return h.get("cf-connecting-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
