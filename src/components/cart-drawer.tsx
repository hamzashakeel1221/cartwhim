"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Plus, ShoppingBag, Trash2, Truck, X } from "lucide-react";
import { formatPKR } from "@/lib/format";
import { store } from "@/lib/store-config";
import { QtyStepper } from "./add-to-cart";
import { useCatalog } from "./catalog-provider";
import { useCart } from "./cart-provider";
import { ProductArt } from "./product-art";

export function CartDrawer() {
  const {
    drawerOpen: open,
    setDrawerOpen,
    lines,
    subtotal,
    shipping,
    total,
    setQty,
    remove,
    add,
  } = useCart();
  const path = usePathname();
  const { products } = useCatalog();

  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => setDrawerOpen(false), [path, setDrawerOpen]);
  // Keyboard and screen reader users land inside the cart when it opens, and back where they were when it closes.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => closeBtn.current?.focus({ preventScroll: true }), 60);
    return () => {
      clearTimeout(t);
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, setDrawerOpen]);

  const toFree = Math.max(0, store.shipping.freeOver - subtotal);
  const inCart = new Set(lines.map((l) => l.slug));
  const upsell = products.filter((p) => !inCart.has(p.slug) && p.price < 1600).slice(0, 3);

  return (
    <div
      className={`fixed inset-0 z-[60] ${open ? "" : "pointer-events-none"}`}
      aria-hidden={!open}
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close cart"
        onClick={() => setDrawerOpen(false)}
        className={`absolute inset-0 cursor-default bg-ink/40 backdrop-blur-[2px] transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
      />
      <dialog
        open
        inert={!open}
        aria-label="Shopping cart"
        className={`absolute inset-y-0 right-0 left-auto m-0 flex h-full max-h-none w-full max-w-md flex-col bg-stone-50 p-0 text-inherit transition-[translate,box-shadow] duration-300 ease-[cubic-bezier(.2,.8,.2,1)] ${open ? "translate-x-0 shadow-2xl" : "translate-x-full shadow-none"}`}
      >
        <div className="flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4">
          <h2 className="text-lg font-extrabold">
            Your cart{" "}
            {lines.length > 0 && (
              <span className="text-stone-400">({lines.reduce((s, l) => s + l.qty, 0)})</span>
            )}
          </h2>
          <button
            ref={closeBtn}
            onClick={() => setDrawerOpen(false)}
            className="tap-44 relative rounded-full p-2 hover:bg-stone-100"
            aria-label="Close cart"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!lines.length ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <span className="grid h-20 w-20 place-items-center rounded-full bg-brand-50 text-brand-500">
              <ShoppingBag className="h-9 w-9" />
            </span>
            <p className="mt-5 text-lg font-bold">Your cart is empty</p>
            <p className="mt-1 text-sm text-stone-500">
              Let&apos;s find something you&apos;ll love.
            </p>
            <Link href="/products" className="btn btn-primary mt-6">
              Start shopping
            </Link>
          </div>
        ) : (
          <>
            <div className="border-b border-stone-200 bg-white px-5 py-3">
              <p className="flex items-center gap-2 text-sm">
                <Truck className="h-4 w-4 text-brand-500" />
                {toFree > 0 ? (
                  <>
                    Add <b>{formatPKR(toFree)}</b> more for <b>free delivery</b>
                  </>
                ) : (
                  <b className="text-emerald-600">You&apos;ve unlocked free delivery 🎉</b>
                )}
              </p>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-stone-100">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-brand-500 to-rose-500 transition-all duration-500"
                  style={{ width: `${Math.min(100, (subtotal / store.shipping.freeOver) * 100)}%` }}
                />
              </div>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {lines.map(({ key, product, qty, variantName }) => (
                <div
                  key={key}
                  className="animate-slide-up flex gap-3 rounded-2xl bg-white p-3 ring-1 ring-line"
                >
                  <Link
                    href={`/products/${product.slug}`}
                    className="w-20 shrink-0 overflow-hidden rounded-xl ring-1 ring-line"
                  >
                    <ProductArt product={product} />
                  </Link>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex justify-between gap-2">
                      <div className="min-w-0">
                        <p className="line-clamp-2 text-sm font-semibold">{product.name}</p>
                        {variantName && (
                          <p className="mt-0.5 text-xs text-stone-500">{variantName}</p>
                        )}
                      </div>
                      <button
                        onClick={() => remove(key)}
                        className="tap-44 relative h-fit p-1 text-stone-400 hover:text-red-500"
                        aria-label={`Remove ${product.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-auto flex items-end justify-between pt-2">
                      <QtyStepper
                        value={qty}
                        max={product.stock}
                        onChange={(n) => setQty(key, n)}
                        small
                      />
                      <p className="font-extrabold">{formatPKR(product.price * qty)}</p>
                    </div>
                  </div>
                </div>
              ))}
              {upsell.length > 0 && (
                <div className="pt-3">
                  <p className="text-xs font-semibold tracking-wider text-stone-400 uppercase">
                    Add a little extra
                  </p>
                  <div className="mt-3 space-y-2">
                    {upsell.map((p) => (
                      <div
                        key={p.slug}
                        className="flex items-center gap-3 rounded-2xl bg-white p-2 ring-1 ring-line"
                      >
                        <div className="w-12 shrink-0 overflow-hidden rounded-lg ring-1 ring-line">
                          <ProductArt product={p} />
                        </div>
                        <p className="line-clamp-1 flex-1 text-sm">{p.name}</p>
                        <span className="text-sm font-semibold">{formatPKR(p.price)}</span>
                        <button
                          onClick={() => add(p.slug, 1, { openDrawer: true })}
                          className="tap-44 relative grid h-8 w-8 shrink-0 place-items-center rounded-full bg-ink text-white hover:bg-brand-500"
                          aria-label={`Add ${p.name}`}
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="border-t border-stone-200 bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
              <dl className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <dt className="text-stone-500">Subtotal</dt>
                  <dd className="font-semibold">{formatPKR(subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-stone-500">Delivery</dt>
                  <dd className="font-semibold">
                    {shipping ? (
                      formatPKR(shipping)
                    ) : (
                      <span className="text-emerald-600">Free</span>
                    )}
                  </dd>
                </div>
                <div className="flex justify-between pt-1 text-base">
                  <dt className="font-bold">Total</dt>
                  <dd className="font-extrabold">{formatPKR(total)}</dd>
                </div>
              </dl>
              <Link href="/checkout" className="btn btn-primary mt-4 w-full py-3.5 text-base">
                Checkout · Cash on Delivery
              </Link>
              <Link
                href="/cart"
                className="mt-2 block text-center text-sm font-semibold text-stone-500 hover:text-ink"
              >
                View full cart
              </Link>
            </div>
          </>
        )}
      </dialog>
    </div>
  );
}
