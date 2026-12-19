import { beforeEach, describe, expect, it, vi } from "vitest";

// Sending to HHC calls HHC's real API: replace it with a spy.
const pushOrderToHhc = vi.fn(async () => ({ ok: true, hhcOrderId: 1 }));
vi.mock("@/lib/hhc-orders", () => ({ autoSendEnabled: async () => true, pushOrderToHhc }));

const { POST } = await import("@/app/api/orders/route");
const { getOrder, saveOrder, setOrderStatus } = await import("@/lib/orders");
const {
  createProduct: createDraft,
  invalidateCatalog,
  setApproval,
} = await import("@/lib/product-store");
// Only approved products can be ordered, so every product these tests add is approved straight away.
const createProduct = async (...args: Parameters<typeof createDraft>) => {
  const slug = await createDraft(...args);
  await setApproval(slug, true);
  return slug;
};
const { saveHhcVariants } = await import("@/lib/variants");
const { createSession } = await import("@/lib/auth");
const { products } = await import("@/lib/catalog");
const { cf, resetCloudflare } = await import("./fake-cloudflare");
const { cookieJar } = await import("./setup");
const { addCustomer, makeOrder } = await import("./helpers");

const builtIn = products.find((p) => p.stock > 0 && p.price < 2999)!;
let phoneN = 1000000;
const form = (extra: Record<string, unknown> = {}) => ({
  name: "Ali Khan",
  phone: `0300${phoneN++}`,
  email: "",
  city: "Lahore",
  address: "House 1, Street 2, Model Town",
  items: [{ slug: builtIn.slug, qty: 1 }],
  ...extra,
});
const post = async (body: unknown, ip = "9.9.9.9") => {
  const res = await POST(
    new Request("https://shop.test/api/orders", {
      method: "POST",
      headers: { "cf-connecting-ip": ip },
      body: JSON.stringify(body),
    }),
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, body: (await res.json()) as any };
};

beforeEach(async () => {
  resetCloudflare();
  invalidateCatalog();
  await setApproval(builtIn.slug, true);
  cookieJar.clear();
  pushOrderToHhc.mockClear();
});

describe("placing an order", () => {
  it("saves the order with prices from the catalog, not the browser", async () => {
    const { status, body } = await post(
      form({ items: [{ slug: builtIn.slug, qty: 2, price: 1 }] }),
    );
    expect(status).toBe(200);
    const o = (await getOrder(body.id))!;
    expect(o.items[0]).toMatchObject({ slug: builtIn.slug, price: builtIn.price, qty: 2 });
    expect(o.subtotal).toBe(builtIn.price * 2);
    expect(o.shipping).toBe(builtIn.price * 2 >= 2999 ? 0 : 199);
    expect(body.total).toBe(o.subtotal + o.shipping);
    expect(o.status).toBe("placed");
  });
  it("sends HHC orders to HHC in the background", async () => {
    const { body } = await post(form());
    await Promise.all(cf.waitUntil);
    expect(pushOrderToHhc).toHaveBeenCalledWith(body.id);
  });
  it("explains what is wrong with the form", async () => {
    const { status, body } = await post(form({ phone: "123", address: "x" }));
    expect(status).toBe(400);
    expect(Object.keys(body.fields).sort()).toEqual(["address", "phone"]);
    expect((await post("not json")).status).toBe(400);
  });
  it("refuses products that are not approved for the store", async () => {
    await setApproval(builtIn.slug, false);
    expect((await post(form())).status).toBe(400);
    const draft = await createDraft({
      name: "Waiting For Approval",
      category: "home-kitchen",
      supplier: "hhc",
      price: 999,
      stock: 5,
      description: "Not approved yet.",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    });
    expect((await post(form({ items: [{ slug: draft, qty: 1 }] }))).status).toBe(400);
  });
  it("refuses products that do not exist or are sold out", async () => {
    expect((await post(form({ items: [{ slug: "no-such-product", qty: 1 }] }))).status).toBe(400);
    const slug = await createProduct({
      name: "Sold Out Thing",
      category: "home-kitchen",
      supplier: "hhc",
      price: 999,
      stock: 0,
      description: "Out of stock.",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    });
    invalidateCatalog();
    const r = await post(form({ items: [{ slug, qty: 1 }] }));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/sold out/i);
  });
  it("caps the quantity at what is in stock", async () => {
    const slug = await createProduct({
      name: "Few Left",
      category: "home-kitchen",
      supplier: "hhc",
      price: 999,
      stock: 2,
      description: "Only two.",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    });
    invalidateCatalog();
    const { body } = await post(form({ items: [{ slug, qty: 5 }] }));
    expect((await getOrder(body.id))!.items[0].qty).toBe(2);
  });
  it("is free delivery from Rs 2,999", async () => {
    const slug = await createProduct({
      name: "Big Item",
      category: "home-kitchen",
      supplier: "hhc",
      price: 3009,
      stock: 5,
      description: "Expensive.",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    });
    invalidateCatalog();
    const { body } = await post(form({ items: [{ slug, qty: 1 }] }));
    expect(body.total).toBe(3009);
  });
});

