import Link from "next/link";
import { Star } from "lucide-react";
import { getCustomer } from "@/lib/auth";
import { productReviews, reviewEligibility, type Review } from "@/lib/reviews";
import { ReviewForm } from "./review-form";

const dt = (iso: string) =>
  new Date(iso).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium" });

export function Stars({
  value,
  className = "h-4 w-4",
}: Readonly<{ value: number; className?: string }>) {
  return (
    <div className="flex" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          className={`${className} ${i <= Math.round(value) ? "fill-amber-400 text-amber-400" : "fill-stone-200 text-stone-200"}`}
        />
      ))}
    </div>
  );
}

/** Customer reviews on the product page: approved reviews only, and a form for buyers with a delivered order. */
export async function Reviews({
  slug,
  data,
}: Readonly<{
  slug: string;
  data: Awaited<ReturnType<typeof productReviews>>;
}>) {
  const eligibility = await reviewEligibility(await getCustomer(), slug);
  const { reviews, average } = data;
  const backToReviews = encodeURIComponent(`/products/${slug}#reviews`);
  return (
    <section id="reviews" className="mt-14 max-w-3xl scroll-mt-32">
      <h2 className="mb-4 text-2xl font-bold sm:text-3xl">Customer reviews</h2>
      {reviews.length ? (
        <div className="mb-5 flex items-center gap-3">
          <Stars value={average} className="h-5 w-5" />
          <span className="font-semibold">{average.toFixed(1)} out of 5</span>
          <span className="text-sm text-stone-500">
            ({reviews.length} {reviews.length === 1 ? "review" : "reviews"})
          </span>
        </div>
      ) : (
        <p className="mb-5 rounded-2xl bg-white px-5 py-4 text-sm text-stone-500 ring-1 ring-line">
          No reviews yet.
        </p>
      )}

      <ul className="space-y-4">
        {reviews.map((r) => (
          <ReviewItem key={r.id} r={r} />
        ))}
      </ul>

      <div className="mt-6 rounded-2xl bg-white p-5 text-sm ring-1 ring-line">
        {eligibility === "ok" && <ReviewForm slug={slug} />}
        {eligibility === "already" && (
          <p className="text-stone-600">
            Thanks, you have reviewed this product. Reviews appear here once we have checked them.
          </p>
        )}
        {eligibility === "not-buyer" && (
          <p className="text-stone-600">
            Only customers who received this product can write a review.
          </p>
        )}
        {eligibility === "guest" && (
          <p className="text-stone-600">
            Bought this?{" "}
            <Link
              href={`/account/login?next=${backToReviews}`}
              className="font-semibold text-brand-600"
            >
              Log in
            </Link>{" "}
            to write a review once it is delivered.
          </p>
        )}
      </div>
    </section>
  );
}

function ReviewItem({ r }: Readonly<{ r: Review }>) {
  return (
    <li className="rounded-2xl bg-white p-5 ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars value={r.rating} />
        <span className="text-sm font-semibold">{r.name}</span>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
          Verified buyer
        </span>
        <span className="text-xs text-stone-400">{dt(r.createdAt)}</span>
      </div>
      <p className="mt-2 text-sm leading-relaxed whitespace-pre-line text-stone-700">{r.comment}</p>
      {r.photos.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {r.photos.map((id) => (
            <a key={id} href={`/api/review-photo/${id}`} target="_blank" rel="noopener">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/review-photo/${id}`}
                alt={`Uploaded by ${r.name}`}
                loading="lazy"
                className="h-20 w-20 rounded-xl object-cover ring-1 ring-line"
              />
            </a>
          ))}
        </div>
      )}
    </li>
  );
}
