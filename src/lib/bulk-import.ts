import "server-only";
import passed from "@/data/passed-products.json";
import { db } from "./db";
import {
  getHhcProduct,
  getHhcProductBySlug,
  hhcCostAndStock,
  hhcSku,
  htmlToText,
  type HhcProduct,
} from "./hhc";
import {
  addImage,
  addLinked,
  hasBucket,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  MAX_VIDEOS,
  TARGET_4K,
} from "./media";
import { priceFor, wasPriceFor } from "./pricing";
import { createProduct, findSupplierProduct, invalidateCatalog } from "./product-store";
import { saveHhcVariants } from "./variants";

// Bulk import of the products that passed the product hunt (src/data/passed-products.json, best score first).
// Built by scripts/build-passed-list.py. The admin page calls importOne() for each product, a few at a time.

export type PassedProduct = {
  slug: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  score: number;
  hold?: string;
};
export const PASSED = passed as PassedProduct[];

export type BulkStatus = {
  source_slug: string;
  status: "done" | "skipped" | "failed";
  product_slug: string | null;
  photos: number;
  videos: number;
  message: string | null;
};

export async function bulkProgress(): Promise<BulkStatus[]> {
  const d = await db();
  const { results } = await d
    .prepare(`SELECT source_slug, status, product_slug, photos, videos, message FROM bulk_import`)
    .all<BulkStatus>();
  return results;
}

// mediaStats() reads every photo row, so it is kept in memory for a few minutes (the admin page asks for it repeatedly).
let statsMemo: { at: number; value: { photos: number; photos4k: number; videos: number } } | null =
  null;
const STATS_MS = 5 * 60_000;

/** Live numbers for the dashboard: photos and videos stored, and how many photos are 4K so far. */
export async function mediaStats() {
  if (statsMemo && Date.now() - statsMemo.at < STATS_MS) return statsMemo.value;
  const value = await readMediaStats();
  statsMemo = { at: Date.now(), value };
  return value;
}

async function readMediaStats() {
  const d = await db();
  const r = await d
    .prepare(
      `SELECT SUM(kind = 'image') AS photos,
              SUM(kind = 'image' AND r2_key IS NOT NULL AND ((r2_key_4k IS NOT NULL AND r2_key_4k != 'kept-original') OR MAX(COALESCE(width, 0), COALESCE(height, 0)) >= ${TARGET_4K})) AS photos4k,
              SUM(kind = 'video') AS videos
       FROM product_photos`,
    )
    .first<{ photos: number | null; photos4k: number | null; videos: number | null }>();
  return { photos: r?.photos ?? 0, photos4k: r?.photos4k ?? 0, videos: r?.videos ?? 0 };
}

async function record(s: BulkStatus) {
  const d = await db();
  await d
    .prepare(
      `INSERT INTO bulk_import (source_slug, status, product_slug, photos, videos, message, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (source_slug) DO UPDATE SET status = excluded.status, product_slug = excluded.product_slug, photos = excluded.photos,
         videos = excluded.videos, message = excluded.message, updated_at = excluded.updated_at`,
    )
    .bind(
      s.source_slug,
      s.status,
      s.product_slug,
      s.photos,
      s.videos,
      s.message,
      new Date().toISOString(),
    )
    .run();
  return s;
}

/** Every video link in HHC's product data, wherever HHC puts it. */
function videoUrls(p: unknown): string[] {
  const out = new Set<string>();
  const walk = (v: unknown, depth: number) => {
    if (depth > 4 || v == null) return;
    if (typeof v === "string") {
      if (/^https:\/\/\S+\.(mp4|mov|webm)(\?\S*)?$/i.test(v.trim())) out.add(v.trim());
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (typeof v === "object")
      Object.values(v as Record<string, unknown>).forEach((x) => walk(x, depth + 1));
  };
  walk(p, 0);
  return [...out];
}

async function copyImages(slug: string, urls: string[]) {
  let n = 0;
  for (const url of urls) {
    if (n >= MAX_PHOTOS) break;
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      if (Number(res.headers.get("content-length")) > MAX_PHOTO_BYTES) continue;
      const data = await res.arrayBuffer();
      // Saved byte for byte, exactly as HHC has it. The 4K version is added later by the upscale step.
      const added = await addImage(slug, data, { sourceUrl: url });
      if ("id" in added) n++;
    } catch (e) {
      console.warn("Could not copy photo", url, e);
    }
  }
  return n;
}

