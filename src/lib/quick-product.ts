import type { Product } from "./catalog";

/** Only what the quick view shows: never the supplier, cost or other private fields. */
export type QuickProduct = Pick<
  Product,
  | "slug"
  | "name"
  | "category"
  | "price"
  | "compareAt"
  | "rating"
  | "reviews"
  | "stock"
  | "icon"
  | "highlights"
  | "hasOptions"
  | "images"
  | "thumbs"
> & { description: string };

export function toQuickProduct(p: Product): QuickProduct {
  return {
    slug: p.slug,
    name: p.name,
    category: p.category,
    price: p.price,
    compareAt: p.compareAt,
    rating: p.rating,
    reviews: p.reviews,
    stock: p.stock,
    icon: p.icon,
    highlights: p.highlights.slice(0, 4),
    hasOptions: p.hasOptions,
    images: p.images?.slice(0, 1),
    thumbs: p.thumbs?.slice(0, 1),
    description: p.description.length > 220 ? `${p.description.slice(0, 217)}…` : p.description,
  };
}
