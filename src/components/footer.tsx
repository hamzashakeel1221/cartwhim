import Link from "next/link";
import { categories } from "@/lib/catalog";
import { store } from "@/lib/store-config";
import { Logo } from "./logo";

export function Footer() {
  return (
    <footer className="mt-20 bg-ink pb-[calc(4.5rem+env(safe-area-inset-bottom))] text-white/70 lg:pb-0">
      <div className="container-x grid gap-10 py-14 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <Logo light />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/60">
            {store.tagline} Shop gadgets, home essentials, fashion and more, delivered to your door
            anywhere in Pakistan.
          </p>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">Shop</h3>
          <ul className="mt-2 text-sm lg:mt-4 lg:space-y-2">
            {categories.map((c) => (
              <li key={c.slug}>
                <Link
                  href={`/category/${c.slug}`}
                  className="inline-block py-2.5 hover:text-white lg:py-0"
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">Help</h3>
          <ul className="mt-2 text-sm lg:mt-4 lg:space-y-2">
            <li>
              <Link href="/track-order" className="inline-block py-2.5 hover:text-white lg:py-0">
                Track your order
              </Link>
            </li>
            <li>
              <Link
                href="/policies#shipping"
                className="inline-block py-2.5 hover:text-white lg:py-0"
              >
                Shipping & delivery
              </Link>
            </li>
            <li>
              <Link
                href="/policies#returns"
                className="inline-block py-2.5 hover:text-white lg:py-0"
              >
                Returns & refunds
              </Link>
            </li>
            <li>
              <Link href="/policies#cod" className="inline-block py-2.5 hover:text-white lg:py-0">
                Cash on Delivery
              </Link>
            </li>
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-white">Contact</h3>
          <ul className="mt-2 text-sm lg:mt-4 lg:space-y-2">
            <li>
              <a
                href={`https://wa.me/${store.whatsappNumber}`}
                className="inline-block py-2.5 hover:text-white lg:py-0"
              >
                WhatsApp: {store.whatsappDisplay}
              </a>
            </li>
            <li>
              <a
                href={`tel:+92${store.supportPhone.replace(/\D/g, "").slice(1)}`}
                className="inline-block py-2.5 hover:text-white lg:py-0"
              >
                Call: {store.supportPhone}
              </a>
            </li>
            <li>
              <a
                href={`mailto:${store.supportEmail}`}
                className="inline-block py-2.5 hover:text-white lg:py-0"
              >
                {store.supportEmail}
              </a>
            </li>
            <li className="py-2.5 text-white/60 lg:py-0">Mon to Sat, 10am to 7pm</li>
          </ul>
          <div className="mt-5 flex flex-wrap gap-2 text-xs">
            {["Cash on Delivery", "JazzCash", "Easypaisa", "Bank Transfer"].map((m) => (
              <span key={m} className="rounded-md border border-white/15 px-2 py-1">
                {m}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="container-x flex flex-col justify-between gap-2 py-5 text-xs text-white/55 sm:flex-row">
          <p>
            © {new Date().getFullYear()} {store.name}. All rights reserved.
          </p>
          <p>Prices in Pakistani Rupees (PKR), inclusive of all taxes.</p>
        </div>
      </div>
    </footer>
  );
}
