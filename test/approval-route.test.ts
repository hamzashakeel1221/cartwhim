import { beforeEach, describe, expect, it } from "vitest";
import { PUT } from "@/app/admin/api/products/[slug]/approval/route";
import { createProduct, getCatalog, invalidateCatalog } from "@/lib/product-store";
import { products as builtIn } from "@/lib/catalog";
import { resetCloudflare } from "./fake-cloudflare";

const put = (slug: string, body: unknown, admin = true) =>
  PUT(
    new Request(`https://shop.test/admin/api/products/${slug}/approval`, {
      method: "PUT",
      headers: admin ? { "x-cartwhim-admin": "1", "sec-fetch-site": "same-origin" } : {},
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ slug }) },
  );

beforeEach(() => {
  resetCloudflare();
  invalidateCatalog();
});

describe("PUT /admin/api/products/[slug]/approval", () => {
  it("approves a product for the store and takes it back out", async () => {
    const slug = await createProduct({
      name: "Desk Lamp",
      category: "home-kitchen",
      supplier: "hhc",
      price: 1500,
      stock: 4,
      description: "A lamp.",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    });
    expect(await getCatalog()).toEqual([]);
    const res = await put(slug, { approved: true });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, approved: true });
    expect((await getCatalog()).map((p) => p.slug)).toEqual([slug]);
    expect((await put(slug, { approved: false })).status).toBe(200);
    expect(await getCatalog()).toEqual([]);
  });
  it("works for built-in products", async () => {
    expect((await put(builtIn[0].slug, { approved: true })).status).toBe(200);
    expect((await getCatalog()).map((p) => p.slug)).toEqual([builtIn[0].slug]);
  });
  it("refuses bad requests, unknown products and calls without the admin header", async () => {
    expect((await put(builtIn[0].slug, { approved: "yes" })).status).toBe(400);
    expect((await put("no-such-product", { approved: true })).status).toBe(404);
    expect((await put("../etc", { approved: true })).status).toBe(404);
    expect((await put(builtIn[0].slug, { approved: true }, false)).status).toBe(403);
    expect(await getCatalog()).toEqual([]);
  });
});
