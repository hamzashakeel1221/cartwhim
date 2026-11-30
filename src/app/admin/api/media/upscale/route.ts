import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { pendingUpscale, TARGET_4K } from "@/lib/media";
import { log } from "@/lib/log";

// Used by scripts/upscale-4k (runs on your PC): the photos that still need a 4K version.
export async function GET(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const url = new URL(req.url);
  const limit = Math.max(1, Math.min(200, Number(url.searchParams.get("limit")) || 50));
  const after = (url.searchParams.get("after") ?? "").slice(0, 80);
  try {
    return NextResponse.json({ target: TARGET_4K, ...(await pendingUpscale(limit, after)) });
  } catch (e) {
    log.error("admin.upscale_list_failed", e);
    return NextResponse.json(
      { error: "Could not list photos. Has migration 0006 been applied?" },
      { status: 500 },
    );
  }
}
