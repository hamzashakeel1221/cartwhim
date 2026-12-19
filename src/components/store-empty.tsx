import Link from "next/link";
import { MessageCircle, PackageOpen } from "lucide-react";
import { store } from "@/lib/store-config";

/**
 * Shown where products would be while none are approved for the store yet (or none in this category).
 * Keeps the page useful: a short note, a way to reach the shop on WhatsApp, and a way back home.
 */
export function StoreEmpty({
  title = "New products are on the way",
  text = "We are hand-picking every product for quality. Check back soon, or message us on WhatsApp and we will tell you when they land.",
  showHome = false,
}: Readonly<{ title?: string; text?: string; showHome?: boolean }>) {
  return (
    <div className="flex flex-col items-center rounded-[1.75rem] bg-white px-6 py-14 text-center ring-1 ring-line sm:py-20">
      <PackageOpen className="h-12 w-12 text-brand-500" strokeWidth={1.6} />
      <h2 className="mt-4 text-2xl font-bold sm:text-3xl">{title}</h2>
      <p className="mt-2 max-w-md text-[15px] leading-relaxed text-stone-600">{text}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <a
          href={`https://wa.me/${store.whatsappNumber}?text=${encodeURIComponent("Hi CartWhim, please tell me when new products are available.")}`}
          className="btn btn-primary"
        >
          <MessageCircle className="h-5 w-5" /> Message us on WhatsApp
        </a>
        {showHome && (
          <Link href="/" className="btn btn-ghost">
            Back to home
          </Link>
        )}
      </div>
    </div>
  );
}
