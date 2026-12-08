"use client";

import Image, { type ImageProps } from "next/image";
import { useCallback, useState } from "react";
import { isOwnPhoto } from "@/lib/photo-src";

// Only desktop-style pointers get the second photo, so phones never download it.
const canHover = () =>
  typeof window !== "undefined" && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

/**
 * next/image with a shimmer while the photo loads, a soft fade-in when it arrives, and `fallback` shown instead of a
 * broken-image icon (or nothing, without a fallback) when the photo can't be loaded (a supplier CDN hiccup, a deleted upload...).
 * hoverSrc: a second photo that fades in when the pointer is over the closest `.group` (product cards).
 */
export function SmartImage({
  fallback,
  hoverSrc,
  className = "",
  ...props
}: ImageProps & { fallback?: React.ReactNode; hoverSrc?: string }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [hoverOk, setHoverOk] = useState(true);
  // A photo that finished loading before React hydrated never fires onLoad: check it once it is attached.
  const ref = useCallback((img: HTMLImageElement | null) => {
    if (!img?.complete) return;
    if (img.naturalWidth > 0) setLoaded(true);
    else setFailed(true);
  }, []);

  if (failed) return <>{fallback}</>;
  return (
    <>
      {!loaded && <span aria-hidden className="skeleton absolute inset-0" />}
      <Image
        {...props}
        alt={props.alt}
        ref={ref}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`transition-opacity duration-500 ease-out ${loaded ? "opacity-100" : "opacity-0"} ${className}`}
      />
      {hoverSrc && hoverOk && loaded && canHover() && (
        <Image
          src={hoverSrc}
          alt=""
          aria-hidden
          fill
          sizes={props.sizes}
          quality={props.quality}
          unoptimized={isOwnPhoto(hoverSrc)}
          onError={() => setHoverOk(false)}
          className={`opacity-0 transition-opacity duration-500 ease-out group-hover:opacity-100 ${className}`}
        />
      )}
    </>
  );
}
