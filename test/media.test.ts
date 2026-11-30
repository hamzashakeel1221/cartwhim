import { beforeEach, describe, expect, it } from "vitest";
import {
  addImage,
  addLinked,
  addVideo,
  deleteAllMedia,
  deleteMedia,
  findMedia,
  imageSize,
  keepOriginal,
  KEPT_ORIGINAL,
  MAX_PHOTOS,
  pendingUpscale,
  save4k,
  save4kStream,
  serveR2,
  sniffImage,
  sniffVideo,
} from "@/lib/media";
import { resetCloudflare, type FakeR2 } from "./fake-cloudflare";
import { jpeg, png, webpVp8x } from "./helpers";

let r2: FakeR2;
beforeEach(() => void (r2 = resetCloudflare().MEDIA!));

const buf = (u: Uint8Array) => u.slice().buffer;

/** A body that arrives in pieces of `size` bytes, like a real upload, and says whether it was cancelled. */
function pieces(bytes: Uint8Array, size: number) {
  let at = 0;
  let wasCancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    pull(c) {
      if (at >= bytes.length) return c.close();
      c.enqueue(bytes.slice(at, at + size));
      at += size;
    },
    cancel() {
      wasCancelled = true;
    },
  });
  return { stream, cancelled: () => wasCancelled };
}

