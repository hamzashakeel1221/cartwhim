import "server-only";
import { db, last10 } from "./db";
import { bucket, sniffImage } from "./media";
import type { Customer } from "./auth";

const EXT: Record<string, string> = { "image/png": "png", "image/webp": "webp" };

// Customer reviews (migrations/0007_reviews.sql). Only buyers with a delivered order can review, and nothing is
// shown on the storefront until the owner approves it in /admin/reviews.

export const MAX_REVIEW_PHOTOS = 4;
export const MAX_REVIEW_PHOTO_BYTES = 10_000_000;

export type ReviewStatus = "pending" | "approved" | "rejected";
export type Review = {
  id: string;
  productSlug: string;
  name: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  createdAt: string;
  photos: string[];
};

type Row = {
  id: string;
  product_slug: string;
  name: string;
  rating: number;
  comment: string;
  status: ReviewStatus;
  created_at: string;
  photos: string | null;
};

const select = `SELECT r.id, r.product_slug, r.name, r.rating, r.comment, r.status, r.created_at,
  (SELECT GROUP_CONCAT(p.id) FROM (SELECT id FROM review_photos WHERE review_id = r.id ORDER BY position) p) AS photos
  FROM reviews r`;

const toReview = (r: Row): Review => ({
  id: r.id,
  productSlug: r.product_slug,
  name: r.name,
  rating: r.rating,
  comment: r.comment,
  status: r.status,
  createdAt: r.created_at,
  photos: r.photos ? r.photos.split(",") : [],
});

/** "Ali Khan" → "Ali K." so a customer's full name is never published. */
export const publicName = (full: string) => {
  const [first, ...rest] = full.trim().split(/\s+/);
  const last = rest.at(-1);
  return (first || "Customer") + (last ? ` ${last[0].toUpperCase()}.` : "");
};

/** Approved reviews for the product page, newest first, plus the average. Empty when the table doesn't exist yet. */
export async function productReviews(
  slug: string,
): Promise<{ reviews: Review[]; average: number }> {
  try {
    const { results } = await (
      await db()
    )
      .prepare(
        `${select} WHERE r.product_slug = ? AND r.status = 'approved' ORDER BY r.created_at DESC LIMIT 100`,
      )
      .bind(slug)
      .all<Row>();
    const reviews = results.map(toReview);
    const average = reviews.length
      ? Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10
      : 0;
    return { reviews, average };
  } catch {
    return { reviews: [], average: 0 };
  }
}

/** The customer's delivered order containing this product (matched by account, or by phone for orders placed before signing up). */
export async function deliveredOrderFor(c: Customer, slug: string): Promise<string | null> {
  const row = await (
    await db()
  )
    .prepare(
      `SELECT o.id FROM orders o JOIN order_items i ON i.order_id = o.id
       WHERE i.slug = ? AND o.status = 'delivered' AND (o.customer_id = ? OR o.phone_last10 = ?) ORDER BY o.created_at DESC LIMIT 1`,
    )
    .bind(slug, c.id, last10(c.phone))
    .first<{ id: string }>();
  return row?.id ?? null;
}

export type ReviewEligibility = "guest" | "not-buyer" | "already" | "ok";

export async function reviewEligibility(
  c: Customer | null,
  slug: string,
): Promise<ReviewEligibility> {
  if (!c) return "guest";
  try {
    const d = await db();
    const done = await d
      .prepare(`SELECT 1 FROM reviews WHERE product_slug = ? AND customer_id = ?`)
      .bind(slug, c.id)
      .first();
    if (done) return "already";
    return (await deliveredOrderFor(c, slug)) ? "ok" : "not-buyer";
  } catch {
    return "not-buyer";
  }
}

/** Save a new review (pending approval) and its photos. Photos are checked by their bytes, not their file name. */
export async function addReview(
  c: Customer,
  slug: string,
  input: { rating: number; comment: string; photos: ArrayBuffer[] },
): Promise<{ ok: true } | { error: string }> {
  const eligible = await reviewEligibility(c, slug);
  if (eligible === "already") return { error: "You have already reviewed this product." };
  const orderId = await deliveredOrderFor(c, slug);
  if (!orderId) return { error: "Only customers who received this product can review it." };

  const files = input.photos.map((data) => ({ data, mime: sniffImage(new Uint8Array(data)) }));
  if (files.some((f) => !f.mime)) return { error: "Photos must be JPG, PNG or WebP." };

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const d = await db();
  const stmts = [
    d
      .prepare(
        `INSERT INTO reviews (id, product_slug, customer_id, order_id, name, rating, comment, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .bind(id, slug, c.id, orderId, publicName(c.name), input.rating, input.comment, now),
  ];
  if (files.length) {
    const b = await bucket();
    for (const [i, f] of files.entries()) {
      const pid = crypto.randomUUID();
      const key = `reviews/${id}/${pid}.${EXT[f.mime ?? ""] ?? "jpg"}`;
      await b.put(key, f.data, {
        httpMetadata: { contentType: f.mime!, cacheControl: "public, max-age=31536000, immutable" },
      });
      stmts.push(
        d
          .prepare(
            `INSERT INTO review_photos (id, review_id, r2_key, mime, position) VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(pid, id, key, f.mime, i),
      );
    }
  }
  await d.batch(stmts);
  return { ok: true };
}

export async function listReviewsForAdmin(status: ReviewStatus): Promise<Review[]> {
  const { results } = await (
    await db()
  )
    .prepare(`${select} WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 500`)
    .bind(status)
    .all<Row>();
  return results.map(toReview);
}

export async function countPendingReviews(): Promise<number> {
  try {
    return (
      (
        await (
          await db()
        )
          .prepare(`SELECT COUNT(*) AS n FROM reviews WHERE status = 'pending'`)
          .first<{ n: number }>()
      )?.n ?? 0
    );
  } catch {
    return 0;
  }
}

export async function setReviewStatus(id: string, status: ReviewStatus) {
  await (await db()).prepare(`UPDATE reviews SET status = ? WHERE id = ?`).bind(status, id).run();
}

export async function deleteReview(id: string) {
  const d = await db();
  const { results } = await d
    .prepare(`SELECT r2_key FROM review_photos WHERE review_id = ?`)
    .bind(id)
    .all<{ r2_key: string }>();
  if (results.length) await (await bucket()).delete(results.map((r) => r.r2_key));
  await d.batch([
    d.prepare(`DELETE FROM review_photos WHERE review_id = ?`).bind(id),
    d.prepare(`DELETE FROM reviews WHERE id = ?`).bind(id),
  ]);
}

/** The R2 file of a review photo. `approvedOnly` is true for the public route, so pending photos stay private. */
export async function findReviewPhoto(
  id: string,
  approvedOnly: boolean,
): Promise<{ key: string; mime: string } | null> {
  const approved = approvedOnly ? " AND r.status = 'approved'" : "";
  return (await db())
    .prepare(
      `SELECT p.r2_key AS key, p.mime FROM review_photos p JOIN reviews r ON r.id = p.review_id WHERE p.id = ?${approved}`,
    )
    .bind(id)
    .first<{ key: string; mime: string }>();
}
