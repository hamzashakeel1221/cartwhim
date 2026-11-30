import { findMedia, serveR2 } from "@/lib/media";

// Serves product videos exactly as uploaded, with Range support so they stream and seek on phones.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const media = await findMedia(id, "original").catch(() => null);
  if (media?.kind === "video" && media.link) return Response.redirect(media.link, 302);
  if (!media || media.kind !== "video" || !media.key)
    return new Response("Not found", { status: 404 });
  return serveR2(media.key, req, media.mime);
}
