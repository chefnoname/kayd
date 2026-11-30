"use client";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useMoney } from "@/lib/use-money";
import styles from "./DepositSummaryCards.module.css";

interface DepositSummaryCardsProps {
  totalHeldUSD: number;
  activeCount: number;
}

export function DepositSummaryCards({
  totalHeldUSD,
  activeCount,
}: DepositSummaryCardsProps) {
  const money = useMoney();
  return (
    <div className={styles.grid}>
      <Card>
        <CardHeader>
          <CardTitle className={styles.label}>Total held</CardTitle>
        </CardHeader>
        <CardContent>
          <div className={styles.value}>{money.format(totalHeldUSD, "USD")}</div>
          <p className={styles.hint}>
            Remaining balance across deposits still held, after releases.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className={styles.label}>Active deposits</CardTitle>
        </CardHeader>
        <CardContent>
          <div className={styles.value}>{activeCount}</div>
          <p className={styles.hint}>
            Deposits with money still held, including part-released ones.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
