import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { keepOriginal, save4k } from "@/lib/media";

/** PUT the 4K version of a photo as the raw request body. The original is always kept. */
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  const length = Number(req.headers.get("content-length"));
  if (length > 60_000_000) return NextResponse.json({ error: "4K photo is larger than 60 MB" }, { status: 413 });
  const res = await save4k(id, await req.arrayBuffer()).catch((e) => {
    console.error(e);
    return { error: "Could not save" };
  });
  return "error" in res ? NextResponse.json(res, { status: 400 }) : NextResponse.json(res);
}

/** DELETE: the 4K version failed the quality check; keep the original and take the photo off the upscale queue. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "Photo not found" }, { status: 404 });
  return NextResponse.json({ ok: await keepOriginal(id) });
}
