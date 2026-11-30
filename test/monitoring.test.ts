import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildEnvelope,
  makeThrottle,
  parseDsn,
  parseStack,
  sendEnvelope,
} from "@/lib/sentry-envelope";
import { log, redact, reportError, scrubText } from "@/lib/log";
import { GET as health, HEAD as healthHead } from "@/app/api/health/route";
import { cf, resetCloudflare } from "./fake-cloudflare";

const DSN = "https://abc123@o42.ingest.sentry.io/7";

describe("parseDsn", () => {
  it("turns a DSN into the envelope endpoint", () => {
    expect(parseDsn(DSN)).toEqual({
      endpoint: "https://o42.ingest.sentry.io/api/7/envelope/?sentry_version=7&sentry_key=abc123",
      publicKey: "abc123",
      dsn: DSN,
    });
  });
  it("rejects empty and malformed DSNs", () => {
    for (const bad of [
      undefined,
      "",
      "nope",
      "http://k@o1.ingest.sentry.io/1",
      "https://o1.ingest.sentry.io/1",
      "https://k@o1.ingest.sentry.io/abc",
    ])
      expect(parseDsn(bad)).toBeNull();
  });
});

describe("parseStack", () => {
  it("reads V8 and Firefox stacks, oldest call first, marking library frames", () => {
    const v8 =
      "Error: x\n    at inner (https://s/app.js:10:5)\n    at outer (https://s/node_modules/lib.js:2:3)\n    at https://s/anon.js:1:1";
    expect(parseStack(v8)).toEqual([
      { function: "?", filename: "https://s/anon.js", lineno: 1, colno: 1, in_app: true },
      {
        function: "outer",
        filename: "https://s/node_modules/lib.js",
        lineno: 2,
        colno: 3,
        in_app: false,
      },
      { function: "inner", filename: "https://s/app.js", lineno: 10, colno: 5, in_app: true },
    ]);
    expect(parseStack("inner@https://s/a.js:3:4")).toEqual([
      { function: "inner", filename: "https://s/a.js", lineno: 3, colno: 4, in_app: true },
    ]);
    expect(parseStack(undefined)).toEqual([]);
  });
});

describe("buildEnvelope", () => {
  it("builds a three-line Sentry envelope without query strings", () => {
    const { eventId, body } = buildEnvelope(parseDsn(DSN)!, {
      error: new TypeError("boom"),
      platform: "node",
      release: "v1",
      request: { url: "https://cartwhim.pk/track-order?phone=03001234567", method: "GET" },
      tags: { runtime: "worker" },
    });
    const [header, item, event] = body.split("\n").map((l) => JSON.parse(l));
    expect(eventId).toMatch(/^[0-9a-f]{32}$/);
    expect(header).toMatchObject({ event_id: eventId, dsn: DSN });
    expect(item).toEqual({ type: "event" });
    expect(event).toMatchObject({
      event_id: eventId,
      platform: "node",
      level: "error",
      release: "v1",
      request: { url: "https://cartwhim.pk/track-order", method: "GET" },
    });
    expect(event.exception.values[0]).toMatchObject({ type: "TypeError", value: "boom" });
    expect(event.exception.values[0].stacktrace.frames.length).toBeGreaterThan(0);
  });
  it("accepts non-Error values", () => {
    const { body } = buildEnvelope(parseDsn(DSN)!, { error: { code: 1 }, platform: "javascript" });
    expect(JSON.parse(body.split("\n")[2]).exception.values[0]).toMatchObject({
      type: "Error",
      value: '{"code":1}',
    });
  });
});

describe("makeThrottle", () => {
  it("sends each error once a minute and at most `max` a minute", () => {
    let t = 0;
    const allow = makeThrottle(2, 60_000, () => t);
    expect(allow("a")).toBe(true);
    expect(allow("a")).toBe(false);
    expect(allow("b")).toBe(true);
    expect(allow("c")).toBe(false);
    t = 61_000;
    expect(allow("a")).toBe(true);
  });
});

describe("sendEnvelope", () => {
  it("posts as text/plain and never throws", async () => {
    const fetcher = vi.fn(async () => new Response("{}", { status: 200 }));
    expect(await sendEnvelope(parseDsn(DSN)!, "x", fetcher as unknown as typeof fetch)).toBe(true);
    expect(fetcher).toHaveBeenCalledWith(
      parseDsn(DSN)!.endpoint,
      expect.objectContaining({
        method: "POST",
        body: "x",
        headers: { "content-type": "text/plain;charset=UTF-8" },
      }),
    );
    const failing = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(await sendEnvelope(parseDsn(DSN)!, "x", failing as unknown as typeof fetch)).toBe(false);
  });
});

