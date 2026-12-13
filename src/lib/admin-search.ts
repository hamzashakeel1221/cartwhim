/** Lower-case and strip accents so "Café" matches "cafe". */
export function normalizeSearch(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** The text a product is searched by in the admin list: name, slug, supplier SKU and category. */
export function productSearchText(p: {
  name: string;
  slug: string;
  supplierSku?: string | null;
  category?: string | null;
}): string {
  return normalizeSearch([p.name, p.slug, p.supplierSku, p.category].filter(Boolean).join(" "));
}

/**
 * True when every word of the query appears somewhere in the (already normalized) haystack,
 * so "bottle steel" finds "Steel Water Bottle". An empty query matches everything.
 */
export function matchesSearch(haystack: string, query: string): boolean {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  return words.every((w) => haystack.includes(w));
}
