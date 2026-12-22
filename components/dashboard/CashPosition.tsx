"use client";

import { agentPosition } from "@/lib/cash-day";
import { useMoney } from "@/lib/use-money";
import { LoadingStatus, Skeleton, SkeletonText } from "@/components/shared/Skeleton";
import { EditableStatCard } from "./EditableStatCard";
import styles from "./CashPosition.module.css";
import statStyles from "./EditableStatCard.module.css";

interface CashPositionProps {
  cashInSafeGBP: number;
  openingGBP: number;
  openingNote: string;
  collectedTodayGBP: number;
  /** Stored USD equivalents of today's deposits, shown in $ mode. */
  collectedTodayUSD: number;
  depositsToday: number;
  agentDebtUSD: number;
  owingAgents: number;
  onSaveCashInSafe: (next: number) => Promise<void>;
}

function safeNote(
  cashInSafeGBP: number,
  openingGBP: number,
  formatGBP: (gbp: number) => string
): string {
  const diff = Math.round((cashInSafeGBP - openingGBP) * 100) / 100;
  if (Math.abs(diff) < 0.005) return "Same as this morning's opening balance";
  return `${formatGBP(Math.abs(diff))} ${
    diff > 0 ? "more" : "less"
  } than this morning's opening balance`;
}

/** Today's cash position: one band, led by the cash in the safe. */
export function CashPosition({
  cashInSafeGBP,
  openingGBP,
  openingNote,
  collectedTodayGBP,
  collectedTodayUSD,
  depositsToday,
  agentDebtUSD,
  owingAgents,
  onSaveCashInSafe,
}: CashPositionProps) {
  const money = useMoney();
  const formatGBP = (gbp: number) => money.format(gbp, "GBP");
  // Agent balances are stored in USD; the note shows the other currency.
  const agents = agentPosition(agentDebtUSD);
  const debtOther = money.secondary(agents.amount, "USD");
  return (
    <section className={styles.band} aria-label="Today's cash position">
      <div className={styles.lead}>
        <EditableStatCard
          variant="hero"
          label="Cash in safe"
          value={cashInSafeGBP}
          currency="GBP"
          editable
          note={safeNote(cashInSafeGBP, openingGBP, formatGBP)}
          onSave={onSaveCashInSafe}
        />
      </div>
      <div className={styles.cell}>
        <span className={styles.label}>Opening balance</span>
        <span className={styles.value}>{formatGBP(openingGBP)}</span>
        <span className={styles.note}>{openingNote}</span>
      </div>
      <div className={styles.cell}>
        <span className={styles.label}>Collected today</span>
        <span className={styles.value}>
          {money.format(collectedTodayGBP, "GBP", { known: { USD: collectedTodayUSD } })}
        </span>
        <span className={styles.note}>
          {depositsToday === 0
            ? "No agent deposits yet"
            : `${depositsToday} agent deposit${depositsToday === 1 ? "" : "s"}`}
        </span>
      </div>
      <div className={styles.cell}>
        <span className={styles.label}>{agents.label}</span>
        <span
          className={`${styles.value} ${agentDebtUSD > 0 ? styles.debt : ""}`}
        >
          {money.format(agents.amount, "USD")}
        </span>
        <span className={styles.note}>
          {agents.inCredit
            ? `${debtOther ? `${debtOther} ` : ""}paid in ahead of what they owe`
            : owingAgents === 0
              ? "No agent owes anything"
              : `${debtOther ? `${debtOther} ` : ""}across ${owingAgents} agent${
                  owingAgents === 1 ? "" : "s"
                }`}
        </span>
      </div>
    </section>
  );
}

/** The cash-position band while today's figures load: same cells, same labels. */
export function CashPositionSkeleton() {
  const cells = ["Opening balance", "Collected today", "Agents owe"];
  return (
    <section className={styles.band} aria-label="Today's cash position" aria-busy>
      <LoadingStatus label="Loading today's cash position" />
      <div className={styles.lead}>
        <div className={statStyles.hero}>
          <div className={statStyles.heroTop}>
            <span className={statStyles.heroLabel}>Cash in safe</span>
            <Skeleton tone="inverse" radius="md" width="4.25rem" height="1.625rem" />
          </div>
          <span className={statStyles.heroValue}>
            <SkeletonText tone="inverse" width="11rem" />
          </span>
          <span className={statStyles.heroNote}>
            <SkeletonText tone="inverse" width="80%" />
          </span>
        </div>
      </div>
      {cells.map((label) => (
        <div key={label} className={styles.cell}>
          <span className={styles.label}>{label}</span>
          <span className={styles.value}>
            <SkeletonText width="7.5rem" />
          </span>
          <span className={styles.note}>
            <SkeletonText width="70%" />
          </span>
        </div>
      ))}
    </section>
  );
}
