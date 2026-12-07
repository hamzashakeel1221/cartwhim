"use client";

import { photoSrc } from "@/lib/photo-src";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Minus, Plus, ShoppingCart, Zap } from "lucide-react";
import { formatPKR } from "@/lib/format";
import { optionAxes, variantLabel, type Variant } from "@/lib/variant-options";
import { useCart } from "./cart-provider";

// Round "+" that morphs into an "Added" pill for a moment, so the shopper sees the tap worked.
// options: the product has sizes or colours, so the tap opens the product page to choose one instead.
function quickAddLabel(done: boolean, options?: boolean) {
  if (done) return "Added to cart";
  return options ? "Choose size or colour" : "Add to cart";
}

function stockLabel(left: number) {
  if (left <= 0) return "Sold out";
  return left < 20 ? `Hurry, only ${left} left` : "In stock, ships in 24 hours";
}

export function QuickAdd({
  slug,
  options,
  className = "",
}: Readonly<{
  slug: string;
  options?: boolean;
  className?: string;
}>) {
  const { add } = useCart();
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1400);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        add(slug);
        if (!options) setDone(true);
      }}
      className={`group/quick tap-44 rounded-full transition-transform active:scale-95 ${className}`}
      aria-label={quickAddLabel(done, options)}
    >
      <span
        className={`flex h-9 items-center justify-center gap-1 overflow-hidden rounded-full text-white shadow-lift transition-all duration-300 ease-[cubic-bezier(.2,.8,.2,1)] ${done ? "w-[84px] bg-mint" : "w-9 bg-ink group-hover/quick:bg-brand-600"}`}
      >
        {done ? (
          <>
            <Check className="h-4 w-4 shrink-0" />
            <span className="text-xs font-semibold">Added</span>
          </>
        ) : (
          <Plus className="h-5 w-5 shrink-0" />
        )}
      </span>
    </button>
  );
}