describe("products with sizes or colours", () => {
  let slug: string;
  beforeEach(async () => {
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
    await saveHhcVariants(slug, {
      id: 77,
      name: "Cotton Tee",
      description: null,
      type: "variable",
      wholesalePrice: 400,
      salePrice: 0,
      pdr: null,
      quantity: 0,
      product_thumbnail: null,
      variations: [
        {
          id: 1,
          name: "Red / M",
          sale_price: 400,
          quantity: 5,
          status: 1,
          sku: null,
          product_thumbnail: null,
        },
        {
          id: 2,
          name: "Blue / L",
          sale_price: 500,
          quantity: 0,
          status: 1,
          sku: null,
          product_thumbnail: null,
        },
      ],
    });
    invalidateCatalog();
  });
  it("uses the chosen option's price, name and HHC code", async () => {
    const { status, body } = await post(form({ items: [{ slug, qty: 1, variant: "v1" }] }));
    expect(status).toBe(200);
    const item = (await getOrder(body.id))!.items[0];
    expect(item).toMatchObject({
      name: "Cotton Tee (Red / M)",
      price: 809,
      variantId: "v1",
      variantName: "Red / M",
      supplierSku: "77-v1",
      cost: 400,
    });
  });
  it("asks the customer to choose an option", async () => {
    const r = await post(form({ items: [{ slug, qty: 1 }] }));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/choose a size or colour/);
  });
  it("refuses an option that just sold out", async () => {
    const r = await post(form({ items: [{ slug, qty: 1, variant: "v2" }] }));
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/sold out/);
  });
  it("merges the same option added twice", async () => {
    const { body } = await post(
      form({
        items: [
          { slug, qty: 1, variant: "v1" },
          { slug, qty: 2, variant: "v1" },
        ],
      }),
    );
    expect((await getOrder(body.id))!.items).toHaveLength(1);
  });
});

describe("protection and accounts", () => {
  it("allows at most 5 orders per phone an hour", async () => {
    const f = form();
    for (let i = 0; i < 5; i++) expect((await post(f, `10.0.0.${i}`)).status).toBe(200);
    expect((await post(f, "10.0.0.99")).status).toBe(429);
  });
  it("allows at most 10 orders per IP an hour", async () => {
    for (let i = 0; i < 10; i++) expect((await post(form(), "8.8.8.8")).status).toBe(200);
    expect((await post(form(), "8.8.8.8")).status).toBe(429);
  });
  it("a customer who returned an order must pay in advance, and the order waits", async () => {
    const old = makeOrder({
      customer: { name: "R", phone: "03211111111", city: "Lahore", address: "Some long address" },
    });
    await saveOrder(old);
    await setOrderStatus(old.id, "returned");
    const ask = await post(form({ phone: "03211111111" }));
    expect(ask.status).toBe(402);
    expect(ask.body).toMatchObject({ advanceRequired: true, amount: ask.body.total });
    const paid = await post(form({ phone: "03211111111", advanceRef: "TXN998877" }));
    expect(paid.status).toBe(200);
    const o = (await getOrder(paid.body.id))!;
    expect(o.advance).toMatchObject({ status: "awaiting", ref: "TXN998877" });
    expect(o.hhc?.push).toBe("held");
    await Promise.all(cf.waitUntil);
    expect(pushOrderToHhc).not.toHaveBeenCalled();
  });
  it("links the order to a logged-in customer and saves their address once", async () => {
    await addCustomer("c1");
    await createSession("c1");
    const { body } = await post(form({ city: "Multan", address: "House 9, Street 9, Cantt" }));
    expect((await getOrder(body.id))!.customerId).toBe("c1");
    expect(
      await cf.env.DB.prepare("SELECT address FROM customers WHERE id = 'c1'").first("address"),
    ).toBe("House 9, Street 9, Cantt");
  });
  it("tells the customer when the order could not be saved", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { saveOrder: _s } = await import("@/lib/orders");
    void _s;
    cf.env.DB.sqlite.exec("DROP TABLE order_items");
    const r = await post(form());
    expect(r.status).toBe(500);
  });
});
