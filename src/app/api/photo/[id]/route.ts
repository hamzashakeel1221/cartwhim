import { getCloudflareContext } from "@opennextjs/cloudflare";
import { findMedia, serveR2, bucket } from "@/lib/media";
import { log } from "@/lib/log";
import { uuidSchema } from "@/lib/validation";

// Serves product photos. ?s=thumb → small card image, ?s=original → the untouched source file,
// default → the 4K version (or the original until the 4K version exists).
// ?w=400|600|800|1200|1600 → a resized WebP copy of that, so phones never download a 4K file. Resized copies are
// kept in Cloudflare's cache. The default size switches to 4K once the upscale step has run, so it is cached for a day.
const WIDTHS = new Set([200, 400, 600, 800, 1200, 1600]);

type Size = "thumb" | "original" | "full";
type Media = NonNullable<Awaited<ReturnType<typeof findMedia>>>;

const busy = () =>
  new Response("Busy, try again", {
    status: 503,
    headers: { "Retry-After": "1", "Cache-Control": "no-store" },
  });

// A busy database used to turn into "Not found", so photos went missing at random on pages with many photos.
// Retry briefly, and if it still fails answer 503 (not cached) so the next page view loads the photo.
async function lookup(id: string, size: Size): Promise<Media | null | "busy"> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await findMedia(id, size);
    } catch (e) {
      if (attempt >= 2) {
        log.warn("photo.lookup_failed", { id, error: e });
        return "busy";
      }
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
}

/** A resized WebP copy from Cloudflare Images, saved in the cache. Null when resizing isn't possible. */
async function resizedCopy(id: string, key: string, w: number, cacheUrl: string, cache: Cache) {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const obj = await (await bucket()).get(key);
    if (!obj || !env.IMAGES) return null;
    const out = await env.IMAGES.input(obj.body)
      .transform({ width: w, fit: "scale-down" })
      .output({ format: "image/webp", quality: 88 });
    const body = await out.response().arrayBuffer();
    const res = new Response(body, {
      headers: {
        "Content-Type": "image/webp",
        "Cache-Control": "public, max-age=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
    await cache.put(cacheUrl, res.clone()).catch(() => {});
    return res;
  } catch (e) {
    log.warn("photo.resize_failed", { id, error: e });
    return null;
  }
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const s = url.searchParams.get("s");
  const size: Size = s === "thumb" || s === "original" ? s : "full";
  const w = Number(url.searchParams.get("w"));
  const resized = WIDTHS.has(w) && size !== "original";
  const cache = (caches as unknown as { default: Cache }).default;
  // A resized copy already in Cloudflare's cache needs no database read at all.
  if (resized) {
    const hit = await cache.match(req.url).catch(() => undefined);
    if (hit) return hit;
  }

  const media = await lookup(id, size);
  if (media === "busy") return busy();
  if (media?.kind !== "image") return new Response("Not found", { status: 404 });
  if (media.link) return Response.redirect(media.link, 302);
  if (media.legacy) {
    return new Response(media.legacy, {
      headers: {
        "Content-Type": media.mime,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (resized) {
    const copy = await resizedCopy(id, media.key!, w, req.url, cache);
    if (copy) return copy;
    // Resizing failed (for example the free plan's monthly Images limit is used up): serve the original upload,
    // which is far smaller than the 4K version, so pages still show their photos.
    if (size === "full") {
      const original = await findMedia(id, "original").catch(() => null);
      if (original?.key) return serveR2(original.key, req, original.mime);
    }
  }

  const res = await serveR2(media.key!, req, media.mime);
  if (size === "full" && res.ok) res.headers.set("Cache-Control", "public, max-age=86400");
  return res;
}
