import type { Order } from "@/lib/orders";

let n = 0;
/** A valid order with sensible defaults; override any field. */
export function makeOrder(extra: Partial<Order> = {}): Order {
  n++;
  return {
    id: `CW-T${String(n).padStart(5, "0")}`,
    createdAt: new Date(Date.UTC(2026, 10, 1, 10) + n * 1000).toISOString(),
    status: "placed",
    customer: {
      name: "Ali Khan",
      phone: "03001234567",
      city: "Lahore",
      address: "House 1, Street 2, Model Town",
    },
    payment: "cod",
    items: [
      {
        slug: "kitchen-scale",
        name: "Kitchen Scale",
        price: 1009,
        qty: 1,
        supplier: "hhc",
        supplierSku: "123",
        cost: 500,
      },
    ],
    subtotal: 1009,
    shipping: 199,
    total: 1208,
    ...extra,
  };
}

/** A tiny valid JPEG / PNG / WebP header of the given size (enough for sniffing and size reading). */
export function jpeg(width: number, height: number) {
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x04,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x11,
    0x08,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    0x03,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
}
export function png(width: number, height: number) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}
export function webpVp8x(width: number, height: number) {
  const b = new Uint8Array(30);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58]);
  const w = width - 1,
    h = height - 1;
  b.set([w & 255, (w >> 8) & 255, (w >> 16) & 255, h & 255, (h >> 8) & 255, (h >> 16) & 255], 24);
  return b;
}

/** Insert a customer account straight into the fake database. */
export async function addCustomer(
  id: string,
  extra: {
    name?: string;
    email?: string;
    phone?: string;
    password_hash?: string;
    address?: string | null;
  } = {},
) {
  const { db } = await import("@/lib/db");
  const c = {
    name: "Ali Khan",
    email: `${id}@test.pk`,
    phone: "03001234567",
    password_hash: "x",
    address: null,
    ...extra,
  };
  await (
    await db()
  )
    .prepare(
      `INSERT INTO customers (id, name, email, phone, phone_last10, password_hash, city, address, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
    )
    .bind(
      id,
      c.name,
      c.email,
      c.phone,
      c.phone.replace(/\D/g, "").slice(-10),
      c.password_hash,
      c.address,
      new Date().toISOString(),
    )
    .run();
  return {
    id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    city: null,
    address: c.address,
    created_at: "",
  };
}
