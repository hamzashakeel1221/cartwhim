import { db, last10 } from "./db";
import { getSetting } from "./orders";

// Rule: a customer whose earlier order was returned (not received) pays the whole order in advance
// (JazzCash / Easypaisa / bank) before it is sent. Nothing is collected on delivery.

export const ADVANCE_ACCOUNTS_KEY = "advance_accounts";

/** True when this phone number has at least one returned order. */
export async function hasReturnedBefore(phone: string): Promise<boolean> {
  const row = await (
    await db()
  )
    .prepare(`SELECT 1 AS hit FROM orders WHERE phone_last10 = ? AND status = 'returned' LIMIT 1`)
    .bind(last10(phone))
    .first<{ hit: number }>();
  return !!row;
}

/** How much to collect in advance: the full order total. */
export function advanceFor(total: number): number {
  return total;
}

/** Where customers send the advance. Set in the admin dashboard. */
export async function advanceAccounts(): Promise<string> {
  return (await getSetting(ADVANCE_ACCOUNTS_KEY).catch(() => null)) ?? "";
}
