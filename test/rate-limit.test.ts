import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hit, LIMITS, overLimit } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { resetCloudflare } from "./fake-cloudflare";

// A stand-in for @upstash/ratelimit: counts limit() calls per key in memory.
const upstash = vi.hoisted(() => ({
  counts: new Map<string, number>(),
  fail: false,
  configs: [] as unknown[],
}));
vi.mock("@upstash/redis/cloudflare", () => ({
  Redis: class {
    constructor(public opts: unknown) {}
  },
}));
vi.mock("@upstash/ratelimit", () => {
  class Ratelimit {
    static slidingWindow = (max: number, window: string) => ({ max, window });
    constructor(private cfg: { limiter: { max: number }; prefix: string }) {
      upstash.configs.push(cfg);
    }
    async limit(key: string) {
      if (upstash.fail) throw new Error("Upstash down");
      upstash.counts.set(key, (upstash.counts.get(key) ?? 0) + 1);
      return { success: true };
    }
    async getRemaining(key: string) {
      if (upstash.fail) throw new Error("Upstash down");
      return {
        remaining: this.cfg.limiter.max - (upstash.counts.get(key) ?? 0),
        reset: 0,
        limit: this.cfg.limiter.max,
      };
    }
  }
  return { Ratelimit };
});

const d1Rows = async () =>
  (await (await db()).prepare(`SELECT COUNT(*) AS n FROM login_attempts`).first<{ n: number }>())!
    .n;

beforeEach(() => {
  resetCloudflare();
  upstash.counts.clear();
  upstash.fail = false;
});
afterEach(() => {
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});

describe("rate limits without Upstash (D1)", () => {
  it("counts attempts in the login_attempts table", async () => {
    for (let i = 0; i < LIMITS.register.max; i++) await hit("register:ip:1.1.1.1", LIMITS.register);
    expect(await overLimit("register:ip:1.1.1.1", LIMITS.register)).toBe(true);
    expect(await overLimit("register:ip:2.2.2.2", LIMITS.register)).toBe(false);
    expect(await d1Rows()).toBe(LIMITS.register.max);
    expect(upstash.counts.size).toBe(0);
  });
  it("forgets attempts older than the window", async () => {
    await hit("track:ip:1.1.1.1", { max: 1, windowMs: 60_000 });
    expect(await overLimit("track:ip:1.1.1.1", { max: 1, windowMs: 60_000 })).toBe(true);
    vi.useFakeTimers({ now: Date.now() + 61_000, toFake: ["Date"] });
    expect(await overLimit("track:ip:1.1.1.1", { max: 1, windowMs: 60_000 })).toBe(false);
    vi.useRealTimers();
  });
});

describe("rate limits with Upstash", () => {
  beforeEach(() => {
    process.env.UPSTASH_REDIS_REST_URL = "https://example.upstash.io";
    process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  });

  it("uses Redis, not D1, when the secrets are set", async () => {
    for (let i = 0; i < LIMITS.orderPhone.max; i++)
      await hit("order:phone:3001234567", LIMITS.orderPhone);
    expect(await overLimit("order:phone:3001234567", LIMITS.orderPhone)).toBe(true);
    expect(await overLimit("order:phone:3009999999", LIMITS.orderPhone)).toBe(false);
    expect(await d1Rows()).toBe(0);
    expect(upstash.configs).toContainEqual(
      expect.objectContaining({ limiter: { max: 5, window: "3600000 ms" }, analytics: false }),
    );
  });
  it("falls back to D1 when Upstash can't be reached", async () => {
    upstash.fail = true;
    await hit("login:ip:7.7.7.7", { max: 1, windowMs: 60_000 });
    expect(await d1Rows()).toBe(1);
    expect(await overLimit("login:ip:7.7.7.7", { max: 1, windowMs: 60_000 })).toBe(true);
  });
});
