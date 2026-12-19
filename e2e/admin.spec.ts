import { ADMIN_PASSWORD, OPTIONS, SIMPLE, expect, test } from "./fixtures";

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

  test("admin adds a product, approves it, and only then shoppers can see it", async ({ page }) => {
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

    // New products start unapproved: not in the store yet.
    expect((await page.goto(`/products/${slug}`))?.status()).toBe(404);

    await page.goto(`/admin/products?approval=unapproved&q=${encodeURIComponent(name)}`);
    await page.getByRole("button", { name: `Approve ${name}` }).click();
    await expect(page.getByText(name, { exact: true })).toHaveCount(0); // left the "Not approved" tab
    await page.goto(`/admin/products?approval=approved&q=${encodeURIComponent(name)}`);
    await expect(page.getByRole("button", { name: `Unapprove ${name}` })).toBeVisible();

    await page.goto(`/products/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  });
  test("products list has a live search that keeps working with the filter tabs", async ({
    page,
  }) => {
    await page.goto("/admin/products");
    const search = page.getByRole("searchbox", { name: "Search products" });
    const row = (name: string) => page.getByText(name, { exact: true });
    await expect(row(SIMPLE.name)).toBeVisible();

    await search.fill("e2e cotton");
    await expect(row(OPTIONS.name)).toBeVisible();
    await expect(row(SIMPLE.name)).toHaveCount(0);
    await expect(page).toHaveURL(/[?&]q=e2e\+cotton/);

    await search.fill("E2E-TEE");
    await expect(row(OPTIONS.name)).toBeVisible();

    await search.fill("no product is called this");
    await expect(page.getByText("No products match")).toBeVisible();
    await page.getByRole("button", { name: "Clear search" }).first().click();
    await expect(row(SIMPLE.name)).toBeVisible();

    // The query rides along when switching tabs, and survives a reload.
    await search.fill("tee");
    await page.getByRole("link", { name: "Shortlist" }).click();
    await expect(page).toHaveURL(/shortlist=1.*q=tee|q=tee.*shortlist=1/);
    await expect(search).toHaveValue("tee");
    await page.goto("/admin/products?q=tee");
    await expect(search).toHaveValue("tee");
    await expect(row(OPTIONS.name)).toBeVisible();
    await expect(row(SIMPLE.name)).toHaveCount(0);
  });
});
