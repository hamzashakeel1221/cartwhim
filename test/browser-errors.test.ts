// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { configureBrowserErrors, reportClientError, shouldIgnore } from "@/lib/browser-errors";

describe("browser error reporting", () => {
  it("ignores extension, cross-origin and benign errors", () => {
    expect(shouldIgnore(new Error("ResizeObserver loop limit exceeded"))).toBe(true);
    expect(shouldIgnore("Script error.")).toBe(true);
    expect(shouldIgnore(new Error("x"), "chrome-extension://abc/content.js")).toBe(true);
    expect(shouldIgnore(new Error("x"), "https://ads.example.com/t.js")).toBe(true);
    expect(
      shouldIgnore(
        new Error("Cannot read properties of undefined"),
        location.origin + "/_next/static/chunks/a.js",
      ),
    ).toBe(false);
  });

  it("sends nothing until configured, then at most 5 per page", async () => {
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    expect(reportClientError(new Error("early"))).toBeUndefined();
    configureBrowserErrors({ dsn: "https://k@o1.ingest.sentry.io/2", environment: "test" });
    history.replaceState(null, "", "/track-order?phone=03001234567");
    const ids = Array.from({ length: 7 }, (_, i) =>
      reportClientError(new Error("bug " + i), { boundary: "page" }),
    );
    expect(ids.filter(Boolean)).toHaveLength(5);
    expect(fetcher).toHaveBeenCalledTimes(5);
    const event = JSON.parse(String((fetcher.mock.calls[0][1] as RequestInit).body).split("\n")[2]);
    expect(event).toMatchObject({
      platform: "javascript",
      environment: "test",
      tags: { runtime: "browser" },
      extra: { boundary: "page" },
    });
    expect(event.request.url).toBe(location.origin + "/track-order");
  });
});
