import "server-only";
import { cache } from "react";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { db } from "./db";
import { listVariants, publicVariant, slugsWithVariants } from "./variants";
import { deleteAllMedia, deleteMedia, MAX_PHOTOS, type PhotoMime } from "./media";
import {
  categories,
  emptyOverlay,
  mergeCatalog,
  productPhotoUrl,
  productVideoUrl,
  products as builtIn,
  type CatalogOverlay,
  type Product,
} from "./catalog";

// Products and photos added in /admin/products live in Cloudflare D1 (migrations/0003_products.sql).
// The store shows only products approved in the admin (migrations/0012_product_approvals.sql), built-in ones included.
// If the tables can't be read the store shows no products rather than unapproved ones; the pages still load.

export type ProductInput = {
  name: string;
  category: string;
  supplier: string;
  supplierSku?: string;
  cost?: number | null;
  price: number;
  compareAt?: number | null;
  stock: number;
  description: string;
  highlights: string[];
  tags: ("trending" | "deal" | "new")[];
  scroll3d: boolean;
  published: boolean;
  /** Admin-only reminder that this product still needs customizing. Never sent to the storefront. */
  needsCustomization?: boolean;
  /** Admin-only shortlist mark. Never sent to the storefront. */
  shortlisted?: boolean;
};

type ProductRow = {
  slug: string;
  name: string;
  category: string;
  supplier: string;
  supplier_sku: string | null;
  cost: number | null;
  price: number;
  compare_at: number | null;
  stock: number;
  description: string;
  highlights: string;
  tags: string;
  scroll3d: number;
  published: number;
  created_at: string;
  needs_customization?: number;
  shortlisted?: number;
};

export { MAX_PHOTOS } from "./media";

function parseList<T>(json: string): T[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function rowToProduct(r: ProductRow): Product {
  return {
    slug: r.slug,
    name: r.name,
    category: r.category,
    supplier: r.supplier,
    supplierSku: r.supplier_sku ?? undefined,
    cost: r.cost ?? undefined,
    price: r.price,
    compareAt: r.compare_at ?? undefined,
    rating: 0, // new products have no reviews yet; the storefront shows "New" instead of stars
    reviews: 0,
    stock: r.stock,
    icon: categories.find((c) => c.slug === r.category)?.icon ?? "package",
    description: r.description,
    highlights: parseList<string>(r.highlights),
    tags: parseList<"trending" | "deal" | "new">(r.tags),
    scroll3d: r.scroll3d === 1,
    fromAdmin: true,
  };
}

type PhotoRow = {
  id: string;
  product_slug: string;
  kind: "image" | "video" | null;
  link?: string | null;
};

// Supplier hosts that next/image may load from (next.config.ts → images.remotePatterns). Other links go through
// /api/photo, which redirects to them.
const DIRECT_PREFIX = "https://hhcnewapp.blr1.cdn.digitaloceanspaces.com/uploads/";

function buildPhotoMap(rows: PhotoRow[]): CatalogOverlay["photos"] {
  const map: CatalogOverlay["photos"] = {};
  for (const row of rows) {
    const p = {
      ...row,
      link:
        row.link && (row.kind === "video" || row.link.startsWith(DIRECT_PREFIX)) ? row.link : null,
    };
    const entry = (map[p.product_slug] ??= { images: [], thumbs: [] });
    // Files still on the supplier's server are used straight from there (resized by next/image like other HHC photos).
    if (p.kind === "video") {
      entry.videos ??= [];
      entry.videos.push(p.link ?? productVideoUrl(p.id));
    } else {
      entry.images.push(p.link ?? productPhotoUrl(p.id));
      entry.thumbs.push(p.link ?? productPhotoUrl(p.id, true));
    }
  }
  return map;
}

// Columns needed to list products. The long description is loaded only on the product's own page (findProduct),
// so a store with thousands of products stays fast.
const LIST_COLUMNS = `slug, name, category, supplier, supplier_sku, cost, price, compare_at, stock, '' AS description, '[]' AS highlights, tags, scroll3d, published, created_at`;

// The admin list also needs the admin-only flags. Kept out of LIST_COLUMNS so the storefront never reads it.
const ADMIN_LIST_COLUMNS = `${LIST_COLUMNS}, needs_customization, shortlisted`;

// Reading the overlay from D1 touches every product, photo and option row (thousands of rows), and the root layout
// needs it on every page. Each Cloudflare server instance starts with an empty memory, so without a shared copy every
// new instance re-read the whole catalog, which used up the D1 free tier's 5,000,000 daily rows. Now:
//   1. each instance keeps the overlay in memory for MEMO_MS;
//   2. all instances share a snapshot in R2 (one file read, no D1 rows) that is rebuilt from D1 at most every SNAPSHOT_MS;
//   3. admin changes clear both, so the next visitor sees them.
let memo: { at: number; value: CatalogOverlay } | null = null;
const MEMO_MS = 5 * 60_000;
const SNAPSHOT_MS = 30 * 60_000;
// v2: approval filtering. A new key so an older snapshot (with unapproved products in it) is never served.
const SNAPSHOT_KEY = "cache/catalog-overlay-v2.json";

async function snapshotBucket(): Promise<R2Bucket | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    return env.MEDIA ?? null;
  } catch {
    return null;
  }
}

