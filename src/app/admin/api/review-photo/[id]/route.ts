import { serveR2 } from "@/lib/media";
import { findReviewPhoto } from "@/lib/reviews";

// Review photos for the admin (behind Basic Auth), including reviews still waiting for approval.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const photo = await findReviewPhoto(id, false).catch(() => null);
  if (!photo) return new Response("Not found", { status: 404 });
  const res = await serveR2(photo.key, req, photo.mime);
  res.headers.set("Cache-Control", "private, no-store");
  return res;
}
