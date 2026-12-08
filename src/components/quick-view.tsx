"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Eye, ShoppingCart, X } from "lucide-react";
import type { Product } from "@/lib/catalog";
import type { QuickProduct } from "@/lib/quick-product";
import { discountPercent, formatPKR } from "@/lib/format";
import { QtyStepper } from "./add-to-cart";
import { useCart } from "./cart-provider";
import { ProductArt } from "./product-art";
import { Rating } from "./rating";
import { WishlistButton } from "./wishlist-button";

const QuickViewContext = createContext<(p: QuickProduct) => void>(() => {});

export function QuickViewProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [product, setProduct] = useState<QuickProduct | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const open = useCallback((p: QuickProduct) => {
    opener.current = document.activeElement as HTMLElement | null;
    setProduct(p);
  }, []);
  const close = useCallback(() => {
    setProduct(null);
    opener.current?.focus();
  }, []);
  // Following a link inside the quick view (full details, choose options) closes it.
  const path = usePathname();
  useEffect(() => setProduct(null), [path]);
  return (
    <QuickViewContext.Provider value={open}>
      {children}
      {product && <QuickViewDialog product={product} onClose={close} />}
    </QuickViewContext.Provider>
  );
}

/** Round eye button on a product card (shown on hover with a mouse, always reachable by keyboard). */
export function QuickViewButton({
  product,
  className = "",
}: Readonly<{ product: QuickProduct; className?: string }>) {
  const open = useContext(QuickViewContext);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        open(product);
      }}
      aria-label={`Quick view: ${product.name}`}
      className={`h-9 w-9 place-items-center rounded-full bg-white/90 text-ink shadow-sm backdrop-blur transition hover:bg-white hover:text-brand-600 ${className}`}
    >
      <Eye className="h-[18px] w-[18px]" />
    </button>
  );
}

function QuickViewDialog({
  product: p,
  onClose,
}: Readonly<{ product: QuickProduct; onClose: () => void }>) {
  const { add } = useCart();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  const off = discountPercent(p.price, p.compareAt);
  const soldOut = p.stock <= 0;

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-label={p.name}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="animate-zoom-in m-auto w-[min(56rem,calc(100%-2rem))] max-w-none overflow-visible rounded-[1.75rem] bg-transparent p-0 text-inherit backdrop:bg-ink/45 backdrop:backdrop-blur-[2px]"
    >
      <div className="relative grid max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-[1.75rem] bg-paper shadow-float md:grid-cols-2">
        <button
          type="button"
          onClick={onClose}
          className="tap-44 absolute top-3 right-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/90 shadow-sm hover:bg-white"
          aria-label="Close quick view"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="relative flex items-center bg-white p-4 md:rounded-l-[1.75rem]">
          <div className="w-full overflow-hidden rounded-2xl">
            <ProductArt product={p as Product} size="lg" />
          </div>
          {off ? (
            <span className="price absolute top-7 left-7 rounded-lg bg-ink px-2.5 py-1 text-sm font-bold text-white">
              -{off}%
            </span>
          ) : null}
        </div>
        <div className="flex flex-col p-5 sm:p-7">
          <h2 className="pr-8 text-2xl leading-tight font-bold sm:text-[1.7rem]">{p.name}</h2>
          <div className="mt-2">
            <Rating value={p.rating} reviews={p.reviews} size="md" />
          </div>
          <div className="price mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-display text-3xl font-bold">{formatPKR(p.price)}</span>
            {p.compareAt && (
              <span className="text-base text-stone-400 line-through">
                {formatPKR(p.compareAt)}
              </span>
            )}
            {off ? (
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-sm font-bold text-emerald-700">
                You save {formatPKR(p.compareAt! - p.price)}
              </span>
            ) : null}
          </div>
          <p className="mt-4 text-sm leading-relaxed text-stone-600">{p.description}</p>
          {p.highlights.length > 0 && (
            <ul className="mt-4 space-y-1.5">
              {p.highlights.map((h) => (
                <li key={h} className="flex items-start gap-2 text-sm">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  {h}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-6 space-y-3 md:mt-auto md:pt-6">
            {soldOut ? (
              <p className="rounded-xl bg-stone-100 py-3 text-center text-sm font-semibold text-stone-500">
                Sold out
              </p>
            ) : p.hasOptions ? (
              <Link href={`/products/${p.slug}`} className="btn btn-primary w-full py-3.5">
                Choose size or colour <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <div className="flex items-center gap-3">
                <QtyStepper value={qty} onChange={setQty} max={Math.max(1, p.stock)} />
                <button
                  type="button"
                  className={`btn flex-1 py-3.5 ${added ? "bg-mint text-white" : "btn-primary"}`}
                  onClick={() => {
                    add(p.slug, qty);
                    setAdded(true);
                    setTimeout(onClose, 650);
                  }}
                >
                  {added ? (
                    <>
                      <Check className="h-5 w-5" /> Added
                    </>
                  ) : (
                    <>
                      <ShoppingCart className="h-5 w-5" /> Add to cart
                    </>
                  )}
                </button>
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <Link
                href={`/products/${p.slug}`}
                className="inline-flex items-center gap-1 text-sm font-semibold text-ink hover:text-brand-600"
              >
                View full details <ArrowRight className="h-4 w-4" />
              </Link>
              <WishlistButton
                slug={p.slug}
                withLabel
                className="rounded-full px-3 py-2 hover:bg-ink/5"
              />
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
