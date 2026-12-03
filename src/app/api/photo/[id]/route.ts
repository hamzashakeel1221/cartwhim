import { getCloudflareContext } from "@opennextjs/cloudflare";
import { findMedia, serveR2, bucket } from "@/lib/media";
import { log } from "@/lib/log";
import { uuidSchema } from "@/lib/validation";

// Serves product photos. ?s=thumb → small card image, ?s=original → the untouched source file,
// default → the 4K version (or the original until the 4K version exists).
// ?w=400|600|800|1200|1600 → a resized WebP copy of that, so phones never download a 4K file. Resized copies are
// kept in Cloudflare's cache. The default size switches to 4K once the upscale step has run, so it is cached for a day.
const WIDTHS = [200, 400, 600, 800, 1200, 1600];

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const s = url.searchParams.get("s");
  const size = s === "thumb" ? "thumb" : s === "original" ? "original" : "full";
  const w = Number(url.searchParams.get("w"));
  const resized = WIDTHS.includes(w) && size !== "original";
  const cache = (caches as unknown as { default: Cache }).default;
  // A resized copy already in Cloudflare's cache needs no database read at all.
  if (resized) {
    const hit = await cache.match(req.url).catch(() => undefined);
    if (hit) return hit;
  }

  // A busy database used to turn into "Not found", so photos went missing at random on pages with many photos.
  // Retry briefly, and if it still fails answer 503 (not cached) so the next page view loads the photo.
  let media: Awaited<ReturnType<typeof findMedia>> = null;
  for (let attempt = 0; ; attempt++) {
    try {
      media = await findMedia(id, size);
      break;
    } catch (e) {
      if (attempt >= 2) {
        log.warn("photo.lookup_failed", { id, error: e });
        return new Response("Busy, try again", {
          status: 503,
          headers: { "Retry-After": "1", "Cache-Control": "no-store" },
        });
      }
      await new Promise((r) => setTimeout(r, 150 * (attempt + 1)));
    }
  }
  if (!media || media.kind !== "image") return new Response("Not found", { status: 404 });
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
    try {
      const { env } = await getCloudflareContext({ async: true });
      const obj = await (await bucket()).get(media.key!);
      if (obj && env.IMAGES) {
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
        await cache.put(req.url, res.clone()).catch(() => {});
        return res;
      }
    } catch (e) {
      log.warn("photo.resize_failed", { id, error: e });
    }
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
