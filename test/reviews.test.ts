import { beforeEach, describe, expect, it } from "vitest";
import {
  addReview,
  countPendingReviews,
  deleteReview,
  findReviewPhoto,
  listReviewsForAdmin,
  productReviews,
  publicName,
  reviewEligibility,
  setReviewStatus,
} from "@/lib/reviews";
import { saveOrder, setOrderStatus } from "@/lib/orders";
import { cf, resetCloudflare } from "./fake-cloudflare";
import { addCustomer, jpeg, makeOrder } from "./helpers";

beforeEach(() => void resetCloudflare());

async function buyer(id = "c1", phone = "03001234567") {
  const c = await addCustomer(id, { name: "Ali Raza Khan", phone });
  const o = makeOrder({
    customerId: id,
    customer: { name: "Ali", phone, city: "Lahore", address: "House 1, Street 2" },
  });
  await saveOrder(o);
  return { c, o };
}

describe("publicName", () => {
  it("never publishes a full name", () => {
    expect(publicName("Ali Raza Khan")).toBe("Ali K.");
    expect(publicName("  sara  ")).toBe("sara");
    expect(publicName("")).toBe("Customer");
  });
});

describe("who can review", () => {
  it("guests and customers who did not receive the product cannot", async () => {
    expect(await reviewEligibility(null, "kitchen-scale")).toBe("guest");
    const { c, o } = await buyer();
    expect(await reviewEligibility(c, "kitchen-scale")).toBe("not-buyer"); // not delivered yet
    await setOrderStatus(o.id, "delivered");
    expect(await reviewEligibility(c, "kitchen-scale")).toBe("ok");
    expect(await reviewEligibility(c, "something-else")).toBe("not-buyer");
  });
  it("matches orders placed by phone before the account existed", async () => {
    const o = makeOrder({
      customer: {
        name: "Ali",
        phone: "+92 300 1234567",
        city: "Lahore",
        address: "House 1, Street 2",
      },
    });
    await saveOrder(o);
    await setOrderStatus(o.id, "delivered");
    const c = await addCustomer("c9", { phone: "03001234567" });
    expect(await reviewEligibility(c, "kitchen-scale")).toBe("ok");
  });
});

describe("posting and approving reviews", () => {
  it("saves a pending review with photos, then shows it once approved", async () => {
    const { c, o } = await buyer();
    await setOrderStatus(o.id, "delivered");
    expect(
      await addReview(c, "kitchen-scale", {
        rating: 4,
        comment: "Accurate and handy.",
        photos: [jpeg(10, 10).slice().buffer],
      }),
    ).toEqual({ ok: true });
    expect([...cf.env.MEDIA!.files.keys()][0]).toMatch(/^reviews\/.+\.jpg$/);
    expect((await productReviews("kitchen-scale")).reviews).toEqual([]); // waiting for approval
    expect(await countPendingReviews()).toBe(1);
    const [pending] = await listReviewsForAdmin("pending");
    expect(pending).toMatchObject({ name: "Ali K.", rating: 4, status: "pending" });
    expect(await findReviewPhoto(pending.photos[0], true)).toBeNull(); // hidden until approved
    await setReviewStatus(pending.id, "approved");
    const shown = await productReviews("kitchen-scale");
    expect(shown.average).toBe(4);
    expect(shown.reviews[0].photos).toHaveLength(1);
    expect(await findReviewPhoto(pending.photos[0], true)).toMatchObject({ mime: "image/jpeg" });
  });
  it("one review per customer per product, buyers only, photos must be images", async () => {
    const { c, o } = await buyer();
    expect(
      await addReview(c, "kitchen-scale", { rating: 5, comment: "Great", photos: [] }),
    ).toHaveProperty("error");
    await setOrderStatus(o.id, "delivered");
    expect(
      await addReview(c, "kitchen-scale", {
        rating: 5,
        comment: "Great",
        photos: [new TextEncoder().encode("<svg>").buffer],
      }),
    ).toEqual({ error: "Photos must be JPG, PNG or WebP." });
    expect(
      await addReview(c, "kitchen-scale", { rating: 5, comment: "Great", photos: [] }),
    ).toEqual({ ok: true });
    expect(
      await addReview(c, "kitchen-scale", { rating: 5, comment: "Again", photos: [] }),
    ).toEqual({ error: "You have already reviewed this product." });
  });
  it("averages ratings to one decimal and deletes reviews with their photos", async () => {
    for (const [i, rating] of [5, 4, 4].entries()) {
      const { c, o } = await buyer(`c${i}`, `0300000000${i}`);
      await setOrderStatus(o.id, "delivered");
      await addReview(c, "kitchen-scale", {
        rating,
        comment: "ok",
        photos: i === 0 ? [jpeg(5, 5).slice().buffer] : [],
      });
    }
    for (const r of await listReviewsForAdmin("pending")) await setReviewStatus(r.id, "approved");
    expect((await productReviews("kitchen-scale")).average).toBe(4.3);
    for (const r of await listReviewsForAdmin("approved")) await deleteReview(r.id);
    expect((await productReviews("kitchen-scale")).reviews).toEqual([]);
    expect(cf.env.MEDIA!.files.size).toBe(0);
  });
});
