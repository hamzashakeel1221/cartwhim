import { profitFor } from "@/lib/pricing";
import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { z } from "zod";
import { guardAdmin } from "@/lib/admin-guard";
import { categories } from "@/lib/catalog";
import { getHhcProduct, hhcCostAndStock, hhcSku, HhcError, htmlToText } from "@/lib/hhc";
import {
  addPhoto,
  createProduct,
  findSupplierProduct,
  MAX_PHOTOS,
  sniffImage,
} from "@/lib/product-store";
import { addImage } from "@/lib/media";
import { saveHhcVariants, setVariantPrice } from "@/lib/variants";
import { log } from "@/lib/log";

const schema = z.object({
  id: z.number().int().positive(),
  variationId: z.number().int().positive().nullable().optional(),
  category: z.string(),
  price: z.number().int().min(1).max(10_000_000),
  compareAt: z.number().int().min(0).max(10_000_000).nullable().optional(),
  name: z.string().trim().min(3).max(120).optional(),
  published: z.boolean().default(true),
  enhance: z.boolean().default(false),
});

const MAX_PHOTO_BYTES = 40_000_000;

// Optional light touch-up with Cloudflare Images: square white canvas, slightly brighter, a touch more contrast and
// sharpness. It never crops, recolours or reshapes the product, so it still looks exactly like what the customer gets.
async function touchUp(
  data: ArrayBuffer,
): Promise<{ data: ArrayBuffer; thumb: ArrayBuffer } | null> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const run = async (size: number) => {
      if (!env.IMAGES) throw new Error("No Images binding");
      const out = await env.IMAGES.input(new Response(data).body!)
        .transform({
          width: size,
          height: size,
          fit: "pad",
          background: "#ffffff",
          brightness: 1.05,
          contrast: 1.05,
          sharpen: 1,
        })
        .output({ format: "image/webp", quality: 85 });
      return out.response().arrayBuffer();
    };
    const [big, small] = await Promise.all([run(1200), run(560)]);
    return big.byteLength <= 1_800_000 ? { data: big, thumb: small } : null;
  } catch (e) {
    log.warn("hhc.photo_touchup_failed", { error: e });
    return null;
  }
}

function describe(name: string, html: string | null | undefined) {
  const text = htmlToText(html).slice(0, 3000);
  return text.length < 10 ? `${name}. Cash on delivery all over Pakistan.` : text;
}

/** Downloads one supplier photo into our storage. True when it was added. */
async function copyPhoto(slug: string, url: string, enhance: boolean): Promise<boolean> {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const data = await res.arrayBuffer();
    if (data.byteLength > MAX_PHOTO_BYTES || !sniffImage(new Uint8Array(data))) return false;
    const better = enhance ? await touchUp(data) : null;
    // Without the touch-up the photo is kept byte for byte, at full resolution, in R2.
    const added = better
      ? await addPhoto(slug, "image/webp", better.data, better.thumb)
      : await addImage(slug, data, { sourceUrl: url });
    return "id" in added;
  } catch (e) {
    log.warn("hhc.photo_copy_failed", { url, error: e });
    return false;
  }
}

type ImportRequest = z.infer<typeof schema>;
type Product = NonNullable<Awaited<ReturnType<typeof getHhcProduct>>>;

/** Copies the supplier's photos into our own storage so the store never depends on HHC's image links. */
async function copyPhotos(slug: string, urls: (string | null | undefined)[], enhance: boolean) {
  const usable = urls.filter((u): u is string => typeof u === "string" && u.startsWith("https://"));
  let photos = 0;
  for (const url of new Set(usable)) {
    if (photos >= MAX_PHOTOS) break;
    if (await copyPhoto(slug, url, enhance)) photos++;
  }
  return photos;
}

/** Why this HHC product can't be imported as asked, or null when it can. */
async function importProblem(p: Product, v: ImportRequest, cost: number) {
  if (p.type === "variable" && !v.variationId)
    return NextResponse.json({ error: "Choose a variation" }, { status: 400 });
  // Any option of this HHC product already in the store counts (indexed lookup, not a read of every product).
  const existing = await findSupplierProduct("hhc", hhcSku(p.id));
  if (existing)
    return NextResponse.json({ error: "Already imported", slug: existing.slug }, { status: 409 });
  // Pricing policy (lib/pricing.ts): profit must stay at or above the policy for this cost (cost may have changed since the search).
  if (v.price - cost < profitFor(cost))
    return NextResponse.json(
      {
        error: `HHC's cost is now Rs. ${cost}. Search again to get a price that keeps your profit policy.`,
      },
      { status: 409 },
    );
  return null;
}

async function importProduct(v: ImportRequest) {
  const p = await getHhcProduct(v.id);
  if (!p) return NextResponse.json({ error: "HHC no longer lists this product" }, { status: 404 });
  const { cost, stock } = hhcCostAndStock(p, v.variationId ?? null);
  const problem = await importProblem(p, v, cost);
  if (problem) return problem;

  const variation = v.variationId ? p.variations?.find((x) => x.id === v.variationId) : undefined;
  const onSale = Boolean(v.compareAt && v.compareAt > v.price);
  const slug = await createProduct({
    name: (v.name ?? p.name).slice(0, 120),
    category: v.category,
    supplier: "hhc",
    supplierSku: hhcSku(p.id, v.variationId),
    cost,
    price: v.price,
    compareAt: onSale ? v.compareAt! : null,
    stock,
    description: describe(p.name, p.description),
    highlights: [],
    tags: onSale ? ["new", "deal"] : ["new"],
    scroll3d: true,
    published: v.published,
  });

  // A product with options gets all of them (the shopper picks size or colour on the product page). The option
  // chosen here keeps the price you set; the others are priced by the profit policy.
  if (p.type === "variable") await saveHhcVariants(slug, p);
  if (p.type === "variable" && variation) await setVariantPrice(slug, `v${variation.id}`, v.price);

  const photos = await copyPhotos(
    slug,
    [variation?.product_thumbnail, p.product_thumbnail, ...(p.product_galleries ?? [])],
    v.enhance,
  );
  return NextResponse.json({ slug, photos });
}

export async function POST(req: Request) {
  const denied = guardAdmin(req);
  if (denied) return denied;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const v = parsed.data;
  if (!categories.some((c) => c.slug === v.category))
    return NextResponse.json({ error: "Choose a category" }, { status: 400 });

  try {
    return await importProduct(v);
  } catch (e) {
    log.error("hhc.import_failed", e);
    if (e instanceof HhcError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json(
      { error: "Could not import. Has the database been updated (npm run db:migrate:remote)?" },
      { status: 500 },
    );
  }
}
