import Link from "next/link";
import { CircleCheck, CircleDashed, Plus, Star, Wrench } from "lucide-react";
import { getCategory } from "@/lib/catalog";
import { formatPKR, plural } from "@/lib/format";
import { listAdminProducts, type AdminProductFilter } from "@/lib/product-store";
import { AdminNav } from "@/components/admin/admin-nav";
import { ApproveButton } from "@/components/admin/approve-button";
import { FilterTab, ProductSearchList } from "@/components/admin/product-search";
import { estimateProfit } from "@/lib/hhc-fees";
import { productSearchText } from "@/lib/admin-search";

export const metadata = { title: "Products (admin)", robots: { index: false } };
export const dynamic = "force-dynamic";

type Props = {
  searchParams: Promise<{
    customization?: string;
    shortlist?: string;
    approval?: string;
    q?: string;
  }>;
};

/** What each filter tab says above the list, and when nothing matches it. */
const FILTERS: Record<AdminProductFilter, { summary: string; empty: React.ReactNode }> = {
  customization: {
    summary: "products need customization.",
    empty: (
      <>
        No products are marked. Tick <b>Customization needed</b> when you edit a product and it
        shows up here.
      </>
    ),
  },
  shortlisted: {
    summary: "products shortlisted.",
    empty: (
      <>
        No products are marked. Tick <b>Shortlisted</b> when you edit a product and it shows up
        here.
      </>
    ),
  },
  approved: {
    summary: "products approved for the store.",
    empty: (
      <>
        No products are approved yet, so the store shows no products. Press <b>Approve</b> on a
        product to show it in the store.
      </>
    ),
  },
  unapproved: {
    summary: "products not approved (hidden from the store).",
    empty: <>Every product is approved.</>,
  },
};

function pickFilter(q: {
  customization?: string;
  shortlist?: string;
  approval?: string;
}): AdminProductFilter | undefined {
  if (q.customization === "1") return "customization";
  if (q.shortlist === "1") return "shortlisted";
  if (q.approval === "approved") return "approved";
  if (q.approval === "unapproved") return "unapproved";
  return undefined;
}

