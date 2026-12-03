import { beforeEach, describe, expect, it } from "vitest";
import {
  adminAdvanceForm,
  adminOrderForm,
  adminOrderStatusForm,
  adminReviewDeleteForm,
  adminReviewStatusForm,
  advanceAccountsForm,
  bulkImportSchema,
  formFields,
  hhcSearchSchema,
  orderIdSchema,
  queryFields,
  reviewInputSchema,
  slugSchema,
  trackOrderSchema,
  upscaleQuerySchema,
  uuidSchema,
} from "@/lib/validation";
import { POST as postReview } from "@/app/api/reviews/route";
import { POST as bulkImport } from "@/app/admin/api/hhc/bulk/route";
import { DELETE as deletePhoto, PATCH as mainPhoto } from "@/app/admin/api/photos/[id]/route";
import { POST as uploadPhoto } from "@/app/admin/api/photos/route";
import { DELETE as deleteProduct, PUT as putProduct } from "@/app/admin/api/products/[slug]/route";
import { GET as photo } from "@/app/api/photo/[id]/route";
import TrackOrder from "@/app/track-order/page";
import { createSession } from "@/lib/auth";
import { saveOrder } from "@/lib/orders";
import { resetCloudflare } from "./fake-cloudflare";
import { cookieJar, requestHeaders } from "./setup";
import { addCustomer, makeOrder } from "./helpers";

beforeEach(() => {
  resetCloudflare();
  cookieJar.clear();
  for (const k of [...requestHeaders.keys()]) requestHeaders.delete(k);
});

const UUID = "0b9f6c1e-3a4d-4c2b-9e8f-1a2b3c4d5e6f";
const admin = (url: string, init: RequestInit = {}) =>
  new Request(url, {
    ...init,
    headers: { "x-cartwhim-admin": "1", "sec-fetch-site": "same-origin", ...(init.headers ?? {}) },
  });

describe("shared schemas", () => {
  it("slugs: lowercase words and dashes only", () => {
    expect(slugSchema.safeParse("kitchen-scale").success).toBe(true);
    expect(slugSchema.safeParse("la_girl-pro-concealer-pack-of-3").success).toBe(true);
    for (const bad of ["", "Kitchen", "../etc/passwd", "a b", "x'--", "a".repeat(301), "slug?x=1"])
      expect(slugSchema.safeParse(bad).success).toBe(false);
  });
  it("uuids: only crypto.randomUUID() shapes", () => {
    expect(uuidSchema.safeParse(UUID).success).toBe(true);
    for (const bad of [
      "",
      "------------------------------------",
      UUID + "0",
      "1 OR 1=1",
      UUID.replace("0", "g"),
    ])
      expect(uuidSchema.safeParse(bad).success).toBe(false);
  });
  it("order numbers: CW- plus letters/digits, upper-cased", () => {
    expect(orderIdSchema.parse(" cw-7kq2mx ")).toBe("CW-7KQ2MX");
    for (const bad of [
      "",
      "7KQ2MX",
      "CW-",
      "CW-7KQ2MX'; DROP TABLE orders",
      "CW-" + "A".repeat(13),
    ])
      expect(orderIdSchema.safeParse(bad).success).toBe(false);
  });
  it("track order needs a valid order number and Pakistani mobile", () => {
    expect(trackOrderSchema.parse({ id: "cw-abc234", phone: "0300 1234567" })).toEqual({
      id: "CW-ABC234",
      phone: "03001234567",
    });
    expect(trackOrderSchema.safeParse({ id: "CW-ABC234", phone: "12345" }).success).toBe(false);
    expect(trackOrderSchema.safeParse({ id: undefined, phone: "03001234567" }).success).toBe(false);
  });
  it("reviews: 1-5 whole stars and a 3-2000 character comment", () => {
    expect(
      reviewInputSchema.parse({ slug: "kitchen-scale", rating: "4", comment: "  Good  " }),
    ).toEqual({ slug: "kitchen-scale", rating: 4, comment: "Good" });
    for (const rating of ["0", "6", "4.5", "", "five"])
      expect(reviewInputSchema.safeParse({ slug: "x", rating, comment: "Good" }).success).toBe(
        false,
      );
    expect(reviewInputSchema.safeParse({ slug: "x", rating: "5", comment: "ok" }).success).toBe(
      false,
    );
    expect(
      reviewInputSchema.safeParse({ slug: "x", rating: "5", comment: "a".repeat(2001) }).success,
    ).toBe(false);
  });
  it("admin query parameters fall back to safe defaults instead of failing", () => {
    expect(hhcSearchSchema.parse({})).toEqual({ q: "", page: 1, sort: undefined });
    expect(hhcSearchSchema.parse({ q: "x".repeat(200), page: "9999", sort: "drop" })).toEqual({
      q: "",
      page: 1,
      sort: undefined,
    });
    expect(hhcSearchSchema.parse({ q: " fan ", page: "3", sort: "price" })).toEqual({
      q: "fan",
      page: 3,
      sort: "price",
    });
    expect(upscaleQuerySchema.parse({ limit: "500" })).toEqual({ limit: 50, after: "" });
    expect(upscaleQuerySchema.parse({ limit: "20", after: "abc" })).toEqual({
      limit: 20,
      after: "abc",
    });
  });
  it("admin forms only accept known statuses and ids", () => {
    expect(adminOrderStatusForm.safeParse({ id: "CW-ABC234", status: "delivered" }).success).toBe(
      true,
    );
    expect(adminOrderStatusForm.safeParse({ id: "CW-ABC234", status: "refunded" }).success).toBe(
      false,
    );
    expect(adminOrderForm.safeParse({ id: "not-an-order" }).success).toBe(false);
    expect(adminAdvanceForm.safeParse({ id: "CW-ABC234", decision: "maybe" }).success).toBe(false);
    expect(adminReviewStatusForm.parse({ id: UUID, status: "approved", slug: "../x" })).toEqual({
      id: UUID,
      status: "approved",
      slug: undefined,
    });
    expect(adminReviewDeleteForm.safeParse({ id: "1" }).success).toBe(false);
    expect(advanceAccountsForm.parse({ accounts: "  " + "a".repeat(600) }).accounts).toHaveLength(
      500,
    );
    expect(bulkImportSchema.safeParse({ slug: 42 }).success).toBe(false);
  });
  it("formFields and queryFields keep text only", () => {
    const f = new FormData();
    f.set("a", "1");
    f.set("file", new File(["x"], "x.txt"));
    expect(formFields(f)).toEqual({ a: "1" });
    expect(queryFields(new URLSearchParams("a=1&a=2&b=3"))).toEqual({ a: "1", b: "3" });
  });
});