export function invalidateCatalog() {
  memo = null;
  // Cleared in the background (after the response, so after the change itself is saved).
  const clear = getCloudflareContext({ async: true })
    .then(({ env, ctx }) => {
      const p = env.MEDIA?.delete(SNAPSHOT_KEY);
      if (p) ctx.waitUntil(p.catch((e) => console.warn("Could not clear the catalog snapshot", e)));
    })
    .catch(() => {});
  void clear;
}

async function readSnapshot(): Promise<{ at: number; value: CatalogOverlay } | null> {
  try {
    const b = await snapshotBucket();
    const obj = await b?.get(SNAPSHOT_KEY);
    if (!obj) return null;
    const snap = (await obj.json()) as { at: number; value: CatalogOverlay };
    return Date.now() - snap.at < SNAPSHOT_MS ? snap : null;
  } catch (e) {
    console.warn("Could not read the catalog snapshot", e);
    return null;
  }
}

async function writeSnapshot(snap: { at: number; value: CatalogOverlay }) {
  try {
    const b = await snapshotBucket();
    await b?.put(SNAPSHOT_KEY, JSON.stringify(snap), {
      httpMetadata: { contentType: "application/json" },
    });
  } catch (e) {
    console.warn("Could not save the catalog snapshot", e);
  }
}

async function loadOverlay(): Promise<CatalogOverlay> {
  if (memo && Date.now() - memo.at < MEMO_MS) return memo.value;
  const snap = await readSnapshot();
  if (snap) {
    memo = { at: Date.now(), value: snap.value };
    return snap.value;
  }
  const value = await loadOverlayFromDb();
  if (value !== emptyOverlay) {
    const fresh = { at: Date.now(), value };
    memo = fresh;
    await writeSnapshot(fresh);
  }
  return value;
}

// Only approved products reach the store. Reading through product_approvals also means the store reads just the
// approved products and their photos, not every row.
const APPROVED = `(SELECT slug FROM product_approvals)`;
const STORE_PRODUCTS = `SELECT ${LIST_COLUMNS} FROM products WHERE published = 1 AND slug IN ${APPROVED} ORDER BY created_at DESC`;

const builtInSlugs = new Set(builtIn.map((p) => p.slug));

function approvedBuiltIns(rows: { slug: string }[]): string[] {
  return rows.map((r) => r.slug).filter((slug) => builtInSlugs.has(slug));
}

