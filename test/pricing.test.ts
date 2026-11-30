import { describe, expect, it } from "vitest";
import { endIn9, priceFor, profitFor, wasPriceFor } from "@/lib/pricing";
import { estimateProfit, hhcCourier, hhcFees } from "@/lib/hhc-fees";

describe("profitFor (pricing policy)", () => {
  it.each([
    [0, 200],
    [199, 200],
    [200, 300],
    [399, 300],
    [400, 400],
    [499, 400],
    [500, 500],
    [999, 500],
    [1000, 800],
    [1499, 800],
    [1500, 1000],
    [1999, 1000],
    [2000, 1500],
    [2999, 1500],
    [3000, 2000],
    [3999, 2000],
    [4000, 2500],
    [4999, 2500],
    [5000, 3000],
    [10_000, 5500],
  ])("cost %i → profit %i", (cost, profit) => {
    expect(profitFor(cost)).toBe(profit);
  });
});

describe("endIn9", () => {
  it.each([
    [723, 729],
    [729, 729],
    [730, 739],
    [720, 729],
    [0, 9],
    [1, 9],
    [9, 9],
    [1300, 1309],
  ])("%i → %i", (n, out) => {
    expect(endIn9(n)).toBe(out);
  });
  it("always ends in 9 and is never below the input", () => {
    for (let n = 0; n < 5000; n += 7) {
      const p = endIn9(n);
      expect(p % 10).toBe(9);
      expect(p).toBeGreaterThanOrEqual(n);
      expect(p - n).toBeLessThan(10);
    }
  });
});

describe("priceFor", () => {
  it("is cost plus the policy profit, rounded up to end in 9", () => {
    expect(priceFor(500)).toBe(1009); // 500 + 500 = 1000 → 1009
    expect(priceFor(150)).toBe(359); // 150 + 200 = 350 → 359
    expect(priceFor(1250)).toBe(2059); // 1250 + 800 = 2050 → 2059
  });
  it("never gives less profit than the policy, even when asked for less", () => {
    expect(priceFor(500, 100)).toBe(priceFor(500));
  });
  it("uses a higher profit when asked for one", () => {
    expect(priceFor(500, 900)).toBe(1409);
  });
  it("never sells below cost + policy profit", () => {
    for (let cost = 0; cost < 8000; cost += 37)
      expect(priceFor(cost) - cost).toBeGreaterThanOrEqual(profitFor(cost));
  });
});

describe("wasPriceFor", () => {
  it("is about 1.8× the price and ends in 99", () => {
    expect(wasPriceFor(1009)).toBe(1899);
    expect(wasPriceFor(359)).toBe(699);
    for (let p = 9; p < 10_000; p += 110) {
      const was = wasPriceFor(p);
      expect(was % 100).toBe(99);
      expect(was).toBeGreaterThan(p);
    }
  });
});

describe("HHC fee estimate", () => {
  it("courier is base + 15% fuel + 15% GST", () => {
    expect(hhcCourier()).toBe(Math.round(135 * 1.15 * 1.15));
  });
  it("fulfilment is the higher of 10% of cost and Rs 100", () => {
    expect(estimateProfit(1009, 500).fulfilment).toBe(100);
    expect(estimateProfit(5000, 2500).fulfilment).toBe(250);
  });
  it("adds the customer's delivery fee below the free-delivery limit", () => {
    const b = estimateProfit(1009, 500);
    expect(b.delivery).toBe(199);
    const beforeTax = 1009 + 199 - 500 - hhcCourier() - 100;
    expect(b.tax).toBe(Math.round(beforeTax * hhcFees.taxOnProfit));
    expect(b.profit).toBe(beforeTax - b.tax);
  });
  it("no delivery fee at or above Rs 2,999", () => {
    expect(estimateProfit(2999, 1500).delivery).toBe(0);
  });
  it("charges no tax on a loss", () => {
    const b = estimateProfit(100, 900);
    expect(b.tax).toBe(0);
    expect(b.profit).toBeLessThan(0);
  });
});
