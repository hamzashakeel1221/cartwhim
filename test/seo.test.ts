import { describe, expect, it } from "vitest";
import {
  abs,
  breadcrumbLd,
  faqLd,
  itemListLd,
  organizationLd,
  productLd,
  siteUrl,
  websiteLd,
} from "@/lib/seo";
import { categories, products } from "@/lib/catalog";

describe("structured data for Google", () => {
  const p = { ...products[0], stock: 3, price: 1309, reviews: 0 };
  it("builds absolute URLs on the store's domain", () => {
    expect(abs("/products/x")).toBe(`${siteUrl}/products/x`);
    expect(siteUrl).toMatch(/^https:\/\//);
  });
  it("describes a product with price, stock and delivery fee", () => {
    const ld = productLd(p);
    expect(ld).toMatchObject({
      "@type": "Product",
      name: p.name,
      offers: { price: 1309, priceCurrency: "PKR", availability: "https://schema.org/InStock" },
    });
    expect(ld.offers.shippingDetails.shippingRate.value).toBe(199);
    expect(ld).not.toHaveProperty("aggregateRating");
    expect(productLd({ ...p, stock: 0 }).offers.availability).toBe("https://schema.org/OutOfStock");
    expect(productLd({ ...p, price: 3500 }).offers.shippingDetails.shippingRate.value).toBe(0);
    expect(productLd({ ...p, reviews: 4, rating: 4.5 })).toMatchObject({
      aggregateRating: { ratingValue: 4.5, reviewCount: 4 },
    });
  });
  it("never leaks the supplier cost", () => {
    expect(JSON.stringify(productLd({ ...p, cost: 777777 }))).not.toContain("777777");
  });
  it("builds breadcrumbs, FAQs, category lists and the organization", () => {
    expect(
      breadcrumbLd([
        { name: "Home", path: "/" },
        { name: "X", path: "/x" },
      ]).itemListElement,
    ).toHaveLength(2);
    expect(faqLd([{ q: "Q?", a: "A." }]).mainEntity[0]).toMatchObject({
      name: "Q?",
      acceptedAnswer: { text: "A." },
    });
    expect(itemListLd(categories[0], products.slice(0, 2))).toBeTruthy();
    expect(organizationLd()).toMatchObject({ "@type": expect.anything() });
    expect(websiteLd()).toMatchObject({ "@type": "WebSite" });
  });
});