async function loadOverlayFromDb(): Promise<CatalogOverlay> {
  try {
    const d = await db();
    const [prods, photos, approvals] = await d.batch([
      d.prepare(STORE_PRODUCTS),
      d.prepare(
        `SELECT id, product_slug, kind, CASE WHEN r2_key IS NULL THEN source_url END AS link FROM product_photos
        WHERE product_slug IN ${APPROVED} ORDER BY product_slug, position, created_at`,
      ),
      d.prepare(`SELECT slug FROM product_approvals`),
    ]);
    const withOptions = await slugsWithVariants();
    const added = (prods.results as ProductRow[])
      .map(rowToProduct)
      .map((p) => (withOptions.has(p.slug) ? { ...p, hasOptions: true } : p));
    return {
      added,
      photos: buildPhotoMap(photos.results as PhotoRow[]),
      approved: approvedBuiltIns(approvals.results as { slug: string }[]),
    };
  } catch (e) {
    // Before migration 0006 the kind column does not exist yet: fall back to photos only.
    try {
      const d = await db();
      const [prods, photos, approvals] = await d.batch([
        d.prepare(STORE_PRODUCTS),
        d.prepare(
          `SELECT id, product_slug, NULL AS kind FROM product_photos WHERE product_slug IN ${APPROVED} ORDER BY product_slug, position, created_at`,
        ),
        d.prepare(`SELECT slug FROM product_approvals`),
      ]);
      return {
        added: (prods.results as ProductRow[]).map(rowToProduct),
        photos: buildPhotoMap(photos.results as PhotoRow[]),
        approved: approvedBuiltIns(approvals.results as { slug: string }[]),
      };
    } catch {
      // Nothing can be checked for approval, so nothing is shown (emptyOverlay lists no approved products).
      console.error("Could not load the store's products (is migration 0012 applied?)", e);
      return emptyOverlay;
    }
  }
}

/** Admin products + uploaded photos and videos, cached for the length of one request (and a minute in memory). */
export const getOverlay = cache(loadOverlay);

/** Every product shown in the store (approved ones only): admin products first, then the built-in catalog. */
export const getCatalog = cache(async (): Promise<Product[]> => mergeCatalog(await getOverlay()));

/** One product with everything (including the full description), for its own page. */
export const findProduct = cache(async (slug: string): Promise<Product | undefined> => {
  const listed = (await getCatalog()).find((p) => p.slug === slug);
  if (!listed?.fromAdmin) return listed;
  try {
    const d = await db();
    const [row, variants] = await Promise.all([
      d
        .prepare(`SELECT description, highlights FROM products WHERE slug = ?`)
        .bind(slug)
        .first<{ description: string; highlights: string }>(),
      listVariants(slug),
    ]);
    const withVariants = variants.length
      ? { ...listed, variants: variants.map(publicVariant) }
      : listed;
    return row
      ? {
          ...withVariants,
          description: row.description,
          highlights: parseList<string>(row.highlights),
        }
      : withVariants;
  } catch {
    return listed;
  }
});

export async function productsInCategory(category: string): Promise<Product[]> {
  return (await getCatalog()).filter((p) => p.category === category);
}

// ───────────── admin ─────────────

export type AdminProduct = Product & {
  published: boolean;
  photoCount: number;
  videoCount: number;
  needsCustomization: boolean;
  shortlisted: boolean;
  /** Approved for the store. Only approved (and published) products are shown to customers. */
  approved: boolean;
};

/** What the admin list is narrowed to: an admin-only flag, or the products that are (not) approved for the store. */
export type AdminProductFilter = "customization" | "shortlisted" | "approved" | "unapproved";
type FlagFilter = "customization" | "shortlisted";
const FILTER_COLUMN: Record<FlagFilter, string> = {
  customization: "needs_customization",
  shortlisted: "shortlisted",
};
const isFlagFilter = (f?: AdminProductFilter): f is FlagFilter =>
  f === "customization" || f === "shortlisted";

/**
 * Everything, including hidden admin products, for the admin list. Returns `ready: false` if the tables are missing.
 * With `filter`, reads just the products with that flag (and their photos) through its partial index
 * (idx_products_customization or idx_products_shortlisted).
 */
