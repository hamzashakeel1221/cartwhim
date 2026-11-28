// Store pricing policy: your profit on a product depends on what HHC charges you for it.
//
//   HHC cost            Your profit
//   under Rs 200        Rs 200
//   Rs 200 to 399       Rs 300
//   Rs 400 to 499       Rs 400
//   Rs 500 to 999       Rs 500
//   Rs 1,000 to 1,499   Rs 800
//   Rs 1,500 to 1,999   Rs 1,000
//   Rs 2,000 to 2,999   Rs 1,500
//   Rs 3,000 to 3,999   Rs 2,000
//   and Rs 500 more profit for every further Rs 1,000 of cost (4,000 → 2,500, 5,000 → 3,000, …)
//
// The selling price is cost + profit, rounded up to end in 9 (so the profit is never below the policy).

export function profitFor(cost: number): number {
  if (cost < 200) return 200;
  if (cost < 400) return 300;
  if (cost < 500) return 400;
  if (cost < 1000) return 500;
  if (cost < 1500) return 800;
  if (cost < 2000) return 1000;
  if (cost < 3000) return 1500;
  return 2000 + 500 * Math.floor((cost - 3000) / 1000);
}

/** Round up to the next price ending in 9, e.g. 723 → 729. */
export const endIn9 = (n: number) => Math.ceil((n + 1) / 10) * 10 - 1;

export function priceFor(cost: number, profit = profitFor(cost)): number {
  return endIn9(cost + Math.max(profit, profitFor(cost)));
}

/** The struck-through "was" price: about 45% off, ending in 99. */
export function wasPriceFor(price: number): number {
  return Math.ceil((price * 1.8) / 100) * 100 - 1;
}
