import Link from "next/link";
import { revalidatePath } from "next/cache";
import { AdminNav } from "@/components/admin/admin-nav";
import { Stars } from "@/components/reviews";
import {
  deleteReview,
  listReviewsForAdmin,
  setReviewStatus,
  type ReviewStatus,
} from "@/lib/reviews";
import { adminReviewDeleteForm, adminReviewStatusForm, formFields } from "@/lib/validation";

export const metadata = { title: "Reviews (admin)", robots: { index: false } };
export const dynamic = "force-dynamic";

const tabs: [ReviewStatus, string][] = [
  ["pending", "Waiting for approval"],
  ["approved", "Approved"],
  ["rejected", "Hidden"],
];

async function setStatus(form: FormData) {
  "use server";
  const parsed = adminReviewStatusForm.safeParse(formFields(form));
  if (!parsed.success) return;
  const { id, status, slug } = parsed.data;
  await setReviewStatus(id, status);
  revalidatePath("/admin/reviews");
  if (slug) revalidatePath(`/products/${slug}`);
}

async function remove(form: FormData) {
  "use server";
  const parsed = adminReviewDeleteForm.safeParse(formFields(form));
  if (!parsed.success) return;
  const { id, slug } = parsed.data;
  await deleteReview(id);
  revalidatePath("/admin/reviews");
  if (slug) revalidatePath(`/products/${slug}`);
}

export default async function AdminReviews({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ status?: string }>;
}>) {
  const sp = await searchParams;
  const status: ReviewStatus = tabs.some(([s]) => s === sp.status)
    ? (sp.status as ReviewStatus)
    : "pending";
  let reviews: Awaited<ReturnType<typeof listReviewsForAdmin>> = [];
  let ready = true;
  try {
    reviews = await listReviewsForAdmin(status);
  } catch {
    ready = false;
  }
  const btn = "rounded-full px-3 py-1.5 text-xs font-semibold ring-1";

  return (
    <div className="container-x pt-10 pb-16">
      <AdminNav active="reviews" />
      <h1 className="mt-6 text-3xl font-bold">Reviews</h1>
      <p className="mt-1 text-sm text-stone-500">
        Only customers with a delivered order can review. A review shows on the product page after
        you approve it.
      </p>
      <div className="mt-5 flex gap-2 overflow-x-auto">
        {tabs.map(([s, label]) => (
          <Link
            key={s}
            href={`/admin/reviews?status=${s}`}
            className={`shrink-0 rounded-full px-3 py-1 text-sm font-semibold ${status === s ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-stone-200"}`}
          >
            {label}
          </Link>
        ))}
      </div>
      {!ready && (
        <p className="mt-6 text-sm text-red-600">
          The reviews table is missing. Run the database migrations (npm run db:migrate:remote).
        </p>
      )}
      {ready && !reviews.length && <p className="mt-6 text-sm text-stone-500">Nothing here.</p>}
      <ul className="mt-6 space-y-4">
        {reviews.map((r) => (
          <li key={r.id} className="rounded-2xl bg-white p-5 ring-1 ring-line">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Stars value={r.rating} />
              <span className="font-semibold">{r.name}</span>
              <Link href={`/products/${r.productSlug}#reviews`} className="text-brand-600">
                {r.productSlug}
              </Link>
              <span className="text-xs text-stone-400">
                {new Date(r.createdAt).toLocaleString("en-PK", {
                  timeZone: "Asia/Karachi",
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            </div>
            <p className="mt-2 text-sm whitespace-pre-line text-stone-700">{r.comment}</p>
            {r.photos.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {r.photos.map((id) => (
                  <a key={id} href={`/admin/api/review-photo/${id}`} target="_blank" rel="noopener">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={`/admin/api/review-photo/${id}`}
                      alt=""
                      className="h-24 w-24 rounded-xl object-cover ring-1 ring-line"
                    />
                  </a>
                ))}
              </div>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {r.status !== "approved" && (
                <form action={setStatus}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="slug" value={r.productSlug} />
                  <input type="hidden" name="status" value="approved" />
                  <button
                    type="submit"
                    className={`${btn} bg-emerald-600 text-white ring-emerald-600`}
                  >
                    Approve
                  </button>
                </form>
              )}
              {r.status !== "rejected" && (
                <form action={setStatus}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="slug" value={r.productSlug} />
                  <input type="hidden" name="status" value="rejected" />
                  <button type="submit" className={`${btn} bg-white text-stone-700 ring-stone-200`}>
                    Hide
                  </button>
                </form>
              )}
              <form action={remove}>
                <input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="slug" value={r.productSlug} />
                <button type="submit" className={`${btn} bg-white text-red-600 ring-red-200`}>
                  Delete
                </button>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
