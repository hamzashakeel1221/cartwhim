import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, middleware } from "@/middleware";
import { guardAdmin } from "@/lib/admin-guard";

afterEach(() => vi.unstubAllEnvs());

const req = (auth?: string) =>
  new NextRequest("https://shop.test/admin", { headers: auth ? { authorization: auth } : {} });
const basic = (user: string, pass: string) => "Basic " + btoa(`${user}:${pass}`);

describe("admin login (Basic Auth)", () => {
  it("only guards /admin", () => {
    expect(config.matcher).toEqual(["/admin/:path*"]);
  });
  it("is off entirely when no ADMIN_PASSWORD is set", () => {
    vi.stubEnv("ADMIN_PASSWORD", "");
    expect(middleware(req(basic("a", ""))).status).toBe(503);
  });
  it("asks for a password, and rejects a wrong one", () => {
    vi.stubEnv("ADMIN_PASSWORD", "s3cret:pass");
    const none = middleware(req());
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toContain("Basic");
    expect(middleware(req(basic("admin", "wrong"))).status).toBe(401);
    expect(middleware(req("Bearer abc")).status).toBe(401);
    expect(middleware(req("Basic !!!notbase64")).status).toBe(401);
  });
  it("lets the right password in (any user name, colons allowed) and keeps admin out of Google", () => {
    vi.stubEnv("ADMIN_PASSWORD", "s3cret:pass");
    const ok = middleware(req(basic("anyone", "s3cret:pass")));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(ok.headers.get("cache-control")).toBe("no-store");
  });
});

describe("admin API guard", () => {
  const api = (headers: Record<string, string>) =>
    new Request("https://shop.test/admin/api/x", { method: "POST", headers });
  it("needs the admin header", () => {
    expect(guardAdmin(api({}))?.status).toBe(403);
    expect(guardAdmin(api({ "x-cartwhim-admin": "1" }))).toBeNull();
  });
  it("blocks requests from other websites", () => {
    expect(
      guardAdmin(api({ "x-cartwhim-admin": "1", "sec-fetch-site": "cross-site" }))?.status,
    ).toBe(403);
    expect(
      guardAdmin(api({ "x-cartwhim-admin": "1", "sec-fetch-site": "same-site" }))?.status,
    ).toBe(403);
    expect(
      guardAdmin(api({ "x-cartwhim-admin": "1", "sec-fetch-site": "same-origin" })),
    ).toBeNull();
  });
});
