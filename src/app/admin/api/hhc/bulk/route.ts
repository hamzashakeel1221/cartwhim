import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { bulkProgress, failed, importOne, mediaStats, PASSED } from "@/lib/bulk-import";
import { HhcError } from "@/lib/hhc";
import { log } from "@/lib/log";
import { bulkImportSchema } from "@/lib/validation";

/** The passed products (best score first) and how far the import has got. */
export async function GET(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  try {
    // The 4K numbers alone (polled by the admin page): don't also read every import row.
    if (new URL(req.url).searchParams.get("stats") === "1")
      return NextResponse.json({ media: await mediaStats() });
    const [progress, media] = await Promise.all([bulkProgress(), mediaStats()]);
    return NextResponse.json({
      media,
      products: PASSED.map(({ slug, name, score, hold }) => ({ slug, name, score, hold })),
      progress: Object.fromEntries(progress.map((p) => [p.source_slug, p])),
    });
  } catch (e) {
    log.error("admin.bulk_progress_failed", e);
    return NextResponse.json(
      { error: "Run the database update first (migration 0006)." },
      { status: 500 },
    );
  }
}

/** Import one product: { slug } from the passed list. */
export async function POST(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const parsed = bulkImportSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "No product" }, { status: 400 });
  const { slug } = parsed.data;
  try {
    return NextResponse.json(await importOne(slug));
  } catch (e) {
    log.error("admin.bulk_import_failed", e, { slug });
    const message = e instanceof HhcError ? e.message : "Unexpected error";
    // A refused key or HHC being down stops the whole run; anything else is recorded and the run moves on.
    if (e instanceof HhcError && (e.status === 503 || /refused the app key/.test(e.message)))
      return NextResponse.json({ error: message, stop: true }, { status: 502 });
    return NextResponse.json(
      await failed(slug, message).catch(() => ({ status: "failed", message })),
    );
  }
}
