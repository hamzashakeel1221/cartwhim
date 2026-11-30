import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as me } from "@/app/api/me/route";
import { GET as video } from "@/app/api/video/[id]/route";
import { GET as reviewPhoto } from "@/app/api/review-photo/[id]/route";
import { POST as postReview } from "@/app/api/reviews/route";
import { createSession } from "@/lib/auth";
import { addImage, addLinked, addVideo, findMedia } from "@/lib/media";
import { PUT as put4k } from "@/app/admin/api/media/[id]/4k/route";
import { listReviewsForAdmin, setReviewStatus } from "@/lib/reviews";
import { saveOrder, setOrderStatus } from "@/lib/orders";
import { storeFaqs } from "@/lib/faqs";
import { resetCloudflare } from "./fake-cloudflare";
import { cookieJar } from "./setup";
import { addCustomer, jpeg, makeOrder } from "./helpers";

beforeEach(() => {
  resetCloudflare();
  cookieJar.clear();
});
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("/api/me", () => {
  it("is empty for guests and pre-fills checkout for customers, never cached", async () => {
    const guest = await me();
    expect(await guest.json()).toEqual({ customer: null });
    expect(guest.headers.get("cache-control")).toBe("no-store");
    await addCustomer("c1", { name: "Sara Ali", email: "s@x.pk", address: "Flat 2" });
    await createSession("c1");
    const body = (await (await me()).json()) as { customer: Record<string, unknown> };
    expect(body.customer).toEqual({
      name: "Sara Ali",
      email: "s@x.pk",
      phone: "03001234567",
      city: null,
      address: "Flat 2",
    });
    expect(body.customer).not.toHaveProperty("id");
  });
});

describe("/api/video/[id]", () => {
  it("streams stored videos with ranges, redirects linked ones, and 404s the rest", async () => {
    const { id } = (await addVideo("p1", new Uint8Array([1, 2, 3, 4]).buffer, "video/mp4", 4)) as {
      id: string;
    };
    const r = await video(
      new Request("https://x/", { headers: { range: "bytes=1-2" } }),
      params(id),
    );
    expect(r.status).toBe(206);
    const linked = (await addLinked("p1", "video", "https://cdn.example/v.mp4")) as { id: string };
    expect(
      (await video(new Request("https://x/"), params(linked.id))).headers.get("location"),
    ).toBe("https://cdn.example/v.mp4");
    const photo = (await addLinked("p1", "image", "https://cdn.example/a.jpg")) as { id: string };
    expect((await video(new Request("https://x/"), params(photo.id))).status).toBe(404);
    expect((await video(new Request("https://x/"), params("bad"))).status).toBe(404);
  });
});

