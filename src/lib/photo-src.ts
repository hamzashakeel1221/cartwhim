// Photos stored by CartWhim (/api/photo/...) are resized by our own route (?w=...), not by next/image: the
// next/image optimizer on Cloudflare cannot fetch the store's own API routes. Supplier photos (HHC CDN) still use next/image.
export const isOwnPhoto = (src: string) => src.startsWith("/api/photo/");

/**
 * The URL for a photo shown about `width` pixels wide. Thumbnails (?s=thumb) get a width too: photos imported from
 * HHC have no small thumbnail stored, so ?s=thumb alone served the whole original (often 1-4 MB per card).
 */
export function photoSrc(src: string, width: number) {
  if (!isOwnPhoto(src)) return src;
  return `${src}${src.includes("?") ? "&" : "?"}w=${width}`;
}
