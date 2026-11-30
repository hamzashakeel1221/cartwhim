import "server-only";
import { db } from "./db";
import { hhcCostAndStock, hhcSku, type HhcProduct } from "./hhc";
import { priceFor, profitFor, wasPriceFor } from "./pricing";
import { parseOptionName, shortOptionNames, type Variant } from "./variant-options";

// Product options live in D1 (migrations/0008_variants.sql). Every read returns [] if the table is missing,
// so the store keeps working in the gap between a deploy and its migration.

export type VariantRecord = Variant & { supplierSku?: string; cost?: number; active: boolean };

type Row = {
  product_slug: string;
  id: string;
  position: number;
  name: string;
  size: string | null;
  color: string | null;
  supplier_sku: string | null;
  cost: number | null;
  price: number;
  compare_at: number | null;
  stock: number;
  image_url: string | null;
  active: number;
};

const toRecord = (r: Row): VariantRecord => ({
  id: r.id,
  name: r.name,
  size: r.size ?? undefined,
  color: r.color ?? undefined,
  price: r.price,
  compareAt: r.compare_at ?? undefined,
  stock: r.stock,
  image: r.image_url ?? undefined,
  supplierSku: r.supplier_sku ?? undefined,
  cost: r.cost ?? undefined,
  active: r.active === 1,
});

/** What the browser may see of an option (no cost, no supplier code). */
export const publicVariant = (v: VariantRecord): Variant => ({
  id: v.id,
  name: v.name,
  size: v.size,
  color: v.color,
  price: v.price,
  compareAt: v.compareAt,
  stock: v.stock,
  image: v.image,
});

/** The active options of a product, in order. */
export async function listVariants(slug: string): Promise<VariantRecord[]> {
  try {
    const { results } = await (
      await db()
    )
      .prepare(
        `SELECT * FROM product_variants WHERE product_slug = ? AND active = 1 ORDER BY position, id`,
      )
      .bind(slug)
      .all<Row>();
    return results.map(toRecord);
  } catch {
    return [];
  }
}

/** Slugs of products that have options, so product cards send shoppers to the page to choose one. */
export async function slugsWithVariants(): Promise<Set<string>> {
  try {
    const { results } = await (
      await db()
    )
      .prepare(
        `SELECT product_slug FROM product_variants WHERE active = 1 GROUP BY product_slug HAVING COUNT(*) > 1`,
      )
      .all<{ product_slug: string }>();
    return new Set(results.map((r) => r.product_slug));
  } catch {
    return new Set();
  }
}

/**
 * Saves every option HHC has for a variable product (adding new ones, refreshing cost and stock, and turning off
 * the ones HHC dropped), then sets the product's own price, stock and supplier code from them.
 * Prices you already have for an option are kept; new options are priced by the profit policy (lib/pricing.ts).
 * Returns the number of active options.
 */
