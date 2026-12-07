import { NextResponse } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { advanceAccounts, advanceFor, hasReturnedBefore } from "@/lib/advance";
import { autoSendEnabled, pushOrderToHhc } from "@/lib/hhc-orders";
import { getCustomer } from "@/lib/auth";
import { db, last10 } from "@/lib/db";
import { findProduct } from "@/lib/product-store";
import { variantLabel } from "@/lib/variant-options";
import { listVariants } from "@/lib/variants";
import { newOrderId, saveOrder, type Order } from "@/lib/orders";
import { shippingFor } from "@/lib/store-config";
import { z } from "zod";
import { checkoutSchema } from "@/lib/validation";
import { clientIp, hit, LIMITS, overLimit } from "@/lib/rate-limit";
import { log } from "@/lib/log";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Please check the highlighted fields.",
        fields: z.flattenError(parsed.error).fieldErrors,
      },
      { status: 400 },
    );
  }
  const data = parsed.data;

  // Stop bots from flooding orders (each one can be sent to HHC automatically).
  const ipKey = "order:ip:" + clientIp(req);
  const phoneKey = "order:phone:" + last10(data.phone);
  const limited = await Promise.all([
    overLimit(ipKey, LIMITS.orderIp),
    overLimit(phoneKey, LIMITS.orderPhone),
  ]).catch(() => [false, false]);
  if (limited.some(Boolean)) {
    log.warn("order.rate_limited", { byIp: limited[0], byPhone: limited[1] });
    return NextResponse.json(
      { error: "Too many orders in a short time. Please wait a while or order on WhatsApp." },
      { status: 429 },
    );
  }

  // Never trust prices from the browser: rebuild the order from the catalog.
  const items: Order["items"] = [];
  for (const line of data.items) {
    const p = await findProduct(line.slug);
    if (!p)
      return NextResponse.json(
        { error: "A product in your cart is no longer available." },
        { status: 400 },
      );
    // Products with sizes or colours: the price, stock and HHC code come from the option the customer chose.
    const options = p.fromAdmin ? await listVariants(p.slug) : [];
    if (!options.length) {
      // A sold-out product used to go through with quantity 0 (an empty order sent to HHC).
      if (p.stock <= 0)
        return NextResponse.json(
          { error: `${p.name} just sold out. Please remove it from your cart.` },
          { status: 400 },
        );
      items.push({
        slug: p.slug,
        name: p.name,
        price: p.price,
        qty: Math.min(line.qty, p.stock),
        supplier: p.supplier,
        supplierSku: p.supplierSku,
        cost: p.cost,
      });
      continue;
    }
    const v =
      options.find((o) => o.id === line.variant) ?? (options.length === 1 ? options[0] : undefined);
    if (!v)
      return NextResponse.json(
        { error: `Please choose a size or colour for ${p.name}.` },
        { status: 400 },
      );
    const label = variantLabel(v);
    if (v.stock <= 0)
      return NextResponse.json(
        { error: `${p.name} (${label}) just sold out. Please choose another option.` },
        { status: 400 },
      );
    if (items.some((i) => i.slug === p.slug && i.variantId === v.id)) continue;
    items.push({
      slug: p.slug,
      name: `${p.name} (${label})`.slice(0, 200),
      price: v.price,
      qty: Math.min(line.qty, v.stock),
      supplier: p.supplier,
      supplierSku: v.supplierSku ?? p.supplierSku,
      cost: v.cost ?? p.cost,
      variantId: v.id,
      variantName: label,
    });
  }
  const customer = await getCustomer();
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  const shipping = shippingFor(subtotal);

  const total = subtotal + shipping;

  // Customers who returned an order before pay this one in full, in advance.
  let advance: Order["advance"];
  if (await hasReturnedBefore(data.phone).catch(() => false)) {
    const amount = advanceFor(total);
    if (amount > 0) {
      if (!data.advanceRef) {
        return NextResponse.json(
          {
            advanceRequired: true,
            amount,
            total,
            accounts: await advanceAccounts(),
            error: `Please pay ${amount} in advance to confirm this order.`,
          },
          { status: 402 },
        );
      }
      advance = { amount, ref: data.advanceRef, status: "awaiting" };
    }
  }

  const order: Order = {
    id: newOrderId(),
    createdAt: new Date().toISOString(),
    status: "placed",
    customer: {
      name: data.name,
      phone: data.phone,
      email: data.email || undefined,
      city: data.city,
      address: data.address,
      notes: data.notes || undefined,
    },
    payment: "cod",
    customerId: customer?.id,
    items,
    subtotal,
    shipping,
    total,
    advance,
  };

  try {
    await saveOrder(order);
    await Promise.all([hit(ipKey, LIMITS.orderIp), hit(phoneKey, LIMITS.orderPhone)]).catch(
      () => {},
    );
  } catch (e) {
    log.error("order.save_failed", e, {
      orderId: order.id,
      total: order.total,
      items: order.items.length,
    });
    return NextResponse.json(
      { error: "We could not place your order right now. Please try again or order on WhatsApp." },
      { status: 500 },
    );
  }

  // Place the order on HHC in the background, so the customer doesn't wait for it. If this doesn't finish,
  // the admin dashboard sends it on its next visit.
  if (order.items.some((i) => i.supplier === "hhc") && !order.advance) {
    const send = autoSendEnabled()
      .then((on) => (on ? pushOrderToHhc(order.id) : null))
      .catch((e) => log.error("hhc.order_auto_send_failed", e, { orderId: order.id }));
    try {
      (await getCloudflareContext({ async: true })).ctx.waitUntil(send);
    } catch {
      await send;
    }
  }

  // Remember the address for next time if the customer hasn't saved one yet.
  if (customer && !customer.address) {
    await (
      await db()
    )
      .prepare(`UPDATE customers SET city = ?, address = ? WHERE id = ?`)
      .bind(data.city, data.address, customer.id)
      .run()
      .catch(() => {});
  }

  log.info("order.placed", {
    orderId: order.id,
    total: order.total,
    items: order.items.length,
    city: order.customer.city,
    signedIn: !!customer,
    advance: !!order.advance,
  });
  return NextResponse.json({
    id: order.id,
    total: order.total,
    advance: order.advance?.amount ?? 0,
  });
}
