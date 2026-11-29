import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { products as builtIn } from "@/lib/catalog";
import { addImage, MAX_PHOTO_BYTES } from "@/lib/media";
import { getAdminProduct, invalidateCatalog, sniffImage } from "@/lib/product-store";

// Photos are saved byte for byte as uploaded (full resolution, no re-compression) in R2.
// The browser also sends a small thumbnail for product cards.
export async function POST(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const slug = new URL(req.url).searchParams.get("slug") ?? "";
  const known = builtIn.some((p) => p.slug === slug) || (await getAdminProduct(slug).catch(() => null));
  if (!known) return NextResponse.json({ error: "Product not found" }, { status: 404 });
  const form = await req.formData().catch(() => null);
  const photo = form?.get("photo");
  const thumb = form?.get("thumb");
  if (!(photo instanceof File)) return NextResponse.json({ error: "No photo" }, { status: 400 });
  if (photo.size > MAX_PHOTO_BYTES) return NextResponse.json({ error: "Photo is larger than 40 MB" }, { status: 413 });
  const data = await photo.arrayBuffer();
  let thumbData: ArrayBuffer | null = null;
  if (thumb instanceof File && thumb.size <= 400_000) {
    const t = await thumb.arrayBuffer();
    if (sniffImage(new Uint8Array(t))) thumbData = t;
  }
  const res = await addImage(slug, data, { thumb: thumbData }).catch((e) => {
    console.error(e);
    return { error: "Could not save. Has the database been updated and the MEDIA bucket connected?" };
  });
  invalidateCatalog();
  return "error" in res ? NextResponse.json(res, { status: 400 }) : NextResponse.json(res);
}
