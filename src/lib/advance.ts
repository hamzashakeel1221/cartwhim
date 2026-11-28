import { db, last10 } from "./db";
import type { OrderItem } from "./orders";
import { getSetting } from "./orders";

// Rule: a customer whose earlier order was returned pays part of the next order in advance (JazzCash / Easypaisa / bank).
// The target is 50%, but HHC refuses a COD order when the rider would collect less than HHC charges you
// (product cost + delivery). So the advance is capped at what keeps the COD amount above that.

export const ADVANCE_SHARE = 0.5;
/** Rough HHC delivery and handling charge per order, used only to cap the advance. Kept on the high side on purpose. */
export const HHC_SHIPPING_ESTIMATE = 350;
/** Below this, asking for an advance is not worth the friction. */
export const MIN_ADVANCE = 100;
export const ADVANCE_ACCOUNTS_KEY = "advance_accounts";

/** True when this phone number has at least one returned order. */
export async function hasReturnedBefore(phone: string): Promise<boolean> {
  const row = await (await db())
    .prepare(`SELECT 1 AS hit FROM orders WHERE phone_last10 = ? AND status = 'returned' LIMIT 1`)
    .bind(last10(phone))
    .first<{ hit: number }>();
  return !!row;
}

/** How much to collect in advance for an order total, rounded down to the nearest 10. 0 means no advance. */
export function advanceFor(items: OrderItem[], total: number): number {
  const hhcCost = items.reduce((s, i) => s + (i.cost ?? i.price) * i.qty, 0) + HHC_SHIPPING_ESTIMATE;
  const cap = total - hhcCost;
  const amount = Math.floor(Math.min(total * ADVANCE_SHARE, cap) / 10) * 10;
  return amount >= MIN_ADVANCE ? amount : 0;
}

/** Where customers send the advance. Set in the admin dashboard. */
export async function advanceAccounts(): Promise<string> {
  return (await getSetting(ADVANCE_ACCOUNTS_KEY).catch(() => null)) ?? "";
}