export async function listAdminProducts({ filter }: { filter?: AdminProductFilter } = {}): Promise<{
  ready: boolean;
  products: AdminProduct[];
}> {
  try {
    const d = await db();
    const column = isFlagFilter(filter) ? FILTER_COLUMN[filter] : null;
    const productFilter = column ? `WHERE ${column} = 1` : "";
    const photoFilter = column
      ? `WHERE product_slug IN (SELECT slug FROM products WHERE ${column} = 1)`
      : "";
    const [prods, photos, approvals] = await d.batch([
      d.prepare(
        `SELECT ${ADMIN_LIST_COLUMNS} FROM products ${productFilter} ORDER BY created_at DESC`,
      ),
      d.prepare(`SELECT id, product_slug, kind, CASE WHEN r2_key IS NULL THEN source_url END AS link FROM product_photos
        ${photoFilter} ORDER BY product_slug, position, created_at`),
      d.prepare(`SELECT slug FROM product_approvals`),
    ]);
    const photoMap = buildPhotoMap(photos.results as PhotoRow[]);
    const approvedSet = new Set((approvals.results as { slug: string }[]).map((r) => r.slug));
    const attach = (
      p: Product,
      published: boolean,
      needsCustomization: boolean,
      shortlisted: boolean,
    ): AdminProduct => {
      const ph = photoMap[p.slug];
      const merged = ph?.images.length ? { ...p, images: ph.images, thumbs: ph.thumbs } : p;
      return {
        ...merged,
        published,
        needsCustomization,
        shortlisted,
        approved: approvedSet.has(p.slug),
        photoCount: merged.images?.length ?? 0,
        videoCount: ph?.videos?.length ?? (p.video ? 1 : 0),
      };
    };
    const all = [
      ...(prods.results as ProductRow[]).map((r) =>
        attach(
          rowToProduct(r),
          r.published === 1,
          r.needs_customization === 1,
          r.shortlisted === 1,
        ),
      ),
      // Built-in products live in catalog.ts and cannot be flagged (but can be approved).
      ...(column ? [] : builtIn.map((p) => attach(p, true, false, false))),
    ];
    let products = all;
    if (filter === "approved") products = all.filter((p) => p.approved);
    else if (filter === "unapproved") products = all.filter((p) => !p.approved);
    return { ready: true, products };
  } catch (e) {
    console.error("Admin products unavailable", e);
    return {
      ready: false,
      products: builtIn.map((p) => ({
        ...p,
        published: true,
        needsCustomization: false,
        shortlisted: false,
        approved: false,
        photoCount: p.images?.length ?? 0,
        videoCount: p.video ? 1 : 0,
      })),
    };
  }
}

export type AdminPhoto = {
  id: string;
  kind: "image" | "video";
  url: string;
  thumb: string;
  original: string;
  width: number | null;
  height: number | null;
  has4k: boolean;
  bytes: number | null;
};

export async function listPhotos(slug: string): Promise<AdminPhoto[]> {
  const d = await db();
  const { results } = await d
    .prepare(
      `SELECT id, kind, width, height, bytes, (r2_key_4k IS NOT NULL AND r2_key_4k != 'kept-original') AS has4k FROM product_photos WHERE product_slug = ? ORDER BY position, created_at`,
    )
    .bind(slug)
    .all<{
      id: string;
      kind: "image" | "video";
      width: number | null;
      height: number | null;
      bytes: number | null;
      has4k: number;
    }>();
  return results.map((r) => ({
    id: r.id,
    kind: r.kind,
    width: r.width,
    height: r.height,
    bytes: r.bytes,
    has4k: r.has4k === 1,
    url: r.kind === "video" ? productVideoUrl(r.id) : productPhotoUrl(r.id),
    thumb: r.kind === "video" ? "" : productPhotoUrl(r.id, true),
    original: r.kind === "video" ? productVideoUrl(r.id) : `${productPhotoUrl(r.id)}?s=original`,
  }));
}

export async function getAdminProduct(
  slug: string,
): Promise<
  (Product & { published: boolean; needsCustomization: boolean; shortlisted: boolean }) | null
> {
  const d = await db();
  const row = await d
    .prepare(`SELECT * FROM products WHERE slug = ?`)
    .bind(slug)
    .first<ProductRow>();
  return row
    ? {
        ...rowToProduct(row),
        published: row.published === 1,
        needsCustomization: row.needs_customization === 1,
        shortlisted: row.shortlisted === 1,
      }
    : null;
}

function slugify(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(/[^a-z0-9]+/g, "-")
      .split("-")
      .filter(Boolean)
      .join("-")
      .slice(0, 60)
      .replace(/-$/, "") || "product"
  );
}

