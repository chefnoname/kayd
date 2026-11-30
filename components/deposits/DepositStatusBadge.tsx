"use client";

import { Badge } from "@/components/ui/badge";
import { depositState } from "./history";
import type { Deposit } from "./types";
import styles from "./DepositStatusBadge.module.css";

interface DepositStatusBadgeProps {
  deposit: Pick<Deposit, "status" | "amount_usd" | "balance_usd">;
}

export function DepositStatusBadge({ deposit }: DepositStatusBadgeProps) {
  switch (depositState(deposit)) {
    case "released":
      return <Badge className={styles.released}>Released</Badge>;
    case "partial":
      return <Badge className={styles.partial}>Part released</Badge>;
    default:
      return <Badge className={styles.held}>Held</Badge>;
  }
}
