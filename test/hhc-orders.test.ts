import { beforeEach, describe, expect, it, vi } from "vitest";

// HHC's live API, replaced by fakes. The pure helpers (codes, stock) stay real.
const hhcApi = {
  listCourierCities: vi.fn(async () => [
    { id: "11-1", cityName: "Lahore-Trax" },
    { id: "22-1", cityName: "Karachi-Leopards" },
  ]),
  listBusinessProfiles: vi.fn(async () => [{ id: 5, bpName: "Main", bpDefault: 1, isVerified: 1 }]),
  hhcCheckoutPreview: vi.fn(async () => ({ estimatedShipping: [] })),
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  placeHhcOrder: vi.fn(async (_input: Record<string, unknown>) => ({
    id: 9001,
    order_status_name: "Pending",
    courier_name: "Trax",
    total: 700.4,
    profit: 310.6,
  })),
  getHhcProductBySlug: vi.fn(async () => null),
  listHhcOrders: vi.fn(async () => [] as Record<string, unknown>[]),
};
vi.mock("@/lib/hhc", async (orig) => ({
  ...(await orig<typeof import("@/lib/hhc")>()),
  ...hhcApi,
}));

const {
  autoRefresh,
  pushOrderToHhc,
  pushPendingOrders,
  syncHhcStatuses,
  autoSendEnabled,
  AUTO_SEND_KEY,
} = await import("@/lib/hhc-orders");
const { getOrder, saveOrder, setOrderStatus, setSetting, getSetting } =
  await import("@/lib/orders");
const { cf, resetCloudflare } = await import("./fake-cloudflare");
const { makeOrder } = await import("./helpers");

beforeEach(() => {
  resetCloudflare();
  Object.values(hhcApi).forEach((f) => f.mockClear());
  vi.spyOn(console, "error").mockImplementation(() => {});
});

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

describe("sending an order to HHC", () => {
  it("places it with the HHC codes, the COD amount and the business profile, then marks it sent", async () => {
    const o = makeOrder({
      items: [
        {
          slug: "tee",
          name: "Tee (Red / M)",
          price: 809,
          qty: 2,
          supplier: "hhc",
          supplierSku: "77-v1",
          cost: 400,
          variantId: "v1",
        },
      ],
      subtotal: 1618,
      shipping: 199,
      total: 1817,
    });
    await saveOrder(o);
    expect(await pushOrderToHhc(o.id)).toEqual({ ok: true, hhcOrderId: 9001 });
    const sent = hhcApi.placeHhcOrder.mock.calls[0][0];
    expect(sent).toMatchObject({
      products: [{ product_id: 77, variation_id: 1, quantity: 2 }],
      destinationCity: "11-1",
      phone: "03001234567",
      bpId: 5,
      sellPrice: 1817,
      prepaid: false,
    });
    const back = (await getOrder(o.id))!;
    expect(back.status).toBe("confirmed");
    expect(back.hhc).toMatchObject({
      push: "sent",
      orderId: 9001,
      courier: "Trax",
      cost: 700,
      profit: 311,
      attempts: 1,
    });
    expect(await getSetting("hhc_bp_id")).toBe("5");
  });
  it("never sends the same order twice", async () => {
    const o = makeOrder();
    await saveOrder(o);
    await pushOrderToHhc(o.id);
    expect(await pushOrderToHhc(o.id)).toEqual({
      ok: false,
      error: "This order is already sent, cancelled, or being sent.",
    });
    expect(hhcApi.placeHhcOrder).toHaveBeenCalledTimes(1);
  });
  it("holds a repeat order from the same phone with the same items", async () => {
    const first = makeOrder();
    await saveOrder(first);
    await pushOrderToHhc(first.id);
    const repeat = makeOrder();
    await saveOrder(repeat);
    const r = await pushOrderToHhc(repeat.id);
    expect(r.ok).toBe(false);
    expect((await getOrder(repeat.id))!.hhc).toMatchObject({ push: "failed" });
    expect((await getOrder(repeat.id))!.hhc!.error).toMatch(/repeat of order/);
    // The admin can still send it by hand.
    expect((await pushOrderToHhc(repeat.id, { manual: true })).ok).toBe(true);
  });
  it("fails clearly for a non-mobile number, an unknown city, or a product without an HHC code", async () => {
    const landline = makeOrder({
      customer: { name: "A", phone: "0421234567", city: "Lahore", address: "Some long address" },
    });
    await saveOrder(landline);
    expect(await pushOrderToHhc(landline.id)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/mobile number/),
    });

    const far = makeOrder({
      customer: { name: "A", phone: "03005555555", city: "Gilgit", address: "Some long address" },
    });
    await saveOrder(far);
    expect(await pushOrderToHhc(far.id)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/don't list the city "Gilgit"/),
    });
    // The admin types a nearby city and retries.
    expect((await pushOrderToHhc(far.id, { city: "Lahore" })).ok).toBe(true);

    const nocode = makeOrder({
      customer: { name: "A", phone: "03006666666", city: "Lahore", address: "Some long address" },
      items: [{ slug: "x", name: "X", price: 1, qty: 1, supplier: "hhc" }],
    });
    await saveOrder(nocode);
    expect(await pushOrderToHhc(nocode.id)).toMatchObject({
      ok: false,
      error: '"X" has no HHC product code.',
    });
  });
  it("records 'could not reach HHC' when HHC is down, so it is retried", async () => {
    hhcApi.placeHhcOrder.mockRejectedValueOnce(new TypeError("fetch failed"));
    const o = makeOrder();
    await saveOrder(o);
    expect(await pushOrderToHhc(o.id)).toEqual({
      ok: false,
      error: "Could not reach HHC. It will be retried.",
    });
  });
  it("does not send cancelled orders or orders waiting for an advance", async () => {
    const c = makeOrder();
    await saveOrder(c);
    await setOrderStatus(c.id, "cancelled");
    expect((await pushOrderToHhc(c.id)).ok).toBe(false);
    const held = makeOrder({
      customer: { name: "A", phone: "03007777777", city: "Lahore", address: "Some long address" },
      advance: { amount: 1208, status: "awaiting" },
    });
    await saveOrder(held);
    expect((await pushOrderToHhc(held.id)).ok).toBe(false);
    expect(hhcApi.placeHhcOrder).not.toHaveBeenCalled();
  });
  it("a fully prepaid order tells HHC to collect nothing", async () => {
    const o = makeOrder({ advance: { amount: 1208, status: "awaiting", ref: "TXN123456" } });
    await saveOrder(o);
    await cf.env.DB.prepare(
      "UPDATE orders SET advance_status = 'paid', hhc_push = 'pending' WHERE id = ?",
    )
      .bind(o.id)
      .run();
    await pushOrderToHhc(o.id);
    expect(hhcApi.placeHhcOrder.mock.calls[0][0]).toMatchObject({ sellPrice: 0, prepaid: true });
  });
});