export function QtyStepper({
  value,
  onChange,
  max,
  small,
}: Readonly<{
  value: number;
  onChange: (n: number) => void;
  max: number;
  small?: boolean;
}>) {
  const pad = small ? "p-1.5" : "p-2.5";
  return (
    <div className="inline-flex items-center rounded-full border border-line bg-white">
      <button
        className={`tap-44 relative ${pad} disabled:opacity-30`}
        onClick={() => onChange(value - 1)}
        disabled={value <= 1}
        aria-label="Decrease quantity"
      >
        <Minus className="h-4 w-4" />
      </button>
      <span className="w-8 text-center text-sm font-semibold tabular-nums">{value}</span>
      <button
        className={`tap-44 relative ${pad} disabled:opacity-30`}
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label="Increase quantity"
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function BuyBox({
  slug,
  stock,
  price,
  variants,
}: Readonly<{
  slug: string;
  stock: number;
  price: number;
  variants?: Variant[];
}>) {
  const { add } = useCart();
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const options = variants && variants.length > 1 ? variants : null;
  const [chosen, setChosen] = useState<Variant | null>(variants?.length === 1 ? variants[0] : null);
  const [nudge, setNudge] = useState(false);
  const maxQty = Math.max(1, chosen?.stock ?? stock);
  const unitPrice = chosen?.price ?? price;
  const cartVariant = chosen
    ? { id: chosen.id, name: variantLabel(chosen), price: chosen.price, stock: chosen.stock }
    : undefined;
  const ready = !options || Boolean(chosen && chosen.stock > 0);
  const go = (then: () => void) => {
    if (!ready) {
      setNudge(true);
      document
        .getElementById("product-options")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    then();
  };
  const addToCart = () => go(() => add(slug, qty, { openDrawer: true, variant: cartVariant }));
  const buyNow = () =>
    go(() => {
      add(slug, qty, { variant: cartVariant });
      router.push("/checkout");
    });
  const left = chosen?.stock ?? stock;
  return (
    <div className="space-y-4">
      {options && (
        <VariantPicker
          variants={options}
          chosen={chosen}
          nudge={nudge}
          onChange={(v) => {
            setChosen(v);
            setNudge(false);
            setQty((q) => Math.min(q, Math.max(1, v?.stock ?? 1)));
          }}
        />
      )}
      <div className="flex items-center gap-4">
        <QtyStepper value={qty} onChange={setQty} max={maxQty} />
        {options && !chosen ? (
          <span className="text-sm font-medium text-stone-500">{pickPrompt(options)}</span>
        ) : (
          <StockStatus left={left} />
        )}
      </div>
      <div className="hidden gap-3 sm:grid sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2">
        <button className="btn btn-ghost py-3.5" onClick={addToCart}>
          <ShoppingCart className="h-5 w-5" /> Add to cart
        </button>
        <button className="btn btn-primary py-3.5" onClick={buyNow}>
          <Zap className="h-5 w-5" /> Buy now · Pay on delivery
        </button>
      </div>

      {/* Sticky buy bar on phones */}
      <StickyBuyBar
        label={chosen && options ? variantLabel(chosen) : "Total"}
        total={unitPrice * qty}
        buyText={ready ? "Buy now" : pickPrompt(options ?? [])}
        shortBuyText={ready ? "Buy now" : "Choose options"}
        onAdd={addToCart}
        onBuy={buyNow}
      />
    </div>
  );
}

function StickyBuyBar({
  label,
  total,
  buyText,
  shortBuyText,
  onAdd,
  onBuy,
}: Readonly<{
  label: string;
  total: number;
  buyText: string;
  /** Shown instead of buyText on the narrowest phones (under 360 px), where the long prompt would wrap. */
  shortBuyText: string;
  onAdd: () => void;
  onBuy: () => void;
}>) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl sm:hidden">
      <div className="flex items-center gap-2">
        <div className="mr-1 min-w-0">
          <p className="truncate text-[11px] font-medium text-stone-500">{label}</p>
          <p className="price text-base leading-tight font-extrabold">{formatPKR(total)}</p>
        </div>
        <button
          className="btn btn-ghost ml-auto h-12 w-12 shrink-0 p-0"
          onClick={onAdd}
          aria-label="Add to cart"
        >
          <ShoppingCart className="h-5 w-5" />
        </button>
        <button
          className="btn btn-primary h-12 min-w-0 flex-1 px-4 text-[15px] whitespace-nowrap"
          onClick={onBuy}
        >
          <span className="min-[360px]:hidden">{shortBuyText}</span>
          <span className="hidden min-[360px]:inline">{buyText}</span>
        </button>
      </div>
    </div>
  );
}

function StockStatus({ left }: Readonly<{ left: number }>) {
  const low = left < 20;
  return (
    <span
      className={`flex items-center gap-1.5 text-sm font-medium ${low ? "text-brand-600" : "text-emerald-600"}`}
    >
      <span
        className={`h-2 w-2 rounded-full ${low ? "animate-pulse bg-brand-500" : "bg-emerald-500"}`}
      />
      {stockLabel(left)}
    </span>
  );
}

function pickPrompt(variants: Variant[]) {
  const axes = optionAxes(variants);
  if (axes.mode === "list") return "Choose an option";
  if (axes.sizes.length > 1 && axes.colors.length > 1) return "Choose colour and size";
  return axes.sizes.length > 1 ? "Choose a size" : "Choose a colour";
}

const same = (a?: string, b?: string) => (a ?? "").toLowerCase() === (b ?? "").toLowerCase();

/** Size and colour buttons. Options that are sold out stay visible but can't be picked. */
export function VariantPicker({
  variants,
  chosen,
  onChange,
  nudge,
}: Readonly<{
  variants: Variant[];
  chosen: Variant | null;
  onChange: (v: Variant | null) => void;
  nudge?: boolean;
}>) {
  const axes = optionAxes(variants);
  const [color, setColor] = useState<string | undefined>(
    chosen?.color ??
      (axes.mode === "axes" && axes.colors.length === 1 ? axes.colors[0] : undefined),
  );
  const [size, setSize] = useState<string | undefined>(
    chosen?.size ?? (axes.mode === "axes" && axes.sizes.length === 1 ? axes.sizes[0] : undefined),
  );
  const prices = new Set(variants.map((v) => v.price));
  const priceNote = (v: Variant | undefined) => (v && prices.size > 1 ? formatPKR(v.price) : null);
  const ring = nudge && !chosen ? "ring-2 ring-brand-400 ring-offset-4 rounded-2xl" : "";

  if (axes.mode === "list") {
    return (
      <div id="product-options" className={`space-y-2 ${ring}`}>
        <p className="text-sm font-semibold">
          Option
          {chosen ? <span className="font-normal text-stone-500">: {chosen.name}</span> : null}
        </p>
        <div className="flex flex-wrap gap-2">
          {variants.map((v) => (
            <Chip
              key={v.id}
              active={chosen?.id === v.id}
              disabled={v.stock <= 0}
              onClick={() => onChange(v)}
              image={v.image}
            >
              {v.name}
              {priceNote(v) && <span className="ml-1.5 text-xs opacity-70">{priceNote(v)}</span>}
            </Chip>
          ))}
        </div>
      </div>
    );
  }

  const pick = (c: string | undefined, s: string | undefined) => {
    setColor(c);
    setSize(s);
    const hit = variants.find(
      (v) => (!axes.colors.length || same(v.color, c)) && (!axes.sizes.length || same(v.size, s)),
    );
    onChange(hit ?? null);
  };
  // A colour is available if any of its sizes is in stock; a size if it is in stock in the chosen colour.
  const colorOk = (c: string) => variants.some((v) => same(v.color, c) && v.stock > 0);
  const sizeOk = (s: string) =>
    variants.some(
      (v) =>
        same(v.size, s) && v.stock > 0 && (!color || !axes.colors.length || same(v.color, color)),
    );
  const colorImage = (c: string) => variants.find((v) => same(v.color, c) && v.image)?.image;
  // Keeps the chosen size when the new colour has it in stock; picks the only size when there is just one.
  const sizeForColour = (c: string) => {
    if (size && variants.some((v) => same(v.color, c) && same(v.size, size) && v.stock > 0))
      return size;
    return axes.sizes.length === 1 ? axes.sizes[0] : undefined;
  };

  return (
    <div id="product-options" className={`space-y-4 ${ring}`}>
      {axes.colors.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">
            Colour{color ? <span className="font-normal text-stone-500">: {color}</span> : null}
          </p>
          <div className="flex flex-wrap gap-2">
            {axes.colors.map((c) => (
              <Chip
                key={c}
                active={same(color, c)}
                disabled={!colorOk(c) && !same(color, c)}
                onClick={() => pick(c, sizeForColour(c))}
                image={colorImage(c)}
              >
                {c}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {axes.sizes.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-semibold">
            Size{size ? <span className="font-normal text-stone-500">: {size}</span> : null}
          </p>
          <div className="flex flex-wrap gap-2">
            {axes.sizes.map((s) => (
              <Chip
                key={s}
                active={same(size, s)}
                disabled={!sizeOk(s)}
                onClick={() => pick(color, s)}
              >
                {s}
              </Chip>
            ))}
          </div>
        </div>
      )}
      {chosen && priceNote(chosen) && (
        <p className="text-sm text-stone-600">
          Price for {variantLabel(chosen)}: <b className="price">{formatPKR(chosen.price)}</b>
        </p>
      )}
    </div>
  );
}

function Chip({
  active,
  disabled,
  onClick,
  image,
  children,
}: Readonly<{
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  image?: string;
  children: React.ReactNode;
}>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium transition lg:min-h-10 ${
        active
          ? "border-ink bg-ink text-white"
          : "border-line bg-white text-ink hover:border-stone-400"
      } disabled:cursor-not-allowed disabled:border-dashed disabled:bg-stone-50 disabled:text-stone-400 disabled:line-through`}
    >
      {image && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoSrc(image, 200)}
          alt=""
          width={24}
          height={24}
          loading="lazy"
          className="-ml-2 h-6 w-6 rounded-full object-cover ring-1 ring-line"
        />
      )}
      {children}
    </button>
  );
}
