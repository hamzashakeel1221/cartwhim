"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { emptyOverlay, mergeCatalog, type CatalogOverlay, type Product } from "@/lib/catalog";

type CatalogState = {
  products: Product[];
  getProduct: (slug: string) => Product | undefined;
  loaded: boolean;
};

const CatalogContext = createContext<CatalogState | null>(null);

// Gives client components (cart, search, wishlist...) the full catalog: built-in products plus the ones added in the admin.
// The admin products are fetched from /api/catalog after the page loads rather than embedded in every page:
// with about 1,000 products that made each page too slow to render on the Workers free plan.
export function CatalogProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [overlay, setOverlay] = useState<CatalogOverlay>(emptyOverlay);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/catalog")
      .then((r) => (r.ok ? (r.json() as Promise<CatalogOverlay>) : null))
      .then((o) => {
        if (alive && o) setOverlay(o);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  const value = useMemo<CatalogState>(() => {
    const products = mergeCatalog(overlay);
    const bySlug = new Map(products.map((p) => [p.slug, p]));
    return { products, getProduct: (slug) => bySlug.get(slug), loaded };
  }, [overlay, loaded]);
  return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>;
}

export function useCatalog() {
  const ctx = useContext(CatalogContext);
  if (!ctx) throw new Error("useCatalog must be used inside CatalogProvider");
  return ctx;
}
