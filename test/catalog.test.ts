import { describe, expect, it } from "vitest";
import {
  categories,
  emptyOverlay,
  getCategory,
  hasScroll3d,
  liteOverlay,
  mergeCatalog,
  productPhotoUrl,
  products,
  productSku,
  productVideoUrl,
  type Product,
} from "@/lib/catalog";
import { isOwnPhoto, photoSrc } from "@/lib/photo-src";

const admin = (slug: string, extra: Partial<Product> = {}): Product => ({
  slug,
  name: slug,
  category: "home-kitchen",
  supplier: "hhc",
  price: 1009,
  rating: 0,
  reviews: 0,
  stock: 5,
  icon: "x",
  description: "long text",
  highlights: ["a"],
  fromAdmin: true,
  cost: 500,
  supplierSku: "123",
  ...extra,
});

describe("built-in catalog", () => {
  it("has unique slugs and every product's category exists", () => {
    expect(new Set(products.map((p) => p.slug)).size).toBe(products.length);
    for (const p of products) expect(getCategory(p.category), p.slug).toBeTruthy();
  });
  it("has sane prices", () => {
    for (const p of products) {
      expect(p.price, p.slug).toBeGreaterThan(0);
      if (p.compareAt) expect(p.compareAt, p.slug).toBeGreaterThan(p.price);
    }
  });
  it("has unique category slugs", () => {
    expect(new Set(categories.map((c) => c.slug)).size).toBe(categories.length);
  });
});

describe("mergeCatalog", () => {
  it("is empty when nothing is approved", () => {
    expect(mergeCatalog(emptyOverlay)).toEqual([]);
    expect(mergeCatalog({ added: [], photos: {}, approved: [] })).toEqual([]);
  });
  it("shows only the approved built-in products", () => {
    const out = mergeCatalog({ added: [], photos: {}, approved: [products[1].slug, "unknown"] });
    expect(out).toEqual([products[1]]);
  });
  it("puts admin products first", () => {
    const all = products.map((p) => p.slug);
    const out = mergeCatalog({ added: [admin("a1")], photos: {}, approved: all });
    expect(out[0].slug).toBe("a1");
    expect(out).toHaveLength(products.length + 1);
  });
  it("uses uploaded photos and videos, for admin and built-in products", () => {
    const builtIn = products[0].slug;
    const out = mergeCatalog({
      added: [admin("a1")],
      approved: [builtIn],
      photos: {
        a1: {
          images: ["/api/photo/1"],
          thumbs: ["/api/photo/1?s=thumb"],
          videos: ["/api/video/9"],
        },
        [builtIn]: { images: ["/api/photo/2"], thumbs: ["/api/photo/2?s=thumb"] },
      },
    });
    const a1 = out.find((p) => p.slug === "a1")!;
    expect(a1.images).toEqual(["/api/photo/1"]);
    expect(a1.thumbs).toEqual(["/api/photo/1?s=thumb"]);
    expect(a1.videos).toEqual(["/api/video/9"]);
    expect(out.find((p) => p.slug === builtIn)!.images).toEqual(["/api/photo/2"]);
  });
  it("keeps a product's own photos when its photo entry is empty", () => {
    const p = products.find((x) => x.images?.length)!;
    const out = mergeCatalog({
      added: [],
      photos: { [p.slug]: { images: [], thumbs: [] } },
      approved: [p.slug],
    });
    expect(out.find((x) => x.slug === p.slug)!.images).toEqual(p.images);
  });
});

describe("liteOverlay (what the browser gets)", () => {
  const lite = liteOverlay({
    added: [admin("a1")],
    photos: {
      a1: {
        images: ["/api/photo/1", "/api/photo/2"],
        thumbs: ["/api/photo/1?s=thumb", "/api/photo/2?s=thumb"],
        videos: ["/api/video/1"],
      },
    },
  });
  it("never sends cost, supplier code or descriptions", () => {
    const p = lite.added[0];
    expect(p.cost).toBeUndefined();
    expect(p.supplierSku).toBeUndefined();
    expect(p.description).toBe("");
    expect(p.highlights).toEqual([]);
    expect(JSON.stringify(lite)).not.toContain("long text");
  });
  it("passes on which built-in products are approved", () => {
    expect(lite.approved).toEqual([]);
    expect(liteOverlay({ added: [], photos: {}, approved: ["x"] }).approved).toEqual(["x"]);
  });
  it("sends only the first photo and no videos", () => {
    expect(lite.photos.a1).toEqual({ images: ["/api/photo/1"], thumbs: ["/api/photo/1?s=thumb"] });
  });
});

describe("helpers", () => {
  it("productSku is CW- plus initials and the price's last 3 digits", () => {
    expect(productSku(admin("digital-luggage-scale-50kg", { price: 1309 }))).toBe("CW-DLS5309");
  });
  it("3D scroll needs 3 photos and can be turned off", () => {
    expect(hasScroll3d(admin("a", { images: ["1", "2"] }))).toBe(false);
    expect(hasScroll3d(admin("a", { images: ["1", "2", "3"] }))).toBe(true);
    expect(hasScroll3d(admin("a", { images: ["1", "2", "3"], scroll3d: false }))).toBe(false);
  });
  it("builds photo and video URLs", () => {
    expect(productPhotoUrl("abc")).toBe("/api/photo/abc");
    expect(productPhotoUrl("abc", true)).toBe("/api/photo/abc?s=thumb");
    expect(productVideoUrl("v")).toBe("/api/video/v");
  });
});

describe("photoSrc", () => {
  it("adds a width to the store's own photos, thumbnails included", () => {
    expect(photoSrc("/api/photo/abc", 800)).toBe("/api/photo/abc?w=800");
    expect(photoSrc("/api/photo/abc?s=thumb", 400)).toBe("/api/photo/abc?s=thumb&w=400");
  });
  it("leaves supplier photos alone (next/image resizes those)", () => {
    const u = "https://hhcnewapp.blr1.cdn.digitaloceanspaces.com/uploads/2026/x.jpg";
    expect(photoSrc(u, 800)).toBe(u);
    expect(isOwnPhoto(u)).toBe(false);
    expect(isOwnPhoto("/api/photo/1")).toBe(true);
  });
});
