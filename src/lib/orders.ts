import { and, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import {
  advanceStatusValues,
  hhcPushValues,
  orderItems,
  orderStatusValues,
  orders,
  settings,
} from "@/db/schema";
import { last10, orm } from "./db";

// Orders live in Cloudflare D1 (binding "DB" in wrangler.jsonc).
// Schema: migrations/0001_orders.sql, 0002 (customer_id), 0004 (HHC fulfilment and tracking); typed in src/db/schema.ts.

export type OrderStatus = (typeof orderStatusValues)[number];
export const orderStatuses: OrderStatus[] = [...orderStatusValues];

// held: waiting for the customer's advance payment to be confirmed before it goes to HHC.
export type HhcPush = (typeof hhcPushValues)[number];
export type AdvanceStatus = (typeof advanceStatusValues)[number];
export type Advance = { amount: number; ref?: string; status: AdvanceStatus };

// variantId / variantName: the size or colour the customer chose (migration 0008). The name already includes it.
export type OrderItem = {
  slug: string;
  name: string;
  price: number;
  qty: number;
  supplier: string;
  supplierSku?: string;
  cost?: number;
  variantId?: string;
  variantName?: string;
};

export type HhcInfo = {
  push: HhcPush;
  orderId?: number;
  error?: string;
  status?: string;
  tracking?: string;
  courier?: string;
  cost?: number;
  profit?: number;
  attempts: number;
};

export type Order = {
  id: string;
  createdAt: string;
  status: OrderStatus;
  customer: {
    name: string;
    phone: string;
    email?: string;
    city: string;
    address: string;
    notes?: string;
  };
  payment: "cod";
  customerId?: string;
  items: OrderItem[];
  subtotal: number;
  shipping: number;
  total: number;
  hhc?: HhcInfo;
  advance?: Advance;
  updatedAt?: string;
};

type OrderRow = typeof orders.$inferSelect;
type ItemRow = typeof orderItems.$inferSelect;

const u = <T>(v: T | null | undefined) => (v === null ? undefined : v);

function toOrder(row: OrderRow, items: ItemRow[]): Order {
  return {
    id: row.id,
    createdAt: row.createdAt,
    updatedAt: u(row.updatedAt),
    status: row.status,
    customer: {
      name: row.customerName,
      phone: row.phone,
      email: row.email ?? undefined,
      city: row.city,
      address: row.address,
      notes: row.notes ?? undefined,
    },
    payment: row.payment,
    customerId: row.customerId ?? undefined,
    items: items.map((i) => ({
      slug: i.slug,
      name: i.name,
      price: i.price,
      qty: i.qty,
      supplier: i.supplier,
      supplierSku: i.supplierSku ?? undefined,
      cost: u(i.cost),
      variantId: i.variantId || undefined,
      variantName: i.variantName ?? undefined,
    })),
    subtotal: row.subtotal,
    shipping: row.shipping,
    total: row.total,
    hhc: row.hhcPush
      ? {
          push: row.hhcPush,
          orderId: u(row.hhcOrderId),
          error: u(row.hhcError),
          status: u(row.hhcStatus),
          tracking: u(row.hhcTracking),
          courier: u(row.hhcCourier),
          cost: u(row.hhcCost),
          profit: u(row.hhcProfit),
          attempts: row.hhcAttempts ?? 0,
        }
      : undefined,
    advance:
      row.advanceAmount && row.advanceStatus
        ? { amount: row.advanceAmount, ref: u(row.advanceRef), status: row.advanceStatus }
        : undefined,
  };
}

export async function saveOrder(order: Order) {
  const d = await orm();
  const c = order.customer;
  const hasHhc = order.items.some((i) => i.supplier === "hhc");
  let push: HhcPush = "skipped";
  if (hasHhc) push = order.advance?.status === "awaiting" ? "held" : "pending";
  const adv = order.advance;
  // The order and its items are written in one batch: D1 runs a batch as a single transaction.
  await d.batch([
    d.insert(orders).values({
      id: order.id,
      createdAt: order.createdAt,
      updatedAt: order.createdAt,
      status: order.status,
      customerName: c.name,
      phone: c.phone,
      phoneLast10: last10(c.phone),
      email: c.email ?? null,
      city: c.city,
      address: c.address,
      notes: c.notes ?? null,
      payment: order.payment,
      subtotal: order.subtotal,
      shipping: order.shipping,
      total: order.total,
      customerId: order.customerId ?? null,
      hhcPush: push,
      advanceAmount: adv?.amount ?? 0,
      advanceRef: adv?.ref ?? null,
      advanceStatus: adv?.status ?? null,
    }),
    ...order.items.map((i) =>
      d.insert(orderItems).values({
        orderId: order.id,
        slug: i.slug,
        variantId: i.variantId ?? "",
        variantName: i.variantName ?? null,
        name: i.name,
        price: i.price,
        qty: i.qty,
        supplier: i.supplier,
        supplierSku: i.supplierSku ?? null,
        cost: i.cost ?? null,
      }),
    ),
  ]);
}

async function withItems(rows: OrderRow[]): Promise<Order[]> {
  if (!rows.length) return [];
  const d = await orm();
  // D1 allows up to 100 bound parameters per query, so the ids are read in chunks of 90, side by side.
  const chunks: string[][] = [];
  for (let i = 0; i < rows.length; i += 90) chunks.push(rows.slice(i, i + 90).map((r) => r.id));
  const items: ItemRow[] = (
    await Promise.all(
      chunks.map((ids) =>
        d.select().from(orderItems).where(inArray(orderItems.orderId, ids)).all(),
      ),
    )
  ).flat();
  const byOrder = new Map<string, ItemRow[]>();
  for (const it of items) byOrder.set(it.orderId, [...(byOrder.get(it.orderId) ?? []), it]);
  return rows.map((r) => toOrder(r, byOrder.get(r.id) ?? []));
}

export async function listOrders(limit = 200, customerId?: string): Promise<Order[]> {
  const d = await orm();
  const rows = await d
    .select()
    .from(orders)
    .where(customerId ? eq(orders.customerId, customerId) : undefined)
    .orderBy(desc(orders.createdAt))
    .limit(limit)
    .all();
  return withItems(rows);
}

/** Orders created at or after `since` (ISO), newest first. Used by the dashboard. */
export async function ordersSince(since: string | null, limit = 5000): Promise<Order[]> {
  const d = await orm();
  const rows = await d
    .select()
    .from(orders)
    .where(since ? gte(orders.createdAt, since) : undefined)
    .orderBy(desc(orders.createdAt))
    .limit(limit)
    .all();
  return withItems(rows);
}

export async function ordersByPhone(phone: string): Promise<Order[]> {
  const d = await orm();
  const rows = await d
    .select()
    .from(orders)
    .where(eq(orders.phoneLast10, last10(phone)))
    .orderBy(desc(orders.createdAt))
    .limit(200)
    .all();
  return withItems(rows);
}

export async function getOrder(id: string): Promise<Order | undefined> {
  const d = await orm();
  const row = await d.select().from(orders).where(eq(orders.id, id)).get();
  return row ? (await withItems([row]))[0] : undefined;
}

export async function setOrderStatus(id: string, status: OrderStatus) {
  const d = await orm();
  await d
    .update(orders)
    .set({ status, updatedAt: new Date().toISOString() })
    .where(eq(orders.id, id))
    .run();
}

export async function findOrder(id: string, phone: string): Promise<Order | undefined> {
  const d = await orm();
  const row = await d
    .select()
    .from(orders)
    .where(and(eq(orders.id, id.trim().toUpperCase()), eq(orders.phoneLast10, last10(phone))))
    .get();
  if (!row) return undefined;
  return (await withItems([row]))[0];
}

// Splits an order into one shipment per supplier, so each supplier gets only its own items.
export function groupBySupplier(order: Order) {
  const groups = new Map<string, OrderItem[]>();
  for (const item of order.items) {
    groups.set(item.supplier, [...(groups.get(item.supplier) ?? []), item]);
  }
  return [...groups.entries()].map(([supplier, items]) => ({ supplier, items }));
}

export function newOrderId() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return "CW-" + Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

// ───────────── settings (key/value) ─────────────

export async function getSetting(key: string): Promise<string | null> {
  const d = await orm();
  const row = await d
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, key))
    .get()
    .catch(() => null);
  return row?.value ?? null;
}

