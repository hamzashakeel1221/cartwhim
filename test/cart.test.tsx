// @vitest-environment jsdom
import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { CatalogProvider, useCatalog } = await import("@/components/catalog-provider");
const { CartProvider, useCart } = await import("@/components/cart-provider");
const { WishlistProvider, useWishlist } = await import("@/components/wishlist-provider");
const { products } = await import("@/lib/catalog");

const builtIn = products.find((p) => p.stock >= 3 && p.price < 1000)!;
const adminProduct = {
  slug: "admin-thing",
  name: "Admin Thing",
  category: "home-kitchen",
  supplier: "hhc",
  price: 2500,
  rating: 0,
  reviews: 0,
  stock: 2,
  icon: "x",
  description: "",
  highlights: [],
  fromAdmin: true,
};
const withOptions = {
  ...adminProduct,
  slug: "tee",
  name: "Tee",
  price: 809,
  stock: 10,
  hasOptions: true,
};

let catalogResponse: unknown;
beforeEach(() => {
  localStorage.clear();
  push.mockClear();
  catalogResponse = {
    added: [adminProduct, withOptions],
    photos: { "admin-thing": { images: ["/api/photo/1"], thumbs: ["/api/photo/1?s=thumb"] } },
    approved: [builtIn.slug],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(catalogResponse))),
  );
});
afterEach(() => vi.unstubAllGlobals());

type Api = {
  cart: ReturnType<typeof useCart>;
  catalog: ReturnType<typeof useCatalog>;
  wish: ReturnType<typeof useWishlist>;
};
function mount() {
  const api = {} as Api;
  function Probe() {
    api.cart = useCart();
    api.catalog = useCatalog();
    api.wish = useWishlist();
    return null;
  }
  render(
    <CatalogProvider>
      <CartProvider>
        <WishlistProvider>
          <Probe />
        </WishlistProvider>
      </CartProvider>
    </CatalogProvider>,
  );
  return api;
}

describe("catalog in the browser", () => {
  it("starts empty and shows only the approved products from /api/catalog", async () => {
    const api = mount();
    expect(api.catalog.products).toEqual([]);
    expect(api.catalog.loaded).toBe(false);
    await waitFor(() => expect(api.catalog.loaded).toBe(true));
    expect(fetch).toHaveBeenCalledWith("/api/catalog");
    expect(api.catalog.getProduct("admin-thing")!.images).toEqual(["/api/photo/1"]);
    expect(api.catalog.products[0].slug).toBe("admin-thing");
    expect(api.catalog.getProduct(builtIn.slug)).toBeTruthy();
    const other = products.find((p) => p.slug !== builtIn.slug)!;
    expect(api.catalog.getProduct(other.slug)).toBeUndefined(); // built-in but not approved
    expect(api.catalog.products).toHaveLength(3);
  });
  it("shows no products if /api/catalog fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("error", { status: 503 })),
    );
    const api = mount();
    await waitFor(() => expect(api.catalog.loaded).toBe(true));
    expect(api.catalog.getProduct("admin-thing")).toBeUndefined();
    expect(api.catalog.getProduct(builtIn.slug)).toBeUndefined();
  });
});

