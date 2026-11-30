import { describe, expect, it } from "vitest";
import {
  change,
  customers,
  daily,
  isOpen,
  orderProfit,
  pct,
  pkDay,
  previousRangeStart,
  rangeStart,
  summarize,
  topCities,
  topProducts,
} from "@/lib/analytics";
import { makeOrder } from "./helpers";

// 30 Nov 2026, 16:54 in Pakistan (11:54 UTC)
const NOW = Date.parse("2026-11-30T11:54:00Z");

describe("dates in Pakistan time", () => {
  it("pkDay uses UTC+5", () => {
    expect(pkDay("2026-11-30T18:59:00Z")).toBe("2026-11-30");
    expect(pkDay("2026-11-30T19:00:00Z")).toBe("2026-12-01");
  });
  it("ranges start at Pakistan midnight", () => {
    expect(rangeStart("today", NOW)).toBe("2026-11-29T19:00:00.000Z");
    expect(rangeStart("7d", NOW)).toBe("2026-11-23T19:00:00.000Z");
    expect(rangeStart("all", NOW)).toBeNull();
    expect(previousRangeStart("7d", NOW)).toBe("2026-11-16T19:00:00.000Z");
    expect(previousRangeStart("all", NOW)).toBeNull();
  });
});

describe("orderProfit", () => {
  it("uses HHC's reported profit when it has one", () => {
    expect(orderProfit(makeOrder({ hhc: { push: "sent", profit: 321, attempts: 1 } }))).toBe(321);
  });
  it("otherwise estimates price minus cost per unit", () => {
    expect(
      orderProfit(
        makeOrder({
          items: [{ slug: "a", name: "A", price: 1009, qty: 2, supplier: "hhc", cost: 500 }],
        }),
      ),
    ).toBe(1018);
  });
  it("is unknown when an item has no cost", () => {
    expect(
      orderProfit(
        makeOrder({ items: [{ slug: "a", name: "A", price: 1, qty: 1, supplier: "hhc" }] }),
      ),
    ).toBeNull();
  });
});

describe("summarize", () => {
  const phone = (p: string) => ({
    name: "X",
    phone: p,
    city: "Lahore",
    address: "Some long address",
  });
  const old = makeOrder({
    createdAt: "2026-10-01T10:00:00Z",
    customer: phone("03001111111"),
    status: "delivered",
  });
  const inRange = [
    makeOrder({
      createdAt: "2026-11-25T10:00:00Z",
      customer: phone("03001111111"),
      status: "delivered",
      total: 1000,
    }),
    makeOrder({
      createdAt: "2026-11-26T10:00:00Z",
      customer: phone("03002222222"),
      status: "returned",
      total: 2000,
    }),
    makeOrder({
      createdAt: "2026-11-27T10:00:00Z",
      customer: phone("03003333333"),
      status: "cancelled",
      total: 3000,
    }),
    makeOrder({
      createdAt: "2026-11-28T10:00:00Z",
      customer: phone("+92 300 2222222"),
      status: "dispatched",
      total: 500,
      hhc: { push: "failed", attempts: 2 },
    }),
  ];
  const s = summarize(inRange, [old, ...inRange]);
  it("counts sales without cancelled orders", () => {
    expect(s.orders).toBe(4);
    expect(s.sales).toBe(3500);
    expect(s.deliveredSales).toBe(1000);
    expect(s.aov).toBe(Math.round(3500 / 3));
  });
  it("computes delivery, return and cancel rates", () => {
    expect(s.deliveryRate).toBe(0.5);
    expect(s.returnRate).toBe(0.5);
    expect(s.cancelRate).toBe(0.25);
    expect(s.open).toBe(1);
    expect(s.needsAttention).toBe(1);
  });
  it("tells new and repeat customers apart by phone", () => {
    expect(s.customers).toBe(3);
    expect(s.newCustomers).toBe(2);
    expect(s.repeatCustomers).toBe(2);
  });
  it("splits earned and expected profit", () => {
    expect(s.profitEarned).toBe(509);
    expect(s.profitExpected).toBe(509);
  });
  it("is all zeros and nulls for no orders", () => {
    const z = summarize([], []);
    expect(z).toMatchObject({
      orders: 0,
      sales: 0,
      aov: 0,
      deliveryRate: null,
      cancelRate: null,
      repeatRate: null,
    });
  });
});

describe("tables and charts", () => {
  const orders = [
    makeOrder({
      createdAt: "2026-11-30T05:00:00Z",
      status: "delivered",
      customer: {
        name: "New Name",
        phone: "03001111111",
        city: "Lahore ",
        address: "a long address 1",
      },
    }),
    makeOrder({
      createdAt: "2026-11-29T05:00:00Z",
      status: "returned",
      customer: {
        name: "Old Name",
        phone: "03001111111",
        city: "lahore",
        address: "a long address 1",
      },
    }),
    makeOrder({
      createdAt: "2026-11-28T05:00:00Z",
      status: "cancelled",
      customer: { name: "Z", phone: "03009999999", city: "Karachi", address: "a long address 2" },
    }),
  ];
  it("daily has one point per day, cancelled orders add no sales", () => {
    const d = daily(orders, "7d", NOW);
    expect(d).toHaveLength(7);
    expect(d.at(-1)).toEqual({ day: "2026-11-30", orders: 1, sales: 1208 });
    expect(d.find((p) => p.day === "2026-11-28")).toEqual({
      day: "2026-11-28",
      orders: 1,
      sales: 0,
    });
  });
  it("top products and cities add up units, sales and return rate", () => {
    const [p] = topProducts(orders);
    expect(p).toMatchObject({
      key: "kitchen-scale",
      orders: 3,
      units: 2,
      sales: 2018,
      delivered: 1,
      returned: 1,
      returnRate: 0.5,
    });
    const cities = topCities(orders);
    expect(cities[0]).toMatchObject({ key: "lahore", orders: 2, sales: 2416 });
  });
  it("customers keep the latest name and count their orders", () => {
    const [c] = customers(orders);
    expect(c).toMatchObject({
      name: "New Name",
      orders: 2,
      delivered: 1,
      returned: 1,
      spent: 1208,
      returnRate: 0.5,
    });
  });
  it("formats percentages and change", () => {
    expect(pct(0.256)).toBe("26%");
    expect(pct(0.256, 1)).toBe("25.6%");
    expect(pct(null)).toBe("–");
    expect(change(150, 100)).toBe(0.5);
    expect(change(5, 0)).toBeNull();
    expect(isOpen("dispatched")).toBe(true);
    expect(isOpen("delivered")).toBe(false);
  });
});
