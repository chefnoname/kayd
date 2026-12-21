"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SkeletonText } from "@/components/shared/Skeleton";
import { formatGBP } from "@/lib/utils";
import type { MonthLine, MonthTotals } from "./totals";
import styles from "@/components/shared/Ledger.module.css";

/** Money in, money out and the difference, then each side by category. */
export function MonthSummary({ totals }: { totals: MonthTotals | null }) {
  const stats = [
    { label: "Money in", value: totals?.in.total },
    { label: "Money out", value: totals?.out.total },
    { label: "Left over", value: totals?.net },
  ];
  return (
    <>
      <div className={styles.cards}>
        {stats.map((s) => (
          <Card key={s.label}>
            <CardHeader>
              <CardTitle className={styles.cardLabel}>{s.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div
                className={`${styles.cardValue} ${(s.value ?? 0) < 0 ? styles.negative : ""}`}
              >
                {s.value === undefined ? <SkeletonText width="8rem" /> : formatGBP(s.value)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      <div className={styles.panels}>
        <Lines title="Money in by category" lines={totals?.in.lines} />
        <Lines title="Money out by category" lines={totals?.out.lines} />
      </div>
    </>
  );
}

function Lines({ title, lines }: { title: string; lines?: MonthLine[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className={styles.cardLabel}>{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {!lines ? (
          <SkeletonText lines={3} />
        ) : lines.length === 0 ? (
          <p className={styles.hint}>Nothing recorded this month.</p>
        ) : (
          <ul className={styles.lines}>
            {lines.map((l) => (
              <li key={`${l.source ?? ""}${l.name}`} className={styles.line}>
                <span className={styles.lineName}>
                  {l.name}
                  {l.source && <span className={styles.lineSource}>{l.source}</span>}
                </span>
                <span className={styles.lineAmount}>{formatGBP(l.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
