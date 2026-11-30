import { test as base, expect, type Page } from "@playwright/test";

export { expect };
export const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "e2e-admin-password";

// A built-in product (src/lib/hhc-products.ts) and the product with sizes/colours from e2e/seed.sql.
export const SIMPLE = {
  slug: "tummy-trimmer-single-spring",
  name: "Tummy Trimmer (Single Spring)",
};
export const OPTIONS = { slug: "e2e-test-tee", name: "E2E Test Cotton Tee" };

// Every test gets a fresh browser context (empty cart, logged out). Requests to other websites (supplier photos,
// fonts, analytics) are blocked so the tests are fast, never depend on the internet and never call a real service.
export const test = base.extend({
  context: async ({ context, baseURL }, use) => {
    const own = new URL(baseURL!).host;
    await context.route(
      (url) => url.host !== own && url.protocol !== "data:" && url.protocol !== "blob:",
      (route) => route.abort(),
    );
    await use(context);
  },
});

// A unique Pakistani mobile number per run, so rate limits and "account already exists" never clash between runs.
export function uniquePhone() {
  const n = String(Date.now() % 1e7).padStart(7, "0");
  return `0300${n}`;
}

// Opens a page and waits until the browser has loaded the admin-added products (/api/catalog), which the cart needs.
export async function gotoAndWaitForCatalog(page: Page, path: string) {
  const catalog = page.waitForResponse((r) => r.url().endsWith("/api/catalog") && r.ok());
  await page.goto(path);
  await catalog;
}

// The product page's own "Add to cart" button (the one that is visible on this screen size).
export function addToCartButton(page: Page) {
  return page
    .getByRole("button", { name: "Add to cart", exact: true })
    .filter({ visible: true })
    .first();
}

export async function addToCartFromProductPage(page: Page, slug: string) {
  await gotoAndWaitForCatalog(page, `/products/${slug}`);
  await addToCartButton(page).click();
}

export function cartDrawer(page: Page) {
  return page.getByRole("dialog", { name: "Shopping cart" });
}
