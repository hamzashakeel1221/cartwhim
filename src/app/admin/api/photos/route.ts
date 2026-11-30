import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { slugSchema } from "@/lib/validation";
import { products as builtIn } from "@/lib/catalog";
import { addImage, hasBucket, MAX_PHOTO_BYTES } from "@/lib/media";
import { addPhoto, getAdminProduct, invalidateCatalog, sniffImage } from "@/lib/product-store";
import { log } from "@/lib/log";

// Photos are saved byte for byte as uploaded (full resolution, no re-compression) in R2.
// The browser also sends a small thumbnail for product cards.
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
  const form = await req.formData().catch(() => null);
  const photo = form?.get("photo");
  const thumb = form?.get("thumb");
  if (!(photo instanceof File)) return NextResponse.json({ error: "No photo" }, { status: 400 });
  if (photo.size > MAX_PHOTO_BYTES)
    return NextResponse.json({ error: "Photo is larger than 40 MB" }, { status: 413 });
  const data = await photo.arrayBuffer();
  let thumbData: ArrayBuffer | null = null;
  if (thumb instanceof File && thumb.size <= 400_000) {
    const t = await thumb.arrayBuffer();
    if (sniffImage(new Uint8Array(t))) thumbData = t;
  }
  let save: () => Promise<{ id: string } | { error: string }> = () =>
    addImage(slug, data, { thumb: thumbData });
  if (!(await hasBucket())) {
    // Until R2 storage is turned on, photos go in the database, which takes files up to about 1.8 MB.
    const mime = sniffImage(new Uint8Array(data));
    if (!mime) return NextResponse.json({ error: "Use a JPG, PNG or WebP photo" }, { status: 415 });
    if (data.byteLength > 1_800_000)
      return NextResponse.json(
        { error: "Photos over 1.8 MB need R2 storage turned on (see README)." },
        { status: 413 },
      );
    save = () => addPhoto(slug, mime, data, thumbData);
  }
  const res = await save().catch((e) => {
    log.error("admin.photo_save_failed", e, { slug });
    return {
      error: "Could not save. Has the database been updated and the MEDIA bucket connected?",
    };
  });
  invalidateCatalog();
  return "error" in res ? NextResponse.json(res, { status: 400 }) : NextResponse.json(res);
}
