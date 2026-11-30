import { NextResponse } from "next/server";
import { getCustomer } from "@/lib/auth";
import { clientIp, hit, overLimit } from "@/lib/rate-limit";
import { addReview, MAX_REVIEW_PHOTO_BYTES, MAX_REVIEW_PHOTOS } from "@/lib/reviews";
import { log } from "@/lib/log";

// A signed-in customer submits a review (multipart form: slug, rating, comment, photos). It stays hidden until approved.
export async function POST(req: Request) {
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin")
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const customer = await getCustomer();
  if (!customer)
    return NextResponse.json({ error: "Please log in to write a review." }, { status: 401 });
  const key = "review:ip:" + clientIp(req);
  if (await overLimit(key, 10, 60 * 60 * 1000))
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429 },
    );
  await hit(key);

  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Invalid form" }, { status: 400 });
  const slug = String(form.get("slug") ?? "");
  const rating = Number(form.get("rating"));
  const comment = String(form.get("comment") ?? "").trim();
  const photos = form.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (!/^[a-z0-9-]{1,120}$/.test(slug))
    return NextResponse.json({ error: "Unknown product" }, { status: 400 });
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return NextResponse.json({ error: "Choose a star rating." }, { status: 400 });
  if (comment.length < 3 || comment.length > 2000)
    return NextResponse.json(
      { error: "Write a comment (up to 2000 characters)." },
      { status: 400 },
    );
  if (photos.length > MAX_REVIEW_PHOTOS)
    return NextResponse.json({ error: `Add up to ${MAX_REVIEW_PHOTOS} photos.` }, { status: 400 });
  if (photos.some((p) => p.size > MAX_REVIEW_PHOTO_BYTES))
    return NextResponse.json({ error: "Each photo must be under 10 MB." }, { status: 400 });

  try {
    const res = await addReview(customer, slug, {
      rating,
      comment,
      photos: await Promise.all(photos.map((p) => p.arrayBuffer())),
    });
    if ("error" in res) return NextResponse.json(res, { status: 400 });
    log.info("review.submitted", { slug, rating, photos: photos.length, customerId: customer.id });
    return NextResponse.json({ ok: true });
  } catch (e) {
    log.error("review.save_failed", e, { slug, photos: photos.length });
    return NextResponse.json(
      { error: "Could not save your review. Please try again." },
      { status: 500 },
    );
  }
}
