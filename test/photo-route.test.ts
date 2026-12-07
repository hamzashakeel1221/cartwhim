import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/photo/[id]/route";
import { addImage, addLinked, save4k } from "@/lib/media";
import { resetCloudflare, type FakeEnv } from "./fake-cloudflare";
import { jpeg } from "./helpers";

// Cloudflare's cache and Images binding, faked: resizing returns a small "webp" whose bytes say the width.
const cacheStore = new Map<string, Response>();
const resizeCalls: number[] = [];
let imagesFail = false;
const images = {
  input: (body: ReadableStream) => ({
    transform: ({ width }: { width: number }) => ({
      output: async () => {
        await new Response(body).arrayBuffer();
        if (imagesFail) throw new Error("ERROR 9422: monthly transformation limit reached");
        resizeCalls.push(width);
        return {
          response: () =>
            new Response(`webp-${width}`, { headers: { "content-type": "image/webp" } }),
        };
      },
    }),
  }),
};

let env: FakeEnv;
beforeEach(() => {
  env = resetCloudflare({ IMAGES: images });
  cacheStore.clear();
  resizeCalls.length = 0;
  imagesFail = false;
  vi.stubGlobal("caches", {
    default: {
      match: async (url: string) => cacheStore.get(url)?.clone(),
      put: async (url: string, res: Response) => void cacheStore.set(url, res),
    },
  });
});

const call = (path: string) => {
  const id = path.split("/")[3].split("?")[0];
  return GET(new Request(`https://shop.test${path}`), { params: Promise.resolve({ id }) });
};
const upload = async (w = 1000, h = 800) =>
  ((await addImage("p1", jpeg(w, h).slice().buffer)) as { id: string }).id;

describe("/api/photo/[id]", () => {
  it("404s for a malformed or unknown id", async () => {
    expect((await call("/api/photo/../../etc")).status).toBe(404);
    expect((await call("/api/photo/00000000-0000-0000-0000-000000000000")).status).toBe(404);
  });
  it("serves the original until a 4K version exists, then the 4K one", async () => {
    const id = await upload();
    expect((await call(`/api/photo/${id}`)).headers.get("content-length")).toBe(
      String(jpeg(1000, 800).length),
    );
    await save4k(id, jpeg(3840, 3072).slice().buffer);
    const r = await call(`/api/photo/${id}`);
    expect(r.status).toBe(200);
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([...jpeg(3840, 3072)]);
    expect(r.headers.get("cache-control")).toBe("public, max-age=86400");
    expect((await call(`/api/photo/${id}?s=original`)).headers.get("content-length")).toBe(
      String(jpeg(1000, 800).length),
    );
  });
  it("resizes card thumbnails to the asked width and caches the result", async () => {
    const id = await upload();
    const r = await call(`/api/photo/${id}?s=thumb&w=400`);
    expect(r.headers.get("content-type")).toBe("image/webp");
    expect(await r.text()).toBe("webp-400");
    expect(resizeCalls).toEqual([400]);
    // Second request: from the cache, with no database read and no new resize.
    const before = env.DB.queries.length;
    expect(await (await call(`/api/photo/${id}?s=thumb&w=400`)).text()).toBe("webp-400");
    expect(env.DB.queries).toHaveLength(before);
    expect(resizeCalls).toEqual([400]);
  });
  it("ignores widths it does not offer", async () => {
    const id = await upload();
    const r = await call(`/api/photo/${id}?w=999`);
    expect(r.headers.get("content-type")).toBe("image/jpeg");
    expect(resizeCalls).toEqual([]);
  });
  it("when resizing fails, serves the original rather than the 4K file", async () => {
    const id = await upload();
    await save4k(id, jpeg(3840, 3072).slice().buffer);
    imagesFail = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await call(`/api/photo/${id}?w=800`);
    expect(r.status).toBe(200);
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([...jpeg(1000, 800)]);
  });
  it("retries a database hiccup instead of answering 404", async () => {
    const id = await upload();
    env.DB.failNext = 2;
    expect((await call(`/api/photo/${id}`)).status).toBe(200);
  });
  it("answers 503 (not cached) when the database keeps failing", async () => {
    const id = await upload();
    env.DB.failNext = 3;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await call(`/api/photo/${id}`);
    expect(r.status).toBe(503);
    expect(r.headers.get("cache-control")).toBe("no-store");
  });
  it("redirects to supplier files that were never copied", async () => {
    const { id } = (await addLinked("p1", "image", "https://cdn.example/a.jpg")) as { id: string };
    const r = await call(`/api/photo/${id}`);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe("https://cdn.example/a.jpg");
  });
  it("never serves a video through the photo route", async () => {
    const { id } = (await addLinked("p1", "video", "https://cdn.example/a.mp4")) as { id: string };
    expect((await call(`/api/photo/${id}`)).status).toBe(404);
  });
});
