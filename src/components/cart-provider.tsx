"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import type { Product } from "@/lib/catalog";
import { useCatalog } from "./catalog-provider";
import { shippingFor } from "@/lib/store-config";

// variant: the size / colour chosen on the product page, saved with its price and stock at that moment
// (the server rebuilds the order from the database anyway, so a stale price here is never charged).
export type CartVariant = { id: string; name: string; price: number; stock: number };
export type CartLine = { slug: string; qty: number; variant?: CartVariant };
// key: one line per product and option. product: price and stock are the chosen option's.
type Line = CartLine & { key: string; product: Product; variantName?: string };

export const lineKey = (slug: string, variantId?: string) =>
  variantId ? `${slug}~${variantId}` : slug;
const keyOf = (l: CartLine) => lineKey(l.slug, l.variant?.id);

type CartState = {
  lines: Line[];
  count: number;
  subtotal: number;
  shipping: number;
  total: number;
  ready: boolean;
  add: (slug: string, qty?: number, opts?: { openDrawer?: boolean; variant?: CartVariant }) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  setQty: (key: string, qty: number) => void; // key: the line's `key`
  remove: (key: string) => void;
  clear: () => void;
  toast: string | null;
};

const CartContext = createContext<CartState | null>(null);
const KEY = "cartwhim-cart-v1";

export function CartProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const { getProduct, loaded } = useCatalog();
  const router = useRouter();
  const [raw, setRaw] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Taps on a product added in the admin that arrive before /api/catalog has loaded: replayed once it has.
  const pending = useRef<Parameters<CartState["add"]>[]>([]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) setRaw(JSON.parse(saved));
    } catch {}
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(KEY, JSON.stringify(raw));
    } catch {}
  }, [raw, ready]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const add = useCallback(
    (slug: string, qty = 1, opts?: { openDrawer?: boolean; variant?: CartVariant }) => {
      const p = getProduct(slug);
      if (!p) {
        if (!loaded) pending.current.push([slug, qty, opts]);
        return;
      }
      const variant = opts?.variant;
      // Size / colour has to be chosen on the product page: go there (or scroll to the choices if already there).
      if (p.hasOptions && !variant) {
        setDrawerOpen(false);
        const here = typeof location !== "undefined" && location.pathname === `/products/${slug}`;
        const el = here ? document.getElementById("product-options") : null;
        if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
        else router.push(`/products/${slug}`);
        return;
      }
      const max = variant?.stock ?? p.stock;
      const key = lineKey(slug, variant?.id);
      setRaw((prev) => {
        if (prev.some((l) => keyOf(l) === key))
          return prev.map((l) =>
            keyOf(l) === key
              ? { ...l, variant: variant ?? l.variant, qty: Math.min(l.qty + qty, max) }
              : l,
          );
        return [...prev, { slug, qty: Math.min(qty, max), ...(variant ? { variant } : {}) }];
      });
      if (opts?.openDrawer) setDrawerOpen(true);
      else {
        const option = variant ? ` (${variant.name})` : "";
        setToast(`${p.name}${option} added to cart`);
      }
    },
    [getProduct, loaded, router],
  );

  useEffect(() => {
    if (!loaded || !pending.current.length) return;
    const queued = pending.current;
    pending.current = [];
    for (const args of queued) add(...args);
  }, [loaded, add]);

  const setQty = useCallback(
    (key: string, qty: number) => {
      setRaw((prev) =>
        qty <= 0
          ? prev.filter((l) => keyOf(l) !== key)
          : prev.map((l) =>
              keyOf(l) === key
                ? { ...l, qty: Math.min(qty, l.variant?.stock ?? getProduct(l.slug)?.stock ?? qty) }
                : l,
            ),
      );
    },
    [getProduct],
  );

  const remove = useCallback(
    (key: string) => setRaw((prev) => prev.filter((l) => keyOf(l) !== key)),
    [],
  );
  const clear = useCallback(() => setRaw([]), []);

  const value = useMemo<CartState>(() => {
    const lines = raw
      .map((l): Line | null => {
        const p = getProduct(l.slug);
        if (!p) return null;
        // A product that got options after it was added to the cart needs one chosen on its page first.
        if (p.hasOptions && !l.variant) return null;
        const product = l.variant
          ? { ...p, price: l.variant.price, stock: l.variant.stock, compareAt: undefined }
          : p;
        return { ...l, key: keyOf(l), product, variantName: l.variant?.name };
      })
      .filter((l): l is Line => Boolean(l));
    const subtotal = lines.reduce((s, l) => s + l.product.price * l.qty, 0);
    const shipping = shippingFor(subtotal);
    return {
      lines,
      subtotal,
      shipping,
      total: subtotal + shipping,
      ready: ready && loaded,
      toast,
      count: lines.reduce((s, l) => s + l.qty, 0),
      add,
      setQty,
      remove,
      clear,
      drawerOpen,
      setDrawerOpen,
    };
  }, [raw, ready, loaded, toast, add, setQty, remove, clear, drawerOpen, getProduct]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used inside CartProvider");
  return ctx;
}
