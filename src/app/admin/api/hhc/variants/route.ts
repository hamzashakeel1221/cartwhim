import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { db } from "@/lib/db";
import { getHhcProducts, HhcError, parseHhcSku } from "@/lib/hhc";
import { invalidateCatalog } from "@/lib/product-store";
import { stripOptionName } from "@/lib/variant-options";
import { saveHhcVariants } from "@/lib/variants";
import { log as logger } from "@/lib/log";

// One-time backfill: products imported before sizes and colours existed were saved with a single HHC option
// (supplier_sku "<productId>-v<variationId>", the option's name added to the product name). This loads all
// their options from HHC, a batch at a time, and tidies the name. Safe to run again: finished products are skipped.

type Legacy = { slug: string; name: string; supplier_sku: string };

// Also picks up products whose options were saved by a step Cloudflare cut off before it could tidy the name.
const PENDING = `FROM products p WHERE p.supplier = 'hhc'
  AND (p.supplier_sku LIKE '%-v%' OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_slug = p.slug))
  AND NOT EXISTS (SELECT 1 FROM variant_backfill b WHERE b.product_slug = p.slug)`;

async function counts() {
  const d = await db();
  const [pending, done] = await d.batch([
    d.prepare(`SELECT COUNT(*) AS n ${PENDING}`),
    d.prepare(
      `SELECT status, COUNT(*) AS n, SUM(options) AS options FROM variant_backfill GROUP BY status`,
    ),
  ]);
  const by = Object.fromEntries(
    (done.results as { status: string; n: number; options: number }[]).map((r) => [r.status, r]),
  );
  return {
    remaining: (pending.results[0] as { n: number }).n,
    withOptions: by.done?.n ?? 0,
    options: (by.done?.options ?? 0) + (by.single?.options ?? 0),
    singleOption: by.single?.n ?? 0,
    failed: by.failed?.n ?? 0,
  };
}

export async function GET(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  try {
    return NextResponse.json(await counts());
  } catch (e) {
    logger.error("admin.variant_counts_failed", e);
    return NextResponse.json(
      { error: "Run the database update first (migration 0008)." },
      { status: 500 },
    );
  }
}

export async function POST(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  try {
    const d = await db();
    // ?retry=1 tries the products that failed last time again.
    const q = new URL(req.url).searchParams;
    if (q.get("retry") === "1")
      await d.prepare(`DELETE FROM variant_backfill WHERE status = 'failed'`).run();
    // ?redo=1 reads every product's options from HHC again (after a fix to how option names are read).
    if (q.get("redo") === "1") await d.prepare(`DELETE FROM variant_backfill`).run();
    const { results } = await d
      .prepare(`SELECT p.slug, p.name, p.supplier_sku ${PENDING} ORDER BY p.created_at LIMIT 8`)
      .all<Legacy>();
    if (!results.length) return NextResponse.json({ processed: 0, ...(await counts()) });
    const refs = results.map((r) => ({ ...r, ref: parseHhcSku(r.supplier_sku) }));
    const hhc = new Map(
      (await getHhcProducts(refs.flatMap((r) => (r.ref ? [r.ref.productId] : [])))).map((p) => [
        p.id,
        p,
      ]),
    );
    const now = new Date().toISOString();
    const log: D1PreparedStatement[] = [];
    const note = (slug: string, status: string, options: number, message: string | null) =>
      log.push(
        d
          .prepare(
            `INSERT OR REPLACE INTO variant_backfill (product_slug, status, options, message, updated_at) VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(slug, status, options, message, now),
      );
    for (const r of refs) {
      const p = r.ref ? hhc.get(r.ref.productId) : undefined;
      if (!p) {
        note(r.slug, "failed", 0, "HHC no longer lists this product");
        continue;
      }
      try {
        // The option the old import used: from the code, or (if the code was already updated) from the name's ending.
        const byCode = p.variations?.find((v) => v.id === r.ref!.variationId)?.name;
        const oldOption =
          byCode ??
          p.variations?.map((v) => v.name).find((n) => stripOptionName(r.name, n) !== r.name);
        const { options } = await saveHhcVariants(r.slug, p);
        const name = stripOptionName(r.name, oldOption);
        if (name !== r.name)
          log.push(d.prepare(`UPDATE products SET name = ? WHERE slug = ?`).bind(name, r.slug));
        note(r.slug, options > 1 ? "done" : "single", options, null);
        // Saved after each product, so a step cut off half way loses nothing.
        await d.batch(log.splice(0));
      } catch (e) {
        logger.error("hhc.variant_backfill_failed", e, { slug: r.slug });
        note(
          r.slug,
          "failed",
          0,
          (e instanceof Error ? e.message : "Unexpected error").slice(0, 300),
        );
      }
    }
    if (log.length) await d.batch(log);
    invalidateCatalog();
    return NextResponse.json({ processed: results.length, ...(await counts()) });
  } catch (e) {
    logger.error("hhc.variant_backfill_failed", e);
    if (e instanceof HhcError)
      return NextResponse.json({ error: e.message, stop: true }, { status: e.status });
    return NextResponse.json(
      { error: "Run the database update first (migration 0008).", stop: true },
      { status: 500 },
    );
  }
}
