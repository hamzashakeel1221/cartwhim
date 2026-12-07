import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { db } from "./db";

// Full-quality product media in Cloudflare R2 (wrangler.jsonc → r2_buckets → MEDIA).
// Photos are stored byte for byte as uploaded or as the supplier sent them, never re-compressed. The 4K version
// made by the upscale step is stored next to the original and shown instead of it. Videos are kept as they are.

export const MAX_PHOTOS = 8;
export const MAX_VIDEOS = 3;
export const MAX_PHOTO_BYTES = 40_000_000; // a 4K+ JPEG/PNG straight from a camera fits easily
export const MAX_VIDEO_BYTES = 95_000_000; // Cloudflare accepts request bodies up to 100 MB
export const TARGET_4K = 3840; // long edge of a 4K (UHD) photo

export type PhotoMime = "image/jpeg" | "image/png" | "image/webp";

/** Identify an image by its first bytes, so only real JPEG / PNG / WebP files are ever stored or served. */
export function sniffImage(bytes: Uint8Array): PhotoMime | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return "image/png";
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return "image/webp";
  return null;
}

export type VideoMime = "video/mp4" | "video/webm" | "video/quicktime";

/** True once the R2 bucket is connected (wrangler.jsonc → r2_buckets). Without it, imports link to HHC's files. */
export async function hasBucket(): Promise<boolean> {
  const { env } = await getCloudflareContext({ async: true });
  return Boolean(env.MEDIA);
}

/** The type of a linked file, from its kind and the extension in its address. */
function linkedMime(kind: "image" | "video", url: string) {
  if (kind === "video") return "video/mp4";
  if (/\.png(\?|$)/i.test(url)) return "image/png";
  return /\.webp(\?|$)/i.test(url) ? "image/webp" : "image/jpeg";
}

/** Record a photo or video that stays on the supplier's server (no copy). Used until R2 storage is turned on. */
export async function addLinked(
  slug: string,
  kind: "image" | "video",
  url: string,
): Promise<{ id: string } | { error: string }> {
  const c = await counts(slug);
  if (kind === "image" && (c.images ?? 0) >= MAX_PHOTOS)
    return { error: `A product can have up to ${MAX_PHOTOS} photos.` };
  if (kind === "video" && (c.videos ?? 0) >= MAX_VIDEOS)
    return { error: `A product can have up to ${MAX_VIDEOS} videos.` };
  const id = crypto.randomUUID();
  const mime = linkedMime(kind, url);
  const d = await db();
  await d
    .prepare(
      `INSERT INTO product_photos (id, product_slug, position, mime, data, thumb, created_at, kind, source_url) VALUES (?, ?, ?, ?, x'', NULL, ?, ?, ?)`,
    )
    .bind(id, slug, c.last + 1, mime, new Date().toISOString(), kind, url)
    .run();
  return { id };
}

export async function bucket(): Promise<R2Bucket> {
  const { env } = await getCloudflareContext({ async: true });
  if (!env.MEDIA)
    throw new Error("The MEDIA R2 bucket is not connected (wrangler.jsonc → r2_buckets).");
  return env.MEDIA;
}

/** Identify a video by its first bytes (MP4/MOV "ftyp" box, WebM EBML header). */
export function sniffVideo(b: Uint8Array): VideoMime | null {
  if (b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70) {
    const brand = String.fromCodePoint(b[8], b[9], b[10], b[11]);
    return brand === "qt  " ? "video/quicktime" : "video/mp4";
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "video/webm";
  return null;
}

type Size = { width: number; height: number };

const u16 = (b: Uint8Array, i: number) => (b[i] << 8) | b[i + 1];
const u32 = (b: Uint8Array, i: number) =>
  ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);
const le24 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

// Markers with no length after them: SOI, TEM and the restart markers RST0..RST7.
const standalone = (marker: number) =>
  marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7);
// SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size
const frameStart = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;

function jpegSize(b: Uint8Array): Size | null {
  let i = 2;
  while (i + 9 < b.length) {
    const marker = b[i + 1];
    if (b[i] !== 0xff) i++;
    else if (standalone(marker)) i += 2;
    else if (frameStart(marker)) return { height: u16(b, i + 5), width: u16(b, i + 7) };
    else i += 2 + u16(b, i + 2);
  }
  return null;
}

