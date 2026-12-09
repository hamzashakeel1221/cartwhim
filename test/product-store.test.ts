import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addPhoto,
  createProduct,
  deleteProduct,
  deletePhoto,
  findProduct,
  findSupplierProduct,
  getAdminProduct,
  getCatalog,
  getOverlay,
  invalidateCatalog,
  listAdminProducts,
  listPhotos,
  listSupplierProducts,
  makeMainPhoto,
  updateCostAndStock,
  updateProduct,
  type ProductInput,
} from "@/lib/product-store";
import { addImage, addLinked } from "@/lib/media";
import { products as builtIn } from "@/lib/catalog";
import { GET as catalogApi } from "@/app/api/catalog/route";
import { cf, resetCloudflare } from "./fake-cloudflare";
import { jpeg } from "./helpers";

const input = (extra: Partial<ProductInput> = {}): ProductInput => ({
  name: "Digital Kitchen Scale",
  category: "home-kitchen",
  supplier: "hhc",
  supplierSku: "555",
  cost: 500,
  price: 1009,
  compareAt: 1899,
  stock: 12,
  description: "Weighs up to 5 kg.",
  highlights: ["5 kg", "Tare"],
  tags: ["new"],
  scroll3d: true,
  published: true,
  ...extra,
});

beforeEach(() => {
  resetCloudflare();
  invalidateCatalog();
});

describe("creating and editing products", () => {
  it("creates a product with a slug from its name", async () => {
    const slug = await createProduct(input());
    expect(slug).toBe("digital-kitchen-scale");
    expect(await getAdminProduct(slug)).toMatchObject({
      name: "Digital Kitchen Scale",
      price: 1009,
      cost: 500,
      highlights: ["5 kg", "Tare"],
      tags: ["new"],
      published: true,
      fromAdmin: true,
    });
  });
  it("gives duplicate names their own slug", async () => {
    expect(await createProduct(input())).toBe("digital-kitchen-scale");
    expect(await createProduct(input())).toBe("digital-kitchen-scale-2");
    expect(await createProduct(input({ name: "Rock & Roll!!" }))).toBe("rock-and-roll");
    expect(await createProduct(input({ name: "!!!" }))).toBe("product");
  });
  it("never reuses a built-in product's slug", async () => {
    const taken = builtIn[0];
    const slug = await createProduct(input({ name: taken.slug.replace(/-/g, " ") }));
    expect(slug).not.toBe(taken.slug);
  });
  it("updates a product and keeps the customization flag unless it is sent", async () => {
    const slug = await createProduct(input({ needsCustomization: true }));
    expect(await updateProduct(slug, input({ price: 1209 }))).toBe(true);
    expect(await getAdminProduct(slug)).toMatchObject({ price: 1209, needsCustomization: true });
    await updateProduct(slug, input({ needsCustomization: false }));
    expect((await getAdminProduct(slug))!.needsCustomization).toBe(false);
    expect(await updateProduct("missing", input())).toBe(false);
  });
  it("keeps the shortlist flag unless it is sent", async () => {
    const slug = await createProduct(input({ shortlisted: true }));
    expect(await getAdminProduct(slug)).toMatchObject({
      shortlisted: true,
      needsCustomization: false,
    });
    await updateProduct(slug, input({ price: 1209 }));
    expect((await getAdminProduct(slug))!.shortlisted).toBe(true);
    await updateProduct(slug, input({ shortlisted: false }));
    expect((await getAdminProduct(slug))!.shortlisted).toBe(false);
  });
  it("deletes a product with its photos, files and options", async () => {
    const slug = await createProduct(input());
    await addImage(slug, jpeg(10, 10).slice().buffer);
    expect(cf.env.MEDIA!.files.size).toBe(1);
    expect(await deleteProduct(slug)).toBe(true);
    expect(await getAdminProduct(slug)).toBeNull();
    expect(cf.env.MEDIA!.files.size).toBe(0);
    expect(await listPhotos(slug)).toEqual([]);
    expect(await deleteProduct(slug)).toBe(false);
  });
});

