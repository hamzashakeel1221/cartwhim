import { isOwnPhoto, photoSrc } from "@/lib/photo-src";
import { categoryHue, type Product } from "@/lib/catalog";
import { Icon } from "./icon";
import { SmartImage } from "./smart-image";

// Shows the product photo when one exists, otherwise a branded placeholder (also used if the photo fails to load).
// hoverPhoto: on product cards, the second photo fades in under a mouse pointer.
export function ProductArt({
  product,
  size = "md",
  priority,
  hoverPhoto,
}: Readonly<{
  product: Product;
  size?: "md" | "lg";
  priority?: boolean;
  hoverPhoto?: boolean;
}>) {
  // Cards use the small uploaded thumbnail; the big product view uses the full photo.
  const img = size === "lg" ? product.images?.[0] : (product.thumbs?.[0] ?? product.images?.[0]);
  const second = hoverPhoto ? (product.thumbs?.[1] ?? product.images?.[1]) : undefined;
  const placeholder = <Placeholder product={product} size={size} />;
  if (img) {
    return (
      <div className="relative aspect-square overflow-hidden bg-white">
        <SmartImage
          src={photoSrc(img, 800)}
          hoverSrc={second ? photoSrc(second, 800) : undefined}
          fallback={placeholder}
          alt={product.name}
          fill
          priority={priority}
          unoptimized={isOwnPhoto(img)}
          quality={90}
          sizes="(max-width: 768px) 50vw, 25vw"
          className="photo-enhance object-cover"
        />
      </div>
    );
  }
  return placeholder;
}

function Placeholder({ product, size }: Readonly<{ product: Product; size: "md" | "lg" }>) {
  return (
    <div
      className={`relative grid place-items-center overflow-hidden rounded-2xl bg-gradient-to-br ${size === "lg" ? "aspect-[5/4] sm:aspect-square" : "aspect-square"} ${categoryHue(product.category)}`}
    >
      <div className="pointer-events-none absolute -top-8 -right-8 h-32 w-32 rounded-full bg-white/40" />
      <div className="pointer-events-none absolute -bottom-10 -left-6 h-28 w-28 rounded-full bg-white/30" />
      <Icon
        name={product.icon}
        className={`relative text-ink/80 ${size === "lg" ? "h-1/4 w-1/4" : "h-2/5 w-2/5"}`}
      />
    </div>
  );
}
