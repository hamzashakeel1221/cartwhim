import "server-only";
import passed from "@/data/passed-products.json";
import { db } from "./db";
import { getHhcProduct, getHhcProductBySlug, hhcCostAndStock, hhcSku, htmlToText, type HhcProduct } from "./hhc";
import { addImage, addLinked, addVideo, hasBucket, MAX_PHOTO_BYTES, MAX_PHOTOS, MAX_VIDEO_BYTES, MAX_VIDEOS, sniffVideo, TARGET_4K } from "./media";
import { priceFor, wasPriceFor } from "./pricing";
import { createProduct, invalidateCatalog, listSupplierProducts } from "./product-store";

// Bulk import of the products that passed the product hunt (src/data/passed-products.json, best score first).
// Built by scripts/build-passed-list.py. The admin page calls importOne() for each product, a few at a time.

export type PassedProduct = { slug: string; name: string; category: string; price: number; cost: number; score: number; hold?: string };
export const PASSED = passed as PassedProduct[];

export type BulkStatus = { source_slug: string; status: "done" | "skipped" | "failed"; product_slug: string | null; photos: number; videos: number; message: string | null };

export async function bulkProgress(): Promise<BulkStatus[]> {
  const d = await db();
  const { results } = await d.prepare(`SELECT source_slug, status, product_slug, photos, videos, message FROM bulk_import`).all<BulkStatus>();
  return results;
}

/** Live numbers for the dashboard: photos and videos stored, and how many photos are 4K so far. */
export async function mediaStats() {
  const d = await db();
  const r = await d
    .prepare(
      `SELECT SUM(kind = 'image') AS photos,
              SUM(kind = 'image' AND r2_key IS NOT NULL AND (r2_key_4k IS NOT NULL OR MAX(COALESCE(width, 0), COALESCE(height, 0)) >= ${TARGET_4K})) AS photos4k,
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
    .bind(s.source_slug, s.status, s.product_slug, s.photos, s.videos, s.message, new Date().toISOString())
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
    else if (typeof v === "object") Object.values(v as Record<string, unknown>).forEach((x) => walk(x, depth + 1));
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

async function copyVideos(slug: string, urls: string[]) {
  let n = 0;
  for (const url of urls) {
    if (n >= MAX_VIDEOS) break;
    try {
      const res = await fetch(url);
      const length = Number(res.headers.get("content-length"));
      if (!res.ok || !res.body || !length || length > MAX_VIDEO_BYTES) {
        await res.body?.cancel();
        continue;
      }
      const reader = res.body.getReader();
      const first = await reader.read();
      const mime = first.value ? sniffVideo(first.value) : null;
      if (!mime) {
        await reader.cancel();
        continue;
      }
      const { readable, writable } = new FixedLengthStream(length);
      (async () => {
        const w = writable.getWriter();
        try {
          await w.write(first.value!);
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            await w.write(value);
          }
          await w.close();
        } catch (e) {
          await w.abort(e);
        }
      })();
      const added = await addVideo(slug, readable, mime, length, { sourceUrl: url });
      if ("id" in added) n++;
    } catch (e) {
      console.warn("Could not copy video", url, e);
    }
  }
  return n;
}

/** Import one passed product from HHC with all its photos and videos at original quality. Safe to call twice. */
export async function importOne(sourceSlug: string): Promise<BulkStatus> {
  const row = PASSED.find((p) => p.slug === sourceSlug);
  const base = { source_slug: sourceSlug, product_slug: null, photos: 0, videos: 0 };
  if (!row) return { ...base, status: "failed", message: "Not in the passed list" };

  const d = await db();
  const prev = await d.prepare(`SELECT status FROM bulk_import WHERE source_slug = ?`).bind(sourceSlug).first<{ status: string }>();
  if (prev?.status === "done" || prev?.status === "skipped") {
    return (await d.prepare(`SELECT source_slug, status, product_slug, photos, videos, message FROM bulk_import WHERE source_slug = ?`).bind(sourceSlug).first<BulkStatus>())!;
  }

  const found = await getHhcProductBySlug(sourceSlug);
  if (!found) return record({ ...base, status: "skipped", message: "HHC no longer lists this product" });
  const p: HhcProduct | null = await getHhcProduct(found.id);
  if (!p) return record({ ...base, status: "skipped", message: "HHC no longer lists this product" });

  // Products with options (size, colour...) are imported with their first option that is in stock.
  const variation = p.type === "variable" ? p.variations?.find((v) => v.status === 1 && v.quantity > 0) : undefined;
  if (p.type === "variable" && !variation) return record({ ...base, status: "skipped", message: "No option in stock at HHC" });
  const { cost, stock, available } = hhcCostAndStock(p, variation?.id ?? null);
  if (!available) return record({ ...base, status: "skipped", message: "Out of stock at HHC" });

  const sku = hhcSku(p.id, variation?.id);
  const existing = (await listSupplierProducts("hhc")).find((l) => l.supplierSku === sku);
  if (existing) return record({ ...base, status: "done", product_slug: existing.slug, message: "Was already in the store" });

  const price = priceFor(cost); // current HHC cost + your profit policy (lib/pricing.ts)
  let description = htmlToText(p.description).slice(0, 3000);
  if (description.length < 10) description = `${row.name}. Cash on delivery all over Pakistan.`;
  const slug = await createProduct({
    name: (variation ? `${row.name} (${variation.name})` : row.name).slice(0, 120),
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

  const images = [variation?.product_thumbnail, p.product_thumbnail, ...(p.product_galleries ?? [])].filter(
    (u): u is string => typeof u === "string" && /^https:\/\//.test(u),
  );
  let photos = 0;
  let videos = 0;
  if (await hasBucket()) {
    photos = await copyImages(slug, [...new Set(images)]);
    videos = await copyVideos(slug, videoUrls(p));
  } else {
    // No R2 storage yet: link HHC's own files at their original quality (copied into R2 later, for 4K).
    for (const url of [...new Set(images)].slice(0, MAX_PHOTOS)) if ("id" in (await addLinked(slug, "image", url))) photos++;
    for (const url of videoUrls(p).slice(0, MAX_VIDEOS)) if ("id" in (await addLinked(slug, "video", url))) videos++;
  }
  invalidateCatalog();
  return record({
    ...base, status: "done", product_slug: slug, photos, videos,
    message: [row.hold ? `Hidden: ${row.hold.toLowerCase()}` : null, photos === 0 ? "No photos copied" : null].filter(Boolean).join(". ") || null,
  });
}

export async function failed(sourceSlug: string, message: string) {
  return record({ source_slug: sourceSlug, status: "failed", product_slug: null, photos: 0, videos: 0, message: message.slice(0, 300) });
}
