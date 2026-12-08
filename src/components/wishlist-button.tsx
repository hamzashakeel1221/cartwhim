"use client";

import { Heart } from "lucide-react";
import { useState } from "react";
import { useWishlist } from "./wishlist-provider";

export function WishlistButton({
  slug,
  className = "",
  withLabel,
}: Readonly<{
  slug: string;
  className?: string;
  withLabel?: boolean;
}>) {
  const { has, toggle } = useWishlist();
  const on = has(slug);
  // Bumped on every tap so the heart replays its little pop.
  const [taps, setTaps] = useState(0);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(slug);
        setTaps((n) => n + 1);
      }}
      aria-pressed={on}
      aria-label={on ? "Remove from wishlist" : "Save to wishlist"}
      className={`inline-flex items-center justify-center gap-2 transition active:scale-90 ${className}`}
    >
      <Heart
        key={taps}
        className={`h-5 w-5 transition ${taps > 0 ? "animate-pop" : ""} ${on ? "fill-brand-600 text-brand-600" : "text-ink/70"}`}
      />
      {withLabel && <span className="text-sm font-semibold">{on ? "Saved" : "Save"}</span>}
    </button>
  );
}
