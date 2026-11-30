/**
 * P/L for one HQ Collection (cash-in-transit), shown on the HQ Collections page.
 *
 * The collection is in dollars, taken at the receive rate (USD per GBP), so it
 * stands for
 *
 *   pounds = amount (USD) ÷ receive rate
 *
 * and the gain or loss is those pounds sold at the HQ sale rate instead:
 *
 *   P/L (USD) = pounds × (HQ sale rate − receive rate)
 *             = amount × (HQ sale rate − receive rate) ÷ receive rate
 *
 * A higher HQ sale rate is a gain. It uses the same exact maths as the agent
 * Rate P/L (rateProfitLossCents): rates read at 6 decimals and the amount at 2
 * (numeric(12, 6) and numeric(14, 2) in cit_collections), rounded once to the
 * cent, half away from zero.
 *
 * Returns null (no figure) when there is no receive rate or it is not above
 * zero. Computed when the page loads; it is not stored in the database.
 */
import { isUsableBasisRate, rateProfitLossCents } from "@/components/agents/profitLoss";

export function computeCollectionProfitLoss(
  amountUsd: number,
  hqSaleRate: number,
  receiveRate: number | null | undefined
): number | null {
  if (!isUsableBasisRate(receiveRate)) return null;
  if (!Number.isFinite(amountUsd) || !Number.isFinite(hqSaleRate)) return null;
  return rateProfitLossCents(hqSaleRate, receiveRate, amountUsd) / 100;
}