describe("the storefront catalog", () => {
  it("shows published admin products first, with their photos, and hides drafts", async () => {
    const live = await createProduct(input());
    await createProduct(input({ name: "Hidden Draft", published: false }));
    const { id } = (await addImage(live, jpeg(10, 10).slice().buffer)) as { id: string };
    invalidateCatalog();
    const catalog = await getCatalog();
    expect(catalog[0].slug).toBe(live);
    expect(catalog[0].images).toEqual([`/api/photo/${id}`]);
    expect(catalog[0].thumbs).toEqual([`/api/photo/${id}?s=thumb`]);
    expect(catalog.some((p) => p.name === "Hidden Draft")).toBe(false);
    expect(catalog).toHaveLength(builtIn.length + 1);
  });
  it("uses supplier CDN photos directly, other links through /api/photo", async () => {
    const slug = await createProduct(input());
    const cdn = "https://hhcnewapp.blr1.cdn.digitaloceanspaces.com/uploads/2026/a.jpg";
    await addLinked(slug, "image", cdn);
    const other = (await addLinked(slug, "image", "https://elsewhere.example/b.jpg")) as {
      id: string;
    };
    invalidateCatalog();
    expect((await getOverlay()).photos[slug].images).toEqual([cdn, `/api/photo/${other.id}`]);
  });
  it("keeps the catalog in memory and in an R2 snapshot, and an admin change clears both", async () => {
    await createProduct(input());
    await getOverlay();
    expect(cf.env.MEDIA!.files.has("cache/catalog-overlay-v1.json")).toBe(true);
    const reads = cf.env.DB.queries.length;
    await getOverlay();
    expect(cf.env.DB.queries).toHaveLength(reads); // served from memory
    await createProduct(input({ name: "Second" }));
    await Promise.all(cf.waitUntil);
    expect(cf.env.MEDIA!.files.has("cache/catalog-overlay-v1.json")).toBe(false);
    expect((await getOverlay()).added.map((p) => p.name)).toContain("Second");
  });
  it("a new server instance reads the R2 snapshot instead of the database", async () => {
    await createProduct(input());
    await getOverlay(); // writes the snapshot
    vi.resetModules();
    const fresh = await import("@/lib/product-store"); // a new instance: empty memory
    const reads = cf.env.DB.queries.length;
    const overlay = await fresh.getOverlay();
    expect(overlay.added).toHaveLength(1);
    expect(cf.env.DB.queries).toHaveLength(reads);
  });
  it("findProduct loads the full description and options", async () => {
    const slug = await createProduct(input({ description: "The long story." }));
    invalidateCatalog();
    const listed = (await getCatalog()).find((p) => p.slug === slug)!;
    expect(listed.description).toBe(""); // lists never carry descriptions
    expect((await findProduct(slug))!.description).toBe("The long story.");
    expect(await findProduct("does-not-exist")).toBeUndefined();
    expect((await findProduct(builtIn[0].slug))!.slug).toBe(builtIn[0].slug);
  });
  it("the store keeps working with built-in products if the database is down", async () => {
    cf.env.DB.failNext = 10;
    const errors: unknown[] = [];
    const orig = console.error;
    console.error = (...a: unknown[]) => void errors.push(a);
    try {
      expect(await getCatalog()).toEqual(builtIn);
    } finally {
      console.error = orig;
    }
  });
});

describe("/api/catalog", () => {
  it("sends the slim catalog with a short browser cache", async () => {
    const slug = await createProduct(input({ description: "secret long description" }));
    invalidateCatalog();
    const res = await catalogApi();
    expect(res.headers.get("cache-control")).toContain("max-age=120");
    const body = (await res.json()) as { added: { slug: string; price: number; cost?: number }[] };
    expect(body.added[0]).toMatchObject({ slug, price: 1009 });
    expect(JSON.stringify(body)).not.toContain("secret long description");
    expect(body.added[0].cost).toBeUndefined();
  });
});