describe("cart", () => {
  it("is not ready until the catalog has loaded, so checkout never shows an empty cart by mistake", async () => {
    localStorage.setItem("cartwhim-cart-v1", JSON.stringify([{ slug: "admin-thing", qty: 1 }]));
    let release!: () => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>(
            (r) => (release = () => r(new Response(JSON.stringify(catalogResponse)))),
          ),
      ),
    );
    const api = mount();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(api.cart.ready).toBe(false);
    await act(async () => release());
    await waitFor(() => expect(api.cart.ready).toBe(true));
    expect(api.cart.lines.map((l) => l.slug)).toEqual(["admin-thing"]);
  });
  it("keeps an Add to cart tap on an admin product made before the catalog has loaded", async () => {
    let release!: () => void;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>(
            (r) => (release = () => r(new Response(JSON.stringify(catalogResponse)))),
          ),
      ),
    );
    const api = mount();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    act(() => api.cart.add("admin-thing", 1, { openDrawer: true }));
    expect(api.cart.count).toBe(0);
    await act(async () => release());
    await waitFor(() => expect(api.cart.count).toBe(1));
    expect(api.cart.lines.map((l) => l.slug)).toEqual(["admin-thing"]);
    expect(api.cart.drawerOpen).toBe(true);
  });
  it("ignores a product that is still unknown after the catalog has loaded", async () => {
    const api = mount();
    await waitFor(() => expect(api.cart.ready).toBe(true));
    act(() => api.cart.add("no-such-product"));
    expect(api.cart.count).toBe(0);
  });
  it("adds products, caps at stock, and works out delivery", async () => {
    const api = mount();
    await waitFor(() => expect(api.cart.ready).toBe(true));
    act(() => api.cart.add(builtIn.slug, 2));
    expect(api.cart.count).toBe(2);
    expect(api.cart.subtotal).toBe(builtIn.price * 2);
    expect(api.cart.shipping).toBe(builtIn.price * 2 >= 2999 ? 0 : 199);
    expect(api.cart.total).toBe(api.cart.subtotal + api.cart.shipping);
    expect(api.cart.toast).toMatch(/added to cart/);
    act(() => api.cart.add("admin-thing", 5));
    expect(api.cart.lines.find((l) => l.slug === "admin-thing")!.qty).toBe(2); // only 2 in stock
    expect(api.cart.shipping).toBe(0); // over Rs 2,999
  });
  it("sends shoppers to the product page to choose a size or colour", async () => {
    const api = mount();
    await waitFor(() => expect(api.cart.ready).toBe(true));
    act(() => api.cart.add("tee"));
    expect(api.cart.count).toBe(0);
    expect(push).toHaveBeenCalledWith("/products/tee");
    act(() =>
      api.cart.add("tee", 1, { variant: { id: "v1", name: "Red / M", price: 909, stock: 1 } }),
    );
    act(() =>
      api.cart.add("tee", 1, { variant: { id: "v2", name: "Blue / L", price: 809, stock: 4 } }),
    );
    act(() =>
      api.cart.add("tee", 3, { variant: { id: "v1", name: "Red / M", price: 909, stock: 1 } }),
    );
    expect(api.cart.lines.map((l) => [l.key, l.qty, l.product.price])).toEqual([
      ["tee~v1", 1, 909],
      ["tee~v2", 1, 809],
    ]);
  });
  it("changes quantity, removes, clears, and remembers the cart", async () => {
    const api = mount();
    await waitFor(() => expect(api.cart.ready).toBe(true));
    act(() => api.cart.add(builtIn.slug, 1));
    act(() => api.cart.setQty(builtIn.slug, 3));
    expect(api.cart.count).toBe(3);
    expect(JSON.parse(localStorage.getItem("cartwhim-cart-v1")!)).toEqual([
      { slug: builtIn.slug, qty: 3 },
    ]);
    act(() => api.cart.setQty(builtIn.slug, 0));
    expect(api.cart.count).toBe(0);
    act(() => api.cart.add(builtIn.slug, 1));
    act(() => api.cart.remove(builtIn.slug));
    expect(api.cart.lines).toEqual([]);
    act(() => api.cart.add(builtIn.slug, 1));
    act(() => api.cart.clear());
    expect(api.cart.lines).toEqual([]);
  });
  it("hides products that left the store and ignores a broken saved cart", async () => {
    localStorage.setItem(
      "cartwhim-cart-v1",
      JSON.stringify([
        { slug: "gone", qty: 1 },
        { slug: builtIn.slug, qty: 1 },
      ]),
    );
    const api = mount();
    await waitFor(() => expect(api.cart.ready).toBe(true));
    expect(api.cart.lines.map((l) => l.slug)).toEqual([builtIn.slug]);
    localStorage.setItem("cartwhim-cart-v1", "{not json");
    const again = mount();
    await waitFor(() => expect(again.cart.ready).toBe(true));
    expect(again.cart.lines).toEqual([]);
  });
});

describe("wishlist and recently viewed", () => {
  it("toggles, remembers, and keeps the 12 latest views", async () => {
    const api = mount();
    await waitFor(() => expect(api.wish.ready).toBe(true));
    act(() => api.wish.toggle("a"));
    expect(api.wish.has("a")).toBe(true);
    act(() => api.wish.toggle("a"));
    expect(api.wish.has("a")).toBe(false);
    for (let i = 0; i < 15; i++) act(() => api.wish.markViewed(`p${i}`));
    act(() => api.wish.markViewed("p3"));
    expect(api.wish.recent).toHaveLength(12);
    expect(api.wish.recent[0]).toBe("p3");
    expect(JSON.parse(localStorage.getItem("cartwhim-recent-v1")!)[0]).toBe("p3");
  });
});
