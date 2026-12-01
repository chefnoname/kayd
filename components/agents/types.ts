export interface Agent {
  id: string;
  name: string;
  /** Branch code, e.g. UKGLW. Optional; unique per organisation. */
  code: string | null;
  /** Optional: some imported agents have no known city. */
  city: string | null;
  /** Open question recorded at import time; shown until staff clear it. */
  import_note: string | null;
  /** Values of the organisation's own columns, keyed by agent_custom_columns.id (migration 025). */
  custom_values?: Record<string, string>;
  phone: string | null;
  balance_usd: number;
  last_agent_deposit: string | null;
  status: "active" | "inactive";
  collection_company_id: string | null;
  collection_company_name?: string | null;
  created_at: string;
  /** Profit/loss amount based on rate differential × balance. Null when no data. */
  profit_loss?: number | null;
  /** Change in the stored Rate P/L since the previous day (agent_pl_snapshots). Null when not stored. */
  pl_change_today?: number | null;
}

export interface AgentDepositRow {
  id: string;
  agent_id: string;
  date: string;
  amount_received_gbp: number;
  amount_usd_equivalent: number;
  rate_used: number;
  rate_type: "send" | "receive";
  receipt_number: string | null;
  recorded_by: string | null;
  recorded_by_name?: string | null;
  /**
   * Gain (+) or loss (−) on the money paid in this deposit, measured from the
   * rate on the deposit before it (agent_pl_realised.realised_pl). Null when
   * it cannot be worked out (the first deposit, or no stored row).
   */
  realised_pl?: number | null;
}

export interface CollectionCompany {
  id: string;
  name: string;
}