export async function saveHhcVariants(
  slug: string,
  p: HhcProduct,
): Promise<{ options: number; inStock: number }> {
  const d = await db();
  const now = new Date().toISOString();
  const { results: had } = await d
    .prepare(`SELECT * FROM product_variants WHERE product_slug = ?`)
    .bind(slug)
    .all<Row>();
  const old = new Map(had.map((r) => [r.id, r]));
  const vars = (p.variations ?? []).filter((v) => v.status === 1);
  const short = shortOptionNames(vars.map((v) => v.name));
  const stmts: D1PreparedStatement[] = [];
  const kept = new Set<string>();
  let minPrice = Infinity;
  let minCost = Infinity;
  let stockSum = 0;
  let inStock = 0;
  vars.forEach((v, i) => {
    const id = `v${v.id}`;
    kept.add(id);
    const { cost, stock, available } = hhcCostAndStock(p, v.id);
    const prev = old.get(id);
    const price = prev?.price ?? priceFor(cost);
    const compareAt = prev ? prev.compare_at : wasPriceFor(price);
    const label = short[i];
    const { size, color } = parseOptionName(label);
    const s = available ? stock : 0;
    if (s > 0) {
      inStock++;
      minPrice = Math.min(minPrice, price);
      minCost = Math.min(minCost, cost);
    }
    stockSum += s;
    stmts.push(
      d
        .prepare(
          `INSERT INTO product_variants (product_slug, id, position, name, size, color, supplier_sku, cost, price, compare_at, stock, image_url, active, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
         ON CONFLICT (product_slug, id) DO UPDATE SET position = excluded.position, name = excluded.name, size = excluded.size, color = excluded.color,
           supplier_sku = excluded.supplier_sku, cost = excluded.cost, stock = excluded.stock, image_url = excluded.image_url, active = 1, updated_at = excluded.updated_at`,
        )
        .bind(
          slug,
          id,
          i,
          label.slice(0, 120),
          size ?? null,
          color ?? null,
          hhcSku(p.id, v.id),
          cost,
          price,
          compareAt ?? null,
          s,
          v.product_thumbnail && /^https:\/\//.test(v.product_thumbnail)
            ? v.product_thumbnail
            : null,
          now,
        ),
    );
  });
  for (const id of old.keys())
    if (!kept.has(id))
      stmts.push(
        d
          .prepare(
            `UPDATE product_variants SET active = 0, stock = 0, updated_at = ? WHERE product_slug = ? AND id = ?`,
          )
          .bind(now, slug, id),
      );
  // The product row: HHC product code without a variation (the option carries it), lowest in-stock price ("from"), total stock.
  if (inStock > 0) {
    stmts.push(
      d
        .prepare(
          `UPDATE products SET supplier_sku = ?, price = ?, compare_at = ?, cost = ?, stock = ?, updated_at = ? WHERE slug = ?`,
        )
        .bind(hhcSku(p.id), minPrice, wasPriceFor(minPrice), minCost, stockSum, now, slug),
    );
  } else {
    stmts.push(
      d
        .prepare(`UPDATE products SET supplier_sku = ?, stock = 0, updated_at = ? WHERE slug = ?`)
        .bind(hhcSku(p.id), now, slug),
    );
  }
  for (let i = 0; i < stmts.length; i += 50) await d.batch(stmts.slice(i, i + 50));
  return { options: vars.length, inStock };
}

/**
 * Refresh cost and stock of every option from HHC (used by the HHC sync), in a few database calls.
 * `hhcFor(slug)` gives the HHC product for a store product (undefined when HHC no longer lists it).
 * Returns, per product, the new total stock and whether an option's profit fell under the policy.
 */
export async function syncAllVariantStock(
  hhcFor: (slug: string) => HhcProduct | undefined,
): Promise<Map<string, { stock: number; lossMaking: boolean }>> {
  const d = await db();
  const now = new Date().toISOString();
  const { results } = await d.prepare(`SELECT * FROM product_variants WHERE active = 1`).all<Row>();
  const out = new Map<string, { stock: number; lossMaking: boolean }>();
  const stmts = results.map((r) => {
    const p = hhcFor(r.product_slug);
    const vid = Number(/-v(\d+)$/.exec(r.supplier_sku ?? "")?.[1]);
    const s = p && vid ? hhcCostAndStock(p, vid) : null;
    const st = s?.available ? s.stock : 0;
    const agg = out.get(r.product_slug) ?? { stock: 0, lossMaking: false };
    agg.stock += st;
    if (s && st > 0 && r.price - s.cost < profitFor(s.cost)) agg.lossMaking = true; // profit fell under your policy
    out.set(r.product_slug, agg);
    return d
      .prepare(
        `UPDATE product_variants SET cost = COALESCE(?, cost), stock = ?, updated_at = ? WHERE product_slug = ? AND id = ?`,
      )
      .bind(s?.cost ?? null, st, now, r.product_slug, r.id);
  });
  for (let i = 0; i < stmts.length; i += 100) await d.batch(stmts.slice(i, i + 100));
  return out;
}

/** Set one option's price (and its struck-through price), then keep the product's "from" price in line. */
export async function setVariantPrice(slug: string, id: string, price: number) {
  const d = await db();
  const now = new Date().toISOString();
  await d.batch([
    d
      .prepare(
        `UPDATE product_variants SET price = ?, compare_at = ?, updated_at = ? WHERE product_slug = ? AND id = ?`,
      )
      .bind(price, wasPriceFor(price), now, slug, id),
    d
      .prepare(
        `UPDATE products SET price = COALESCE((SELECT MIN(price) FROM product_variants WHERE product_slug = ?1 AND active = 1 AND stock > 0), price),
         updated_at = ?2 WHERE slug = ?1`,
      )
      .bind(slug, now),
  ]);
}
