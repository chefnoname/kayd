import { convertGBPtoUSD, usdToGbp } from "@/lib/utils";
import type { Payout, PayoutCurrency } from "./types";

/**
 * The other side of a payout, for the form's preview. The saved figures come
 * from the database (generated columns in migration 027), which does the same.
 */
export function payoutOtherSide(
  amount: number,
  currency: PayoutCurrency,
  rate: number
): { amount: number; currency: PayoutCurrency } | null {
  if (!(amount > 0) || !(rate > 0) || !Number.isFinite(amount) || !Number.isFinite(rate)) {
    return null;
  }
  return currency === "GBP"
    ? { amount: convertGBPtoUSD(amount, rate), currency: "USD" }
    : { amount: usdToGbp(amount, rate), currency: "GBP" };
}

/** Payouts whose reference, name or location contains the search text. */
export function searchPayouts(payouts: Payout[], query: string): Payout[] {
  const q = query.trim().toLowerCase();
  if (!q) return payouts;
  return payouts.filter((p) =>
    [p.reference, p.customer_name, p.location].some((v) => v.toLowerCase().includes(q))
  );
}
