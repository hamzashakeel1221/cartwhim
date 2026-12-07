import { beforeEach, describe, expect, it } from "vitest";
import {
  createSession,
  destroySession,
  findCustomerForLogin,
  getCustomer,
  hashPassword,
  recordFailedAttempt,
  tooManyAttempts,
  verifyPassword,
} from "@/lib/auth";
import { clientIp, hit, overLimit } from "@/lib/rate-limit";
import { cf, resetCloudflare } from "./fake-cloudflare";
import { cookieJar } from "./setup";
import { addCustomer } from "./helpers";

beforeEach(() => {
  resetCloudflare();
  cookieJar.clear();
});

describe("passwords", () => {
  it("hashes with PBKDF2 and a random salt, and verifies", async () => {
    const a = await hashPassword("correct horse");
    const b = await hashPassword("correct horse");
    expect(a).toMatch(/^pbkdf2:100000:[0-9a-f]{32}:[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("wrong horse", a)).toBe(false);
  });
});

describe("sessions", () => {
  it("logs in with a cookie and stores only the token's hash", async () => {
    await addCustomer("c1", { name: "Sara Ali", address: "Flat 1" });
    expect(await getCustomer()).toBeNull();
    await createSession("c1");
    const token = cookieJar.get("cw_session")!;
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    const stored = await cf.env.DB.prepare("SELECT token_hash FROM sessions").first<{
      token_hash: string;
    }>();
    expect(stored!.token_hash).not.toBe(token);
    expect(await getCustomer()).toMatchObject({ id: "c1", name: "Sara Ali" });
  });
  it("logging out removes the session", async () => {
    await addCustomer("c1");
    await createSession("c1");
    await destroySession();
    expect(cookieJar.has("cw_session")).toBe(false);
    expect(await cf.env.DB.prepare("SELECT COUNT(*) AS n FROM sessions").first("n")).toBe(0);
  });
  it("ignores expired sessions and made-up tokens", async () => {
    await addCustomer("c1");
    await createSession("c1");
    await cf.env.DB.prepare("UPDATE sessions SET expires_at = ?")
      .bind("2000-01-01T00:00:00Z")
      .run();
    expect(await getCustomer()).toBeNull();
    cookieJar.set("cw_session", "f".repeat(64));
    expect(await getCustomer()).toBeNull();
  });
  it("finds an account by email (any case) or by phone (any format)", async () => {
    await addCustomer("c1", { email: "sara@x.pk", phone: "03001234567" });
    expect((await findCustomerForLogin(" SARA@x.pk "))!.id).toBe("c1");
    expect((await findCustomerForLogin("+92 300 123 4567"))!.id).toBe("c1");
    expect(await findCustomerForLogin("other@x.pk")).toBeNull();
  });
});

describe("rate limits", () => {
  it("locks login after 8 failed attempts", async () => {
    for (let i = 0; i < 7; i++) await recordFailedAttempt("login:sara");
    expect(await tooManyAttempts("login:sara")).toBe(false);
    await recordFailedAttempt("login:sara");
    expect(await tooManyAttempts("login:sara")).toBe(true);
    expect(await tooManyAttempts("login:other")).toBe(false);
  });
  it("order limiter counts hits per key", async () => {
    const two = { max: 2, windowMs: 3_600_000 };
    await hit("order:ip:1.2.3.4", two);
    await hit("order:ip:1.2.3.4", two);
    expect(await overLimit("order:ip:1.2.3.4", two)).toBe(true);
    expect(await overLimit("order:ip:1.2.3.4", { max: 3, windowMs: 3_600_000 })).toBe(false);
  });
  it("reads the visitor's IP from Cloudflare's header first", () => {
    expect(
      clientIp(new Headers({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" })),
    ).toBe("1.1.1.1");
    expect(
      clientIp(new Request("https://x", { headers: { "x-forwarded-for": "3.3.3.3, 4.4.4.4" } })),
    ).toBe("3.3.3.3");
    expect(clientIp(new Headers())).toBe("unknown");
  });
});
