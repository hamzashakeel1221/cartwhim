// Photos stored by CartWhim (/api/photo/...) are resized by our own route (?w=...), not by next/image: the
// next/image optimizer on Cloudflare cannot fetch the store's own API routes. Supplier photos (HHC CDN) still use next/image.
export const isOwnPhoto = (src: string) => src.startsWith("/api/photo/");

/** The URL for a photo shown about `width` pixels wide. Thumbnails (?s=thumb) are already small and are left as they are. */
export function photoSrc(src: string, width: number) {
  if (!isOwnPhoto(src) || src.includes("s=thumb")) return src;
  return `${src}${src.includes("?") ? "&" : "?"}w=${width}`;
}
