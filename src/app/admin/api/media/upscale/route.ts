import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { pendingUpscale, TARGET_4K } from "@/lib/media";
import { log } from "@/lib/log";
import { queryFields, upscaleQuerySchema } from "@/lib/validation";

// Used by scripts/upscale-4k (runs on your PC): the photos that still need a 4K version.
export async function GET(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { limit, after } = upscaleQuerySchema.parse(queryFields(new URL(req.url).searchParams));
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
