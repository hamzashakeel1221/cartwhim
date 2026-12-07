import Link from "next/link";
import { CheckCircle2, MessageCircle } from "lucide-react";
import { formatPKR } from "@/lib/format";
import { store } from "@/lib/store-config";

export const metadata = { title: "Order placed", robots: { index: false, follow: false } };

export default async function OrderSuccess({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ id?: string; total?: string; advance?: string }>;
}>) {
  const { id, total, advance } = await searchParams;
  const adv = Number(advance) || 0;
  const cod = Number(total) - adv;
  const waText = encodeURIComponent(`Hi CartWhim, I just placed order ${id}.`);
  return (
    <div className="container-x flex flex-col items-center py-20 text-center">
      <span className="grid h-20 w-20 place-items-center rounded-full bg-mint/10">
        <CheckCircle2 className="h-11 w-11 text-mint" />
      </span>
      <h1 className="mt-6 text-3xl font-extrabold tracking-tight">
        Shukriya! Your order is placed.
      </h1>
      {id && (
        <p className="mt-3 text-stone-600">
          Order number <b className="text-ink">{id}</b>
          {total &&
            (cod > 0 ? (
              <>
                {" "}
                · Pay <b className="price text-ink">{formatPKR(cod)}</b> in cash on delivery
              </>
            ) : (
              <> · Paid in advance, nothing to pay on delivery</>
            ))}
        </p>
      )}
      {adv > 0 && (
        <p className="mt-3 max-w-md rounded-2xl bg-violet-50 px-4 py-3 text-sm text-violet-900">
          We received your advance details ({formatPKR(adv)}). We will check the payment and then
          send your order. If we can&apos;t find it, we will WhatsApp you.
        </p>
      )}
      <p className="mt-2 max-w-md text-sm text-stone-500">
        Our team will call or WhatsApp you shortly to confirm. Delivery usually takes{" "}
        {store.shipping.deliveryDays}.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/products" className="btn btn-primary">
          Continue shopping
        </Link>
        <Link href="/track-order" className="btn btn-ghost">
          Track order
        </Link>
        {id && (
          <a
            href={`https://wa.me/${store.whatsappNumber}?text=${waText}`}
            className="btn btn-ghost"
          >
            <MessageCircle className="h-4 w-4" /> WhatsApp us
          </a>
        )}
      </div>
    </div>
  );
}
