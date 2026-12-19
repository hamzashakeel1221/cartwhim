import { isOwnPhoto, photoSrc } from "@/lib/photo-src";
import Link from "next/link";
import { ArrowRight, BadgeCheck, Banknote, MessageCircle, RotateCcw, Truck } from "lucide-react";
import { Countdown } from "@/components/countdown";
import { Faq } from "@/components/faq";
import { ProductCard } from "@/components/product-card";
import { RecentlyViewed } from "@/components/recently-viewed";
import { SmartImage } from "@/components/smart-image";
import { StoreEmpty } from "@/components/store-empty";
import { categories, type Product } from "@/lib/catalog";
import { getCatalog } from "@/lib/product-store";
import { storeFaqs } from "@/lib/faqs";
import { discountPercent, formatPKR } from "@/lib/format";
import { faqLd, JsonLd, websiteLd } from "@/lib/seo";
import { store } from "@/lib/store-config";

const perks = [
  { icon: Banknote, title: "Cash on Delivery", text: "Pay when it arrives" },
  { icon: Truck, title: "Delivery in 3 to 5 days", text: "50+ cities in Pakistan" },
  { icon: RotateCcw, title: `${store.returnDays} day returns`, text: "Replace or refund" },
  { icon: BadgeCheck, title: "Quality checked", text: "Before every dispatch" },
];

const photo = (p?: Product) => p?.thumbs?.[0] ?? p?.images?.[0];

