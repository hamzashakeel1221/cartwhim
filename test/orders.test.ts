import { beforeEach, describe, expect, it } from "vitest";
import {
  codAmount,
  findOrder,
  getOrder,
  getSetting,
  groupBySupplier,
  listOrders,
  newOrderId,
  ordersByPhone,
  ordersSince,
  saveOrder,
  setAdvanceStatus,
  setOrderStatus,
  setSetting,
} from "@/lib/orders";
import { advanceFor, hasReturnedBefore } from "@/lib/advance";
import { last10 } from "@/lib/db";
import { resetCloudflare } from "./fake-cloudflare";
import { addCustomer, makeOrder } from "./helpers";

beforeEach(() => void resetCloudflare());

describe("saving and reading orders", () => {
  it("round-trips an order with its items", async () => {
    const o = makeOrder({
      customer: {
        name: "Sara",
        phone: "0321-7654321",
        email: "s@x.pk",
        city: "Karachi",
        address: "Flat 3, Block 5, Clifton",
        notes: "Call first",
      },
    });
    await saveOrder(o);
    const back = await getOrder(o.id);
    expect(back).toMatchObject({
      id: o.id,
      status: "placed",
      subtotal: 1009,
      shipping: 199,
      total: 1208,
      customer: o.customer,
      items: o.items,
    });
    expect(back!.hhc?.push).toBe("pending");
  });
  it("stores the chosen size or colour", async () => {
    const o = makeOrder({
      items: [
        {
          slug: "tee",
          name: "Tee (Red / M)",
          price: 999,
          qty: 2,
          supplier: "hhc",
          supplierSku: "5-v7",
          cost: 400,
          variantId: "v7",
          variantName: "Red / M",
        },
      ],
    });
    await saveOrder(o);
    expect((await getOrder(o.id))!.items[0]).toMatchObject({
      variantId: "v7",
      variantName: "Red / M",
      qty: 2,
    });
  });
  it("skips HHC for orders with no HHC items, and holds orders awaiting an advance", async () => {
    const own = makeOrder({
      items: [{ slug: "x", name: "X", price: 100, qty: 1, supplier: "oshi" }],
    });
    const held = makeOrder({ advance: { amount: 1208, ref: "TXN123456", status: "awaiting" } });
    await saveOrder(own);
    await saveOrder(held);
    expect((await getOrder(own.id))!.hhc?.push).toBe("skipped");
    const h = (await getOrder(held.id))!;
    expect(h.hhc?.push).toBe("held");
    expect(h.advance).toEqual({ amount: 1208, ref: "TXN123456", status: "awaiting" });
  });
  it("returns undefined for an unknown order", async () => {
    expect(await getOrder("CW-NOPE")).toBeUndefined();
  });
  it("does not save half an order when an item fails", async () => {
    const bad = makeOrder({
      items: [
        { slug: "x", name: "X", price: 100, qty: 1, supplier: "hhc" },
        { slug: "y", name: null as unknown as string, price: 1, qty: 1, supplier: "hhc" },
      ],
    });
    await expect(saveOrder(bad)).rejects.toThrow();
    expect(await getOrder(bad.id)).toBeUndefined();
  });
});

describe("finding orders", () => {
  it("track order needs the right phone, in any format, and any letter case of the id", async () => {
    const o = makeOrder();
    await saveOrder(o);
    expect((await findOrder(o.id.toLowerCase(), "+92 300 1234567"))?.id).toBe(o.id);
    expect(await findOrder(o.id, "03009999999")).toBeUndefined();
  });
  it("lists newest first, by customer and by phone", async () => {
    await addCustomer("c1");
    const a = makeOrder({ customerId: "c1" });
    const b = makeOrder({
      customer: {
        name: "B",
        phone: "03111111111",
        city: "Multan",
        address: "Some long address here",
      },
    });
    await saveOrder(a);
    await saveOrder(b);
    expect((await listOrders()).map((o) => o.id)).toEqual([b.id, a.id]);
    expect((await listOrders(200, "c1")).map((o) => o.id)).toEqual([a.id]);
    expect((await ordersByPhone("3111111111")).map((o) => o.id)).toEqual([b.id]);
    expect((await ordersSince(b.createdAt)).map((o) => o.id)).toEqual([b.id]);
    expect(await ordersSince(null)).toHaveLength(2);
  });
  it("loads items for more than 90 orders (D1's bound-parameter limit)", async () => {
    for (let i = 0; i < 95; i++) await saveOrder(makeOrder());
    const all = await listOrders(500);
    expect(all).toHaveLength(95);
    expect(all.every((o) => o.items.length === 1)).toBe(true);
  });
});

