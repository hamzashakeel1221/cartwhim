import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security-headers";

const directives = (csp: string) =>
  Object.fromEntries(csp.split("; ").map((d) => [d.split(" ")[0], d.split(" ").slice(1)]));

describe("security headers", () => {
  it("are sent on every path, without the X-Powered-By banner", () => {
    // next.config.ts itself needs the OpenNext dev hooks, so check its wiring as text.
    const config = readFileSync(join(process.cwd(), "next.config.ts"), "utf8");
    expect(config).toMatch(/source: "\/:path\*", headers: securityHeaders\(/);
    expect(config).toContain("poweredByHeader: false");
    const keys = securityHeaders().map((h) => h.key);
    for (const k of [
      "Content-Security-Policy",
      "Strict-Transport-Security",
      "X-Frame-Options",
      "X-Content-Type-Options",
      "Referrer-Policy",
      "Permissions-Policy",
      "Cross-Origin-Opener-Policy",
    ]) {
      expect(keys).toContain(k);
    }
  });

  it("CSP blocks framing, plugins, foreign scripts and foreign form targets", () => {
    const d = directives(contentSecurityPolicy());
    expect(d["default-src"]).toEqual(["'self'"]);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    expect(d["object-src"]).toEqual(["'none'"]);
    expect(d["base-uri"]).toEqual(["'self'"]);
    expect(d["form-action"]).toEqual(["'self'"]);
    expect(d["script-src"]).not.toContain("'unsafe-eval'");
    expect(d["script-src"].filter((s) => s.startsWith("http"))).toEqual([
      "https://static.cloudflareinsights.com",
    ]);
    expect(d["script-src"]).not.toContain("https:");
    expect(d).toHaveProperty("upgrade-insecure-requests");
  });

  it("CSP still allows what the store needs: own fonts, product photos/videos from HHC, and Next dev tools in dev only", () => {
    const d = directives(contentSecurityPolicy());
    expect(d["img-src"]).toEqual(expect.arrayContaining(["'self'", "data:", "blob:", "https:"]));
    expect(d["media-src"]).toEqual(expect.arrayContaining(["'self'", "https:"]));
    expect(d["font-src"]).toContain("'self'");
    const dev = directives(contentSecurityPolicy(true));
    expect(dev["script-src"]).toContain("'unsafe-eval'");
    expect(dev["connect-src"]).toContain("ws:");
    expect(dev).not.toHaveProperty("upgrade-insecure-requests");
  });

  it("HSTS lasts two years and covers subdomains", () => {
    const hsts = securityHeaders().find((h) => h.key === "Strict-Transport-Security")!.value;
    expect(hsts).toBe("max-age=63072000; includeSubDomains");
  });
});
