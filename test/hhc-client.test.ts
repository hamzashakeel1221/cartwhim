import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  activateHhcKey,
  getHhcProduct,
  getHhcProductBySlug,
  getHhcProducts,
  hhcConfigured,
  HhcError,
  listBusinessProfiles,
  listCourierCities,
  listHhcOrders,
  placeHhcOrder,
  searchHhcProducts,
} from "@/lib/hhc";
import { cf, resetCloudflare } from "./fake-cloudflare";

type Call = { url: URL; init: RequestInit };
let calls: Call[];
let reply: (url: URL, init: RequestInit) => Response;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  resetCloudflare();
  (cf.env as Record<string, unknown>).HHC_APP_KEY = " key-123 ";
  calls = [];
  reply = () => json({});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string | URL, init: RequestInit = {}) => {
      const url = new URL(String(u));
      calls.push({ url, init });
      return reply(url, init);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("HHC API client", () => {
  it("needs the app key", async () => {
    expect(await hhcConfigured()).toBe(true);
    delete (cf.env as Record<string, unknown>).HHC_APP_KEY;
    expect(await hhcConfigured()).toBe(false);
    await expect(searchHhcProducts({})).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(0);
  });
  it("sends the key and a User-Agent (HHC's firewall blocks requests without one)", async () => {
    reply = () => json({ current_page: 1, total: 0, data: [] });
    await searchHhcProducts({ search: " scale ", perPage: 500, sort: "price" });
    const { url, init } = calls[0];
    expect(url.pathname).toBe("/api/dropshipper/open/products");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      search: "scale",
      paginate: "100",
      sort_by: "price",
      sort_order: "asc",
      page: "1",
    });
    expect(init.headers).toMatchObject({
      "app-key": "key-123",
      "User-Agent": expect.stringContaining("CartWhim"),
    });
  });
  it("explains a refused key and other errors", async () => {
    reply = () => json({}, 403);
    await expect(searchHhcProducts({})).rejects.toThrow(/refused the app key/);
    reply = () => json({}, 500);
    await expect(searchHhcProducts({})).rejects.toThrow("HHC answered 500");
  });
  it("looks up many products 25 at a time and drops ones it did not ask for", async () => {
    reply = (url) => {
      const ids = [...url.searchParams.entries()]
        .filter(([k]) => k.endsWith("[value]"))
        .map(([, v]) => Number(v));
      return json({ data: [...ids.map((id) => ({ id })), { id: 999999 }] });
    };
    const ids = Array.from({ length: 30 }, (_, i) => i + 1);
    const got = await getHhcProducts([...ids, 1, -5, 2.5]);
    expect(got.map((p) => p.id)).toEqual(ids);
    expect(calls).toHaveLength(2);
    expect(await getHhcProducts([])).toEqual([]);
    reply = () => json({ data: [] });
    expect(await getHhcProduct(5)).toBeNull();
  });
  it("finds a product by slug, and treats 404 as 'not listed'", async () => {
    reply = () => json({ data: { id: 7, name: "X", type: "simple", wholesalePrice: 100 } });
    expect((await getHhcProductBySlug("a b"))!.id).toBe(7);
    expect(calls[0].url.pathname).toBe("/api/dropshipper/open/product/slug/a%20b");
    reply = () => json({}, 404);
    expect(await getHhcProductBySlug("gone")).toBeNull();
    reply = () => json({}, 500);
    await expect(getHhcProductBySlug("x")).rejects.toBeInstanceOf(HhcError);
  });
  it("unwraps HHC's list responses however deeply they are nested", async () => {
    reply = () =>
      json({ data: { data: [{ id: 1, bpName: "Main", bpDefault: 1, isVerified: 1 }] } });
    expect((await listBusinessProfiles())[0].id).toBe(1);
    reply = () => json([{ id: "1-1", cityName: "Lahore-Trax" }]);
    expect(await listCourierCities()).toHaveLength(1);
    reply = () => json({ unexpected: true });
    expect(await listCourierCities()).toEqual([]);
  });
  it("pages through orders until a short page", async () => {
    let page = 0;
    reply = () =>
      json({
        data: Array.from({ length: ++page === 1 ? 100 : 3 }, (_, i) => ({ id: page * 1000 + i })),
      });
    const orders = await listHhcOrders({ dateFrom: "2026-11-01", pages: 5 });
    expect(orders).toHaveLength(103);
    expect(calls).toHaveLength(2);
    expect(calls[0].url.searchParams.get("date_from")).toBe("2026-11-01");
  });
  it("places an order and reads HHC's validation errors", async () => {
    reply = () => json({ data: { id: 55, total: 700 } });
    expect(
      await placeHhcOrder({
        products: [{ product_id: 1, quantity: 1 }],
        fullName: "A",
        address: "B",
        destinationCity: "1-1",
        phone: "03001234567",
        bpId: 5,
        sellPrice: 1208,
        prepaid: false,
      }),
    ).toMatchObject({ id: 55 });
    expect(calls[0].init.method).toBe("POST");
    reply = () =>
      json(
        {
          message: "Invalid data.",
          errors: { phone: ["Phone is invalid."], city: "City missing." },
        },
        422,
      );
    await expect(
      placeHhcOrder({
        products: [],
        fullName: "",
        address: "",
        destinationCity: "",
        phone: "",
        bpId: 0,
        sellPrice: 0,
        prepaid: false,
      }),
    ).rejects.toMatchObject({
      message: "Invalid data. Phone is invalid. City missing.",
      status: 422,
    });
    reply = () => json({ success: false });
    await expect(
      placeHhcOrder({
        products: [],
        fullName: "",
        address: "",
        destinationCity: "",
        phone: "",
        bpId: 0,
        sellPrice: 0,
        prepaid: false,
      }),
    ).rejects.toThrow("HHC answered 200");
  });
  it("activates the key for the website", async () => {
    reply = () => json({ success: true, message: "Activated", app_name: "CartWhim" });
    expect(await activateHhcKey("https://shop.test")).toEqual({
      ok: true,
      message: "Activated",
      appName: "CartWhim",
    });
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      app_key: "key-123",
      website_url: "https://shop.test",
    });
    reply = () => json({ success: false, message: "Wrong site" });
    expect((await activateHhcKey("https://x")).ok).toBe(false);
  });
});
