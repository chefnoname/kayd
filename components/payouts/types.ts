export type PayoutCurrency = "GBP" | "USD";

/** One row of public.payouts. */
export interface Payout {
  id: string;
  reference: string;
  customer_name: string;
  location: string;
  /** What staff typed, in `currency`. */
  amount: number;
  currency: PayoutCurrency;
  /** The office's own rate for this payout: US dollars per pound. */
  rate: number;
  /** Both worked out by the database from amount, currency and rate. */
  amount_gbp: number;
  amount_usd: number;
  date: string;
  notes: string | null;
  created_at: string;
}
