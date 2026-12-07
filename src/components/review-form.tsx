"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";

const MAX_PHOTOS = 4;

export function ReviewForm({ slug }: Readonly<{ slug: string }>) {
  const router = useRouter();
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    if (!rating) return setError("Choose a star rating.");
    const form = new FormData(e.currentTarget);
    if (form.getAll("photos").filter((f) => f instanceof File && f.size > 0).length > MAX_PHOTOS)
      return setError(`Add up to ${MAX_PHOTOS} photos.`);
    form.set("slug", slug);
    form.set("rating", String(rating));
    setBusy(true);
    try {
      const res = await fetch("/api/reviews", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) return setError(json.error ?? "Could not send your review.");
      setDone(true);
      router.refresh();
    } catch {
      setError("Could not send your review. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <p className="font-medium text-emerald-700">
        Thanks for your review! It will appear here once we have checked it.
      </p>
    );

  return (
    <form onSubmit={submit} className="space-y-4">
      <h3 className="text-base font-semibold">Write a review</h3>
      <div
        className="flex gap-1"
        onMouseLeave={() => setHover(0)}
        role="radiogroup"
        tabIndex={-1}
        aria-label="Your rating"
      >
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={rating === i}
            aria-label={`${i} star${i > 1 ? "s" : ""}`}
            onClick={() => setRating(i)}
            onMouseEnter={() => setHover(i)}
          >
            <Star
              className={`h-8 w-8 ${i <= (hover || rating) ? "fill-amber-400 text-amber-400" : "fill-stone-200 text-stone-200"}`}
            />
          </button>
        ))}
      </div>
      <textarea
        name="comment"
        required
        minLength={3}
        maxLength={2000}
        rows={4}
        placeholder="What did you like or dislike?"
        className="w-full rounded-xl border border-line p-3 text-sm"
      />
      <label className="block">
        <span className="text-stone-600">Photos (optional, up to {MAX_PHOTOS})</span>
        <input
          type="file"
          name="photos"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="mt-1 block w-full text-sm"
        />
      </label>
      {error && <p className="text-sm font-medium text-red-600">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="rounded-full bg-ink px-6 py-3 text-sm font-semibold text-white disabled:opacity-50"
      >
        {busy ? "Sending…" : "Submit review"}
      </button>
    </form>
  );
}