describe("photos in the admin", () => {
  it("lists photos and moves one to the front", async () => {
    const slug = await createProduct(input());
    const a = (await addImage(slug, jpeg(10, 10).slice().buffer)) as { id: string };
    const b = (await addImage(slug, jpeg(20, 20).slice().buffer)) as { id: string };
    expect((await listPhotos(slug)).map((p) => p.id)).toEqual([a.id, b.id]);
    expect(await makeMainPhoto(b.id)).toBe(true);
    expect((await listPhotos(slug)).map((p) => p.id)).toEqual([b.id, a.id]);
    expect(await makeMainPhoto("nope")).toBe(false);
    expect(await deletePhoto(a.id)).toBe(true);
    expect((await listPhotos(slug)).map((p) => p.id)).toEqual([b.id]);
  });
  it("old-style photos are stored in the database, up to the limit", async () => {
    const slug = await createProduct(input());
    for (let i = 0; i < 8; i++)
      expect(await addPhoto(slug, "image/jpeg", jpeg(5, 5).slice().buffer, null)).toHaveProperty(
        "id",
      );
    expect(await addPhoto(slug, "image/jpeg", jpeg(5, 5).slice().buffer, null)).toHaveProperty(
      "error",
    );
  });
  it("admin list shows drafts, photo counts and the customization filter", async () => {
    const a = await createProduct(input({ needsCustomization: true }));
    await createProduct(input({ name: "Draft", published: false }));
    await addImage(a, jpeg(10, 10).slice().buffer);
    const all = await listAdminProducts();
    expect(all.ready).toBe(true);
    expect(all.products.find((p) => p.slug === a)).toMatchObject({
      photoCount: 1,
      needsCustomization: true,
      published: true,
    });
    expect(all.products.find((p) => p.name === "Draft")!.published).toBe(false);
    const flagged = await listAdminProducts({ filter: "customization" });
    expect(flagged.products.map((p) => p.slug)).toEqual([a]);
  });
  it("admin list shows the shortlist flag and the shortlist filter", async () => {
    const a = await createProduct(input({ shortlisted: true }));
    const b = await createProduct(input({ name: "Wrench", needsCustomization: true }));
    await addImage(a, jpeg(10, 10).slice().buffer);
    const all = await listAdminProducts();
    expect(all.products.find((p) => p.slug === a)).toMatchObject({
      shortlisted: true,
      needsCustomization: false,
      photoCount: 1,
    });
    expect(all.products.find((p) => p.slug === b)!.shortlisted).toBe(false);
    expect(all.products.filter((p) => !p.fromAdmin).every((p) => !p.shortlisted)).toBe(true);
    const shortlist = await listAdminProducts({ filter: "shortlisted" });
    expect(shortlist.products.map((p) => p.slug)).toEqual([a]);
    expect(shortlist.products[0].photoCount).toBe(1);
    const custom = await listAdminProducts({ filter: "customization" });
    expect(custom.products.map((p) => p.slug)).toEqual([b]);
  });
});

describe("HHC links", () => {
  it("finds the store product for an HHC code, including old option codes", async () => {
    const a = await createProduct(input({ supplierSku: "777" }));
    const b = await createProduct(input({ name: "Old", supplierSku: "888-v12" }));
    expect((await findSupplierProduct("hhc", "777"))!.slug).toBe(a);
    expect((await findSupplierProduct("hhc", "888"))!.slug).toBe(b);
    expect(await findSupplierProduct("hhc", "77")).toBeNull();
    expect(await findSupplierProduct("oshi", "777")).toBeNull();
    expect((await listSupplierProducts("hhc")).map((p) => p.slug).sort()).toEqual([a, b].sort());
  });
  it("refreshes cost and stock without touching the price", async () => {
    const a = await createProduct(input());
    await updateCostAndStock([{ slug: a, cost: 650, stock: 0 }]);
    expect(await getAdminProduct(a)).toMatchObject({ cost: 650, stock: 0, price: 1009 });
    await updateCostAndStock([]);
  });
});
