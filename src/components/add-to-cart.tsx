"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, Minus, Plus, ShoppingCart, Zap } from "lucide-react";
import { formatPKR } from "@/lib/format";
import { useCart } from "./cart-provider";

// Round "+" that morphs into an "Added" pill for a moment, so the shopper sees the tap worked.
export function QuickAdd({ slug, className = "" }: { slug: string; className?: string }) {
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
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); add(slug); setDone(true); }}
      className={`flex h-9 items-center justify-center gap-1 overflow-hidden rounded-full text-white shadow-lift transition-all duration-300 ease-[cubic-bezier(.2,.8,.2,1)] active:scale-95 ${done ? "w-[84px] bg-mint" : "w-9 bg-ink hover:bg-brand-600"} ${className}`}
      aria-label={done ? "Added to cart" : "Add to cart"}
    >
      {done ? <><Check className="h-4 w-4 shrink-0" /><span className="text-xs font-semibold">Added</span></> : <Plus className="h-5 w-5 shrink-0" />}
    </button>
  );
}

export function QtyStepper({ value, onChange, max, small }: { value: number; onChange: (n: number) => void; max: number; small?: boolean }) {
  const pad = small ? "p-1.5" : "p-2.5";
  return (
    <div className="inline-flex items-center rounded-full border border-line bg-white">
      <button className={`${pad} disabled:opacity-30`} onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
      <span className="w-8 text-center text-sm font-semibold tabular-nums">{value}</span>
      <button className={`${pad} disabled:opacity-30`} onClick={() => onChange(value + 1)} disabled={value >= max} aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
    </div>
  );
}

export function BuyBox({ slug, stock, price }: { slug: string; stock: number; price: number }) {
  const { add } = useCart();
  const router = useRouter();
  const [qty, setQty] = useState(1);
  const buyNow = () => { add(slug, qty); router.push("/checkout"); };
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-4">
        <QtyStepper value={qty} onChange={setQty} max={stock} />
        <span className={`flex items-center gap-1.5 text-sm font-medium ${stock < 20 ? "text-brand-600" : "text-emerald-600"}`}>
          <span className={`h-2 w-2 rounded-full ${stock < 20 ? "animate-pulse bg-brand-500" : "bg-emerald-500"}`} />
          {stock < 20 ? `Hurry, only ${stock} left` : "In stock, ships in 24 hours"}
        </span>
      </div>
      <div className="hidden gap-3 sm:grid sm:grid-cols-2">
        <button className="btn btn-ghost py-3.5" onClick={() => add(slug, qty, { openDrawer: true })}>
          <ShoppingCart className="h-5 w-5" /> Add to cart
        </button>
        <button className="btn btn-primary py-3.5" onClick={buyNow}>
          <Zap className="h-5 w-5" /> Buy now · Pay on delivery
        </button>
      </div>

      {/* Sticky buy bar on phones */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 px-4 pt-3 pb-[max(.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl sm:hidden">
        <div className="flex items-center gap-2">
          <div className="mr-1 min-w-0">
            <p className="text-[11px] font-medium text-stone-500">Total</p>
            <p className="price text-base font-extrabold leading-tight">{formatPKR(price * qty)}</p>
          </div>
          <button className="btn btn-ghost ml-auto h-12 w-12 shrink-0 p-0" onClick={() => add(slug, qty, { openDrawer: true })} aria-label="Add to cart">
            <ShoppingCart className="h-5 w-5" />
          </button>
          <button className="btn btn-primary h-12 flex-1 px-4 text-[15px]" onClick={buyNow}>
            Buy now
          </button>
        </div>
      </div>
    </div>
  );
}
