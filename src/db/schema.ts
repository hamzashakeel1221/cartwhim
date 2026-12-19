// Drizzle ORM description of the D1 database, for type-safe queries.
//
// The SQL files in /migrations stay the source of truth: wrangler applies them to D1 (npm run db:migrate:remote)
// and the tests build their database from them. This file must describe exactly the same tables and columns;
// test/db-schema.test.ts fails if a migration and this file disagree. When you add a migration, update this file
// in the same commit.
import { sql } from "drizzle-orm";
import {
  blob,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from "drizzle-orm/sqlite-core";

// ───────────── orders (0001, 0002, 0004, 0005, 0008) ─────────────

export const orderStatusValues = [
  "placed",
  "confirmed",
  "dispatched",
  "delivered",
  "returned",
  "cancelled",
] as const;
// held: waiting for the customer's advance payment to be confirmed before it goes to HHC.
export const hhcPushValues = ["pending", "sending", "sent", "failed", "skipped", "held"] as const;
export const advanceStatusValues = ["awaiting", "paid", "rejected"] as const;

export const orders = sqliteTable(
  "orders",
  {
    id: text("id").primaryKey(),
    createdAt: text("created_at").notNull(),
    status: text("status", { enum: orderStatusValues }).notNull().default("placed"),
    customerName: text("customer_name").notNull(),
    phone: text("phone").notNull(),
    phoneLast10: text("phone_last10").notNull(),
    email: text("email"),
    city: text("city").notNull(),
    address: text("address").notNull(),
    notes: text("notes"),
    payment: text("payment", { enum: ["cod"] })
      .notNull()
      .default("cod"),
    subtotal: integer("subtotal").notNull(),
    shipping: integer("shipping").notNull(),
    total: integer("total").notNull(),
    customerId: text("customer_id").references(() => customers.id),
    hhcPush: text("hhc_push", { enum: hhcPushValues }).notNull().default("pending"),
    hhcOrderId: integer("hhc_order_id"),
    hhcError: text("hhc_error"),
    hhcStatus: text("hhc_status"),
    hhcTracking: text("hhc_tracking"),
    hhcCourier: text("hhc_courier"),
    hhcCost: integer("hhc_cost"),
    hhcProfit: integer("hhc_profit"),
    hhcAttempts: integer("hhc_attempts").notNull().default(0),
    updatedAt: text("updated_at"),
    advanceAmount: integer("advance_amount").notNull().default(0),
    advanceRef: text("advance_ref"),
    advanceStatus: text("advance_status", { enum: advanceStatusValues }),
  },
  (t) => [
    index("idx_orders_created_at").on(t.createdAt),
    index("idx_orders_customer").on(t.customerId),
    index("idx_orders_hhc_push").on(t.hhcPush),
    index("idx_orders_hhc_order").on(t.hhcOrderId),
    index("idx_orders_phone").on(t.phoneLast10),
    index("idx_orders_status").on(t.status),
  ],
);

// One row per product (and chosen option) in an order. `supplier` says which dropshipping supplier fulfils it.
export const orderItems = sqliteTable(
  "order_items",
  {
    orderId: text("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    variantId: text("variant_id").notNull().default(""),
    variantName: text("variant_name"),
    name: text("name").notNull(),
    price: integer("price").notNull(),
    qty: integer("qty").notNull(),
    supplier: text("supplier").notNull(),
    supplierSku: text("supplier_sku"),
    cost: integer("cost"),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.slug, t.variantId] }),
    index("idx_order_items_supplier").on(t.supplier),
  ],
);

// ───────────── customers and sessions (0002) ─────────────

export const customers = sqliteTable(
  "customers",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    phone: text("phone").notNull(),
    phoneLast10: text("phone_last10").notNull(),
    passwordHash: text("password_hash").notNull(),
    city: text("city"),
    address: text("address"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_customers_phone").on(t.phoneLast10)],
);

// Login sessions. Only a SHA-256 hash of the cookie token is stored.
export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    expiresAt: text("expires_at").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("idx_sessions_customer").on(t.customerId)],
);

// Failed login attempts and other rate-limit hits (keys are namespaced, e.g. "order:ip:1.2.3.4").
export const loginAttempts = sqliteTable(
  "login_attempts",
  { key: text("key").notNull(), at: text("at").notNull() },
  (t) => [index("idx_login_attempts_key").on(t.key, t.at)],
);

// ───────────── products and media (0003, 0006, 0009, 0010, 0011) ─────────────

