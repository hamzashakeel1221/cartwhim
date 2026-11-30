import {
  addToCartButton,
  cartDrawer,
  expect,
  gotoAndWaitForCatalog,
  OPTIONS,
  test,
} from "./fixtures";

// Uses the product with colours and sizes from e2e/seed.sql. "White / L" is sold out.
test("shopper must pick colour and size, sold-out options can't be picked, chosen option goes to the cart", async ({
  page,
}) => {
  await gotoAndWaitForCatalog(page, `/products/${OPTIONS.slug}`);
  await expect(page.getByRole("heading", { level: 1, name: OPTIONS.name })).toBeVisible();
  await expect(page.getByText("Choose colour and size").first()).toBeVisible();

  // Adding before choosing does nothing.
  await addToCartButton(page).click();
  await expect(cartDrawer(page)).toBeHidden();

  const options = page.locator("#product-options");
  await options.getByRole("button", { name: "White" }).click();
  await expect(options.getByRole("button", { name: "L", exact: true })).toBeDisabled();

  await options.getByRole("button", { name: "Black" }).click();
  await options.getByRole("button", { name: "L", exact: true }).click();
  await expect(options.getByRole("button", { name: "L", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByText(/Price for Black \/ L/)).toBeVisible();

  await addToCartButton(page).click();
  const drawer = cartDrawer(page);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText(OPTIONS.name)).toBeVisible();
  await expect(drawer.getByText("Black / L")).toBeVisible();
});
