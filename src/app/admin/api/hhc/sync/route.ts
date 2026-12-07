import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { getHhcProducts, hhcCostAndStock, HhcError, parseHhcSku } from "@/lib/hhc";
import { profitFor } from "@/lib/pricing";
import { listSupplierProducts, updateCostAndStock } from "@/lib/product-store";
import { syncAllVariantStock } from "@/lib/variants";
import { log } from "@/lib/log";

type Linked = Awaited<ReturnType<typeof listSupplierProducts>>[number] & {
  ref: NonNullable<ReturnType<typeof parseHhcSku>>;
};
type HhcProduct = Awaited<ReturnType<typeof getHhcProducts>>[number];
type Check = { cost: number; stock: number; unavailable: boolean; lossMaking: boolean };

/** New cost and stock for one linked product, and whether it is sold out or under the profit policy. */
function check(
  l: Linked,
  p: HhcProduct | undefined,
  options: { stock: number; lossMaking: boolean } | undefined,
): Check {
  // Products with sizes or colours: each option has its own cost and stock; the product shows their total.
  if (options)
    return {
      cost: l.cost ?? 0,
      stock: options.stock,
      unavailable: options.stock === 0,
      lossMaking: options.lossMaking,
    };
  if (!p) return { cost: l.cost ?? 0, stock: 0, unavailable: true, lossMaking: false };
  const { cost, stock, available } = hhcCostAndStock(p, l.ref.variationId);
  return {
    cost,
    stock: available ? stock : 0,
    unavailable: !available,
    lossMaking: l.price - cost < profitFor(cost), // profit fell under your policy (lib/pricing.ts)
  };
}

// Refresh cost and stock of every product imported from HHC. Prices you set are never changed;
// products whose HHC cost has risen to or above your price are reported so you can reprice them.
export async function POST(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  try {
    const linked = (await listSupplierProducts("hhc"))
      .map((l) => ({ ...l, ref: parseHhcSku(l.supplierSku) }))
      .filter((l): l is Linked => Boolean(l.ref));
    const hhc = new Map(
      (await getHhcProducts(linked.map((l) => l.ref.productId))).map((p) => [p.id, p]),
    );
    const refOf = new Map(linked.map((l) => [l.slug, l.ref.productId]));
    const withOptions = await syncAllVariantStock((slug) =>
      refOf.has(slug) ? hhc.get(refOf.get(slug)!) : undefined,
    ).catch(() => new Map());
    const checks = linked.map((l) => ({
      slug: l.slug,
      ...check(l, hhc.get(l.ref.productId), withOptions.get(l.slug)),
    }));
    await updateCostAndStock(checks.map(({ slug, cost, stock }) => ({ slug, cost, stock })));
    return NextResponse.json({
      checked: linked.length,
      unavailable: checks.filter((c) => c.unavailable).map((c) => c.slug),
      lossMaking: checks.filter((c) => c.lossMaking).map((c) => c.slug),
    });
  } catch (e) {
    log.error("hhc.sync_failed", e);
    return NextResponse.json(
      { error: e instanceof HhcError ? e.message : "Sync failed" },
      { status: e instanceof HhcError ? e.status : 500 },
    );
  }
}