describe("/api/reviews and /api/review-photo", () => {
  async function deliveredBuyer() {
    await addCustomer("c1", { name: "Ali Raza" });
    const o = makeOrder({ customerId: "c1" });
    await saveOrder(o);
    await setOrderStatus(o.id, "delivered");
    await createSession("c1");
  }
  const form = (fields: Record<string, string>, photos: Uint8Array[] = []) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(fields)) f.set(k, v);
    for (const p of photos)
      f.append("photos", new File([p as BlobPart], "p.jpg", { type: "image/jpeg" }));
    return f;
  };
  const send = (f: FormData, headers: Record<string, string> = {}) =>
    postReview(
      new Request("https://x/api/reviews", {
        method: "POST",
        body: f,
        headers: { "sec-fetch-site": "same-origin", "cf-connecting-ip": "1.1.1.1", ...headers },
      }),
    );

  it("needs a login and same-site request", async () => {
    expect((await send(form({ slug: "kitchen-scale", rating: "5", comment: "Nice" }))).status).toBe(
      401,
    );
    await deliveredBuyer();
    expect(
      (
        await send(form({ slug: "kitchen-scale", rating: "5", comment: "Nice" }), {
          "sec-fetch-site": "cross-site",
        })
      ).status,
    ).toBe(403);
  });
  it("checks the rating, comment, product and photos", async () => {
    await deliveredBuyer();
    expect((await send(form({ slug: "kitchen-scale", rating: "6", comment: "Nice" }))).status).toBe(
      400,
    );
    expect((await send(form({ slug: "kitchen-scale", rating: "5", comment: "x" }))).status).toBe(
      400,
    );
    expect((await send(form({ slug: "../etc", rating: "5", comment: "Nice" }))).status).toBe(400);
    expect(
      (
        await send(
          form({ slug: "kitchen-scale", rating: "5", comment: "Nice" }, Array(5).fill(jpeg(5, 5))),
        )
      ).status,
    ).toBe(400);
  });
  it("saves a review and serves its photo only after approval", async () => {
    await deliveredBuyer();
    const r = await send(
      form({ slug: "kitchen-scale", rating: "5", comment: "Very accurate." }, [jpeg(5, 5)]),
    );
    expect(await r.json()).toEqual({ ok: true });
    const [rev] = await listReviewsForAdmin("pending");
    expect((await reviewPhoto(new Request("https://x/"), params(rev.photos[0]))).status).toBe(404);
    await setReviewStatus(rev.id, "approved");
    const ok = await reviewPhoto(new Request("https://x/"), params(rev.photos[0]));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("public, max-age=3600");
    expect((await reviewPhoto(new Request("https://x/"), params("nope"))).status).toBe(404);
  });
  it("allows 10 review attempts per hour per IP", async () => {
    await deliveredBuyer();
    for (let i = 0; i < 10; i++)
      await send(form({ slug: "kitchen-scale", rating: "9", comment: "x" }));
    expect((await send(form({ slug: "kitchen-scale", rating: "5", comment: "Nice" }))).status).toBe(
      429,
    );
  });
  it("reports a save failure politely", async () => {
    await deliveredBuyer();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { cf } = await import("./fake-cloudflare");
    cf.env.DB.sqlite.exec("DROP TABLE review_photos");
    expect(
      (await send(form({ slug: "kitchen-scale", rating: "5", comment: "Nice one" }, [jpeg(5, 5)])))
        .status,
    ).toBe(500);
  });
});

describe("store FAQs", () => {
  it("quote the real delivery fee, free-delivery limit and return days", () => {
    const text = storeFaqs.map((f) => f.a).join(" ");
    expect(text).toContain("Rs. 199");
    expect(text).toContain("Rs. 2,999");
    expect(text).toContain("7 days");
  });
});

describe("PUT /admin/api/media/[id]/4k", () => {
  const upload = (id: string, body: Uint8Array, headers: Record<string, string> = {}) =>
    put4k(
      new Request(`https://x.test/admin/api/media/${id}/4k`, {
        method: "PUT",
        body: body as BodyInit,
        headers: { "x-cartwhim-admin": "1", "content-length": String(body.length), ...headers },
      }),
      params(id),
    );
  it("saves the 4K photo from the request body", async () => {
    const { id } = (await addImage("p1", jpeg(1000, 800).slice().buffer)) as { id: string };
    const file = new Uint8Array(500_000);
    file.set(jpeg(3840, 3072));
    const res = await upload(id, file);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, width: 3840, height: 3072 });
    expect((await findMedia(id, "full"))!.key).toBe(`products/p1/${id}-4k.jpg`);
  });
  it("refuses a photo that is not 4K, an unknown id, and requests without the admin header", async () => {
    const { id } = (await addImage("p1", jpeg(1000, 800).slice().buffer)) as { id: string };
    expect((await upload(id, jpeg(2000, 1600))).status).toBe(400);
    expect((await upload("nope", jpeg(3840, 3072))).status).toBe(404);
    expect((await upload(id, jpeg(3840, 3072), { "x-cartwhim-admin": "0" })).status).toBe(403);
    expect((await upload(id, jpeg(3840, 3072), { "content-length": "70000000" })).status).toBe(413);
  });
});
