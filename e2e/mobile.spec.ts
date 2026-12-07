import {
  addToCartButton,
  cartDrawer,
  expect,
  gotoAndWaitForCatalog,
  OPTIONS,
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

test("phone: form fields use 16px text so iOS Safari does not zoom in on focus", async ({
  page,
}) => {
  await gotoAndWaitForCatalog(page, `/products/${OPTIONS.slug}`);
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll("input, select, textarea")]
      .filter((el) => (el as HTMLElement).offsetParent !== null)
      .filter((el) => !["checkbox", "radio", "hidden"].includes((el as HTMLInputElement).type))
      .map((el) => parseFloat(getComputedStyle(el).fontSize)),
  );
  expect(sizes.length).toBeGreaterThan(0);
  for (const size of sizes) expect(size).toBeGreaterThanOrEqual(16);
});

test("phone: the closed cart drawer casts no shadow and can't be tabbed into", async ({ page }) => {
  await page.goto("/");
  const drawer = page.locator("dialog[aria-label='Shopping cart']");
  // Tailwind's shadow-none is a list of fully transparent shadows.
  const shadow = await drawer.evaluate((el) => getComputedStyle(el).boxShadow);
  expect(shadow.replaceAll("rgba(0, 0, 0, 0) 0px 0px 0px 0px", "").replaceAll(/[ ,]/g, "")).toBe(
    "",
  );
  expect(await drawer.evaluate((el) => (el as HTMLElement).inert)).toBe(true);
});
