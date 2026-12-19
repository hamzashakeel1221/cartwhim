import { NextResponse } from "next/server";
import { z } from "zod";
import { guardAdmin } from "@/lib/admin-guard";
import { setApproval } from "@/lib/product-store";
import { slugSchema } from "@/lib/validation";

type Ctx = { params: Promise<{ slug: string }> };

const bodySchema = z.object({ approved: z.boolean() });

/** Approve a product for the store ({ approved: true }) or take it out of the store ({ approved: false }). */
export async function PUT(req: Request, { params }: Ctx) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const body = bodySchema.safeParse(await req.json().catch(() => null));
  if (!body.success)
    return NextResponse.json({ error: "Send { approved: true | false }" }, { status: 400 });
  const slug = slugSchema.safeParse((await params).slug);
  const ok = slug.success && (await setApproval(slug.data, body.data.approved).catch(() => false));
  return ok
    ? NextResponse.json({ ok: true, approved: body.data.approved })
    : NextResponse.json({ error: "Product not found" }, { status: 404 });
}
