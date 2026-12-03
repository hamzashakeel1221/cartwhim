import { ADMIN_PASSWORD, expect, test } from "./fixtures";

test("admin is locked without the password", async ({ request }) => {
  expect((await request.get("/admin")).status()).toBe(401);
  expect(
    (
      await request.get("/admin/orders", {
        headers: { authorization: "Basic " + btoa("admin:wrong") },
      })
    ).status(),
  ).toBe(401);
});

test("admin API refuses changes without the admin header", async ({ request }) => {
  const res = await request.post("/admin/api/products", {
    headers: { authorization: "Basic " + btoa(`admin:${ADMIN_PASSWORD}`) },
    data: {},
  });
  expect(res.status()).toBe(403);
});

test.describe("logged in as admin", () => {
  test.use({ httpCredentials: { username: "admin", password: ADMIN_PASSWORD } });

  for (const [path, heading] of [
    ["/admin", "Dashboard"],
    ["/admin/orders", "Orders"],
    ["/admin/products", "Products"],
    ["/admin/customers", "Customers"],
    ["/admin/reviews", "Reviews"],
    ["/admin/hhc", "HHC Dropshipping"],
  ] as const) {
    test(`${path} opens`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.getByText("Something went wrong on this page")).toHaveCount(0);
    });
  }

  test("admin adds a product and shoppers can see it", async ({ page }) => {
    const name = `E2E Water Bottle ${Date.now()}`;
    await page.goto("/admin/products/new");
    await page.getByLabel("Product name").fill(name);
    await page.getByLabel("Category").selectOption("home-kitchen");
    await page.getByLabel("Selling price (PKR)").fill("1299");
    await page.getByLabel("Stock").fill("10");
    await page
      .getByLabel("Description")
      .fill("A steel water bottle created by the end-to-end tests.");
    await page.getByRole("button", { name: "Create product" }).click();
    await expect(page).toHaveURL(/\/admin\/products\/e2e-water-bottle/);
    const slug = new URL(page.url()).pathname.split("/").pop()!;

    await page.goto(`/products/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  });
});