describe("file type and size from the bytes", () => {
  it("recognises JPEG, PNG and WebP only", () => {
    expect(sniffImage(jpeg(1, 1))).toBe("image/jpeg");
    expect(sniffImage(png(1, 1))).toBe("image/png");
    expect(sniffImage(webpVp8x(1, 1))).toBe("image/webp");
    expect(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(sniffImage(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull(); // GIF
  });
  it("reads the pixel size from the header", () => {
    expect(imageSize(jpeg(1600, 1200))).toEqual({ width: 1600, height: 1200 });
    expect(imageSize(png(3840, 2160))).toEqual({ width: 3840, height: 2160 });
    expect(imageSize(webpVp8x(800, 600))).toEqual({ width: 800, height: 600 });
    expect(imageSize(new Uint8Array([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });
  it("recognises MP4, MOV and WebM videos", () => {
    const ftyp = (brand: string) =>
      new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, ...new TextEncoder().encode(brand)]);
    expect(sniffVideo(ftyp("isom"))).toBe("video/mp4");
    expect(sniffVideo(ftyp("qt  "))).toBe("video/quicktime");
    expect(sniffVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBe("video/webm");
    expect(sniffVideo(jpeg(1, 1))).toBeNull();
  });
});

describe("storing photos", () => {
  it("stores the photo in R2 and serves it", async () => {
    const r = await addImage("p1", buf(jpeg(1200, 900)));
    if ("error" in r) throw new Error(r.error);
    expect(r).toMatchObject({ width: 1200, height: 900 });
    expect([...r2.files.keys()]).toEqual([`products/p1/${r.id}.jpg`]);
    const full = await findMedia(r.id, "full");
    expect(full).toMatchObject({
      kind: "image",
      mime: "image/jpeg",
      key: `products/p1/${r.id}.jpg`,
    });
  });
  it("refuses files that are not photos", async () => {
    expect(await addImage("p1", buf(new TextEncoder().encode("hello")))).toEqual({
      error: "Use a JPG, PNG or WebP photo",
    });
    expect(r2.files.size).toBe(0);
  });
  it(`allows at most ${MAX_PHOTOS} photos per product`, async () => {
    for (let i = 0; i < MAX_PHOTOS; i++)
      expect(await addImage("p1", buf(jpeg(10, 10)))).not.toHaveProperty("error");
    expect(await addImage("p1", buf(jpeg(10, 10)))).toHaveProperty("error");
  });
  it("a missing thumbnail falls back to the original, never the 4K file", async () => {
    const r = (await addImage("p1", buf(jpeg(1000, 1000)))) as { id: string };
    expect(await save4k(r.id, buf(jpeg(3840, 3840)))).toMatchObject({ ok: true });
    expect((await findMedia(r.id, "thumb"))!.key).toBe(`products/p1/${r.id}.jpg`);
    expect((await findMedia(r.id, "full"))!.key).toBe(`products/p1/${r.id}-4k.jpg`);
    expect((await findMedia(r.id, "original"))!.key).toBe(`products/p1/${r.id}.jpg`);
  });
  it("serves a stored small thumbnail from the database", async () => {
    const thumb = jpeg(300, 300);
    const r = (await addImage("p1", buf(jpeg(1000, 1000)), { thumb: buf(thumb) })) as {
      id: string;
    };
    const m = await findMedia(r.id, "thumb");
    expect(new Uint8Array(m!.legacy!)).toEqual(thumb);
  });
  it("links supplier files without copying them", async () => {
    const r = (await addLinked("p1", "image", "https://cdn.example/x.png")) as { id: string };
    expect(await findMedia(r.id, "full")).toMatchObject({
      link: "https://cdn.example/x.png",
      mime: "image/png",
    });
    expect(r2.files.size).toBe(0);
  });
  it("returns null for an unknown id", async () => {
    expect(await findMedia("00000000-0000-0000-0000-000000000000", "full")).toBeNull();
  });
  it("deletes a photo with its 4K file, and all of a product's files", async () => {
    const a = (await addImage("p1", buf(jpeg(1000, 1000)))) as { id: string };
    await save4k(a.id, buf(jpeg(3840, 3840)));
    await addImage("p1", buf(jpeg(10, 10)));
    await addImage("p2", buf(jpeg(10, 10)));
    expect(r2.files.size).toBe(4);
    expect(await deleteMedia(a.id)).toBe(true);
    expect(r2.files.size).toBe(2);
    expect(await deleteMedia(a.id)).toBe(false);
    await deleteAllMedia("p1");
    expect([...r2.files.keys()].every((k) => k.startsWith("products/p2/"))).toBe(true);
  });
  it("stores videos (max 3 per product)", async () => {
    for (let i = 0; i < 3; i++)
      expect(
        await addVideo("p1", new Uint8Array([1, 2, 3]).buffer, "video/mp4", 3),
      ).not.toHaveProperty("error");
    expect(await addVideo("p1", new Uint8Array([1]).buffer, "video/mp4", 1)).toHaveProperty(
      "error",
    );
  });
});

describe("4K upscale queue", () => {
  it("lists photos under 4K, oldest first, page by page", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++)
      ids.push(((await addImage("p1", buf(jpeg(1000, 800)))) as { id: string }).id);
    await addImage("p1", buf(jpeg(4000, 3000))); // already 4K: not queued
    const first = await pendingUpscale(2);
    expect(first.remaining).toBe(3);
    expect(first.jobs).toHaveLength(2);
    expect(first.jobs[0]).toMatchObject({
      slug: "p1",
      width: 1000,
      height: 800,
      original: `/api/photo/${first.jobs[0].id}?s=original`,
    });
    const next = await pendingUpscale(2, first.jobs[1].cursor);
    expect(next.jobs).toHaveLength(1);
    // Every waiting photo comes exactly once across the pages.
    expect([...first.jobs, ...next.jobs].map((j) => j.id).sort()).toEqual([...ids].sort());
  });
  it("rejects a 4K photo that is too small, not a photo, or a different shape", async () => {
    const r = (await addImage("p1", buf(jpeg(1000, 800)))) as { id: string };
    expect(await save4k(r.id, buf(jpeg(2000, 1600)))).toHaveProperty("error");
    expect(await save4k(r.id, buf(new Uint8Array(20)))).toHaveProperty("error");
    expect(await save4k(r.id, buf(jpeg(3840, 3840)))).toEqual({
      error: "The 4K photo has a different shape from the original",
    });
    expect(await save4k("00000000-0000-0000-0000-000000000000", buf(jpeg(3840, 3072)))).toEqual({
      error: "Photo not found",
    });
    expect(await save4k(r.id, buf(jpeg(3840, 3072)))).toEqual({
      ok: true,
      width: 3840,
      height: 3072,
    });
  });
  it("streams a 4K upload into storage byte for byte, in pieces", async () => {
    const r = (await addImage("p1", buf(jpeg(1000, 800)))) as { id: string };
    const file = new Uint8Array(3_000_000);
    file.set(jpeg(3840, 3072));
    for (let i = 24; i < file.length; i++) file[i] = i % 251;
    const { stream, cancelled } = pieces(file, 64 * 1024);
    expect(await save4kStream(r.id, stream, file.length)).toEqual({
      ok: true,
      width: 3840,
      height: 3072,
    });
    expect(cancelled()).toBe(false);
    const saved = r2.files.get(`products/p1/${r.id}-4k.jpg`)!;
    expect(saved.contentType).toBe("image/jpeg");
    expect(Buffer.from(saved.body).equals(Buffer.from(file))).toBe(true);
    expect((await findMedia(r.id, "full"))!.key).toBe(`products/p1/${r.id}-4k.jpg`);
  });
  it("a small streamed upload (read whole in the first piece) is saved too", async () => {
    const r = (await addImage("p1", buf(jpeg(1000, 800)))) as { id: string };
    const file = jpeg(3840, 3072);
    expect(await save4kStream(r.id, pieces(file, 1 << 20).stream, file.length)).toMatchObject({
      ok: true,
    });
    expect(r2.files.get(`products/p1/${r.id}-4k.jpg`)!.body).toEqual(file);
  });
  it("finds the size even when the frame header comes after a large colour profile", async () => {
    const r = (await addImage("p1", buf(jpeg(1000, 800)))) as { id: string };
    // 20 APP2 segments of ~64 KB each push the frame header past the first megabyte.
    const seg = new Uint8Array(65_535 + 2);
    seg.set([0xff, 0xe2, 0xff, 0xff]);
    const tail = jpeg(3840, 3072).slice(2);
    const file = new Uint8Array(2 + 20 * seg.length + tail.length);
    file.set([0xff, 0xd8]);
    for (let i = 0; i < 20; i++) file.set(seg, 2 + i * seg.length);
    file.set(tail, 2 + 20 * seg.length);
    expect(file.length).toBeGreaterThan(1_000_000);
    expect(await save4kStream(r.id, pieces(file, 64 * 1024).stream, file.length)).toEqual({
      ok: true,
      width: 3840,
      height: 3072,
    });
    // Byte compare: toEqual walks a 1.3 MB array element by element and took most of the 5 s test timeout on CI.
    expect(Buffer.from(r2.files.get(`products/p1/${r.id}-4k.jpg`)!.body).equals(file)).toBe(true);
  });
  it("refuses a streamed upload that fails the checks, stores nothing and stops reading", async () => {
    const r = (await addImage("p1", buf(jpeg(1000, 800)))) as { id: string };
    const small = new Uint8Array(2_000_000);
    small.set(jpeg(2000, 1600));
    const s1 = pieces(small, 64 * 1024);
    expect(await save4kStream(r.id, s1.stream, small.length)).toHaveProperty("error");
    expect(s1.cancelled()).toBe(true);
    const wrongShape = jpeg(3840, 3840);
    expect(await save4kStream(r.id, pieces(wrongShape, 8).stream, wrongShape.length)).toEqual({
      error: "The 4K photo has a different shape from the original",
    });
    const notPhoto = new TextEncoder().encode("hello, not a photo");
    expect(await save4kStream(r.id, pieces(notPhoto, 4).stream, notPhoto.length)).toEqual({
      error: "Send a JPG, PNG or WebP photo",
    });
    expect([...r2.files.keys()].some((k) => k.includes("-4k"))).toBe(false);
  });
  it("a photo that failed the quality check leaves the queue but keeps serving the original", async () => {
    const r = (await addImage("p1", buf(jpeg(1000, 800)))) as { id: string };
    expect(await keepOriginal(r.id)).toBe(true);
    expect(await keepOriginal(r.id)).toBe(false);
    expect((await pendingUpscale(10)).jobs).toEqual([]);
    expect((await findMedia(r.id, "full"))!.key).not.toBe(KEPT_ORIGINAL);
    expect((await findMedia(r.id, "full"))!.key).toBe(`products/p1/${r.id}.jpg`);
  });
});

describe("serveR2", () => {
  beforeEach(
    async () =>
      void (await r2.put("v.mp4", new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), {
        httpMetadata: { contentType: "video/mp4" },
      })),
  );
  const get = (range?: string) =>
    serveR2("v.mp4", new Request("https://x/", { headers: range ? { range } : {} }), "video/mp4");
  it("serves the whole file", async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-length")).toBe("10");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
  });
  it("serves byte ranges so videos can seek on phones", async () => {
    const r = await get("bytes=2-4");
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 2-4/10");
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([2, 3, 4]);
    expect((await get("bytes=7-")).headers.get("content-range")).toBe("bytes 7-9/10");
    expect((await get("bytes=-3")).headers.get("content-range")).toBe("bytes 7-9/10");
  });
  it("answers 416 for a range past the end, and 404 for a missing file", async () => {
    expect((await get("bytes=20-30")).status).toBe(416);
    expect((await serveR2("nope", new Request("https://x/"), "image/jpeg")).status).toBe(404);
  });
});
