import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { slugSchema } from "@/lib/validation";
import { products as builtIn } from "@/lib/catalog";
import { addVideo, hasBucket, MAX_VIDEO_BYTES, sniffVideo } from "@/lib/media";
import { getAdminProduct, invalidateCatalog } from "@/lib/product-store";
import { log } from "@/lib/log";

/**
 * Upload one video as the raw request body (POST /admin/api/videos?slug=...). It is streamed straight into R2
 * and kept exactly as it is: no re-encoding, no size change.
 */
export async function POST(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const parsedSlug = slugSchema.safeParse(new URL(req.url).searchParams.get("slug"));
  if (!parsedSlug.success)
    return NextResponse.json({ error: "Product not found" }, { status: 404 });
  const slug = parsedSlug.data;
  const known =
    builtIn.some((p) => p.slug === slug) || (await getAdminProduct(slug).catch(() => null));
  if (!known) return NextResponse.json({ error: "Product not found" }, { status: 404 });
  if (!(await hasBucket()))
    return NextResponse.json(
      { error: "Video uploads need R2 storage turned on (see README)." },
      { status: 503 },
    );
  const length = Number(req.headers.get("content-length"));
  if (!req.body || !Number.isFinite(length) || length <= 0)
    return NextResponse.json({ error: "No video" }, { status: 400 });
  if (length > MAX_VIDEO_BYTES)
    return NextResponse.json({ error: "Video is larger than 95 MB" }, { status: 413 });

  // Look at the first bytes to make sure it really is a video, then stream the rest through unchanged.
  const reader = req.body.getReader();
  let head = new Uint8Array(0);
  const chunks: Uint8Array[] = [];
  while (head.length < 16) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    const merged = new Uint8Array(head.length + value.length);
    merged.set(head);
    merged.set(value, head.length);
    head = merged;
  }
  const mime = sniffVideo(head);
  if (!mime) {
    await reader.cancel();
    return NextResponse.json({ error: "Use an MP4, MOV or WebM video" }, { status: 415 });
  }
  const { readable, writable } = new FixedLengthStream(length);
  void (async () => {
    const w = writable.getWriter();
    try {
      for (const c of chunks) await w.write(c);
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        await w.write(value);
      }
      await w.close();
    } catch (e) {
      await w.abort(e);
    }
  })();
  const res = await addVideo(slug, readable, mime, length).catch((e) => {
    log.error("admin.video_save_failed", e, { slug });
    return {
      error:
        "Could not save the video. Has the database been updated and the MEDIA bucket connected?",
    };
  });
  invalidateCatalog();
  return "error" in res ? NextResponse.json(res, { status: 400 }) : NextResponse.json(res);
}
