"use client";

import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { isOwnPhoto } from "@/lib/photo-src";
import { SmartImage } from "./smart-image";

/** Full-screen photo viewer: swipe on phones, arrow keys and buttons on desktop, Escape or X to close. */
export function Lightbox({
  photos,
  start,
  alt,
  onClose,
}: Readonly<{ photos: string[]; start: number; alt: string; onClose: () => void }>) {
  const [active, setActive] = useState(start);
  const dialog = useRef<HTMLDialogElement>(null);
  const track = useRef<HTMLDivElement>(null);

  const goTo = (i: number, smooth = true) => {
    const n = (i + photos.length) % photos.length;
    setActive(n);
    track.current?.scrollTo({
      left: n * track.current.clientWidth,
      behavior: smooth ? "smooth" : "instant",
    });
  };

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    track.current?.scrollTo({ left: start * track.current.clientWidth, behavior: "instant" });
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, [start]);

  return (
    <dialog
      ref={dialog}
      aria-label={`${alt} photos`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") goTo(active + 1);
        if (e.key === "ArrowLeft") goTo(active - 1);
      }}
      className="animate-zoom-in fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-ink/95 p-0 text-white backdrop:bg-transparent"
    >
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
          <span className="price text-sm font-semibold text-white/80">
            {active + 1} / {photos.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            autoFocus
            aria-label="Close photos"
            className="grid h-11 w-11 place-items-center rounded-full bg-white/10 transition hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="relative min-h-0 flex-1">
          <div
            ref={track}
            onScroll={(e) =>
              setActive(Math.round(e.currentTarget.scrollLeft / e.currentTarget.clientWidth))
            }
            className="flex h-full snap-x snap-mandatory scrollbar-none overflow-x-auto"
          >
            {photos.map((src, i) => (
              <div key={src} className="relative h-full w-full shrink-0 snap-center">
                <SmartImage
                  src={src}
                  unoptimized={isOwnPhoto(src)}
                  alt={`${alt} photo ${i + 1}`}
                  fill
                  quality={90}
                  sizes="100vw"
                  className="object-contain p-2 sm:p-8"
                />
              </div>
            ))}
          </div>
          {photos.length > 1 && (
            <>
              <button
                type="button"
                onClick={() => goTo(active - 1)}
                aria-label="Previous photo"
                className="absolute top-1/2 left-4 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 sm:grid"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                onClick={() => goTo(active + 1)}
                aria-label="Next photo"
                className="absolute top-1/2 right-4 hidden h-12 w-12 -translate-y-1/2 place-items-center rounded-full bg-white/10 transition hover:bg-white/20 sm:grid"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            </>
          )}
        </div>
        {photos.length > 1 && (
          <div className="flex justify-center gap-1.5 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {photos.map((src, i) => (
              <button
                key={src}
                type="button"
                onClick={() => goTo(i)}
                aria-label={`Show photo ${i + 1}`}
                aria-current={i === active}
                className="tap-44 relative grid h-6 place-items-center"
              >
                <span
                  className={`block h-1.5 rounded-full transition-all ${i === active ? "w-6 bg-white" : "w-1.5 bg-white/40"}`}
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </dialog>
  );
}