/** Import one passed product from HHC with all its photos and videos at original quality. Safe to call twice. */
async function photoCount(slug: string) {
  const d = await db();
  const r = await d
    .prepare(`SELECT COUNT(*) AS n FROM product_photos WHERE product_slug = ?`)
    .bind(slug)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

/** Copies HHC's photos (or links them when there is no R2 storage) and links HHC's videos. */
async function attachMedia(
  slug: string,
  p: HhcProduct,
  variation: { product_thumbnail?: string | null } | undefined,
) {
  const images = [
    variation?.product_thumbnail,
    p.product_thumbnail,
    ...(p.product_galleries ?? []),
  ].filter((u): u is string => typeof u === "string" && u.startsWith("https://"));
  let photos = 0;
  let videos = 0;
  if (await hasBucket()) photos = await copyImages(slug, [...new Set(images)]);
  // No R2 storage yet: link HHC's own photos at their original quality (copied into R2 later, for 4K).
  else
    for (const url of [...new Set(images)].slice(0, MAX_PHOTOS))
      if ("id" in (await addLinked(slug, "image", url))) photos++;
  // HHC's videos always stay on HHC's server, unchanged, so they never use storage.
  for (const url of videoUrls(p).slice(0, MAX_VIDEOS))
    if ("id" in (await addLinked(slug, "video", url))) videos++;
  invalidateCatalog();
  return { photos, videos };
}

/**
 * The saved result of a product that needs no more work: skipped, or done with photos.
 * A product that was already in the store but has no photos at all is looked at again, so it gets HHC's photos.
 */
async function finishedResult(sourceSlug: string): Promise<BulkStatus | null> {
  const d = await db();
  const prev = await d
    .prepare(`SELECT status, product_slug FROM bulk_import WHERE source_slug = ?`)
    .bind(sourceSlug)
    .first<{ status: string; product_slug: string | null }>();
  if (prev?.status !== "done" && prev?.status !== "skipped") return null;
  if (prev.status === "done" && prev.product_slug && (await photoCount(prev.product_slug)) === 0)
    return null;
  return (await d
    .prepare(
      `SELECT source_slug, status, product_slug, photos, videos, message FROM bulk_import WHERE source_slug = ?`,
    )
    .bind(sourceSlug)
    .first<BulkStatus>())!;
}

export async function importOne(sourceSlug: string): Promise<BulkStatus> {
  const row = PASSED.find((p) => p.slug === sourceSlug);
  const base = { source_slug: sourceSlug, product_slug: null, photos: 0, videos: 0 };
  if (!row) return { ...base, status: "failed", message: "Not in the passed list" };

  const finished = await finishedResult(sourceSlug);
  if (finished) return finished;

  const found = await getHhcProductBySlug(sourceSlug);
  if (!found)
    return record({ ...base, status: "skipped", message: "HHC no longer lists this product" });
  const p: HhcProduct | null = await getHhcProduct(found.id);
  if (!p)
    return record({ ...base, status: "skipped", message: "HHC no longer lists this product" });

  // Products with options (size, colour...) are imported with all their options; the shopper picks one.
  const options = p.type === "variable" ? (p.variations ?? []).filter((v) => v.status === 1) : [];
  if (p.type === "variable" && !options.some((v) => v.quantity > 0))
    return record({ ...base, status: "skipped", message: "No option in stock at HHC" });
  const firstInStock = options.find((v) => v.quantity > 0);
  const { cost, stock, available } = hhcCostAndStock(p, firstInStock?.id ?? null);
  if (!available) return record({ ...base, status: "skipped", message: "Out of stock at HHC" });

  const sku = hhcSku(p.id);
  // Products imported before options existed were saved as "<productId>-v<variationId>".
  const existing = await findSupplierProduct("hhc", sku);
  if (existing) {
    if ((await photoCount(existing.slug)) > 0)
      return record({
        ...base,
        status: "done",
        product_slug: existing.slug,
        message: "Was already in the store",
      });
    const { photos, videos } = await attachMedia(existing.slug, p, firstInStock);
    return record({
      ...base,
      status: "done",
      product_slug: existing.slug,
      photos,
      videos,
      message: "Was already in the store, photos added",
    });
  }

  const price = priceFor(cost); // current HHC cost + your profit policy (lib/pricing.ts)
  const text = htmlToText(p.description).slice(0, 3000);
  const description = text.length < 10 ? `${row.name}. Cash on delivery all over Pakistan.` : text;
  const slug = await createProduct({
    name: row.name.slice(0, 120),
    category: row.category,
    supplier: "hhc",
    supplierSku: sku,
    cost,
    price,
    compareAt: wasPriceFor(price),
    stock,
    description,
    highlights: [],
    tags: ["new", "deal"],
    scroll3d: true,
    // Names that look like a brand copy or a health claim are imported hidden, for you to check first.
    published: !row.hold,
  });

  // Sets the product's price ("from"), stock and options; option photos stay with the option and are not copied.
  if (p.type === "variable") await saveHhcVariants(slug, p);

  const { photos, videos } = await attachMedia(slug, p, firstInStock);
  return record({
    ...base,
    status: "done",
    product_slug: slug,
    photos,
    videos,
    message: importNote(row.hold, photos),
  });
}

function importNote(hold: string | undefined | null, photos: number) {
  const notes: string[] = [];
  if (hold) notes.push(`Hidden: ${hold.toLowerCase()}`);
  if (photos === 0) notes.push("No photos copied");
  return notes.join(". ") || null;
}

export async function failed(sourceSlug: string, message: string) {
  return record({
    source_slug: sourceSlug,
    status: "failed",
    product_slug: null,
    photos: 0,
    videos: 0,
    message: message.slice(0, 300),
  });
}