describe("status and advance payments", () => {
  it("updates the status", async () => {
    const o = makeOrder();
    await saveOrder(o);
    await setOrderStatus(o.id, "delivered");
    const back = (await getOrder(o.id))!;
    expect(back.status).toBe("delivered");
    expect(back.updatedAt).toBeTruthy();
  });
  it("confirming an advance releases the order to HHC and the rider collects nothing", async () => {
    const o = makeOrder({ advance: { amount: 1208, ref: "TXN123456", status: "awaiting" } });
    await saveOrder(o);
    await setAdvanceStatus(o.id, "paid");
    const back = (await getOrder(o.id))!;
    expect(back.advance?.status).toBe("paid");
    expect(back.hhc?.push).toBe("pending");
    expect(codAmount(back)).toBe(0);
  });
  it("rejecting an advance cancels the order and never sends it", async () => {
    const o = makeOrder({ advance: { amount: 1208, ref: "TXN123456", status: "awaiting" } });
    await saveOrder(o);
    await setAdvanceStatus(o.id, "rejected");
    const back = (await getOrder(o.id))!;
    expect(back.status).toBe("cancelled");
    expect(back.hhc?.push).toBe("skipped");
  });
  it("advance decisions do nothing to normal orders", async () => {
    const o = makeOrder();
    await saveOrder(o);
    await setAdvanceStatus(o.id, "rejected");
    expect((await getOrder(o.id))!.status).toBe("placed");
  });
  it("cash on delivery is the full total until an advance is confirmed", () => {
    expect(codAmount(makeOrder())).toBe(1208);
    expect(codAmount(makeOrder({ advance: { amount: 1208, status: "awaiting" } }))).toBe(1208);
  });
  it("a customer who returned an order before must pay in advance", async () => {
    const o = makeOrder();
    await saveOrder(o);
    expect(await hasReturnedBefore("0300 1234567")).toBe(false);
    await setOrderStatus(o.id, "returned");
    expect(await hasReturnedBefore("+923001234567")).toBe(true);
    expect(advanceFor(1208)).toBe(1208);
  });
});

describe("settings", () => {
  it("saves, overwrites and reads settings", async () => {
    expect(await getSetting("k")).toBeNull();
    await setSetting("k", "1");
    await setSetting("k", "2");
    expect(await getSetting("k")).toBe("2");
  });
});

describe("helpers", () => {
  it("groups items by supplier", () => {
    const o = makeOrder({
      items: [
        { slug: "a", name: "A", price: 1, qty: 1, supplier: "hhc" },
        { slug: "b", name: "B", price: 1, qty: 1, supplier: "oshi" },
        { slug: "c", name: "C", price: 1, qty: 1, supplier: "hhc" },
      ],
    });
    expect(groupBySupplier(o).map((g) => [g.supplier, g.items.map((i) => i.slug)])).toEqual([
      ["hhc", ["a", "c"]],
      ["oshi", ["b"]],
    ]);
  });
  it("order ids are CW- plus 6 unambiguous characters", () => {
    const ids = new Set(Array.from({ length: 500 }, newOrderId));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^CW-[A-HJ-NP-Z2-9]{6}$/);
  });
  it("last10 keeps the last 10 digits", () => {
    expect(last10("+92 (300) 123-4567")).toBe("3001234567");
  });
});
