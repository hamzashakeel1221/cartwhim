import { describe, expect, it } from "vitest";
import { discountPercent, formatPKR } from "@/lib/format";
import { pakistanCities, shippingFor, store } from "@/lib/store-config";
import { sortProducts } from "@/lib/sorting";
import { getSupplier } from "@/lib/suppliers";
import type { Product } from "@/lib/catalog";

describe("formatPKR", () => {
  it("formats rupees with grouping and no decimals", () => {
    expect(formatPKR(1309)).toBe("Rs. 1,309");
    expect(formatPKR(0)).toBe("Rs. 0");
    expect(formatPKR(1234.6)).toBe("Rs. 1,235");
  });
});

describe("discountPercent", () => {
  it("rounds the saving to a whole percent", () => {
    expect(discountPercent(550, 1000)).toBe(45);
    expect(discountPercent(1309, 2399)).toBe(45);
  });
  it("is null with no compare-at price, or when it is not higher", () => {
    expect(discountPercent(500)).toBeNull();
    expect(discountPercent(500, 500)).toBeNull();
    expect(discountPercent(500, 400)).toBeNull();
    expect(discountPercent(500, 0)).toBeNull();
  });
});

describe("shippingFor", () => {
  it("is free for an empty cart", () => expect(shippingFor(0)).toBe(0));
  it("charges the flat fee below the free-delivery limit", () => {
    expect(shippingFor(1)).toBe(store.shipping.flatFee);
    expect(shippingFor(store.shipping.freeOver - 1)).toBe(199);
  });
  it("is free at and above the limit", () => {
    expect(shippingFor(store.shipping.freeOver)).toBe(0);
    expect(shippingFor(50_000)).toBe(0);
  });
});

describe("store config", () => {
  it("offers an Other city and no duplicates", () => {
    expect(pakistanCities).toContain("Other");
    expect(new Set(pakistanCities).size).toBe(pakistanCities.length);
  });
  it("knows the HHC supplier", () => {
    expect(getSupplier("hhc")?.name).toMatch(/HHC/);
    expect(getSupplier("nope")).toBeUndefined();
  });
});

describe("sortProducts", () => {
  const p = (slug: string, price: number, extra: Partial<Product> = {}): Product => ({
    slug,
    name: slug,
    category: "x",
    supplier: "hhc",
    price,
    rating: 0,
    reviews: 0,
    stock: 1,
    icon: "x",
    description: "",
    highlights: [],
    ...extra,
  });
  const list = [
    p("a", 300, { reviews: 5 }),
    p("b", 100, { reviews: 9, compareAt: 200 }),
    p("c", 200, { tags: ["new"], compareAt: 1000 }),
  ];
  const slugs = (xs: Product[]) => xs.map((x) => x.slug);
  it("sorts by price both ways", () => {
    expect(slugs(sortProducts(list, "price-asc"))).toEqual(["b", "c", "a"]);
    expect(slugs(sortProducts(list, "price-desc"))).toEqual(["a", "c", "b"]);
  });
  it("sorts by popularity, newness and discount", () => {
    expect(slugs(sortProducts(list, "popular"))).toEqual(["b", "a", "c"]);
    expect(slugs(sortProducts(list, "new"))[0]).toBe("c");
    expect(slugs(sortProducts(list, "discount"))).toEqual(["c", "b", "a"]);
  });
  it("keeps the original order by default and never changes the input", () => {
    const copy = [...list];
    expect(slugs(sortProducts(list))).toEqual(["a", "b", "c"]);
    sortProducts(list, "price-asc");
    expect(list).toEqual(copy);
  });
});
