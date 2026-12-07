"use client";

import Image from "next/image";
import { photoSrc } from "@/lib/photo-src";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ShoppingCart } from "lucide-react";
import type { Product } from "@/lib/catalog";
import { formatPKR } from "@/lib/format";
import { useCart } from "./cart-provider";

// A 3D photo showcase built from the product's own photos.
//
// It sits in the normal page flow (no sticky, scroll-locked stage), so it never covers the site header,
// the sticky "Buy now" bar on phones, or the product's own text. Photos turn like a carousel: swipe on
// phones, arrows or keys on desktop, and it advances by itself while it is on screen (pausing on touch/hover).

export function ProductScroll3D({ product }: Readonly<{ product: Product }>) {
  const photos = (product.images ?? []).slice(0, 8);
  const n = photos.length;
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [narrow, setNarrow] = useState(true);
  const ref = useRef<HTMLElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const { add } = useCart();

  const go = useCallback((i: number) => setActive(((i % n) + n) % n), [n]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mw = window.matchMedia("(max-width: 639px)");
    const sync = () => {
      setReduced(mq.matches);
      setNarrow(mw.matches);
    };
    sync();
    mq.addEventListener("change", sync);
    mw.addEventListener("change", sync);
    return () => {
      mq.removeEventListener("change", sync);
      mw.removeEventListener("change", sync);
    };
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Auto-advance while on screen.
  useEffect(() => {
    if (!visible || paused || reduced || n < 2) return;
    const t = setTimeout(() => go(active + 1), 3200);
    return () => clearTimeout(t);
  }, [active, visible, paused, reduced, n, go]);

  // Arrow keys move between photos while focus is inside the carousel.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(active + 1);
      if (e.key === "ArrowLeft") go(active - 1);
    };
    el.addEventListener("keydown", onKey);
    return () => el.removeEventListener("keydown", onKey);
  }, [active, go, n]);

  if (n < 2) return null;

  const step = narrow ? 52 : 34; // % of the card width between neighbours
  const caption = (product.highlights ?? [])[active] ?? product.name;

  return (
    <section
      ref={ref}
      aria-roledescription="carousel"
      aria-label={`${product.name} photos`}
      className="relative mt-12 overflow-hidden bg-ink py-10 text-white sm:mt-16 sm:py-14"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_55%_at_50%_55%,rgba(226,83,31,0.22),transparent_70%)]" />
      <div className="pointer-events-none absolute inset-0 [background-image:radial-gradient(rgba(255,255,255,0.35)_1px,transparent_1.5px)] [background-size:46px_46px] opacity-50" />

      <div className="container-x relative text-center">
        <h2 className="mx-auto max-w-2xl text-2xl font-bold sm:text-4xl">Take a closer look</h2>
        <p className="mt-1.5 text-sm text-white/65">
          {narrow ? "Swipe through the photos" : "Use the arrows or click a photo"}
        </p>
      </div>

      <div
        className="relative mx-auto mt-6 h-[min(72vw,380px)] max-w-5xl touch-pan-y select-none [perspective:1100px] sm:mt-8"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onTouchStart={(e) => {
          setPaused(true);
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }}
        onTouchEnd={(e) => {
          const s = touch.current;
          touch.current = null;
          if (!s) return;
          const dx = e.changedTouches[0].clientX - s.x;
          const dy = e.changedTouches[0].clientY - s.y;
          if (Math.abs(dx) > 35 && Math.abs(dx) > Math.abs(dy)) go(active + (dx < 0 ? 1 : -1));
        }}
      >
        <div className="absolute inset-0 [transform-style:preserve-3d]">
          {photos.map((src, i) => {
            // Shortest signed distance around the loop, so the last photo sits left of the first.
            let d = i - active;
            if (d > n / 2) d -= n;
            if (d < -n / 2) d += n;
            const a = Math.abs(d);
            const hidden = a > 2;
            let opacity = a === 0 ? 1 : 0.75;
            if (hidden) opacity = 0;
            return (
              <button
                key={src}
                type="button"
                tabIndex={a === 0 ? 0 : -1}
                aria-label={`Show photo ${i + 1} of ${n}`}
                aria-current={a === 0}
                onClick={() => go(i)}
                className="absolute top-0 left-1/2 aspect-square h-full overflow-hidden rounded-3xl bg-white shadow-[0_30px_70px_rgba(0,0,0,0.5)] transition-[transform,opacity,filter] duration-700 ease-[cubic-bezier(.2,.7,.2,1)] [backface-visibility:hidden] motion-reduce:transition-none"
                style={{
                  transform: `translateX(calc(-50% + ${d * step}%)) translateZ(${-a * 180}px) rotateY(${Math.max(-1, Math.min(1, d)) * -32}deg) scale(${1 - Math.min(a, 2) * 0.08})`,
                  opacity,
                  filter: a === 0 ? "none" : "brightness(0.7)",
                  zIndex: 10 - a,
                  pointerEvents: hidden ? "none" : "auto",
                }}
              >
                <Image
                  src={photoSrc(src, 800)}
                  alt={`${product.name} view ${i + 1}`}
                  fill
                  sizes="(max-width: 640px) 72vw, 380px"
                  unoptimized
                  className="object-contain p-3"
                />
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => go(active - 1)}
          aria-label="Previous photo"
          className="absolute top-1/2 left-3 z-20 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/25 sm:grid"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
        <button
          type="button"
          onClick={() => go(active + 1)}
          aria-label="Next photo"
          className="absolute top-1/2 right-3 z-20 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 backdrop-blur transition hover:bg-white/25 sm:grid"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>

      <div className="container-x relative mt-6 flex flex-col items-center gap-4 text-center">
        <p
          className="min-h-[1.5rem] max-w-md text-sm font-medium text-white/85 sm:text-base"
          aria-live="polite"
        >
          {caption}
        </p>
        <div className="flex gap-1.5">
          {photos.map((src, i) => (
            <button
              key={src}
              type="button"
              onClick={() => go(i)}
              aria-label={`Photo ${i + 1}`}
              className={`relative h-1.5 rounded-full bg-white transition-all after:absolute after:inset-x-0 after:-inset-y-4 ${i === active ? "w-8 opacity-100" : "w-3 opacity-40"}`}
            />
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <p className="price font-display text-2xl font-bold">{formatPKR(product.price)}</p>
          <button
            onClick={() => add(product.slug, 1, { openDrawer: true })}
            disabled={product.stock <= 0}
            className="btn btn-primary"
          >
            <ShoppingCart className="h-5 w-5" /> {product.stock > 0 ? "Add to cart" : "Sold out"}
          </button>
        </div>
      </div>
    </section>
  );
}
