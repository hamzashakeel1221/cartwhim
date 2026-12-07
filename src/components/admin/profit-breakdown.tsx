import { formatPKR } from "@/lib/format";
import { estimateProfit } from "@/lib/hhc-fees";

/** Admin-only: every estimated HHC deduction for one delivered unit, then the final profit. */
export function ProfitBreakdown({
  price,
  cost,
  className = "",
}: Readonly<{
  price: number;
  cost: number;
  className?: string;
}>) {
  const b = estimateProfit(price, cost);
  const row = (label: string, value: string, muted = true) => (
    <div className="flex justify-between gap-3">
      <dt className={muted ? "text-stone-500" : ""}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
  return (
    <dl className={`space-y-1 rounded-xl bg-stone-50 p-3 text-xs ${className}`}>
      {row("Selling price", formatPKR(b.price))}
      {row("Delivery the customer pays", b.delivery ? `+ ${formatPKR(b.delivery)}` : "Free")}
      {row("HHC cost", `− ${formatPKR(b.cost)}`)}
      {row("Courier (with fuel + GST)", `− ${formatPKR(b.courier)}`)}
      {row("HHC fulfilment fee", `− ${formatPKR(b.fulfilment)}`)}
      {row("Tax (4% of profit)", `− ${formatPKR(b.tax)}`)}
      <div
        className={`flex justify-between gap-3 border-t border-stone-200 pt-1.5 text-sm font-bold ${b.profit > 0 ? "text-emerald-700" : "text-red-600"}`}
      >
        <dt>Final profit</dt>
        <dd className="tabular-nums">{formatPKR(b.profit)}</dd>
      </div>
      <p className="pt-0.5 text-[11px] text-stone-400">
        Estimate for one delivered item, on the safe side.
      </p>
    </dl>
  );
}
