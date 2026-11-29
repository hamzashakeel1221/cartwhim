import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { HhcError } from "@/lib/hhc";
import { applyMarketPrices, planMarketPrices } from "@/lib/market-pricing";

// GET: preview the Rs 50-under-market prices (changes nothing). POST {includeBelowPolicy}: apply them.
function failed(e: unknown) {
  console.error("Market pricing failed", e);
  return NextResponse.json({ error: e instanceof HhcError ? e.message : "Market pricing failed" }, { status: e instanceof HhcError ? e.status : 500 });
}

export async function GET(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  try {
    return NextResponse.json({ lines: await planMarketPrices() });
  } catch (e) {
    return failed(e);
  }
}

export async function POST(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  try {
    const body = (await req.json().catch(() => ({}))) as { includeBelowPolicy?: boolean };
    return NextResponse.json(await applyMarketPrices(body.includeBelowPolicy === true));
  } catch (e) {
    return failed(e);
  }
}
