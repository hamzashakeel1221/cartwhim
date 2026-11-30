import { describe, expect, it } from "vitest";
import {
  checkoutSchema,
  loginSchema,
  pkPhone,
  productInputSchema,
  registerSchema,
} from "@/lib/validation";

describe("pkPhone", () => {
  it.each([
    "03001234567",
    "0300 1234567",
    "0300-1234567",
    "+923001234567",
    "923001234567",
    "00923001234567",
  ])("accepts %s", (p) => {
    expect(pkPhone.safeParse(p).success).toBe(true);
  });
  it.each(["0300123456", "04001234567", "12345", "", "+9230012345678", "abc"])(
    "rejects %s",
    (p) => {
      expect(pkPhone.safeParse(p).success).toBe(false);
    },
  );
  it("strips spaces and dashes", () => {
    expect(pkPhone.parse(" 0300-123 4567 ")).toBe("03001234567");
  });
});

const order = {
  name: "Ali Khan",
  phone: "03001234567",
  email: "",
  city: "Lahore",
  address: "House 1, Street 2, Model Town",
  items: [{ slug: "x", qty: 1 }],
};

describe("checkoutSchema", () => {
  it("accepts a normal order", () => {
    expect(checkoutSchema.safeParse(order).success).toBe(true);
  });
  it("needs a full name, city and a real address", () => {
    const r = checkoutSchema.safeParse({ ...order, name: "Al", city: "", address: "short" });
    expect(r.success).toBe(false);
    const f = r.error!.flatten().fieldErrors;
    expect(f.name).toBeTruthy();
    expect(f.city).toBeTruthy();
    expect(f.address).toBeTruthy();
  });
  it("rejects an empty cart, zero or huge quantities, and too many lines", () => {
    expect(checkoutSchema.safeParse({ ...order, items: [] }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...order, items: [{ slug: "x", qty: 0 }] }).success).toBe(
      false,
    );
    expect(checkoutSchema.safeParse({ ...order, items: [{ slug: "x", qty: 51 }] }).success).toBe(
      false,
    );
    expect(checkoutSchema.safeParse({ ...order, items: [{ slug: "x", qty: 1.5 }] }).success).toBe(
      false,
    );
    expect(
      checkoutSchema.safeParse({
        ...order,
        items: Array.from({ length: 51 }, () => ({ slug: "x", qty: 1 })),
      }).success,
    ).toBe(false);
  });
  it("allows an empty email but checks a given one", () => {
    expect(checkoutSchema.safeParse({ ...order, email: "a@b.pk" }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...order, email: "nope" }).success).toBe(false);
  });
  it("checks the advance transaction ID format", () => {
    expect(checkoutSchema.safeParse({ ...order, advanceRef: "TXN12345" }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...order, advanceRef: "abc" }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...order, advanceRef: "has spaces 123" }).success).toBe(
      false,
    );
  });
});

describe("account schemas", () => {
  it("lower-cases the email and needs an 8+ character password", () => {
    expect(
      registerSchema.parse({
        name: "Sara Ali",
        email: " Sara@X.PK ",
        phone: "03001234567",
        password: "longenough",
      }).email,
    ).toBe("sara@x.pk");
    expect(
      registerSchema.safeParse({
        name: "Sara Ali",
        email: "s@x.pk",
        phone: "03001234567",
        password: "short",
      }).success,
    ).toBe(false);
  });
  it("login needs both fields", () => {
    expect(loginSchema.safeParse({ login: "ab", password: "x" }).success).toBe(false);
    expect(loginSchema.safeParse({ login: "a@b.pk", password: "" }).success).toBe(false);
  });
});

describe("productInputSchema (admin)", () => {
  const p = {
    name: "Kitchen Scale",
    category: "home-kitchen",
    supplier: "hhc",
    cost: "500",
    price: "1009",
    compareAt: "",
    stock: "10",
    description: "A handy digital kitchen scale.",
    highlights: ["5 kg"],
    tags: ["new"],
    scroll3d: true,
    published: true,
  };
  it("turns form strings into numbers and blanks into null", () => {
    const out = productInputSchema.parse(p);
    expect(out.price).toBe(1009);
    expect(out.cost).toBe(500);
    expect(out.compareAt).toBeNull();
    expect(out.stock).toBe(10);
  });
  it("rejects a zero price, negative stock and unknown tags", () => {
    expect(productInputSchema.safeParse({ ...p, price: "0" }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...p, stock: "-1" }).success).toBe(false);
    expect(productInputSchema.safeParse({ ...p, tags: ["hot"] }).success).toBe(false);
  });
});
