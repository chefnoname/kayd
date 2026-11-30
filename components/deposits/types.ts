export type DepositStatus = "held" | "released";

export interface Deposit {
  id: string;
  holder_name: string;
  /** Original amount received (the opening entry of the history). */
  amount_usd: number;
  /** What is still held: amount_usd + adjustments − releases. */
  balance_usd: number;
  /** True once any release or adjustment exists; the amount is then locked. */
  has_movements: boolean;
  date_received: string;
  location: string | null;
  notes: string | null;
  status: DepositStatus;
  released_at: string | null;
  released_to: string | null;
  created_at: string;
  recorded_by: string | null;
}

export type DepositFilter = "all" | "held" | "released";

export type MovementKind = "release" | "adjustment";

/** One row of individual_deposit_movements, with the staff name resolved. */
export interface DepositMovement {
  id: string;
  kind: MovementKind;
  /** Releases are positive; adjustments are signed. */
  amount_usd: number;
  released_to: string | null;
  note: string | null;
  occurred_at: string;
  created_at: string;
  created_by_name: string | null;
  backfilled: boolean;
}
