import {
  addToCartFromProductPage,
  cartDrawer,
  expect,
  SIMPLE,
  test,
  uniquePhone,
} from "./fixtures";

test.describe("browsing", () => {
  test("home page shows the store and its categories", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveTitle(/CartWhim/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await page
      .getByRole("navigation", { name: "Categories" })
      .locator('a[href^="/category/"]')
      .first()
      .click();
    await expect(page).toHaveURL(/\/category\//);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("search suggests products and opens the results page", async ({ page }) => {
    await page.goto("/");
    const search = page
      .getByRole("searchbox", { name: "Search products" })
      .or(page.getByRole("textbox", { name: "Search products" }))
      .first();
    await search.fill("tummy trimmer");
    await expect(
      page.getByRole("link", { name: new RegExp(SIMPLE.name.replace(/[()]/g, "\\$&")) }).first(),
    ).toBeVisible();
    await search.press("Enter");
    await expect(page).toHaveURL(/\/products\?q=tummy/);
    await expect(
      page.getByRole("link", { name: new RegExp("Tummy Trimmer") }).first(),
    ).toBeVisible();
  });

  test("product page shows name, price and buy buttons", async ({ page }) => {
    await page.goto(`/products/${SIMPLE.slug}`);
    await expect(page.getByRole("heading", { level: 1, name: SIMPLE.name })).toBeVisible();
    await expect(page.getByText(/Rs\.?\s?829/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Buy now/ }).first()).toBeVisible();
  });

  test("unknown pages show the not-found page", async ({ page }) => {
    const res = await page.goto("/products/this-product-does-not-exist");
    expect(res?.status()).toBe(404);
  });
});

test.describe("cart", () => {
  test("adding to cart opens the drawer, quantity can change and the item can be removed", async ({
    page,
  }) => {
    await addToCartFromProductPage(page, SIMPLE.slug);
    const drawer = cartDrawer(page);
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText(SIMPLE.name)).toBeVisible();
    await expect(drawer.getByRole("heading", { name: /Your cart \(1\)/ })).toBeVisible();

    await drawer.getByRole("button", { name: "Increase quantity" }).click();
    await expect(drawer.getByRole("heading", { name: /Your cart \(2\)/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Open cart, 2 items" })).toBeAttached();

    await drawer.getByRole("button", { name: `Remove ${SIMPLE.name}` }).click();
    await expect(drawer.getByRole("heading", { name: /^Your cart$/ })).toBeVisible();
  });

  test("cart is kept after a page reload", async ({ page }) => {
    await addToCartFromProductPage(page, SIMPLE.slug);
    await expect(cartDrawer(page)).toBeVisible();
    await page.goto("/cart");
    await expect(page.getByRole("heading", { name: "Your cart", level: 1 })).toBeVisible();
    await expect(page.getByText(SIMPLE.name).first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(SIMPLE.name).first()).toBeVisible();
  });
});

test.describe("checkout", () => {
  test("empty checkout points back to the shop", async ({ page }) => {
    await page.goto("/checkout");
    await expect(page.getByRole("heading", { name: "Nothing to check out yet" })).toBeVisible();
  });

  test("missing details are flagged and no order is placed", async ({ page }) => {
    await addToCartFromProductPage(page, SIMPLE.slug);
    await page.goto("/checkout");
    await page.getByRole("button", { name: /Place order/ }).click();
    await expect(page.getByText("Please check the highlighted fields.")).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
  });

  test("cash on delivery order is placed, then found on Track order and in the admin", async ({
    page,
    browser,
    baseURL,
  }) => {
    const phone = uniquePhone();
    await addToCartFromProductPage(page, SIMPLE.slug);
    await page.goto("/checkout");
    await page.getByLabel("Full name").fill("E2E Shopper");
    await page.getByLabel("Mobile number").fill(phone);
    await page.getByLabel("City").selectOption("Lahore");
    await page.getByLabel("Full address").fill("House 1, Street 2, Test Block, Lahore");
    await page.getByRole("button", { name: /Place order/ }).click();

    await expect(
      page.getByRole("heading", { name: "Shukriya! Your order is placed." }),
    ).toBeVisible();
    const orderId = new URL(page.url()).searchParams.get("id")!;
    expect(orderId).toMatch(/^CW-/);
    // The cart is emptied after ordering.
    await expect(page.getByRole("button", { name: "Open cart, 0 items" })).toBeAttached();

    await page.goto("/track-order");
    await page.getByPlaceholder(/Order no\./).fill(orderId);
    await page.getByPlaceholder("0300 1234567").fill(phone);
    await page.getByRole("button", { name: "Track" }).click();
    await expect(page.getByText(orderId).first()).toBeVisible();
    await expect(page.getByText(SIMPLE.name).first()).toBeVisible();

    const admin = await browser.newContext({
      baseURL,
      httpCredentials: {
        username: "admin",
        password: process.env.E2E_ADMIN_PASSWORD ?? "e2e-admin-password",
      },
    });
    const adminPage = await admin.newPage();
    await adminPage.goto("/admin/orders");
    await expect(adminPage.getByText(orderId).first()).toBeVisible();
    await admin.close();
  });
});