export default async function AdminProducts({ searchParams }: Readonly<Props>) {
  const params = await searchParams;
  const filter = pickFilter(params);
  const { ready, products } = await listAdminProducts({ filter });
  const tab = (on: boolean) =>
    `rounded-full px-3.5 py-1.5 text-sm font-semibold ${on ? "bg-ink text-white" : "bg-white text-stone-600 ring-1 ring-stone-200 hover:text-ink"}`;
  return (
    <div className="container-x pt-10">
      <AdminNav active="products" />
      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Products</h1>
          <p className="mt-1 text-sm text-stone-500">
            {products.length} {filter ? FILTERS[filter].summary : "products."}
            {!filter &&
              ` ${products.filter((p) => p.approved).length} approved for the store.`}{" "}
            Only approved products are shown to customers. Add photos to any product; with 3 or
            more, its page gets the 3D scroll animation.
          </p>
        </div>
        {ready && (
          <Link href="/admin/products/new" className="btn btn-primary">
            <Plus className="h-5 w-5" /> Add product
          </Link>
        )}
      </div>
      {ready && (
        <div className="mt-5 flex flex-wrap gap-2" aria-label="Filter products">
          <FilterTab params="" active={!filter} className={tab(!filter)}>
            All products
          </FilterTab>
          <FilterTab
            params="customization=1"
            active={filter === "customization"}
            className={tab(filter === "customization")}
          >
            <Wrench className="mr-1 inline h-4 w-4" />
            Customization needed
          </FilterTab>
          <FilterTab
            params="shortlist=1"
            active={filter === "shortlisted"}
            className={tab(filter === "shortlisted")}
          >
            <Star className="mr-1 inline h-4 w-4" />
            Shortlist
          </FilterTab>
          <FilterTab
            params="approval=approved"
            active={filter === "approved"}
            className={tab(filter === "approved")}
          >
            <CircleCheck className="mr-1 inline h-4 w-4" />
            Approved (in store)
          </FilterTab>
          <FilterTab
            params="approval=unapproved"
            active={filter === "unapproved"}
            className={tab(filter === "unapproved")}
          >
            <CircleDashed className="mr-1 inline h-4 w-4" />
            Not approved
          </FilterTab>
        </div>
      )}
      {filter && ready && products.length === 0 && (
        <p className="mt-6 rounded-2xl bg-white px-4 py-3 text-sm text-stone-500 ring-1 ring-stone-200/70">
          {FILTERS[filter].empty}
        </p>
      )}
      {!ready && (
        <p className="mt-6 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The database has not been updated yet, so adding products is switched off. Run{" "}
          <code className="rounded bg-white px-1.5 py-0.5">npm run db:migrate:remote</code> once,
          then reload this page.
        </p>
      )}
      {(ready || products.length > 0) && (
        <ProductSearchList
          initialQuery={params.q ?? ""}
          rows={products.map((p) => ({
            key: p.slug,
            text: productSearchText({ ...p, category: getCategory(p.category)?.name }),
            node: (
              <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                {p.thumbs?.[0] || p.images?.[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={p.thumbs?.[0] ?? p.images![0]}
                    alt=""
                    loading="lazy"
                    className="h-12 w-12 rounded-lg object-contain ring-1 ring-stone-200"
                  />
                ) : (
                  <span className="grid h-12 w-12 place-items-center rounded-lg bg-stone-100 text-xs text-stone-400">
                    No photo
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{p.name}</p>
                  <p className="text-xs text-stone-500">
                    {getCategory(p.category)?.name} · {formatPKR(p.price)}
                    {finalProfit(p) != null && (
                      <>
                        {" "}
                        ·{" "}
                        <span
                          className={`font-semibold ${finalProfit(p)! > 0 ? "text-emerald-700" : "text-red-600"}`}
                        >
                          Final profit {formatPKR(finalProfit(p)!)}
                        </span>
                      </>
                    )}{" "}
                    · {plural(p.photoCount, "photo")}
                    {p.videoCount ? ` · ${plural(p.videoCount, "video")}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
                  {p.approved ? (
                    <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-800">
                      In store
                    </span>
                  ) : (
                    <span className="rounded-full bg-stone-200 px-2.5 py-1 text-stone-700">
                      Not approved
                    </span>
                  )}
                  <span
                    className={`rounded-full px-2.5 py-1 ${p.fromAdmin ? "bg-brand-50 text-brand-700" : "bg-stone-100 text-stone-600"}`}
                  >
                    {p.fromAdmin ? "Added here" : "Built-in"}
                  </span>
                  {p.photoCount >= 3 && p.scroll3d !== false && (
                    <span className="rounded-full bg-ink px-2.5 py-1 text-white">3D</span>
                  )}
                  {p.needsCustomization && (
                    <span className="rounded-full bg-violet-100 px-2.5 py-1 text-violet-800">
                      Customization needed
                    </span>
                  )}
                  {p.shortlisted && (
                    <span className="rounded-full bg-sky-100 px-2.5 py-1 text-sky-800">
                      Shortlisted
                    </span>
                  )}
                  {!p.published && (
                    <span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-800">
                      Hidden
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-sm font-semibold">
                  {ready && <ApproveButton slug={p.slug} name={p.name} approved={p.approved} />}
                  {ready && (
                    <Link href={`/admin/products/${p.slug}`} className="text-brand-600">
                      {p.fromAdmin ? "Edit" : "Photos & videos"}
                    </Link>
                  )}
                  {p.published && p.approved && (
                    <Link href={`/products/${p.slug}`} className="text-stone-500">
                      View
                    </Link>
                  )}
                </div>
              </div>
            ),
          }))}
        />
      )}
    </div>
  );
}

/** Profit after every estimated HHC deduction (lib/hhc-fees.ts); only for HHC products with a known cost. */
function finalProfit(p: { supplier: string; cost?: number | null; price: number }): number | null {
  return p.supplier === "hhc" && p.cost ? estimateProfit(p.price, p.cost).profit : null;
}