export async function setSetting(key: string, value: string) {
  const d = await orm();
  const now = new Date().toISOString();
  await d
    .insert(settings)
    .values({ key, value, updatedAt: now })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: sql`excluded.value`, updatedAt: sql`excluded.updated_at` },
    })
    .run();
}

/** Admin decision on an advance payment. Confirming releases the order to HHC; rejecting cancels it. */
export async function setAdvanceStatus(id: string, status: "paid" | "rejected") {
  const now = new Date().toISOString();
  const d = await orm();
  const release = (to: HhcPush) =>
    sql`CASE WHEN ${orders.hhcPush} = 'held' THEN ${to} ELSE ${orders.hhcPush} END`;
  const set =
    status === "paid"
      ? { advanceStatus: "paid" as const, hhcPush: release("pending"), updatedAt: now }
      : {
          advanceStatus: "rejected" as const,
          status: "cancelled" as const,
          hhcPush: release("skipped"),
          updatedAt: now,
        };
  await d
    .update(orders)
    .set(set)
    .where(and(eq(orders.id, id), isNotNull(orders.advanceStatus)))
    .run();
}

/** Cash the rider should collect: the total minus an advance the admin has confirmed. */
export const codAmount = (o: Order) =>
  o.total - (o.advance?.status === "paid" ? o.advance.amount : 0);
