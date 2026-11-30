import {
  addToCartButton,
  cartDrawer,
  expect,
  gotoAndWaitForCatalog,
  SIMPLE,
  test,
} from "./fixtures";

// Runs on a phone-sized screen (Pixel 7), where the store uses a bottom tab bar and a sticky buy bar.
test("phone: sticky buy bar adds to cart and Buy now goes to checkout", async ({ page }) => {
  await gotoAndWaitForCatalog(page, `/products/${SIMPLE.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: SIMPLE.name })).toBeVisible();

  await addToCartButton(page).click();
  const drawer = cartDrawer(page);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText(SIMPLE.name)).toBeVisible();
  await drawer.getByRole("button", { name: "Close cart" }).click();

  await page.getByRole("button", { name: "Buy now", exact: true }).click();
  await expect(page).toHaveURL(/\/checkout/);
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
});

test("phone: home page has no sideways scrolling", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
