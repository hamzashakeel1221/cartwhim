// Estimated HHC deductions on a delivered order of one item, so the admin can see the real profit.
//
// From HHC's own help articles (hhctrainings.com, "Revised Shipment Tariff" and
// "How to Calculate Delivery & Fulfilment Charges", both updated September 2026):
//   • Courier: base charge by weight and city, plus 15% fuel surcharge, plus 15% GST on top.
//     Trax "other city" up to 0.5 kg is Rs 135 → 135 × 1.15 × 1.15 ≈ Rs 179.
//   • Platform fulfilment: the two articles disagree for new accounts (Level 0/1): one says
//     10% of the wholesale total, the other a flat Rs 100. We take whichever is higher.
//   • Tax: 4% of the profit (HHC's tax article). It also says only 2% is charged; we use 4% to be safe.
//
// The numbers are deliberately on the safe side: the real profit is usually a little higher.
// When HHC reports the actual profit on an order, the order page shows that instead.

import { shippingFor } from "./store-config";

export const hhcFees = {
  courierBase: 135, // Trax, other city, up to 0.5 kg
  fuelSurcharge: 0.15,
  gst: 0.15,
  fulfilmentPercent: 0.1,
  fulfilmentFlat: 100,
  taxOnProfit: 0.04,
};

export type ProfitBreakdown = {
  price: number;
  delivery: number; // what the customer pays for delivery (your Rs 199 fee, or 0 above the free-delivery limit)
  cost: number;
  courier: number;
  fulfilment: number;
  tax: number;
  profit: number; // final, after every deduction
};

export function hhcCourier(): number {
  const f = hhcFees;
  return Math.round(f.courierBase * (1 + f.fuelSurcharge) * (1 + f.gst));
}

/** Final profit on one delivered unit sold at `price`, with an HHC cost of `cost`. */
export function estimateProfit(price: number, cost: number): ProfitBreakdown {
  const delivery = shippingFor(price);
  const courier = hhcCourier();
  const fulfilment = Math.round(Math.max(cost * hhcFees.fulfilmentPercent, hhcFees.fulfilmentFlat));
  const beforeTax = price + delivery - cost - courier - fulfilment;
  const tax = beforeTax > 0 ? Math.round(beforeTax * hhcFees.taxOnProfit) : 0;
  return { price, delivery, cost, courier, fulfilment, tax, profit: beforeTax - tax };
}