async function uniqueSlug(name: string) {
  const d = await db();
  const base = slugify(name);
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (builtIn.some((p) => p.slug === slug)) continue;
    const hit = await d.prepare(`SELECT 1 AS x FROM products WHERE slug = ?`).bind(slug).first();
    if (!hit) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function createProduct(input: ProductInput): Promise<string> {
  const d = await db();
  invalidateCatalog();
  const slug = await uniqueSlug(input.name);
  const now = new Date().toISOString();
  await d
    .prepare(
      `INSERT INTO products (slug, name, category, supplier, supplier_sku, cost, price, compare_at, stock, description, highlights, tags, scroll3d, published, needs_customization, shortlisted, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      slug,
      input.name,
      input.category,
      input.supplier,
      input.supplierSku || null,
      input.cost ?? null,
      input.price,
      input.compareAt ?? null,
      input.stock,
      input.description,
      JSON.stringify(input.highlights),
      JSON.stringify(input.tags),
      input.scroll3d ? 1 : 0,
      input.published ? 1 : 0,
      input.needsCustomization ? 1 : 0,
      input.shortlisted ? 1 : 0,
      now,
      now,
    )
    .run();
  return slug;
}

export async function updateProduct(slug: string, input: ProductInput): Promise<boolean> {
  const d = await db();
  invalidateCatalog();
  const res = await d
    .prepare(
      `UPDATE products SET name = ?, category = ?, supplier = ?, supplier_sku = ?, cost = ?, price = ?, compare_at = ?, stock = ?, description = ?,
         highlights = ?, tags = ?, scroll3d = ?, published = ?, needs_customization = COALESCE(?, needs_customization),
         shortlisted = COALESCE(?, shortlisted), updated_at = ? WHERE slug = ?`,
    )
    .bind(
      input.name,
      input.category,
      input.supplier,
      input.supplierSku || null,
      input.cost ?? null,
      input.price,
      input.compareAt ?? null,
      input.stock,
      input.description,
      JSON.stringify(input.highlights),
      JSON.stringify(input.tags),
      input.scroll3d ? 1 : 0,
      input.published ? 1 : 0,
      input.needsCustomization === undefined ? null : Number(input.needsCustomization),
      input.shortlisted === undefined ? null : Number(input.shortlisted),
      new Date().toISOString(),
      slug,
    )
    .run();
  return (res.meta.changes ?? 0) > 0;
}

export async function deleteProduct(slug: string): Promise<boolean> {
  await deleteAllMedia(slug).catch((e) => console.warn("Could not delete R2 files", e));
  invalidateCatalog();
  const d = await db();
  const [, res] = await d.batch([
    d.prepare(`DELETE FROM product_photos WHERE product_slug = ?`).bind(slug),
    d.prepare(`DELETE FROM products WHERE slug = ?`).bind(slug),
    d.prepare(`DELETE FROM product_approvals WHERE slug = ?`).bind(slug),
  ]);
  await d
    .prepare(`DELETE FROM product_variants WHERE product_slug = ?`)
    .bind(slug)
    .run()
    .catch(() => {});
  return (res.meta.changes ?? 0) > 0;
}

// ───────────── approval ─────────────

/**
 * Approve a product for the store, or take it back out. Works for admin products and built-in ones.
 * Returns false if there is no such product.
 */
export async function setApproval(slug: string, approved: boolean): Promise<boolean> {
  const d = await db();
  if (!builtInSlugs.has(slug)) {
    const hit = await d.prepare(`SELECT 1 AS x FROM products WHERE slug = ?`).bind(slug).first();
    if (!hit) return false;
  }
  await (
    approved
      ? d
          .prepare(`INSERT OR IGNORE INTO product_approvals (slug, approved_at) VALUES (?, ?)`)
          .bind(slug, new Date().toISOString())
      : d.prepare(`DELETE FROM product_approvals WHERE slug = ?`).bind(slug)
  ).run();
  invalidateCatalog();
  return true;
}

// ───────────── photos ─────────────

export { sniffImage, type PhotoMime } from "./media";

export async function addPhoto(
  slug: string,
  mime: PhotoMime,
  data: ArrayBuffer,
  thumb: ArrayBuffer | null,
): Promise<{ id: string } | { error: string }> {
  const d = await db();
  invalidateCatalog();
  const count = await d
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(MAX(position), -1) AS last FROM product_photos WHERE product_slug = ?`,
    )
    .bind(slug)
    .first<{ n: number; last: number }>();
  if ((count?.n ?? 0) >= MAX_PHOTOS)
    return { error: `A product can have up to ${MAX_PHOTOS} photos.` };
  const id = crypto.randomUUID();
  await d
    .prepare(
      `INSERT INTO product_photos (id, product_slug, position, mime, data, thumb, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(id, slug, (count?.last ?? -1) + 1, mime, data, thumb, new Date().toISOString())
    .run();
  return { id };
}

export async function deletePhoto(id: string): Promise<boolean> {
  const ok = await deleteMedia(id);
  invalidateCatalog();
  return ok;
}

/** Move one photo to the front (it becomes the main photo). */
export async function makeMainPhoto(id: string): Promise<boolean> {
  const d = await db();
  const row = await d
    .prepare(`SELECT product_slug FROM product_photos WHERE id = ?`)
    .bind(id)
    .first<{ product_slug: string }>();
  if (!row) return false;
  const { results } = await d
    .prepare(`SELECT id FROM product_photos WHERE product_slug = ? ORDER BY position, created_at`)
    .bind(row.product_slug)
    .all<{ id: string }>();
  const order = [id, ...results.map((r) => r.id).filter((x) => x !== id)];
  await d.batch(
    order.map((pid, i) =>
      d.prepare(`UPDATE product_photos SET position = ? WHERE id = ?`).bind(i, pid),
    ),
  );
  invalidateCatalog();
  return true;
}

// ───────────── supplier sync (HHC import) ─────────────

export type SupplierLink = {
  slug: string;
  supplierSku: string | null;
  price: number;
  cost: number | null;
  stock: number;
  published: boolean;
};

/** Admin products that come from one supplier, with the supplier's product code. */
export async function listSupplierProducts(supplier: string): Promise<SupplierLink[]> {
  const d = await db();
  const { results } = await d
    .prepare(
      `SELECT slug, supplier_sku, price, cost, stock, published FROM products WHERE supplier = ?`,
    )
    .bind(supplier)
    .all<{
      slug: string;
      supplier_sku: string | null;
      price: number;
      cost: number | null;
      stock: number;
      published: number;
    }>();
  return results.map((r) => ({
    slug: r.slug,
    supplierSku: r.supplier_sku,
    price: r.price,
    cost: r.cost,
    stock: r.stock,
    published: r.published === 1,
  }));
}

/**
 * The store product already linked to one supplier product code (also matches the older "<code>-v<option>" codes).
 * Uses the supplier_sku index (migration 0009), so it reads a row or two instead of every product.
 */
export async function findSupplierProduct(
  supplier: string,
  sku: string,
): Promise<SupplierLink | null> {
  const d = await db();
  const r = await d
    .prepare(
      `SELECT slug, supplier_sku, price, cost, stock, published FROM products
      WHERE (supplier_sku = ? OR (supplier_sku >= ? AND supplier_sku < ?)) AND supplier = ? ORDER BY supplier_sku = ? DESC LIMIT 1`,
    )
    .bind(sku, `${sku}-v`, `${sku}-w`, supplier, sku)
    .first<{
      slug: string;
      supplier_sku: string | null;
      price: number;
      cost: number | null;
      stock: number;
      published: number;
    }>();
  return r
    ? {
        slug: r.slug,
        supplierSku: r.supplier_sku,
        price: r.price,
        cost: r.cost,
        stock: r.stock,
        published: r.published === 1,
      }
    : null;
}

/** Refresh what the supplier controls (our cost and their stock) without touching anything you edited. */
export async function updateCostAndStock(updates: { slug: string; cost: number; stock: number }[]) {
  if (!updates.length) return;
  const d = await db();
  invalidateCatalog();
  const now = new Date().toISOString();
  await d.batch(
    updates.map((u) =>
      d
        .prepare(`UPDATE products SET cost = ?, stock = ?, updated_at = ? WHERE slug = ?`)
        .bind(u.cost, u.stock, now, u.slug),
    ),
  );
}
