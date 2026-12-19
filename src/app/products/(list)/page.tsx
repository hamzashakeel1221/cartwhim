import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SearchX, X } from "lucide-react";
import { ProductGrid } from "@/components/product-grid";
import { Pager, pageOf } from "@/components/pager";
import { SortSelect } from "@/components/sort-select";
import { StoreEmpty } from "@/components/store-empty";
import { categories, getCategory } from "@/lib/catalog";
import { getCatalog } from "@/lib/product-store";
import { sortProducts } from "@/lib/sorting";

type SP = Promise<{
  q?: string;
  category?: string;
  sort?: string;
  tag?: string;
  price?: string;
  page?: string;
}>;

const priceBands: Record<string, { label: string; min: number; max: number }> = {
  "under-1500": { label: "Under Rs. 1,500", min: 0, max: 1499 },
  "1500-3500": { label: "Rs. 1,500 to 3,500", min: 1500, max: 3500 },
  "over-3500": { label: "Over Rs. 3,500", min: 3501, max: Infinity },
};

/** The search heading when there is a search, "Today's deals" for the deals tag, otherwise the fallback. */
function listTitle(search: string | undefined, tag: string | undefined, fallback: string) {
  if (search) return search;
  return tag === "deal" ? "Today's deals" : fallback;
}

export async function generateMetadata({ searchParams }: { searchParams: SP }): Promise<Metadata> {
  const sp = await searchParams;
  const filtered = Object.values(sp).some(Boolean);
  return {
    title: listTitle(
      sp.q && `Search results for "${sp.q}"`,
      sp.tag,
      "Shop all products online in Pakistan",
    ),
    description:
      "Browse every product at CartWhim. Best prices in Pakistan with Cash on Delivery and fast delivery.",
    alternates: { canonical: "/products" },
    // Search results and filtered views are not indexed, to avoid duplicate pages in Google.
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function ProductsPage({ searchParams }: Readonly<{ searchParams: SP }>) {
  const { q = "", category, sort, tag, price, page } = await searchParams;
  const products = await getCatalog();
  const cat = category ? getCategory(category) : undefined;
  const band = price ? priceBands[price] : undefined;
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);

  const list = sortProducts(
    products.filter((p) => {
      if (cat && p.category !== cat.slug) return false;
      if (tag && !p.tags?.includes(tag as "deal")) return false;
      if (band && (p.price < band.min || p.price > band.max)) return false;
      if (words.length) {
        const hay = `${p.name} ${p.description} ${getCategory(p.category)?.name}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      }
      return true;
    }),
    sort,
  );

  const paged = pageOf(list, page);
  const title = listTitle(
    words.length ? `Results for “${q}”` : "",
    tag,
    cat?.name ?? "All products",
  );
  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      q: q || undefined,
      category,
      sort,
      tag,
      price,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const s = next.toString();
    return s ? `/products?${s}` : "/products";
  };
  // The filters in use, each with a link that removes just that one.
  const active = [
    q && { label: `“${q}”`, href: link({ q: undefined }) },
    cat && { label: cat.name, href: link({ category: undefined }) },
    tag === "deal" && { label: "Deals", href: link({ tag: undefined }) },
    band && { label: band.label, href: link({ price: undefined }) },
  ].filter((f): f is { label: string; href: string } => Boolean(f));
  const chip = (on: boolean) =>
    `whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition ${on ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-line hover:ring-stone-400"}`;

  return (
    <div className="container-x pt-6">
      <nav aria-label="Breadcrumb" className="text-sm text-stone-500">
        <Link href="/" className="hover:text-ink">
          Home
        </Link>{" "}
        / <span className="text-ink">{title}</span>
      </nav>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-1 text-sm text-stone-500">
            {list.length} {list.length === 1 ? "product" : "products"}
          </p>
        </div>
        <Suspense fallback={null}>
          <SortSelect />
        </Suspense>
      </div>

      <div className="-mx-4 mt-5 flex scrollbar-none gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
        <Link href={link({ category: undefined, tag: undefined })} className={chip(!cat && !tag)}>
          All
        </Link>
        <Link
          href={link({ tag: tag === "deal" ? undefined : "deal" })}
          className={chip(tag === "deal")}
        >
          Deals
        </Link>
        {categories.map((c) => (
          <Link
            key={c.slug}
            href={link({ category: cat?.slug === c.slug ? undefined : c.slug })}
            className={chip(cat?.slug === c.slug)}
          >
            {c.name}
          </Link>
        ))}
      </div>
      <div className="-mx-4 mt-2 flex scrollbar-none gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        {Object.entries(priceBands).map(([k, b]) => (
          <Link
            key={k}
            href={link({ price: price === k ? undefined : k })}
            className={`rounded-full px-3.5 py-2.5 text-xs font-semibold whitespace-nowrap transition lg:py-1.5 ${price === k ? "bg-brand-500 text-white" : "bg-brand-50 text-brand-700 hover:bg-brand-100"}`}
          >
            {b.label}
          </Link>
        ))}
      </div>

      {active.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-stone-500">Filtered by</span>
          {active.map((f) => (
            <Link
              key={f.label}
              href={f.href}
              className="inline-flex items-center gap-1.5 rounded-full bg-ink/5 py-1.5 pr-2.5 pl-3.5 font-medium text-ink transition hover:bg-ink/10"
              aria-label={`Remove filter: ${f.label}`}
            >
              {f.label} <X className="h-3.5 w-3.5 text-stone-500" />
            </Link>
          ))}
          <Link
            href={sort ? `/products?sort=${encodeURIComponent(sort)}` : "/products"}
            className="ml-1 font-semibold text-brand-600 underline-offset-4 hover:underline"
          >
            Clear all
          </Link>
        </div>
      )}

      {products.length === 0 && (
        <div className="mt-6">
          <StoreEmpty showHome />
        </div>
      )}
      {products.length > 0 && list.length > 0 && (
        <div className="mt-6">
          <ProductGrid list={paged.items} />
          <Pager
            current={paged.current}
            pages={paged.pages}
            href={(n) => link({ page: n > 1 ? String(n) : undefined })}
          />
        </div>
      )}
      {products.length > 0 && list.length === 0 && (
        <div className="mt-16 flex flex-col items-center text-center">
          <SearchX className="h-12 w-12 text-stone-300" />
          <p className="mt-4 text-lg font-semibold">No products found</p>
          <p className="mt-1 text-sm text-stone-500">Try a different word or remove a filter.</p>
          <Link href="/products" className="btn btn-dark mt-6">
            Browse all
          </Link>
        </div>
      )}
    </div>
  );
}
