"use client";

import { AlertTriangle, CheckCircle2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { calculateAgentDeposit, formatCurrency } from "@/lib/utils";
import type { AgentDepositAgent } from "./types";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import styles from "./ConversionPreviewCard.module.css";

interface ConversionPreviewCardProps {
  agent: AgentDepositAgent | null;
  receivedGBP: number;
  rate: number | null;
  sendRate?: number | null;
  receiveRate?: number | null;
  rateDate?: string | null;
  /** Still fetching the rate: show placeholders, not "rate not set". */
  loading?: boolean;
}

export function ConversionPreviewCard({
  agent,
  receivedGBP,
  rate,
  sendRate,
  receiveRate,
  rateDate,
  loading,
}: ConversionPreviewCardProps) {
  if (loading) {
    return (
      <Card className={styles.card} aria-busy>
        <CardHeader>
          <CardTitle>Live preview</CardTitle>
        </CardHeader>
        <CardContent className={styles.content}>
          <LoadingStatus label="Loading today's rate" />
          {["Send rate", "Receive rate", "Rate date"].map((label) => (
            <Row key={label} label={label} value={<SkeletonText inline width="6.5rem" />} />
          ))}
          <Divider />
          <Row label="Cash received" value={<SkeletonText inline width="4.5rem" />} />
          <Row label="USD equivalent" value={<SkeletonText inline width="5rem" />} strong />
          <Divider />
          <Row label="Agent owes" value={<SkeletonText inline width="4.5rem" />} />
          <Row label="Remaining after" value={<SkeletonText inline width="5rem" />} strong />
        </CardContent>
      </Card>
    );
  }

  if (!rate) {
    return (
      <Card className={styles.card}>
        <CardHeader>
          <CardTitle>Live preview</CardTitle>
        </CardHeader>
        <CardContent>
          <p className={styles.muted}>
            Today's GBP→USD rate has not been set. Set it in Daily Setup before
            recording an agent deposit.
          </p>
        </CardContent>
      </Card>
    );
  }

  const balance = agent?.balance_usd ?? 0;
  const calc = calculateAgentDeposit(balance, receivedGBP || 0, rate);

  const overpaymentBy =
    calc.isOverpayment ? Math.abs(calc.newBalance) : 0;

  return (
    <Card className={styles.card}>
      <CardHeader>
        <CardTitle>Live preview</CardTitle>
      </CardHeader>
      <CardContent className={styles.content}>
        {sendRate != null && (
          <Row label="Send rate" value={`£1 = $${sendRate.toFixed(4)}`} />
        )}
        {receiveRate != null && (
          <Row label="Receive rate" value={`£1 = $${receiveRate.toFixed(4)}`} />
        )}
        {!sendRate && !receiveRate && (
          <Row label="Today's rate" value={`£1 = $${rate.toFixed(4)}`} />
        )}
        {rateDate && (
          <Row label="Rate date" value={rateDate} />
        )}
        <Divider />
        <Row
          label="Cash received"
          value={formatCurrency(receivedGBP || 0, "GBP")}
        />
        <Row
          label="USD equivalent"
          value={formatCurrency(calc.usdEquivalent, "USD")}
          strong
        />
        <Divider />
        <Row label="Agent owes" value={formatCurrency(balance, "USD")} />
        <Row
          label="Remaining after"
          value={formatCurrency(
            calc.isOverpayment ? 0 : calc.newBalance,
            "USD"
          )}
          strong
        />

        {receivedGBP > 0 && calc.isFullDeposit && (
          <div className={`${styles.alert} ${styles.success}`}>
            <CheckCircle2 size={16} />
            <span>This settles the account in full</span>
          </div>
        )}
        {calc.isOverpayment && (
          <div className={`${styles.alert} ${styles.warning}`}>
            <AlertTriangle size={16} />
            <span>
              This payment exceeds the agent's balance by{" "}
              <strong>{formatCurrency(overpaymentBy, "USD")}</strong>
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Row({
  label,
  value,
  strong,
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
}) {
  return (
    <div className={styles.row}>
      <span className={styles.label}>{label}</span>
      <span className={strong ? styles.valueStrong : styles.value}>
        {value}
      </span>
    </div>
  );
}

function Divider() {
  return <div className={styles.divider} />;
}
