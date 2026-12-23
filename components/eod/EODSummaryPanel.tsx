"use client";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useMoney } from "@/lib/use-money";
import { agentPosition, type CashDay } from "@/lib/cash-day";
import { formatLongDate } from "@/lib/utils";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import styles from "./EODSummaryPanel.module.css";

interface EODSummaryPanelProps {
  day: CashDay;
  /** The agents' combined balance: above zero they owe, below they are in credit. */
  agentDebtGBP: number;
  /** Stored USD total behind agentDebtGBP, shown as-is in $ mode. */
  agentDebtUSD: number;
  expectedGBP: number;
  formula: string;
}

export function EODSummaryPanel({
  day,
  agentDebtGBP,
  agentDebtUSD,
  expectedGBP,
  formula,
}: EODSummaryPanelProps) {
  // Figures follow the display switch; the reconciliation itself is worked
  // out (and counted) in pounds, so the formula always stays in pounds.
  const money = useMoney();
  const inPounds = money.shownCurrency("GBP") === "GBP";
  const agents = agentPosition(agentDebtUSD);
  return (
    <Card>
      <CardHeader>
        <CardTitle>End-of-day summary</CardTitle>
      </CardHeader>
      <CardContent className={styles.content}>
        <Row
          label="Opening balance"
          note={
            day.lastClosed
              ? `Last closed ${formatLongDate(new Date(day.lastClosed.date))}, plus anything recorded since`
              : "Everything recorded before today. No day has been closed yet"
          }
          value={money.format(day.openingGBP, "GBP")}
        />
        <Row
          label="Collections today"
          value={money.format(day.collections.gbp, "GBP", { known: { USD: day.collections.usd } })}
        />
        <Row
          label="Payouts today"
          value={money.format(day.payouts.gbp, "GBP", { known: { USD: day.payouts.usd } })}
          negative
        />
        <Row
          label="Sales today"
          value={money.format(day.sales.gbp, "GBP", { known: { USD: day.sales.usd } })}
          negative
        />
        <div className={styles.divider} />
        <Row label="Expected closing" value={money.format(expectedGBP, "GBP")} strong />
        <p className={styles.formula}>
          {inPounds ? formula : `Worked out in pounds: ${formula}`}
        </p>
        <div className={styles.divider} />
        <Row
          label={agents.label}
          note={
            agents.inCredit
              ? "Agents have paid in more than they owed. For information, not added to the total"
              : "For information, not part of the total"
          }
          value={money.format(Math.abs(agentDebtGBP), "GBP", { known: { USD: agents.amount } })}
        />
      </CardContent>
    </Card>
  );
}

function Row({
  label,
  note,
  value,
  strong,
  negative,
}: {
  label: string;
  note?: string;
  value: React.ReactNode;
  strong?: boolean;
  negative?: boolean;
}) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>
        {label}
        {note && <span className={styles.note}>{note}</span>}
      </span>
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
  const rows = ["Opening balance", "Collections today", "Payouts today", "Sales today"];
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
