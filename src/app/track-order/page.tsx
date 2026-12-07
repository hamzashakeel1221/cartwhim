import type { Metadata } from "next";
import { PackageSearch } from "lucide-react";
import { findOrder, type OrderStatus } from "@/lib/orders";
import { headers } from "next/headers";
import { formatPKR } from "@/lib/format";
import { clientIp, hit, LIMITS, overLimit } from "@/lib/rate-limit";
import { trackOrderSchema } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Track your order",
  description:
    "Track your CartWhim order with your order ID and mobile number. See when it is confirmed, dispatched and delivered.",
  alternates: { canonical: "/track-order" },
};
export const dynamic = "force-dynamic";

const steps: OrderStatus[] = ["placed", "confirmed", "dispatched", "delivered"];

export default async function TrackOrder({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ id?: string; phone?: string }>;
}>) {
  const sp = await searchParams;
  const id = typeof sp.id === "string" ? sp.id.slice(0, 40) : undefined;
  const phone = typeof sp.phone === "string" ? sp.phone.slice(0, 30) : undefined;
  const parsed = trackOrderSchema.safeParse({ id, phone });
  // Wrong guesses are counted per network, so nobody can try order numbers until one matches a phone.
  const ipKey = "track:ip:" + clientIp(await headers());
  const limited = parsed.success && (await overLimit(ipKey, LIMITS.track).catch(() => false));
  const order =
    parsed.success && !limited ? await findOrder(parsed.data.id, parsed.data.phone) : undefined;
  if (parsed.success && !limited && !order) await hit(ipKey, LIMITS.track).catch(() => {});
  const current = order ? steps.indexOf(order.status) : -1;

  return (
    <div className="container-x max-w-2xl pt-12">
      <div className="text-center">
        <PackageSearch className="mx-auto h-12 w-12 text-brand-500" />
        <h1 className="mt-4 text-3xl font-extrabold tracking-tight">Track your order</h1>
        <p className="mt-2 text-stone-500">
          Enter the order number from your confirmation and the mobile number you ordered with.
        </p>
      </div>
      <form className="mt-8 grid gap-3 rounded-3xl bg-white p-6 ring-1 ring-line sm:grid-cols-[1fr_1fr_auto]">
        <input
          name="id"
          defaultValue={id}
          placeholder="Order no. e.g. CW-7KQ2MX"
          className="input"
          required
        />
        <input
          name="phone"
          defaultValue={phone}
          placeholder="0300 1234567"
          className="input"
          required
        />
        <button type="submit" className="btn btn-dark">
          Track
        </button>
      </form>

      {limited && (
        <p className="mt-6 rounded-2xl bg-red-50 p-4 text-center text-sm text-red-700">
          Too many tries. Please wait 15 minutes, or WhatsApp us with your order number.
        </p>
      )}

      {id && phone && !order && !limited && (
        <p className="mt-6 rounded-2xl bg-red-50 p-4 text-center text-sm text-red-700">
          We could not find that order. Check the number and phone, or WhatsApp us.
        </p>
      )}

      {order && (
        <div className="mt-6 rounded-3xl bg-white p-6 ring-1 ring-line">
          <div className="flex flex-wrap justify-between gap-2">
            <p className="font-bold">Order {order.id}</p>
            <p className="text-sm text-stone-500">
              {new Date(order.createdAt).toLocaleDateString("en-PK", { dateStyle: "medium" })}
            </p>
          </div>
          {order.status === "cancelled" || order.status === "returned" ? (
            <p className="mt-4 font-semibold text-red-600">
              {order.status === "cancelled"
                ? "This order was cancelled."
                : "This order was returned."}
            </p>
          ) : (
            <ol className="mt-6 grid grid-cols-4 gap-2">
              {steps.map((s, i) => (
                <li key={s} className="text-center">
                  <div
                    className={`h-2 rounded-full ${i <= current ? "bg-brand-500" : "bg-stone-200"}`}
                  />
                  <p
                    className={`mt-2 text-xs font-semibold capitalize ${i <= current ? "text-ink" : "text-stone-400"}`}
                  >
                    {s}
                  </p>
                </li>
              ))}
            </ol>
          )}
          {order.hhc?.tracking && (
            <p className="mt-4 text-sm text-stone-600">
              Courier: <b>{order.hhc.courier ?? "Courier"}</b> · Tracking number:{" "}
              <b className="font-mono">{order.hhc.tracking}</b>
            </p>
          )}
          <ul className="mt-6 space-y-1 border-t border-stone-100 pt-4 text-sm">
            {order.items.map((i) => (
              <li key={i.slug} className="flex justify-between gap-3">
                <span>
                  {i.qty} × {i.name}
                </span>
                <span>{formatPKR(i.price * i.qty)}</span>
              </li>
            ))}
            <li className="flex justify-between pt-2 font-bold">
              <span>Total (Cash on Delivery)</span>
              <span>{formatPKR(order.total)}</span>
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
