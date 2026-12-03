import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { HhcError, searchHhcProducts } from "@/lib/hhc";
import { listSupplierProducts } from "@/lib/product-store";
import { log } from "@/lib/log";
import { hhcSearchSchema, queryFields } from "@/lib/validation";

export async function GET(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { q, page, sort } = hhcSearchSchema.parse(queryFields(new URL(req.url).searchParams));
  try {
    const [list, linked] = await Promise.all([
      searchHhcProducts({
        search: q,
        page,
        perPage: 24,
        ...(sort === "price"
          ? { sort: "price", order: "asc" }
          : sort === "new"
            ? { sort: "created_at", order: "desc" }
            : {}),
      }),
      listSupplierProducts("hhc").catch(() => []),
    ]);
    // Which HHC products are already in the store, so the admin page can say "Imported".
    const imported: Record<string, string> = {};
    for (const l of linked) if (l.supplierSku) imported[l.supplierSku] = l.slug;
    return NextResponse.json({
      page: list.current_page,
      total: list.total,
      products: list.data,
      imported,
    });
  } catch (e) {
    const status = e instanceof HhcError ? e.status : 500;
    log.error("hhc.search_failed", e, { status });
    return NextResponse.json(
      { error: e instanceof HhcError ? e.message : "Could not reach HHC" },
      { status },
    );
  }
}
