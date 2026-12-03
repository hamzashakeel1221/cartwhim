import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { keepOriginal, save4k, save4kStream } from "@/lib/media";
import { log } from "@/lib/log";
import { uuidSchema } from "@/lib/validation";

/** PUT the 4K version of a photo as the raw request body. The original is always kept. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success)
    return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  const length = Number(req.headers.get("content-length"));
  if (length > 60_000_000)
    return NextResponse.json({ error: "4K photo is larger than 60 MB" }, { status: 413 });
  // Streamed straight into storage when the size is known, so a 30 MB photo never sits in memory (CPU limit).
  const saving =
    req.body && length > 0
      ? save4kStream(id, req.body, length)
      : req.arrayBuffer().then((data) => save4k(id, data));
  const res = await saving.catch((e) => {
    log.error("admin.photo_4k_save_failed", e, { id });
    return { error: "Could not save" };
  });
  return "error" in res ? NextResponse.json(res, { status: 400 }) : NextResponse.json(res);
}

/** DELETE: the 4K version failed the quality check; keep the original and take the photo off the upscale queue. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success)
    return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  return NextResponse.json({ ok: await keepOriginal(id) });
}
