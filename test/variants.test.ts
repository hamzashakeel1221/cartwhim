import { beforeEach, describe, expect, it } from "vitest";
import {
  listVariants,
  publicVariant,
  saveHhcVariants,
  setVariantPrice,
  slugsWithVariants,
  syncAllVariantStock,
} from "@/lib/variants";
import { createProduct, getAdminProduct, invalidateCatalog } from "@/lib/product-store";
import { priceFor, wasPriceFor } from "@/lib/pricing";
import type { HhcProduct, HhcVariation } from "@/lib/hhc";
import { resetCloudflare } from "./fake-cloudflare";

const variation = (
  id: number,
  name: string,
  sale_price: number,
  quantity: number,
  status = 1,
): HhcVariation => ({
  id,
  name,
  sale_price,
  quantity,
  status,
  sku: null,
  product_thumbnail: id === 1 ? "https://cdn.example/red.jpg" : "http://insecure/x.jpg",
});
const hhc = (variations: HhcVariation[]): HhcProduct => ({
  id: 4242,
  name: "Cotton Tee",
  description: null,
  type: "variable",
  wholesalePrice: 400,
  salePrice: 900,
  pdr: null,
  quantity: 0,
  status_name: "Publish",
  stock_status_name: "In Stock",
  product_thumbnail: null,
  variations,
});

let slug: string;
beforeEach(async () => {
  resetCloudflare();
  invalidateCatalog();
  slug = await createProduct({
    name: "Cotton Tee",
    category: "fashion",
    supplier: "hhc",
    price: 1,
    stock: 0,
    description: "A cotton tee.",
    highlights: [],
    tags: [],
    scroll3d: false,
    published: true,
  });
});

describe("saving HHC options", () => {
  it("stores each option with a short name, size, colour, price and HHC code", async () => {
    const r = await saveHhcVariants(
      slug,
      hhc([
        variation(1, "Cotton Tee - Red / M", 400, 5),
        variation(2, "Cotton Tee - Blue / L", 450, 2),
      ]),
    );
    expect(r).toEqual({ options: 2, inStock: 2 });
    const vs = await listVariants(slug);
    expect(vs.map((v) => [v.id, v.name, v.color, v.size, v.price, v.stock, v.supplierSku])).toEqual(
      [
        ["v1", "Red / M", "Red", "M", priceFor(400), 5, "4242-v1"],
        ["v2", "Blue / L", "Blue", "L", priceFor(450), 2, "4242-v2"],
      ],
    );
    expect(vs[0].image).toBe("https://cdn.example/red.jpg");
    expect(vs[1].image).toBeUndefined(); // only https images
  });
  it("sets the product to the lowest in-stock price and the total stock", async () => {
    await saveHhcVariants(
      slug,
      hhc([
        variation(1, "Red", 400, 5),
        variation(2, "Blue", 300, 0),
        variation(3, "Green", 450, 2),
      ]),
    );
    const p = await getAdminProduct(slug);
    expect(p).toMatchObject({
      price: priceFor(400),
      compareAt: wasPriceFor(priceFor(400)),
      cost: 400,
      stock: 7,
      supplierSku: "4242",
    });
  });
  it("keeps prices you set and turns off options HHC dropped", async () => {
    await saveHhcVariants(slug, hhc([variation(1, "Red", 400, 5), variation(2, "Blue", 400, 5)]));
    await setVariantPrice(slug, "v1", 1500);
    await saveHhcVariants(slug, hhc([variation(1, "Red", 420, 9)]));
    const vs = await listVariants(slug);
    expect(vs.map((v) => [v.id, v.price, v.cost, v.stock])).toEqual([["v1", 1500, 420, 9]]);
  });
  it("ignores disabled options and marks the product sold out when nothing is in stock", async () => {
    await saveHhcVariants(
      slug,
      hhc([variation(1, "Red", 400, 0), variation(2, "Blue", 400, 5, 0)]),
    );
    expect((await listVariants(slug)).map((v) => v.id)).toEqual(["v1"]);
    expect((await getAdminProduct(slug))!.stock).toBe(0);
  });
  it("lists only products with two or more options", async () => {
    await saveHhcVariants(slug, hhc([variation(1, "Red", 400, 5), variation(2, "Blue", 400, 5)]));
    const single = await createProduct({
      name: "Single",
      category: "fashion",
      supplier: "hhc",
      price: 1,
      stock: 0,
      description: "Single option.",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    });
    await saveHhcVariants(single, hhc([variation(3, "Black", 400, 5)]));
    expect([...(await slugsWithVariants())]).toEqual([slug]);
  });
  it("never shows cost or HHC code to shoppers", async () => {
    await saveHhcVariants(slug, hhc([variation(1, "Red", 400, 5)]));
    const pub = publicVariant((await listVariants(slug))[0]);
    expect(pub).not.toHaveProperty("cost");
    expect(pub).not.toHaveProperty("supplierSku");
  });
});

describe("option prices and stock sync", () => {
  it("changing an option's price updates the product's from-price", async () => {
    await saveHhcVariants(slug, hhc([variation(1, "Red", 400, 5), variation(2, "Blue", 400, 5)]));
    await setVariantPrice(slug, "v2", 799);
    expect((await listVariants(slug)).find((v) => v.id === "v2")).toMatchObject({
      price: 799,
      compareAt: wasPriceFor(799),
    });
    expect((await getAdminProduct(slug))!.price).toBe(799);
  });
  it("syncs stock from HHC and flags options whose profit fell under the policy", async () => {
    await saveHhcVariants(slug, hhc([variation(1, "Red", 400, 5), variation(2, "Blue", 400, 5)]));
    const out = await syncAllVariantStock(() =>
      hhc([variation(1, "Red", 900, 3), variation(2, "Blue", 400, 0)]),
    );
    expect(out.get(slug)).toEqual({ stock: 3, lossMaking: true });
    const vs = await listVariants(slug);
    expect(vs.map((v) => [v.id, v.cost, v.stock])).toEqual([
      ["v1", 900, 3],
      ["v2", 400, 0],
    ]);
  });
  it("a product HHC no longer lists goes to zero stock", async () => {
    await saveHhcVariants(slug, hhc([variation(1, "Red", 400, 5)]));
    const out = await syncAllVariantStock(() => undefined);
    expect(out.get(slug)).toEqual({ stock: 0, lossMaking: false });
    expect((await listVariants(slug))[0]).toMatchObject({ stock: 0, cost: 400 });
  });
});
