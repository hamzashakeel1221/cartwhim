"use client";

import { useState } from "react";
import { formatPKR } from "@/lib/format";

type Line = {
  slug: string; variantId: string | null; name: string; cost: number; market: number | null; price: number;
  newPrice: number | null; profit: number | null; policyProfit: number; status: "ok" | "belowPolicy" | "loss" | "alreadyLower" | "noMarket";
};
const H = { "x-cartwhim-admin": "1", "content-type": "application/json" };

const GROUPS: { status: Line["status"]; title: string; note: string; tone: string }[] = [
  { status: "ok", title: "Will be repriced", note: "Rs 50 under market and the profit still meets your policy.", tone: "text-emerald-700" },
  { status: "belowPolicy", title: "Profit would drop below your policy", note: "Still a profit, but less than lib/pricing.ts asks for. Changed only if you tick the box.", tone: "text-amber-700" },
  { status: "loss", title: "Would sell at a loss", note: "Rs 50 under market does not cover HHC's cost. Never changed.", tone: "text-red-600" },
  { status: "alreadyLower", title: "Already Rs 50+ under market", note: "Left as they are.", tone: "text-stone-500" },
  { status: "noMarket", title: "No market price from HHC", note: "HHC has no suggested price for these. Left as they are.", tone: "text-stone-500" },
];

// Sets every HHC product (and each size or colour) to Rs 50 under the market price HHC suggests. Preview first.
export function MarketPrices() {
  const [lines, setLines] = useState<Line[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [includeBelow, setIncludeBelow] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function call(method: "GET" | "POST") {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/admin/api/hhc/market-prices", { method, headers: H, body: method === "POST" ? JSON.stringify({ includeBelowPolicy: includeBelow }) : undefined });
      const b = (await r.json()) as { error?: string; lines: Line[]; changed: number; products: number };
      if (!r.ok) throw new Error(b.error ?? `Failed (${r.status})`);
      if (method === "GET") setLines(b.lines);
      else {
        setMsg(`Repriced ${b.changed} prices on ${b.products} products.`);
        setLines(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed");
    }
    setBusy(false);
  }

  const toApply = lines?.filter((l) => l.status === "ok" || (includeBelow && l.status === "belowPolicy")).length ?? 0;
  return (
    <section className="rounded-3xl bg-white p-5 ring-1 ring-stone-200/70">
      <h2 className="text-lg font-bold">Price Rs 50 under market</h2>
      <p className="mt-1 text-sm text-stone-500">
        Uses the selling price HHC suggests for each product as the market price, and sets your price Rs 50 under it (ending in 9). Prices are only
        lowered, and nothing is sold at a loss. Press Preview to see the changes first.
      </p>
      {msg && <p className="mt-2 text-sm font-semibold text-emerald-700">{msg}</p>}
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      {lines && (
        <div className="mt-4 space-y-3">
          {GROUPS.map((g) => {
            const list = lines.filter((l) => l.status === g.status);
            if (!list.length) return null;
            return (
              <details key={g.status} className="rounded-2xl bg-stone-50 p-3" open={g.status === "belowPolicy" || g.status === "loss"}>
                <summary className={`cursor-pointer text-sm font-bold ${g.tone}`}>{g.title}: {list.length}</summary>
                <p className="mt-1 text-xs text-stone-500">{g.note}</p>
                <div className="mt-2 max-h-72 overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-stone-500"><tr><th className="py-1">Product</th><th>HHC cost</th><th>Market</th><th>Now</th><th>New</th><th>Profit (policy)</th></tr></thead>
                    <tbody>
                      {list.map((l) => (
                        <tr key={l.slug + (l.variantId ?? "")} className="border-t border-stone-200">
                          <td className="max-w-xs truncate py-1 pr-2">{l.name}</td>
                          <td>{formatPKR(l.cost)}</td>
                          <td>{l.market ? formatPKR(l.market) : "–"}</td>
                          <td>{formatPKR(l.price)}</td>
                          <td className="font-semibold">{l.newPrice ? formatPKR(l.newPrice) : "–"}</td>
                          <td>{l.profit != null ? formatPKR(l.profit) : "–"} ({formatPKR(l.policyProfit)})</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            );
          })}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={includeBelow} onChange={(e) => setIncludeBelow(e.target.checked)} />
            Also reprice the ones where profit drops below my policy (still a profit)
          </label>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => call("GET")} className="btn btn-outline">{busy && !lines ? "Checking HHC…" : "Preview"}</button>
        {lines && (
          <button type="button" disabled={busy || toApply === 0} onClick={() => call("POST")} className="btn btn-dark">
            Apply {toApply} new prices
          </button>
        )}
      </div>
    </section>
  );
}
