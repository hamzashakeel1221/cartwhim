import { findMedia, serveR2 } from "@/lib/media";

// Serves product photos. ?s=thumb → small card image, ?s=original → the untouched source file,
// default → the 4K version (or the original until the 4K version exists).
// Photo ids are random and a given URL never changes content... except the default size, which switches to 4K once
// the upscale step has run, so it is cached for a day rather than forever.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const s = new URL(req.url).searchParams.get("s");
  const size = s === "thumb" ? "thumb" : s === "original" ? "original" : "full";
  const media = await findMedia(id, size).catch(() => null);
  if (!media || media.kind !== "image") return new Response("Not found", { status: 404 });
  if (media.link) return Response.redirect(media.link, 302);
  if (media.legacy) {
    return new Response(media.legacy, {
      headers: { "Content-Type": media.mime, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
    });
  }
  const res = await serveR2(media.key!, req, media.mime);
  if (size === "full" && res.ok) res.headers.set("Cache-Control", "public, max-age=86400");
  return res;
}