function webpSize(b: Uint8Array): Size | null {
  const chunk = String.fromCodePoint(b[12], b[13], b[14], b[15]);
  if (chunk === "VP8X") return { width: le24(b, 24) + 1, height: le24(b, 27) + 1 };
  if (chunk === "VP8 ") return { width: le16(b, 26) & 0x3fff, height: le16(b, 28) & 0x3fff };
  if (chunk !== "VP8L") return null;
  const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
  return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
}

/** Pixel size of a JPEG, PNG or WebP, read from its header (no decoding). */
export function imageSize(b: Uint8Array): Size | null {
  const mime = sniffImage(b);
  if (mime === "image/png") return { width: u32(b, 16), height: u32(b, 20) };
  if (mime === "image/jpeg") return jpegSize(b);
  if (mime === "image/webp") return webpSize(b);
  return null;
}

const ext: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};

async function counts(slug: string) {
  const d = await db();
  return (await d
    .prepare(
      `SELECT SUM(kind = 'image') AS images, SUM(kind = 'video') AS videos, COALESCE(MAX(position), -1) AS last FROM product_photos WHERE product_slug = ?`,
    )
    .bind(slug)
    .first<{ images: number | null; videos: number | null; last: number }>())!;
}

/** Store a photo at full quality in R2. `thumb` (small card image) is optional and stays in D1. */
export async function addImage(
  slug: string,
  data: ArrayBuffer,
  opts: { thumb?: ArrayBuffer | null; sourceUrl?: string } = {},
): Promise<{ id: string; width: number; height: number } | { error: string }> {
  const bytes = new Uint8Array(data);
  const mime = sniffImage(bytes);
  if (!mime) return { error: "Use a JPG, PNG or WebP photo" };
  const size = imageSize(bytes);
  if (!size) return { error: "Could not read the photo's size" };
  const c = await counts(slug);
  if ((c.images ?? 0) >= MAX_PHOTOS)
    return { error: `A product can have up to ${MAX_PHOTOS} photos.` };
  const id = crypto.randomUUID();
  const key = `products/${slug}/${id}.${ext[mime]}`;
  await (
    await bucket()
  ).put(key, data, {
    httpMetadata: { contentType: mime, cacheControl: "public, max-age=31536000, immutable" },
  });
  const d = await db();
  await d
    .prepare(
      `INSERT INTO product_photos (id, product_slug, position, mime, data, thumb, created_at, kind, r2_key, width, height, bytes, source_url)
       VALUES (?, ?, ?, ?, x'', ?, ?, 'image', ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      slug,
      c.last + 1,
      mime,
      opts.thumb ?? null,
      new Date().toISOString(),
      key,
      size.width,
      size.height,
      data.byteLength,
      opts.sourceUrl ?? null,
    )
    .run();
  return { id, ...size };
}

/** Store a video exactly as it is. `body` can be a stream so large files are never held in memory. */
export async function addVideo(
  slug: string,
  body: ReadableStream | ArrayBuffer,
  mime: VideoMime,
  length: number,
  opts: { sourceUrl?: string } = {},
): Promise<{ id: string } | { error: string }> {
  const c = await counts(slug);
  if ((c.videos ?? 0) >= MAX_VIDEOS)
    return { error: `A product can have up to ${MAX_VIDEOS} videos.` };
  const id = crypto.randomUUID();
  const key = `products/${slug}/${id}.${ext[mime]}`;
  await (
    await bucket()
  ).put(key, body, {
    httpMetadata: { contentType: mime, cacheControl: "public, max-age=31536000, immutable" },
  });
  const d = await db();
  await d
    .prepare(
      `INSERT INTO product_photos (id, product_slug, position, mime, data, thumb, created_at, kind, r2_key, bytes, source_url)
       VALUES (?, ?, ?, ?, x'', NULL, ?, 'video', ?, ?, ?)`,
    )
    .bind(id, slug, c.last + 1, mime, new Date().toISOString(), key, length, opts.sourceUrl ?? null)
    .run();
  return { id };
}

/** Delete one photo or video, including its files in R2. */
export async function deleteMedia(id: string): Promise<boolean> {
  const d = await db();
  const row = await d
    .prepare(`SELECT r2_key, r2_key_4k FROM product_photos WHERE id = ?`)
    .bind(id)
    .first<{ r2_key: string | null; r2_key_4k: string | null }>();
  if (!row) return false;
  const keys = [row.r2_key, row.r2_key_4k].filter(
    (k): k is string => Boolean(k) && k !== KEPT_ORIGINAL,
  );
  if (keys.length) await (await bucket()).delete(keys);
  await d.prepare(`DELETE FROM product_photos WHERE id = ?`).bind(id).run();
  return true;
}

/** Delete every file of a product (used when the product itself is deleted). */
export async function deleteAllMedia(slug: string) {
  const d = await db();
  const { results } = await d
    .prepare(`SELECT r2_key, r2_key_4k FROM product_photos WHERE product_slug = ?`)
    .bind(slug)
    .all<{ r2_key: string | null; r2_key_4k: string | null }>();
  const keys = results
    .flatMap((r) => [r.r2_key, r.r2_key_4k])
    .filter((k): k is string => Boolean(k) && k !== KEPT_ORIGINAL);
  if (!keys.length) return;
  const b = await bucket();
  const batches: string[][] = [];
  for (let i = 0; i < keys.length; i += 1000) batches.push(keys.slice(i, i + 1000));
  await Promise.all(batches.map((batch) => b.delete(batch)));
}

export type MediaFile = {
  id: string;
  kind: "image" | "video";
  mime: string;
  key: string | null;
  legacy?: ArrayBuffer;
  link?: string;
};

/**
 * What to serve for a media id. size: "thumb" (cards), "full" (the 4K version, or the original until it exists),
 * "original" (the untouched source file).
 */
export async function findMedia(
  id: string,
  size: "thumb" | "full" | "original",
): Promise<MediaFile | null> {
  const d = await db();
  const row = await d
    .prepare(
      `SELECT id, kind, mime, r2_key, r2_key_4k, source_url, CASE
        WHEN r2_key IS NULL AND ? = 'thumb' THEN COALESCE(thumb, data)
        WHEN r2_key IS NULL THEN data
        WHEN ? = 'thumb' THEN thumb
      END AS blob FROM product_photos WHERE id = ?`,
    )
    .bind(size, size, id)
    .first<{
      id: string;
      kind: "image" | "video";
      mime: string;
      r2_key: string | null;
      r2_key_4k: string | null;
      source_url: string | null;
      blob: ArrayBuffer | number[] | null;
    }>();
  if (!row) return null;
  // Linked to the supplier's file (no copy stored).
  if (!row.r2_key && row.source_url) {
    return { id: row.id, kind: row.kind, mime: row.mime, key: null, link: row.source_url };
  }
  const toBuf = (raw: ArrayBuffer | number[]) =>
    raw instanceof ArrayBuffer ? raw : new Uint8Array(raw).buffer;
  if (row.blob && (row.r2_key === null || size === "thumb")) {
    const legacy = toBuf(row.blob);
    return {
      id: row.id,
      kind: row.kind,
      mime: sniffImage(new Uint8Array(legacy)) ?? row.mime,
      key: null,
      legacy,
    };
  }
  if (!row.r2_key) return null;
  // A missing thumbnail falls back to the original (never the much larger 4K file).
  const key =
    size === "full" && row.r2_key_4k && row.r2_key_4k !== KEPT_ORIGINAL
      ? row.r2_key_4k
      : row.r2_key;
  return { id: row.id, kind: row.kind, mime: key === row.r2_key ? row.mime : "image/jpeg", key };
}

/** Serve an R2 file, with Range support so videos stream and seek on iPhone and Android. */
/** The first and last byte of a "bytes=from-to" range ("bytes=-n" is the last n bytes). */
function byteRange(from: string, to: string, size: number) {
  if (!from) return { start: Math.max(0, size - Number(to)), end: size - 1 };
  const last = to ? Math.min(Number(to), size - 1) : size - 1;
  return { start: Number(from), end: last };
}

export async function serveR2(key: string, req: Request, mime: string): Promise<Response> {
  const b = await bucket();
  const range = req.headers.get("range");
  const headers = new Headers({
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  });
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null;
  if (m && (m[1] || m[2])) {
    const head = await b.head(key);
    if (!head) return new Response("Not found", { status: 404 });
    const size = head.size;
    const { start, end } = byteRange(m[1], m[2], size);
    if (start >= size || start > end)
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const obj = await b.get(key, { range: { offset: start, length: end - start + 1 } });
    if (!obj) return new Response("Not found", { status: 404 });
    headers.set("Content-Type", head.httpMetadata?.contentType ?? mime);
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(obj.body, { status: 206, headers });
  }
  const obj = await b.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  headers.set("Content-Type", obj.httpMetadata?.contentType ?? mime);
  headers.set("Content-Length", String(obj.size));
  headers.set("ETag", obj.httpEtag);
  return new Response(obj.body, { headers });
}

// ───────────── 4K upscale step ─────────────

export type UpscaleJob = {
  id: string;
  slug: string;
  width: number;
  height: number;
  original: string;
  cursor: string;
};

/**
 * Photos smaller than 4K that have no 4K version yet, oldest first. The bulk import adds the best-scoring products
 * first, so they also get their 4K photos first. `after` is the `cursor` of the last job already seen.
 */
// Counting what is left reads every waiting photo, so the 4K script's progress number is refreshed at most every 10 minutes.
let remainingMemo: { at: number; n: number } | null = null;
const REMAINING_MS = 10 * 60_000;

export async function pendingUpscale(
  limit: number,
  after = "",
): Promise<{ jobs: UpscaleJob[]; remaining: number }> {
  const d = await db();
  // Matches the partial index idx_photos_upscale_queue (migration 0009), so each page reads about `limit` rows
  // instead of every photo in the store.
  const queue = `kind = 'image' AND r2_key IS NOT NULL AND r2_key_4k IS NULL`;
  const small = `MAX(COALESCE(width, 0), COALESCE(height, 0)) < ${TARGET_4K}`;
  const [at, id] = after.includes("|") ? after.split("|") : ["", ""];
  const list = await d
    .prepare(
      `SELECT id, product_slug, width, height, created_at FROM product_photos INDEXED BY idx_photos_upscale_queue
      WHERE ${queue} AND ${small} AND (created_at, id) > (?, ?) ORDER BY created_at, id LIMIT ?`,
    )
    .bind(at, id, limit)
    .all<{ id: string; product_slug: string; width: number; height: number; created_at: string }>()
    .catch(() =>
      // Before migration 0009 the index does not exist yet.
      d
        .prepare(
          `SELECT id, product_slug, width, height, created_at FROM product_photos WHERE ${queue} AND ${small} AND (created_at, id) > (?, ?) ORDER BY created_at, id LIMIT ?`,
        )
        .bind(at, id, limit)
        .all<{
          id: string;
          product_slug: string;
          width: number;
          height: number;
          created_at: string;
        }>(),
    );
  if (!remainingMemo || Date.now() - remainingMemo.at > REMAINING_MS) {
    const c = await d
      .prepare(`SELECT COUNT(*) AS n FROM product_photos WHERE ${queue} AND ${small}`)
      .first<{ n: number }>();
    remainingMemo = { at: Date.now(), n: c?.n ?? 0 };
  }
  return {
    jobs: list.results.map((r) => ({
      id: r.id,
      slug: r.product_slug,
      width: r.width,
      height: r.height,
      original: `/api/photo/${r.id}?s=original`,
      cursor: `${r.created_at}|${r.id}`,
    })),
    remaining: remainingMemo.n,
  };
}

type Saved4k = { ok: true; width: number; height: number } | { error: string };
type R2Put = (key: string, options: R2PutOptions) => Promise<unknown>;

/** Save the 4K version of a photo. It must be at least 4K on its long edge and keep the original's shape. */
export async function save4k(id: string, data: ArrayBuffer): Promise<Saved4k> {
  return store4k(id, new Uint8Array(data), async (key, options) =>
    (await bucket()).put(key, data, options),
  );
}

// The photo's type and pixel size sit in its first bytes (a JPEG's frame header comes after its EXIF and colour profile).
const HEAD_BYTES = 1_000_000;

/**
 * Same as save4k, but streams the upload straight into R2 instead of holding the whole 4K file (often 10-30 MB) in memory.
 * Copying that much into one buffer is what pushed some uploads over the free plan's CPU limit (error 1102).
 * `length` must be the exact byte count (the request's Content-Length): R2 needs it up front for a stream.
 */
export async function save4kStream(
  id: string,
  body: ReadableStream<Uint8Array>,
  length: number,
): Promise<Saved4k> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  let done = false;
  while (got < HEAD_BYTES) {
    const r = await reader.read();
    if (r.done) {
      done = true;
      break;
    }
    chunks.push(r.value);
    got += r.value.length;
  }
  const head = concatBytes(chunks, got);
  // Frame size not in the first megabyte (very rare): read the rest and check the whole file.
  if (!done && sniffImage(head) && !imageSize(head)) {
    for (let r = await reader.read(); !r.done; r = await reader.read()) chunks.push(r.value);
    const all = concatBytes(
      chunks,
      chunks.reduce((n, c) => n + c.length, 0),
    );
    return save4k(id, all.buffer as ArrayBuffer);
  }
  let used = false;
  const res = await store4k(id, head, async (key, options) => {
    used = true;
    const rest = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(head);
        if (done) c.close();
      },
      async pull(c) {
        const r = await reader.read();
        if (r.done) c.close();
        else c.enqueue(r.value);
      },
      cancel(reason) {
        return reader.cancel(reason);
      },
    });
    // On Cloudflare, FixedLengthStream gives R2 the length it needs for a streamed upload.
    const Fixed = (
      globalThis as {
        FixedLengthStream?: new (n: number) => TransformStream<Uint8Array, Uint8Array>;
      }
    ).FixedLengthStream;
    let stream: ReadableStream<Uint8Array> = rest;
    if (Fixed) {
      const f = new Fixed(length);
      void rest.pipeTo(f.writable).catch(() => {});
      stream = f.readable;
    }
    return (await bucket()).put(key, stream, options);
  });
  if (!used) await reader.cancel().catch(() => {});
  return res;
}

function concatBytes(chunks: Uint8Array[], total: number) {
  if (chunks.length === 1) return chunks[0];
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Checks a 4K photo (from its first bytes), saves it with `put` and points the photo at it. */
async function store4k(id: string, head: Uint8Array, put: R2Put): Promise<Saved4k> {
  const mime = sniffImage(head) as PhotoMime | null;
  const size = mime ? imageSize(head) : null;
  if (!mime || !size) return { error: "Send a JPG, PNG or WebP photo" };
  if (Math.max(size.width, size.height) < TARGET_4K)
    return {
      error: `The 4K photo must be at least ${TARGET_4K}px on its long edge (got ${size.width}×${size.height})`,
    };
  const d = await db();
  const row = await d
    .prepare(
      `SELECT product_slug, width, height, r2_key_4k FROM product_photos WHERE id = ? AND kind = 'image' AND r2_key IS NOT NULL`,
    )
    .bind(id)
    .first<{ product_slug: string; width: number; height: number; r2_key_4k: string | null }>();
  if (!row) return { error: "Photo not found" };
  // Same shape: the aspect ratio may differ by at most 1% (rounding), so nothing was stretched or cropped.
  if (
    row.width &&
    row.height &&
    Math.abs(size.width / size.height - row.width / row.height) > 0.01 * (row.width / row.height)
  ) {
    return { error: "The 4K photo has a different shape from the original" };
  }
  const key = `products/${row.product_slug}/${id}-4k.${ext[mime]}`;
  await put(key, {
    httpMetadata: { contentType: mime, cacheControl: "public, max-age=31536000, immutable" },
  });
  await d.prepare(`UPDATE product_photos SET r2_key_4k = ? WHERE id = ?`).bind(key, id).run();
  if (row.r2_key_4k && row.r2_key_4k !== key && row.r2_key_4k !== KEPT_ORIGINAL)
    await (await bucket()).delete(row.r2_key_4k);
  return { ok: true, ...size };
}

/**
 * Marks a photo whose 4K version failed the quality check, so the upscaler does not try it again on every run.
 * Stored in r2_key_4k (it then leaves the upscale queue); the original keeps being served. Uploading a 4K later still works.
 */
export const KEPT_ORIGINAL = "kept-original";
export async function keepOriginal(id: string): Promise<boolean> {
  const d = await db();
  const r = await d
    .prepare(
      `UPDATE product_photos SET r2_key_4k = ? WHERE id = ? AND kind = 'image' AND r2_key IS NOT NULL AND r2_key_4k IS NULL`,
    )
    .bind(KEPT_ORIGINAL, id)
    .run();
  remainingMemo = null;
  return (r.meta?.changes ?? 0) > 0;
}