describe("retrying and syncing", () => {
  it("sends orders still waiting after 2 minutes, unless auto-send is off", async () => {
    const waiting = makeOrder({ createdAt: minutesAgo(5) });
    const fresh = makeOrder({
      createdAt: minutesAgo(0),
      customer: { name: "B", phone: "03008888888", city: "Lahore", address: "Some long address" },
    });
    await saveOrder(waiting);
    await saveOrder(fresh);
    expect(await autoSendEnabled()).toBe(true);
    expect(await pushPendingOrders()).toBe(1);
    expect((await getOrder(waiting.id))!.hhc!.push).toBe("sent");
    expect((await getOrder(fresh.id))!.hhc!.push).toBe("pending");
    await setSetting(AUTO_SEND_KEY, "off");
    expect(await pushPendingOrders()).toBe(0);
  });
  it("brings HHC's status, tracking and profit back, and updates the store status", async () => {
    const o = makeOrder({ createdAt: minutesAgo(60) });
    await saveOrder(o);
    await pushOrderToHhc(o.id);
    hhcApi.listHhcOrders.mockResolvedValueOnce([
      {
        id: 9001,
        order_status_name: "Delivered",
        tracking_no: "TRX123",
        courier_name: "Trax",
        total: 710,
        profit: 300,
      },
    ]);
    expect(await syncHhcStatuses()).toEqual({ updated: 1, checked: 1 });
    expect((await getOrder(o.id))!).toMatchObject({
      status: "delivered",
      hhc: { tracking: "TRX123", profit: 300, status: "Delivered" },
    });
  });
  it("autoRefresh reports HHC being unreachable instead of crashing the dashboard", async () => {
    const o = makeOrder({ createdAt: minutesAgo(60) });
    await saveOrder(o);
    await pushOrderToHhc(o.id);
    hhcApi.listHhcOrders.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await autoRefresh()).toEqual({
      error: "Could not reach HHC to refresh order statuses.",
    });
    expect(await autoRefresh()).toEqual({});
  });
});
