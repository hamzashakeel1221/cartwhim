import { NextResponse } from "next/server";
import { guardAdmin } from "@/lib/admin-guard";
import { deletePhoto, makeMainPhoto } from "@/lib/product-store";
import { uuidSchema } from "@/lib/validation";

const notFound = () => NextResponse.json({ error: "Photo not found" }, { status: 404 });

type Ctx = { params: Promise<{ id: string }> };

export async function DELETE(req: Request, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) return notFound();
  const ok = await deletePhoto(id.data).catch(() => false);
  return ok
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Photo not found" }, { status: 404 });
}

/** PATCH makes the photo the main (first) one. */
export async function PATCH(req: Request, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const id = uuidSchema.safeParse((await params).id);
  if (!id.success) return notFound();
  const ok = await makeMainPhoto(id.data).catch(() => false);
  return ok
    ? NextResponse.json({ ok: true })
    : NextResponse.json({ error: "Photo not found" }, { status: 404 });
}
