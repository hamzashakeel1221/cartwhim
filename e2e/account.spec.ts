import { addToCartFromProductPage, expect, SIMPLE, test, uniquePhone } from "./fixtures";

test("customer signs up, logs out, can't log in with a wrong password, logs in and checkout is filled in", async ({
  page,
}) => {
  const phone = uniquePhone();
  const email = `e2e-${Date.now()}@example.com`;
  const password = "Test-password-123";

  await page.goto("/account/register");
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await page.locator('input[name="name"]').fill("Ayesha Test");
  await page.locator('input[name="phone"]').fill(phone);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Salam, Ayesha!" })).toBeVisible();

  await page.getByRole("button", { name: /Log out/ }).click();
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/account/login");
  await page.locator('input[name="login"]').fill(email);
  await page.locator('input[name="password"]').fill("not-the-password");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByText("Wrong email/mobile or password.")).toBeVisible();

  // Log in with the mobile number this time.
  await page.locator('input[name="login"]').fill(phone);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Salam, Ayesha!" })).toBeVisible();

  await addToCartFromProductPage(page, SIMPLE.slug);
  await page.goto("/checkout");
  await expect(page.getByText(/Logged in as/)).toBeVisible();
  await expect(page.getByLabel("Mobile number")).toHaveValue(phone);
});

test("account page asks guests to log in", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/account\/login/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
});
