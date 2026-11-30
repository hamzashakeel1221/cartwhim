import { vi } from "vitest";
import { cf } from "./fake-cloudflare";

// The store reads its Cloudflare bindings through getCloudflareContext: hand it the in-memory fakes.
vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: async () => ({
    env: cf.env,
    ctx: { waitUntil: (p: Promise<unknown>) => cf.waitUntil.push(p) },
  }),
}));

// "server-only" throws outside a React Server Component build; tests are server code anyway.
vi.mock("server-only", () => ({}));

// Cookies for the customer session code (lib/auth.ts).
export const cookieJar = new Map<string, string>();
// Request headers for server components and actions that read them (e.g. the visitor's IP).
export const requestHeaders = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => requestHeaders,
  cookies: async () => ({
    get: (name: string) =>
      cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined,
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  }),
}));

// react's cache() only memoizes inside a server request; in tests every call runs.
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: <T>(fn: T) => fn,
}));