export default async function Home() {
  const products = await getCatalog();
  const bySlug = (slug: string) => products.find((p) => p.slug === slug);
  const trending = products.filter((p) => p.tags?.includes("trending"));
  const deals = [...products]
    .sort(
      (a, b) =>
        (discountPercent(b.price, b.compareAt) ?? 0) - (discountPercent(a.price, a.compareAt) ?? 0),
    )
    .slice(0, 8);
  const fresh = products.filter((p) => p.tags?.includes("new")).slice(0, 8);
  const maxOff = Math.max(0, ...products.map((p) => discountPercent(p.price, p.compareAt) ?? 0));
  const heroPicks = [
    "kids-lcd-writing-tablet-8-5",
    "tummy-trimmer-single-spring",
    "digital-luggage-scale-50kg",
  ]
    .map(bySlug)
    .filter(Boolean) as Product[];
  const inCat = (slug: string) => products.filter((p) => p.category === slug);
  const cats = categories
    .map((c) => ({ ...c, items: inCat(c.slug) }))
    .filter((c) => c.items.length);
  const fromPrice = (slug: string) => Math.min(...inCat(slug).map((p) => p.price));

  return (
    <>
      <JsonLd data={[websiteLd(), faqLd(storeFaqs)]} />

      {/* Hero: the message on the left, real products on the right */}
      <section className="container-x pt-6 sm:pt-12">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-12">
          <div>
            <h1 className="text-[2.6rem] leading-[0.98] font-extrabold sm:text-6xl lg:text-[4.6rem]">
              Everything you want, <span className="text-brand-600">on a whim.</span>
            </h1>
            <p className="mt-5 max-w-[34rem] text-[15px] leading-relaxed text-stone-600 sm:text-lg">
              Useful gadgets, home helpers and learning toys, picked for quality and delivered
              anywhere in Pakistan. Open the parcel, check it, then pay the rider.
            </p>
            <div className="mt-7 flex gap-3">
              <Link
                href="/products"
                className="btn btn-primary flex-1 px-4 py-3.5 whitespace-nowrap sm:flex-none sm:px-8"
              >
                Shop now <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/products?tag=deal"
                className="btn btn-ghost flex-1 px-4 py-3.5 whitespace-nowrap sm:flex-none sm:px-6"
              >
                <span>
                  Deals
                  <span className="hidden sm:inline">{maxOff ? `, up to ${maxOff}% off` : ""}</span>
                </span>
                {maxOff ? (
                  <span className="price rounded-md bg-ink px-1.5 py-0.5 text-[11px] font-bold text-white sm:hidden">
                    -{maxOff}%
                  </span>
                ) : null}
              </Link>
            </div>
          </div>
          <HeroPicks picks={heroPicks} />
        </div>
      </section>

      {/* Promises: one quiet band, not four boxes */}
      <section className="reveal container-x mt-10 sm:mt-14" aria-label="Why shop with us">
        <ul className="-mx-4 flex scrollbar-none overflow-x-auto border-y border-line px-4 sm:mx-0 sm:grid sm:grid-cols-4 sm:px-0">
          {perks.map(({ icon: I, title, text }, i) => (
            <li
              key={title}
              className={`flex shrink-0 items-center gap-3 py-4 pr-6 sm:pr-4 ${i ? "border-l border-line pl-6 sm:pl-5" : ""}`}
            >
              <I className="h-5 w-5 shrink-0 text-brand-600" strokeWidth={1.8} />
              <div>
                <p className="text-sm font-semibold whitespace-nowrap">{title}</p>
                <p className="text-xs whitespace-nowrap text-stone-500">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {products.length === 0 ? (
        // Nothing approved for the store yet (see /admin/products): a friendly note instead of empty rows.
        <section className="container-x mt-12 sm:mt-16" aria-label="Products">
          <StoreEmpty />
        </section>
      ) : (
        <>
          {/* Categories, shown with a real product from each */}
          <section className="reveal container-x mt-12 sm:mt-16">
            <SectionHead title="Shop by category" href="/categories" />
            <div className="-mx-4 flex scrollbar-none gap-3 overflow-x-auto px-4 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0 lg:grid-cols-6">
              {cats.map((c) => (
                <Link
                  key={c.slug}
                  href={`/category/${c.slug}`}
                  className="group w-[38%] shrink-0 sm:w-auto"
                >
                  <div className="relative aspect-square overflow-hidden rounded-2xl bg-white ring-1 ring-line">
                    {photo(c.items[0]) && (
                      <SmartImage
                        src={photoSrc(photo(c.items[0])!, 600)}
                        unoptimized={isOwnPhoto(photo(c.items[0])!)}
                        alt={c.items[0].name}
                        fill
                        sizes="(max-width: 640px) 40vw, 16vw"
                        className="photo-enhance object-cover transition duration-500 group-hover:scale-[1.04]"
                      />
                    )}
                  </div>
                  <p className="mt-2 text-sm leading-tight font-semibold">{c.name}</p>
                  <p className="text-xs text-stone-500">
                    {c.items.length} product{c.items.length === 1 ? "" : "s"}
                  </p>
                </Link>
              ))}
            </div>
          </section>

          {/* Today's deals */}
          <section className="reveal container-x mt-12 sm:mt-16">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-2xl font-bold sm:text-4xl">Today&apos;s deals</h2>
                <p className="mt-1 text-sm text-stone-500">Prices reset at midnight</p>
              </div>
              <Countdown />
            </div>
            <div className="snap-row">
              {deals.map((p) => (
                <ProductCard key={p.slug} product={p} />
              ))}
            </div>
          </section>

          {/* Trending */}
          <section className="reveal container-x mt-12 sm:mt-16">
            <SectionHead title="Trending in Pakistan" href="/products?sort=popular" />
            <div className="snap-row">
              {trending.map((p) => (
                <ProductCard key={p.slug} product={p} />
              ))}
            </div>
          </section>

          {/* Two collections */}
          <section className="reveal container-x mt-12 grid gap-3 sm:mt-16 sm:grid-cols-2 sm:gap-4">
            <Collection
              href="/category/home-kitchen"
              title="Organise your home"
              price={fromPrice("home-kitchen")}
              items={inCat("home-kitchen")}
              tone="bg-[#efe6da]"
            />
            <Collection
              href="/category/kids-toys"
              title="Screen-free learning toys"
              price={fromPrice("kids-toys")}
              items={inCat("kids-toys")}
              tone="bg-[#e3ebe1]"
            />
          </section>

          {/* New arrivals */}
          <section className="reveal container-x mt-12 sm:mt-16">
            <SectionHead title="Just landed" href="/products?sort=new" />
            <div className="snap-row">
              {fresh.map((p) => (
                <ProductCard key={p.slug} product={p} />
              ))}
            </div>
          </section>
        </>
      )}

      <div className="container-x">
        <RecentlyViewed />
      </div>

      {/* Cash on Delivery + WhatsApp */}
      <section className="reveal container-x mt-14 sm:mt-20">
        <div className="overflow-hidden rounded-[1.75rem] bg-ink px-6 py-9 text-white sm:px-12 sm:py-14">
          <div className="grid items-end gap-8 lg:grid-cols-[1.4fr_1fr]">
            <div>
              <h2 className="text-3xl leading-tight font-bold sm:text-5xl">
                No card? Pay cash at your door.
              </h2>
              <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-white/75">
                Open the parcel, check your item, then pay the rider. Prefer chatting? Send us your
                order on WhatsApp.
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <Link href="/products" className="btn btn-primary">
                  Start shopping
                </Link>
                <a
                  href={`https://wa.me/${store.whatsappNumber}?text=${encodeURIComponent("Hi CartWhim, I want to place an order.")}`}
                  className="btn bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/15"
                >
                  <MessageCircle className="h-5 w-5" /> Order on WhatsApp
                </a>
              </div>
            </div>
            <dl className="grid grid-cols-3 divide-x divide-white/15 border-t border-white/15 pt-5 lg:border-t-0 lg:pt-0">
              {[
                ["50+", "cities"],
                ["24h", "dispatch"],
                [`${store.returnDays} days`, "to return"],
              ].map(([a, b]) => (
                <div key={b} className="px-3 first:pl-0">
                  <dt className="sr-only">{b}</dt>
                  <dd className="font-display text-2xl font-bold sm:text-3xl">{a}</dd>
                  <dd className="mt-0.5 text-xs text-white/65">{b}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* FAQ: title and store story on the left, answers on the right */}
      <section className="reveal container-x mt-14 sm:mt-20">
        <div className="grid border-y border-dashed border-line lg:grid-cols-12 lg:border-x">
          <div className="border-b border-dashed border-line py-8 lg:col-span-5 lg:border-r lg:border-b-0 lg:p-12">
            <h2 className="text-3xl leading-tight font-bold sm:text-5xl">Questions, answered</h2>
            <div className="mt-5 space-y-3 text-[15px] leading-relaxed text-stone-600">
              <p>
                {store.name} is an online store for everyday finds:{" "}
                <Link
                  className="font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
                  href="/category/electronics"
                >
                  luggage scales and handy gadgets
                </Link>
                ,{" "}
                <Link
                  className="font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
                  href="/category/home-kitchen"
                >
                  kitchen and home organisers
                </Link>
                ,{" "}
                <Link
                  className="font-semibold text-ink underline decoration-line underline-offset-4 hover:decoration-ink"
                  href="/category/kids-toys"
                >
                  learning toys for kids
                </Link>{" "}
                and more.
              </p>
              <p>
                We deliver to Karachi, Lahore, Islamabad, Rawalpindi, Faisalabad, Multan, Peshawar
                and 50+ cities with Cash on Delivery.
              </p>
            </div>
          </div>
          <div className="lg:col-span-7">
            <Faq items={storeFaqs} />
          </div>
        </div>
      </section>
    </>
  );
}

function HeroPicks({ picks }: Readonly<{ picks: Product[] }>) {
  const [a, b, c] = picks;
  const tile = (p: Product, big: boolean, priority = false) => (
    <Link
      href={`/products/${p.slug}`}
      className="group relative block overflow-hidden rounded-[1.5rem] bg-white ring-1 ring-line"
    >
      <div className="relative aspect-square">
        {photo(p) && (
          <SmartImage
            src={photoSrc(big ? p.images![0] : photo(p)!, big ? 1200 : 600)}
            unoptimized={isOwnPhoto(big ? p.images![0] : photo(p)!)}
            alt={p.name}
            fill
            priority={priority}
            sizes={big ? "(max-width: 1024px) 60vw, 30vw" : "(max-width: 1024px) 40vw, 18vw"}
            className="photo-enhance object-cover transition duration-700 ease-out group-hover:scale-[1.04]"
          />
        )}
      </div>
      {big ? (
        <div className="absolute inset-x-2 bottom-2 flex items-center justify-between gap-2 rounded-xl bg-white/95 px-3 py-2 shadow-lift">
          <p className="line-clamp-1 text-xs font-medium sm:text-sm">{p.name}</p>
          <p className="price shrink-0 text-sm font-bold">{formatPKR(p.price)}</p>
        </div>
      ) : (
        <p className="price absolute bottom-2 left-2 rounded-lg bg-white/95 px-2 py-1 text-xs font-bold shadow-lift sm:text-sm">
          {formatPKR(p.price)}
        </p>
      )}
    </Link>
  );
  if (!a) return null;
  return (
    <div className="grid grid-cols-[1.6fr_1fr] items-start gap-3 sm:gap-4">
      {tile(a, true, true)}
      <div className="grid gap-3 sm:gap-4">
        {b && tile(b, false)}
        {c && tile(c, false)}
      </div>
    </div>
  );
}

function SectionHead({ title, href }: Readonly<{ title: string; href: string }>) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <h2 className="text-2xl font-bold sm:text-4xl">{title}</h2>
      <Link
        href={href}
        className="flex shrink-0 items-center gap-1 text-sm font-semibold text-brand-600 hover:text-brand-700"
      >
        See all <ArrowRight className="h-4 w-4" />
      </Link>
    </div>
  );
}

function Collection({
  href,
  title,
  price,
  items,
  tone,
}: Readonly<{
  href: string;
  title: string;
  price: number;
  items: Product[];
  tone: string;
}>) {
  const shots = items.slice(0, 2);
  return (
    <Link
      href={href}
      className={`group relative flex min-h-48 items-end overflow-hidden rounded-[1.75rem] ${tone} p-6 sm:min-h-64 sm:p-8`}
    >
      <div className="relative z-10 max-w-[56%] sm:max-w-[50%]">
        <p className="font-display text-[1.4rem] leading-tight font-bold sm:text-3xl">{title}</p>
        <p className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold">
          {Number.isFinite(price) ? `From ${formatPKR(price)}` : "Shop now"}{" "}
          <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
        </p>
      </div>
      <div className="absolute top-1/2 -right-6 flex -translate-y-1/2 gap-2 sm:right-6 sm:gap-3">
        {shots.map(
          (p, i) =>
            photo(p) && (
              <div
                key={p.slug}
                className={`relative w-[5.5rem] overflow-hidden rounded-2xl bg-white shadow-float sm:w-36 ${i ? "translate-y-6 rotate-3" : "-rotate-3"} transition duration-500 group-hover:rotate-0`}
              >
                <div className="relative aspect-square">
                  <SmartImage
                    src={photoSrc(photo(p)!, 400)}
                    unoptimized={isOwnPhoto(photo(p)!)}
                    alt={p.name}
                    fill
                    sizes="150px"
                    className="photo-enhance object-cover"
                  />
                </div>
              </div>
            ),
        )}
      </div>
    </Link>
  );
}