describe("redact", () => {
  it("hides secrets and customer details, keeps the rest", () => {
    const out = redact({
      orderId: "CW-1",
      total: 2500,
      password: "hunter2",
      ADMIN_PASSWORD: "x",
      authorization: "Basic abc",
      cookie: "s=1",
      phone: "03001234567",
      email: "a@b.pk",
      address: "House 1",
      customer: { name: "Sara", cardNumber: "4242" },
      apiKey: "k",
      HHC_APP_KEY: "k",
    });
    expect(out).toEqual({
      orderId: "CW-1",
      total: 2500,
      password: "[redacted]",
      ADMIN_PASSWORD: "[redacted]",
      authorization: "[redacted]",
      cookie: "[redacted]",
      phone: "[redacted]",
      email: "[redacted]",
      address: "[redacted]",
      customer: { name: "Sara", cardNumber: "[redacted]" },
      apiKey: "[redacted]",
      HHC_APP_KEY: "[redacted]",
    });
  });
  it("scrubs emails and long numbers out of free text and errors", () => {
    expect(scrubText("no account for sara@x.pk / 0300 1234567, card 4242 4242 4242 4242")).toBe(
      "no account for [email] / [number], card [number]",
    );
    expect(redact(new Error("dup sara@x.pk"))).toMatchObject({
      type: "Error",
      message: "dup [email]",
    });
  });
  it("keeps our own ids and error digests intact", () => {
    expect(redact({ digest: "3547228615", orderId: "CW-1234567890" })).toEqual({
      digest: "3547228615",
      orderId: "CW-1234567890",
    });
  });
  it("caps depth and length", () => {
    expect(redact({ a: { b: { c: { d: { e: 1 } } } } })).toEqual({ a: { b: { c: { d: "[…]" } } } });
    expect((redact("x".repeat(1000)) as string).length).toBe(501);
  });
});

describe("log", () => {
  afterEach(() => {
    delete process.env.SENTRY_DSN;
    delete process.env.LOG_LEVEL;
  });

  it("writes one JSON line per event, errors to console.error", () => {
    const info = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    log.info("order.placed", { orderId: "CW-1", phone: "0300" });
    expect(JSON.parse(info.mock.calls[0][0] as string)).toMatchObject({
      level: "info",
      event: "order.placed",
      orderId: "CW-1",
      phone: "[redacted]",
    });
    log.error("order.save_failed", new Error("D1 down"), { orderId: "CW-1" });
    const line = JSON.parse(error.mock.calls[0][0] as string);
    expect(line).toMatchObject({
      level: "error",
      event: "order.save_failed",
      orderId: "CW-1",
      error: { type: "Error", message: "D1 down" },
    });
    expect(line.sentryId).toBeUndefined(); // no DSN set
  });

  it("respects LOG_LEVEL", () => {
    process.env.LOG_LEVEL = "warn";
    const info = vi.spyOn(console, "log").mockImplementation(() => {});
    log.info("x");
    log.debug("y");
    expect(info).not.toHaveBeenCalled();
  });

  it("reports errors to Sentry when SENTRY_DSN is set, without customer details", async () => {
    process.env.SENTRY_DSN = DSN;
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    log.error("checkout.failed", new Error("no customer sara@x.pk, unique-" + Math.random()), {
      phone: "03001234567",
      orderId: "CW-9",
    });
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    const [url, init] = fetcher.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(parseDsn(DSN)!.endpoint);
    const event = JSON.parse(String(init.body).split("\n")[2]);
    expect(event.exception.values[0].value).toMatch(/^no customer \[email\]/);
    expect(event.extra).toEqual({ phone: "[redacted]", orderId: "CW-9" });
    expect(event.tags).toMatchObject({ runtime: "worker", event: "checkout.failed" });
    expect(String(init.body)).not.toContain("03001234567");
  });

  it("does not resend the same error in a loop", async () => {
    process.env.SENTRY_DSN = DSN;
    const fetcher = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    const e = new Error("same " + Math.random());
    expect(reportError(e)).toMatch(/^[0-9a-f]{32}$/);
    expect(reportError(e)).toBeUndefined();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  });
});

describe("/api/health", () => {
  beforeEach(() => resetCloudflare());

  it("is ok without reading any table rows, and never cached", async () => {
    const res = await health();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ status: "ok", database: "ok" });
    expect(cf.env.DB.queries).toEqual(["SELECT 1"]);
  });

  it("returns 503 when the database is down", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    cf.env.DB.failNext = 1;
    const res = await health();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ status: "degraded", database: "down" });
  });

  it("answers HEAD with no body", async () => {
    const res = await healthHead();
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("");
  });
});
