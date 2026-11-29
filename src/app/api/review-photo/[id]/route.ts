import { serveR2 } from "@/lib/media";
import { findReviewPhoto } from "@/lib/reviews";

// Public review photos. Only photos of approved reviews are served.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const photo = await findReviewPhoto(id, true).catch(() => null);
  if (!photo) return new Response("Not found", { status: 404 });
  const res = await serveR2(photo.key, req, photo.mime);
  res.headers.set("Cache-Control", "public, max-age=3600"); // short, so a review the owner hides stops showing
  return res;
}
