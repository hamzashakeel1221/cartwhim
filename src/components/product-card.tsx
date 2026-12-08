import Link from "next/link";
import type { Product } from "@/lib/catalog";
import { discountPercent, formatPKR } from "@/lib/format";
import { store } from "@/lib/store-config";
import { QuickAdd } from "./add-to-cart";
import { ProductArt } from "./product-art";
import { toQuickProduct } from "@/lib/quick-product";
import { QuickViewButton } from "./quick-view";
import { Rating } from "./rating";
import { WishlistButton } from "./wishlist-button";

// Photo first: the picture sits in its own white frame, the name and price sit on the page below it.
export function ProductCard({
  product,
  className = "",
}: Readonly<{ product: Product; className?: string }>) {
  const off = discountPercent(product.price, product.compareAt);
  const soldOut = product.stock <= 0;
  return (
    <Link
      href={`/products/${product.slug}`}
      className={`group relative flex h-full flex-col transition-transform duration-200 ease-out hover:-translate-y-1 ${className}`}
    >
      <div className="relative overflow-hidden rounded-2xl bg-white ring-1 ring-line transition-shadow duration-200 group-hover:shadow-float">
        <div className="transition duration-500 ease-out group-hover:scale-[1.03]">
          <ProductArt product={product} hoverPhoto />
        </div>
        {off ? (
          <span className="price absolute top-2 left-2 rounded-md bg-brand-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
            -{off}%
          </span>
        ) : null}
        <WishlistButton
          slug={product.slug}
          className="tap-44 absolute top-1.5 right-1.5 h-8 w-8 rounded-full bg-white/90 shadow-sm backdrop-blur hover:bg-white sm:top-2 sm:right-2 sm:h-9 sm:w-9"
        />
        <QuickViewButton
          product={toQuickProduct(product)}
          className="absolute top-12 right-2 hidden opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:grid"
        />
        {!soldOut && (
          <QuickAdd
            slug={product.slug}
            options={product.hasOptions}
            className="absolute right-2 bottom-2"
          />
        )}
        {soldOut && (
          <span className="absolute inset-x-2 bottom-2 rounded-lg bg-white/90 py-1 text-center text-xs font-semibold text-stone-500">
            Sold out
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col px-0.5 pt-2.5">
        <h3 className="line-clamp-2 text-[13px] leading-snug font-medium text-ink sm:text-sm">
          {product.name}
        </h3>
        {product.reviews > 0 && (
          <div className="mt-1">
            <Rating value={product.rating} reviews={product.reviews} />
          </div>
        )}
        <div className="price mt-auto flex flex-wrap items-baseline gap-x-1.5 pt-1.5">
          <span className="text-[15px] font-bold sm:text-base">{formatPKR(product.price)}</span>
          {product.compareAt && (
            <span className="text-[11px] text-stone-400 line-through sm:text-xs">
              {formatPKR(product.compareAt)}
            </span>
          )}
        </div>
        {product.compareAt && product.compareAt > product.price && (
          <p className="price mt-0.5 hidden text-xs font-semibold text-mint sm:block">
            You save {formatPKR(product.compareAt - product.price)}
          </p>
        )}
        {product.price >= store.shipping.freeOver && (
          <p className="mt-1 text-[11px] font-semibold text-mint">Free delivery</p>
        )}
      </div>
    </Link>
  );
}