export const products = sqliteTable(
  "products",
  {
    slug: text("slug").primaryKey(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    supplier: text("supplier").notNull(),
    supplierSku: text("supplier_sku"),
    cost: integer("cost"),
    price: integer("price").notNull(),
    compareAt: integer("compare_at"),
    stock: integer("stock").notNull().default(20),
    description: text("description").notNull(),
    highlights: text("highlights").notNull().default("[]"), // JSON array of strings
    tags: text("tags").notNull().default("[]"), // JSON array: trending | deal | new
    scroll3d: integer("scroll3d").notNull().default(1),
    published: integer("published").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
    needsCustomization: integer("needs_customization").notNull().default(0),
    shortlisted: integer("shortlisted").notNull().default(0),
  },
  (t) => [
    index("idx_products_created").on(t.createdAt),
    index("idx_products_supplier_sku").on(t.supplierSku),
    index("idx_products_customization")
      .on(t.createdAt)
      .where(sql`needs_customization = 1`),
    index("idx_products_shortlisted")
      .on(t.createdAt)
      .where(sql`shortlisted = 1`),
  ],
);

// Products approved for the store (migrations/0012_product_approvals.sql). No row = not shown in the store.
export const productApprovals = sqliteTable("product_approvals", {
  slug: text("slug").primaryKey(),
  approvedAt: text("approved_at").notNull(),
});

export const productPhotos = sqliteTable(
  "product_photos",
  {
    id: text("id").primaryKey(),
    productSlug: text("product_slug").notNull(),
    position: integer("position").notNull().default(0),
    mime: text("mime").notNull(),
    data: blob("data").notNull(),
    thumb: blob("thumb"),
    createdAt: text("created_at").notNull(),
    kind: text("kind", { enum: ["image", "video"] })
      .notNull()
      .default("image"),
    r2Key: text("r2_key"),
    r2Key4k: text("r2_key_4k"),
    width: integer("width"),
    height: integer("height"),
    bytes: integer("bytes"),
    sourceUrl: text("source_url"),
  },
  (t) => [
    index("idx_product_photos_slug").on(t.productSlug, t.position),
    index("idx_product_photos_upscale").on(t.kind, t.r2Key4k),
    index("idx_photos_upscale_queue")
      .on(t.createdAt, t.id)
      .where(sql`kind = 'image' AND r2_key IS NOT NULL AND r2_key_4k IS NULL`),
  ],
);

export const productVariants = sqliteTable(
  "product_variants",
  {
    productSlug: text("product_slug").notNull(),
    id: text("id").notNull(),
    position: integer("position").notNull().default(0),
    name: text("name").notNull(),
    size: text("size"),
    color: text("color"),
    supplierSku: text("supplier_sku"),
    cost: integer("cost"),
    price: integer("price").notNull(),
    compareAt: integer("compare_at"),
    stock: integer("stock").notNull().default(0),
    imageUrl: text("image_url"),
    active: integer("active").notNull().default(1),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.productSlug, t.id] }),
    index("idx_product_variants_sku").on(t.supplierSku),
  ],
);

// ───────────── reviews (0007) ─────────────

export const reviews = sqliteTable(
  "reviews",
  {
    id: text("id").primaryKey(),
    productSlug: text("product_slug").notNull(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    orderId: text("order_id").notNull(),
    name: text("name").notNull(),
    rating: integer("rating").notNull(),
    comment: text("comment").notNull(),
    status: text("status", { enum: ["pending", "approved", "rejected"] })
      .notNull()
      .default("pending"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    unique().on(t.productSlug, t.customerId),
    index("idx_reviews_product").on(t.productSlug, t.status),
    index("idx_reviews_status").on(t.status, t.createdAt),
  ],
);

export const reviewPhotos = sqliteTable(
  "review_photos",
  {
    id: text("id").primaryKey(),
    reviewId: text("review_id")
      .notNull()
      .references(() => reviews.id, { onDelete: "cascade" }),
    r2Key: text("r2_key").notNull(),
    mime: text("mime").notNull(),
    position: integer("position").notNull(),
  },
  (t) => [index("idx_review_photos_review").on(t.reviewId)],
);

// ───────────── admin bookkeeping (0004, 0006, 0008) ─────────────

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const bulkImport = sqliteTable("bulk_import", {
  sourceSlug: text("source_slug").primaryKey(),
  status: text("status").notNull(), // done | skipped | failed
  productSlug: text("product_slug"),
  photos: integer("photos").notNull().default(0),
  videos: integer("videos").notNull().default(0),
  message: text("message"),
  updatedAt: text("updated_at").notNull(),
});

export const variantBackfill = sqliteTable("variant_backfill", {
  productSlug: text("product_slug").primaryKey(),
  status: text("status").notNull(), // done | single | failed
  options: integer("options").notNull().default(0),
  message: text("message"),
  updatedAt: text("updated_at").notNull(),
});
