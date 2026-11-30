"use client";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useMoney } from "@/lib/use-money";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import styles from "./EODSummaryPanel.module.css";

interface EODSummaryPanelProps {
  openingGBP: number;
  cashInSafeGBP: number;
  collectionsGBP: number;
  /** Stored USD equivalents of today's collections, shown as-is in $ mode. */
  collectionsUSD: number;
  agentDebtGBP: number;
  /** Stored USD total behind agentDebtGBP, shown as-is in $ mode. */
  agentDebtUSD: number;
  expectedGBP: number;
  formula: string;
}

export function EODSummaryPanel({
  openingGBP,
  cashInSafeGBP,
  collectionsGBP,
  collectionsUSD,
  agentDebtGBP,
  agentDebtUSD,
  expectedGBP,
  formula,
}: EODSummaryPanelProps) {
  // Figures follow the display switch; the reconciliation itself is worked
  // out (and counted) in pounds, so the formula always stays in pounds.
  const money = useMoney();
  const inPounds = money.shownCurrency("GBP") === "GBP";
  return (
    <Card>
      <CardHeader>
        <CardTitle>End-of-day summary</CardTitle>
      </CardHeader>
      <CardContent className={styles.content}>
        <Row label="Opening balance" value={money.format(openingGBP, "GBP")} />
        <Row label="Cash in safe" value={money.format(cashInSafeGBP, "GBP")} />
        <Row
          label="Collections today"
          value={money.format(collectionsGBP, "GBP", { known: { USD: collectionsUSD } })}
        />
        <Row
          label="Total agent debt"
          value={money.format(agentDebtGBP, "GBP", { known: { USD: agentDebtUSD } })}
          negative
        />
        <div className={styles.divider} />
        <Row label="Expected closing" value={money.format(expectedGBP, "GBP")} strong />
        <p className={styles.formula}>
          {inPounds ? formula : `Worked out in pounds: ${formula}`}
        </p>
      </CardContent>
    </Card>
  );
}

function Row({
  label,
  value,
  strong,
  negative,
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
  negative?: boolean;
}) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      <span
        className={`${strong ? styles.valueStrong : styles.value} ${
          negative ? styles.negative : ""
        }`}
      >
        {negative ? "− " : ""}
        {value}
      </span>
    </div>
  );
}

/** The summary card before today's balance has loaded: same rows. */
export function EODSummaryPanelSkeleton() {
  const rows = ["Opening balance", "Cash in safe", "Collections today", "Total agent debt"];
  return (
    <Card aria-busy>
      <CardHeader>
        <CardTitle>End-of-day summary</CardTitle>
      </CardHeader>
      <CardContent className={styles.content}>
        <LoadingStatus label="Loading today's figures" />
        {rows.map((label) => (
          <Row key={label} label={label} value={<SkeletonText inline width="6rem" />} />
        ))}
        <div className={styles.divider} />
        <Row
          label="Expected closing"
          value={<SkeletonText inline width="7rem" />}
          strong
        />
        <p className={styles.formula}>
          <SkeletonText width="65%" />
        </p>
      </CardContent>
    </Card>
  );
}
