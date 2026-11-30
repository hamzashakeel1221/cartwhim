import { describe, expect, it } from "vitest";
import { hhcCostAndStock, hhcSku, htmlToText, parseHhcSku, type HhcProduct } from "@/lib/hhc";
import { hhcPhone, matchCourierCities, needsDecision, storeStatusFor } from "@/lib/hhc-orders";

describe("HHC product codes", () => {
  it("round-trips product and option codes", () => {
    expect(hhcSku(123)).toBe("123");
    expect(hhcSku(123, 45)).toBe("123-v45");
    expect(parseHhcSku("123")).toEqual({ productId: 123, variationId: null });
    expect(parseHhcSku(" 123-v45 ")).toEqual({ productId: 123, variationId: 45 });
  });
  it("rejects anything else", () => {
    for (const bad of ["", null, undefined, "abc", "12-x3", "-v4"])
      expect(parseHhcSku(bad)).toBeNull();
  });
});

describe("hhcCostAndStock", () => {
  const product = (extra: Partial<HhcProduct> = {}) =>
    ({
      id: 1,
      wholesalePrice: 499.6,
      quantity: 10,
      status_name: "Publish",
      stock_status_name: "In Stock",
      variations: [
        { id: 7, sale_price: 520, quantity: 3, status: 1 },
        { id: 8, sale_price: 530, quantity: 0, status: 1 },
        { id: 9, sale_price: 540, quantity: 5, status: 0 },
      ],
      ...extra,
    }) as unknown as HhcProduct;
  it("uses the product's price and stock", () => {
    expect(hhcCostAndStock(product(), null)).toEqual({ cost: 500, stock: 10, available: true });
  });
  it("is unavailable when unpublished, out of stock or zero quantity", () => {
    expect(
      hhcCostAndStock(product({ status_name: "Draft" } as Partial<HhcProduct>), null).available,
    ).toBe(false);
    expect(
      hhcCostAndStock(product({ stock_status_name: "Out of Stock" } as Partial<HhcProduct>), null)
        .available,
    ).toBe(false);
    expect(hhcCostAndStock(product({ quantity: 0 }), null).available).toBe(false);
    expect(hhcCostAndStock(product({ quantity: -3 }), null).stock).toBe(0);
  });
  it("uses the option's price and stock", () => {
    expect(hhcCostAndStock(product(), 7)).toEqual({ cost: 520, stock: 3, available: true });
    expect(hhcCostAndStock(product(), 8).available).toBe(false);
    expect(hhcCostAndStock(product(), 9).available).toBe(false);
  });
  it("treats a removed option as unavailable", () => {
    expect(hhcCostAndStock(product(), 99)).toEqual({ cost: 500, stock: 0, available: false });
  });
});

describe("htmlToText", () => {
  it("turns HHC descriptions into plain text", () => {
    expect(
      htmlToText("<p>Hello&nbsp;<b>there</b></p><ul><li>One</li><li>Two &amp; three</li></ul>"),
    ).toBe("Hello there\n• One\n• Two & three");
    expect(htmlToText("a<br>b<br/>c")).toBe("a\nb\nc");
    expect(htmlToText("&lt;5&gt; &quot;x&quot; it&#39;s")).toBe('<5> "x" it\'s');
    expect(htmlToText(null)).toBe("");
  });
});

describe("HHC order helpers", () => {
  it("hhcPhone gives 03XXXXXXXXX or null", () => {
    expect(hhcPhone("+92 300 1234567")).toBe("03001234567");
    expect(hhcPhone("03001234567")).toBe("03001234567");
    expect(hhcPhone("0421234567")).toBeNull();
  });
  it("matches courier cities exactly first, then by prefix", () => {
    const cities = [
      { id: "1-1", cityName: "Lahore-Trax" },
      { id: "1-2", cityName: "Lahore-Leopards" },
      { id: "2-1", cityName: "Rahim Yar Khan-Trax" },
      { id: "3-1", cityName: "Mirpur-Trax" },
      { id: "4-1", cityName: "Mirpurkhas-Trax" },
    ];
    expect(matchCourierCities(cities, "Lahore").map((c) => c.id)).toEqual(["1-1", "1-2"]);
    expect(matchCourierCities(cities, "rahim yar khan").map((c) => c.id)).toEqual(["2-1"]);
    expect(matchCourierCities(cities, "Mirpur (AJK)").map((c) => c.id)).toEqual(["3-1"]);
    expect(matchCourierCities(cities, "Mirpur Khas").map((c) => c.id)).toEqual(["4-1"]);
    expect(matchCourierCities(cities, "Rahim Yar").map((c) => c.id)).toEqual(["2-1"]);
    expect(matchCourierCities(cities, "Gilgit")).toEqual([]);
    expect(matchCourierCities(cities, "")).toEqual([]);
  });
  it.each([
    ["Delivered", "delivered"],
    ["Completed", "delivered"],
    ["Cancelled", "cancelled"],
    ["Canceled", "cancelled"],
    ["Return In Transit", "returned"],
    ["Return Received", "returned"],
    ["Return Confirmation Pending", "dispatched"],
    ["In Transit", "dispatched"],
    ["Out For Delivery", "dispatched"],
    ["Booked", "confirmed"],
    ["Pending", "confirmed"],
    ["Something new", null],
    ["", null],
    [null, null],
  ])("HHC status %s → %s", (hhc, store) => {
    expect(storeStatusFor(hhc)).toBe(store);
  });
  it("knows when HHC waits for a re-attempt or return decision", () => {
    expect(needsDecision("Return Confirmation Pending")).toBe(true);
    expect(needsDecision("Delivered")).toBe(false);
    expect(needsDecision()).toBe(false);
  });
});
