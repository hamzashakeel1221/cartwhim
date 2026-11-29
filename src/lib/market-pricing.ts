import "server-only";
import { db } from "./db";
import { getHhcProducts, parseHhcSku, type HhcProduct } from "./hhc";
import { profitFor, wasPriceFor } from "./pricing";
import { invalidateCatalog } from "./product-store";

// Market pricing: sell every HHC product Rs 50 under the market price.
//
// "Market price" is the selling price HHC suggests for the product (salePrice in HHC's API), which HHC sets from what
// the product sells for in Pakistan. HHC has no suggested price per option, so an option's market price is the
// product's market price plus the option's extra cost (an option that costs Rs 100 more to buy is Rs 100 more on the market).
//
// The new price is market − Rs 50, rounded DOWN to end in 9 (so it is always at least Rs 50 under the market).
// Prices are only lowered. Each change is checked against the profit policy in lib/pricing.ts:
//   ok           the profit still meets the policy: changed when you press Apply
//   belowPolicy  still a profit, but less than the policy: changed only if you tick "also apply these"
//   loss         the new price would not cover HHC's cost: never changed

export const MARKET_GAP = 50;

/** Largest price ending in 9 that is not above n, e.g. 1158 → 1149. */
export const endIn9Down = (n: number) => Math.floor((n + 1) / 10) * 10 - 1;

export type RepriceStatus = "ok" | "belowPolicy" | "loss" | "alreadyLower" | "noMarket";

export type RepriceLine = {
  slug: string;
  variantId: string | null; // null = the product itself (no options)
  name: string;
  cost: number;
  market: number | null;
  price: number; // current price
  newPrice: number | null;
  profit: number | null; // at the new price
  policyProfit: number;
  status: RepriceStatus;
};

type ProductRow = { slug: string; name: string; supplier_sku: string | null; cost: number | null; price: number };
type VariantRow = { product_slug: string; id: string; name: string; cost: number | null; price: number };

function judge(cost: number, price: number, market: number | null): Pick<RepriceLine, "newPrice" | "profit" | "policyProfit" | "status"> {
  const policyProfit = profitFor(cost);
  if (!market || market <= 0) return { newPrice: null, profit: null, policyProfit, status: "noMarket" };
  const newPrice = endIn9Down(market - MARKET_GAP);
  if (newPrice >= price) return { newPrice: null, profit: price - cost, policyProfit, status: "alreadyLower" };
  const profit = newPrice - cost;
  const status: RepriceStatus = profit <= 0 ? "loss" : profit < policyProfit ? "belowPolicy" : "ok";
  return { newPrice, profit, policyProfit, status };
}

/** Works out the new price of every HHC product and option. Changes nothing. */
export async function planMarketPrices(): Promise<RepriceLine[]> {
  const d = await db();
  const [prods, vars] = await d.batch([
    d.prepare(`SELECT slug, name, supplier_sku, cost, price FROM products WHERE supplier = 'hhc'`),
    d.prepare(`SELECT v.product_slug, v.id, v.name, v.cost, v.price FROM product_variants v JOIN products p ON p.slug = v.product_slug
               WHERE p.supplier = 'hhc' AND v.active = 1`),
  ]);
  const products = (prods.results as ProductRow[]).map((p) => ({ ...p, ref: parseHhcSku(p.supplier_sku) })).filter((p) => p.ref);
  const hhc = new Map<number, HhcProduct>((await getHhcProducts(products.map((p) => p.ref!.productId))).map((p) => [p.id, p]));
  const optionsOf = new Map<string, VariantRow[]>();
  for (const v of vars.results as VariantRow[]) optionsOf.set(v.product_slug, [...(optionsOf.get(v.product_slug) ?? []), v]);

  const lines: RepriceLine[] = [];
  for (const p of products) {
    const h = hhc.get(p.ref!.productId);
    const market = h && h.salePrice > 0 ? Math.round(h.salePrice) : null;
    const base = h ? Math.round(h.wholesalePrice) : null;
    const options = optionsOf.get(p.slug);
    if (options?.length) {
      for (const v of options) {
        const cost = v.cost ?? p.cost ?? 0;
        const vMarket = market && base != null ? market + Math.max(0, cost - base) : null;
        lines.push({ slug: p.slug, variantId: v.id, name: `${p.name} · ${v.name}`, cost, market: vMarket, price: v.price, ...judge(cost, v.price, vMarket) });
      }
    } else {
      // Single products linked to one HHC option: that option's own cost decides the extra.
      const cost = p.cost ?? 0;
      const pMarket = market && base != null ? market + Math.max(0, cost - base) : null;
      lines.push({ slug: p.slug, variantId: null, name: p.name, cost, market: pMarket, price: p.price, ...judge(cost, p.price, pMarket) });
    }
  }
  return lines;
}

/** Applies the plan: "ok" lines always, "belowPolicy" lines only when asked, "loss" lines never. */
export async function applyMarketPrices(includeBelowPolicy: boolean) {
  const lines = (await planMarketPrices()).filter((l) => l.newPrice != null && (l.status === "ok" || (includeBelowPolicy && l.status === "belowPolicy")));
  const d = await db();
  const now = new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  const withOptions = new Set<string>();
  for (const l of lines) {
    const price = l.newPrice!;
    if (l.variantId) {
      withOptions.add(l.slug);
      stmts.push(d.prepare(`UPDATE product_variants SET price = ?, compare_at = ?, updated_at = ? WHERE product_slug = ? AND id = ?`).bind(price, wasPriceFor(price), now, l.slug, l.variantId));
    } else {
      stmts.push(d.prepare(`UPDATE products SET price = ?, compare_at = ?, updated_at = ? WHERE slug = ?`).bind(price, wasPriceFor(price), now, l.slug));
    }
  }
  // Products with options show their lowest in-stock option price ("from").
  for (const slug of withOptions) {
    stmts.push(
      d.prepare(
        `UPDATE products SET price = COALESCE((SELECT MIN(price) FROM product_variants WHERE product_slug = ?1 AND active = 1 AND stock > 0), price),
           compare_at = COALESCE((SELECT compare_at FROM product_variants WHERE product_slug = ?1 AND active = 1 AND stock > 0 ORDER BY price LIMIT 1), compare_at),
           updated_at = ?2 WHERE slug = ?1`,
      ).bind(slug, now),
    );
  }
  for (let i = 0; i < stmts.length; i += 100) await d.batch(stmts.slice(i, i + 100));
  invalidateCatalog();
  return { changed: lines.length, products: new Set(lines.map((l) => l.slug)).size };
}