describe("routes reject bad input before touching the database", () => {
  it("/api/reviews checks the form with the schema", async () => {
    await addCustomer("c1");
    await createSession("c1");
    const send = (fields: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(fields)) f.set(k, v);
      return postReview(
        new Request("https://x/api/reviews", {
          method: "POST",
          body: f,
          headers: { "sec-fetch-site": "same-origin", "cf-connecting-ip": "5.5.5.5" },
        }),
      );
    };
    const badSlug = await send({ slug: "../../etc", rating: "5", comment: "Great product" });
    expect(badSlug.status).toBe(400);
    expect(await badSlug.json()).toEqual({ error: "Unknown product" });
    expect(
      await (await send({ slug: "kitchen-scale", rating: "9", comment: "Great product" })).json(),
    ).toEqual({ error: "Choose a star rating." });
  });
  it("bulk import needs a slug string", async () => {
    const r = await bulkImport(
      admin("https://x/admin/api/hhc/bulk", {
        method: "POST",
        body: JSON.stringify({ slug: { $ne: 1 } }),
      }),
    );
    expect(r.status).toBe(400);
  });
  it("photo, product and upload routes 404 on malformed ids and slugs", async () => {
    const p = (id: string) => ({ params: Promise.resolve({ id }) });
    expect(
      (await deletePhoto(admin("https://x/", { method: "DELETE" }), p("1 OR 1=1"))).status,
    ).toBe(404);
    expect((await mainPhoto(admin("https://x/", { method: "PATCH" }), p("x"))).status).toBe(404);
    expect((await photo(new Request("https://x/api/photo/x"), p("not-a-uuid"))).status).toBe(404);
    const s = (slug: string) => ({ params: Promise.resolve({ slug }) });
    expect((await deleteProduct(admin("https://x/", { method: "DELETE" }), s("../x"))).status).toBe(
      404,
    );
    const product = {
      name: "Kettle",
      category: "kitchen",
      supplier: "hhc",
      price: 1000,
      stock: 1,
      description: "A good kettle",
      highlights: [],
      tags: [],
      scroll3d: false,
      published: true,
    };
    const put = await putProduct(
      admin("https://x/", { method: "PUT", body: JSON.stringify(product) }),
      s("Bad Slug"),
    );
    expect([400, 404]).toContain(put.status);
    expect(
      (await uploadPhoto(admin("https://x/admin/api/photos?slug=%3Cscript%3E", { method: "POST" })))
        .status,
    ).toBe(404);
  });
});

describe("/track-order", () => {
  const html = async (sp: Record<string, string>) =>
    JSON.stringify(await TrackOrder({ searchParams: Promise.resolve(sp) }));

  it("finds an order by number and phone, and ignores malformed input", async () => {
    const o = makeOrder();
    await saveOrder(o);
    const found = await html({ id: o.id.toLowerCase(), phone: "0300 1234567" });
    expect(found).toContain(`"${o.id}"`);
    expect(found).not.toContain("We could not find that order");
    expect(await html({ id: "x' OR 1=1", phone: "03001234567" })).toContain(
      "We could not find that order",
    );
  });
  it("stops guessing after 20 wrong tries from one network", async () => {
    requestHeaders.set("cf-connecting-ip", "9.9.9.9");
    for (let i = 0; i < 20; i++)
      expect(await html({ id: `CW-WRONG${i}`, phone: "03001234567" })).toContain(
        "We could not find that order",
      );
    const o = makeOrder();
    await saveOrder(o);
    expect(await html({ id: o.id, phone: "03001234567" })).toContain("Too many tries");
    requestHeaders.set("cf-connecting-ip", "8.8.4.4");
    expect(await html({ id: o.id, phone: "03001234567" })).not.toContain("Too many tries");
  });
});
