import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { log, release } from "@/lib/log";

// For uptime monitors (UptimeRobot / Better Stack): 200 {"status":"ok"} when the site and database answer, 503 when not.
// "SELECT 1" checks D1 is reachable without reading any table rows, so pinging every minute costs no D1 row reads.
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  let database: "ok" | "down" = "ok";
  try {
    await (await db()).prepare("SELECT 1").first();
  } catch (e) {
    database = "down";
    log.error("health.database_down", e);
  }
  const ok = database === "ok";
  return NextResponse.json(
    {
      status: ok ? "ok" : "degraded",
      database,
      version: release() ?? null,
      ms: Date.now() - started,
    },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } },
  );
}

// Some monitors send HEAD requests.
export async function HEAD() {
  const res = await GET();
  return new NextResponse(null, { status: res.status, headers: res.headers });
}
