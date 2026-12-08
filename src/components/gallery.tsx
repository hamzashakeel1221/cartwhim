"use client";

import Image from "next/image";
import { isOwnPhoto, photoSrc } from "@/lib/photo-src";
import { ChevronLeft, ChevronRight, Expand, Play } from "lucide-react";
import { Lightbox } from "./lightbox";
import { SmartImage } from "./smart-image";
import { useRef, useState } from "react";
import type { Product } from "@/lib/catalog";
import { ProductArt } from "./product-art";

type Media =
  { kind: "image"; src: string; thumb?: string } | { kind: "video"; src: string; poster?: string };

// Swipeable on phones (scroll-snap), thumbnails on desktop. Photos first, then the product video. Falls back to placeholder art.
export function Gallery({ product }: Readonly<{ product: Product }>) {
  const images = product.images ?? [];
  const media: Media[] = [
    ...images.map((src, i): Media => ({ kind: "image", src, thumb: product.thumbs?.[i] })),
    ...(product.videos ?? (product.video ? [product.video] : [])).map((src): Media => ({
      kind: "video",
      src,
      poster: images[0],
    })),
  ];
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const photos = media.flatMap((m) => (m.kind === "image" ? [m.src] : []));

  if (media.length <= 1 && !media.some((m) => m.kind === "video"))
    return <ProductArt product={product} size="lg" priority />;

  const goTo = (i: number) => {
    const n = (i + media.length) % media.length;
    setActive(n);
    track.current?.scrollTo({ left: n * track.current.clientWidth, behavior: "smooth" });
  };
  const current = media[active];

  return (
    <div>
      <div className="group/gallery relative">
        <div
          ref={track}
          onScroll={(e) =>
            setActive(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))
          }
          className="flex snap-x snap-mandatory scrollbar-none overflow-x-auto rounded-2xl"
        >
          {media.map((m, i) => (
            <div
              key={m.src}
              className="relative aspect-square w-full shrink-0 snap-center bg-white"
            >
              {m.kind === "image" ? (
                <button
                  type="button"
                  onClick={() => setLightbox(true)}
                  // Desktop: the photo zooms in under the mouse, following it. Tap or click opens it full screen.
                  onPointerMove={(e) => {
                    if (e.pointerType !== "mouse") return;
                    const r = e.currentTarget.getBoundingClientRect();
                    setZoom(
                      `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}% ${(((e.clientY - r.top) / r.height) * 100).toFixed(1)}%`,
                    );
                  }}
                  onPointerLeave={() => setZoom(null)}
                  className="relative block h-full w-full cursor-zoom-in overflow-hidden"
                  aria-label={`Open photo ${i + 1} full screen`}
                >
                  <SmartImage
                    src={photoSrc(m.src, 1600)}
                    unoptimized={isOwnPhoto(m.src)}
                    alt={`${product.name} photo ${i + 1}`}
                    fill
                    priority={i === 0}
                    quality={90}
                    sizes="(max-width: 1024px) 100vw, 50vw"
                    style={
                      zoom && i === active
                        ? { transform: "scale(1.9)", transformOrigin: zoom }
                        : undefined
                    }
                    className="photo-enhance object-contain transition-transform duration-200 ease-out"
                  />
                </button>
              ) : (
                <video
                  src={m.src}
                  controls
                  playsInline
                  muted
                  preload="metadata"
                  className="h-full w-full bg-black object-contain"
                  aria-label={`${product.name} video`}
                />
              )}
            </div>
          ))}
        </div>
        {media.length > 1 && (
          <>
            <span className="price pointer-events-none absolute bottom-3 left-3 rounded-full bg-ink/70 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur sm:hidden">
              {active + 1} / {media.length}
            </span>
            {(["prev", "next"] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => goTo(active + (dir === "prev" ? -1 : 1))}
                aria-label={dir === "prev" ? "Previous photo" : "Next photo"}
                className={`absolute top-1/2 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-white/90 text-ink opacity-0 shadow-lift backdrop-blur transition group-hover/gallery:opacity-100 hover:bg-white focus-visible:opacity-100 sm:grid ${dir === "prev" ? "left-3" : "right-3"}`}
              >
                {dir === "prev" ? (
                  <ChevronLeft className="h-5 w-5" />
                ) : (
                  <ChevronRight className="h-5 w-5" />
                )}
              </button>
            ))}
          </>
        )}
        {current?.kind === "image" && (
          <span className="pointer-events-none absolute right-3 bottom-3 hidden items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-stone-600 opacity-0 shadow-sm transition group-hover/gallery:opacity-100 sm:flex">
            <Expand className="h-3.5 w-3.5" /> Click to enlarge
          </span>
        )}
      </div>
      <div className="mt-3 flex justify-center gap-1.5 sm:hidden">
        {media.map((m, i) => (
          <span
            key={m.src}
            className={`h-1.5 rounded-full transition-all ${i === active ? "w-5 bg-ink" : "w-1.5 bg-stone-300"}`}
          />
        ))}
      </div>
      <div className="mt-3 hidden flex-wrap gap-2 sm:flex">
        {media.map((m, i) => (
          <button
            key={m.src}
            onClick={() => goTo(i)}
            className={`relative h-20 w-20 overflow-hidden rounded-xl bg-white ring-2 transition ${i === active ? "ring-ink" : "opacity-70 ring-line hover:opacity-100"}`}
            aria-label={m.kind === "video" ? "Play video" : `Show photo ${i + 1}`}
          >
            {m.kind === "image" ? (
              <Image
                src={photoSrc(m.thumb ?? m.src, 200)}
                alt=""
                fill
                sizes="80px"
                unoptimized={isOwnPhoto(m.thumb ?? m.src)}
                className="photo-enhance object-contain"
              />
            ) : (
              <>
                {m.poster && (
                  <Image
                    src={photoSrc(m.poster, 200)}
                    unoptimized={isOwnPhoto(m.poster)}
                    alt=""
                    fill
                    sizes="80px"
                    className="object-contain opacity-60"
                  />
                )}
                <span className="absolute inset-0 grid place-items-center bg-ink/40">
                  <Play className="h-7 w-7 fill-white text-white" />
                </span>
              </>
            )}
          </button>
        ))}
      </div>
      {lightbox && photos.length > 0 && (
        <Lightbox
          photos={photos.map((src) => photoSrc(src, 1600))}
          start={Math.max(0, photos.indexOf(current?.kind === "image" ? current.src : photos[0]))}
          alt={product.name}
          onClose={() => setLightbox(false)}
        />
      )}
    </div>
  );
}
