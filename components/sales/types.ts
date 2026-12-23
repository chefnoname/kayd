/** One row of public.sales: pounds sold on for dollars. */
export interface Sale {
  id: string;
  /** Who or where the money was sent to. */
  sent_to: string;
  amount_gbp: number;
  /** The rate this sale was made at: US dollars per pound. */
  rate: number;
  /** Worked out by the database from amount_gbp and rate. */
  amount_usd: number;
  date: string;
  notes: string | null;
  created_at: string;
}
