import { describe, expect, it } from "vitest";
import { matchesSearch, normalizeSearch, productSearchText } from "@/lib/admin-search";

describe("admin product search", () => {
  const text = productSearchText({
    name: "Steel Water Bottle",
    slug: "steel-water-bottle",
    supplierSku: "HHC-1042",
    category: "Home & Kitchen",
  });

  it("matches by name, case-insensitively", () => {
    expect(matchesSearch(text, "water")).toBe(true);
    expect(matchesSearch(text, "BOTTLE")).toBe(true);
  });

  it("needs every word, in any order", () => {
    expect(matchesSearch(text, "bottle steel")).toBe(true);
    expect(matchesSearch(text, "bottle glass")).toBe(false);
  });

  it("matches by SKU, slug and category", () => {
    expect(matchesSearch(text, "hhc-1042")).toBe(true);
    expect(matchesSearch(text, "steel-water")).toBe(true);
    expect(matchesSearch(text, "kitchen")).toBe(true);
  });

  it("treats an empty or blank query as matching everything", () => {
    expect(matchesSearch(text, "")).toBe(true);
    expect(matchesSearch(text, "   ")).toBe(true);
  });

  it("ignores accents", () => {
    expect(normalizeSearch("Café")).toBe("cafe");
    expect(matchesSearch(productSearchText({ name: "Café Mug", slug: "cafe-mug" }), "cafe")).toBe(
      true,
    );
  });
});
