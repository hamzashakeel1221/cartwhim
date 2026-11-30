import { getCloudflareContext } from "@opennextjs/cloudflare";
import { drizzle } from "drizzle-orm/d1";
import * as schema from "@/db/schema";

/** The raw D1 binding, for queries not yet moved to Drizzle. */
export async function db(): Promise<D1Database> {
  const { env } = await getCloudflareContext({ async: true });
  return env.DB;
}

/**
 * Type-safe Drizzle client on the same D1 binding. Every value is sent as a bound parameter, so user input can
 * never change the SQL. D1 has no connections to pool: each query is an HTTP-free call to the binding.
 */
export async function orm() {
  return drizzle(await db(), { schema });
}

export const last10 = (phone: string) => phone.replace(/\D/g, "").slice(-10);
