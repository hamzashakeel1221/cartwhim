import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HhcProduct } from "@/lib/hhc";

const hhcApi = {
  getHhcProductBySlug: vi.fn(async (): Promise<{ id: number } | null> => ({ id: 501 })),
  getHhcProduct: vi.fn(async (): Promise<HhcProduct | null> => null),
};
vi.mock("@/lib/hhc", async (orig) => ({
  ...(await orig<typeof import("@/lib/hhc")>()),
  ...hhcApi,
}));

const { bulkProgress, failed, importOne, mediaStats, PASSED } = await import("@/lib/bulk-import");
const { getAdminProduct, listPhotos, invalidateCatalog, createProduct } =
  await import("@/lib/product-store");
const { listVariants } = await import("@/lib/variants");
const { priceFor, wasPriceFor } = await import("@/lib/pricing");
const { cf, resetCloudflare } = await import("./fake-cloudflare");
const { jpeg } = await import("./helpers");

const first = PASSED.find((p) => !p.hold)!;
const held = PASSED.find((p) => p.hold)!;
const cdn = (n: string) =>
  `https://hhcnewapp.blr1.cdn.digitaloceanspaces.com/uploads/2026/${n}.jpg`;
const product = (extra: Partial<HhcProduct> = {}): HhcProduct =>
  ({
    id: 501,
    name: "HHC name",
    description: "<p>Strong elastic gloves for work.</p>",
    type: "simple",
    wholesalePrice: 315,
    salePrice: 600,
    pdr: 80,
    quantity: 40,
    status_name: "Publish",
    stock_status_name: "In Stock",
    product_thumbnail: cdn("main"),
    product_galleries: [cdn("main"), cdn("side")],
    ...(extra as object),
    video_url: "https://cdn.example/demo.mp4",
  }) as HhcProduct;

beforeEach(() => {
  resetCloudflare();
  invalidateCatalog();
  hhcApi.getHhcProductBySlug.mockClear().mockResolvedValue({ id: 501 });
  hhcApi.getHhcProduct.mockClear().mockResolvedValue(product());
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(jpeg(800, 800) as BodyInit, {
          headers: { "content-length": String(jpeg(800, 800).length) },
        }),
    ),
  );
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("bulk import of passed products", () => {
  it("imports a product priced by the profit policy, with its photos copied to R2 and videos linked", async () => {
    const r = await importOne(first.slug);
    expect(r).toMatchObject({ status: "done", photos: 2, videos: 1, message: null });
    const p = (await getAdminProduct(r.product_slug!))!;
    expect(p).toMatchObject({
      name: first.name,
      cost: 315,
      price: priceFor(315),
      compareAt: wasPriceFor(priceFor(315)),
      stock: 40,
      supplierSku: "501",
      published: true,
      description: "Strong elastic gloves for work.",
    });
    expect(p.tags).toEqual(["new", "deal"]);
    expect([...cf.env.MEDIA!.files.keys()].filter((k) => k.startsWith("products/"))).toHaveLength(
      2,
    );
    expect((await listPhotos(r.product_slug!)).map((x) => x.kind)).toEqual([
      "image",
      "image",
      "video",
    ]);
    expect(await mediaStats()).toEqual({ photos: 2, photos4k: 0, videos: 1 });
  });
  it("is safe to run twice", async () => {
    const a = await importOne(first.slug);
    const b = await importOne(first.slug);
    expect(b.product_slug).toBe(a.product_slug);
    expect(hhcApi.getHhcProduct).toHaveBeenCalledTimes(1);
    expect(await bulkProgress()).toHaveLength(1);
  });
  it("imports names that need checking as hidden", async () => {
    const r = await importOne(held.slug);
    expect(r.message).toMatch(/^Hidden:/);
    expect((await getAdminProduct(r.product_slug!))!.published).toBe(false);
  });
  it("skips products HHC dropped or has no stock of", async () => {
    hhcApi.getHhcProductBySlug.mockResolvedValueOnce(null);
    expect(await importOne(first.slug)).toMatchObject({
      status: "skipped",
      message: "HHC no longer lists this product",
    });
    resetCloudflare();
    hhcApi.getHhcProduct.mockResolvedValueOnce(product({ quantity: 0 }));
    expect(await importOne(first.slug)).toMatchObject({
      status: "skipped",
      message: "Out of stock at HHC",
    });
    resetCloudflare();
    hhcApi.getHhcProduct.mockResolvedValueOnce(
      product({
        type: "variable",
        variations: [
          {
            id: 1,
            name: "Red",
            status: 1,
            sale_price: 300,
            quantity: 0,
            sku: null,
            product_thumbnail: null,
          },
        ],
      }),
    );
    expect(await importOne(first.slug)).toMatchObject({
      status: "skipped",
      message: "No option in stock at HHC",
    });
    expect(await importOne("not-in-the-list")).toMatchObject({ status: "failed" });
  });
  it("imports every option of a product with sizes or colours", async () => {
    hhcApi.getHhcProduct.mockResolvedValueOnce(
      product({
        type: "variable",
        variations: [
          {
            id: 1,
            name: "Gloves - Red",
            status: 1,
            sale_price: 300,
            quantity: 5,
            sku: null,
            product_thumbnail: null,
          },
          {
            id: 2,
            name: "Gloves - Blue",
            status: 1,
            sale_price: 350,
            quantity: 2,
            sku: null,
            product_thumbnail: null,
          },
        ],
      }),
    );
    const r = await importOne(first.slug);
    expect((await listVariants(r.product_slug!)).map((v) => v.name)).toEqual(["Red", "Blue"]);
  });
  it("adds photos to a product that was already in the store without any", async () => {
    const slug = await createProduct({
      name: "Existing",
      category: "fashion",
      supplier: "hhc",
      supplierSku: "501",
      price: 700,
      stock: 3,
      description: "Already here.",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    });
    const r = await importOne(first.slug);
    expect(r).toMatchObject({
      status: "done",
      product_slug: slug,
      message: "Was already in the store, photos added",
      photos: 2,
    });
  });
  it("skips photos that fail to download, and links photos when R2 is not connected", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 404 })),
    );
    expect((await importOne(first.slug)).message).toBe("No photos copied");
    resetCloudflare({ MEDIA: undefined });
    const r = await importOne(first.slug);
    expect(r.photos).toBe(2);
    expect((await listPhotos(r.product_slug!)).filter((p) => p.kind === "image")).toHaveLength(2);
  });
  it("records failures", async () => {
    await failed(first.slug, "x".repeat(400));
    const [row] = await bulkProgress();
    expect(row).toMatchObject({ status: "failed" });
    expect(row.message).toHaveLength(300);
  });
});
