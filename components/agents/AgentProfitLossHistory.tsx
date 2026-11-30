"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";
import { getOrganisationId } from "@/lib/org";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCurrency, formatLongDate, toDateString } from "@/lib/utils";
import {
  buildPlHistory,
  mapRealisedRow,
  mapSnapshotRow,
  summarisePlHistory,
  type PlRealised,
  type PlSnapshot,
} from "./profitLossHistory";
import { poundsAtRate } from "./profitLoss";
import type { Agent } from "./types";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import styles from "./AgentProfitLossHistory.module.css";

interface AgentProfitLossHistoryProps {
  agent: Agent;
}

/** How many daily rows to load. Payments are always loaded in full for the totals. */
const SNAPSHOT_LIMIT = 180;

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

function formatRate(rate: number): string {
  return rate.toFixed(4);
}

function isZero(value: number): boolean {
  return Math.abs(value) < 0.005;
}

/** Signed amount in the success / danger colours. */
function Signed({ value, strong }: { value: number | null; strong?: boolean }) {
  const cls = strong ? styles.strong : "";
  if (value == null || isZero(value)) {
    return <span className={`${styles.neutral} ${cls}`}>{formatCurrency(0, "USD")}</span>;
  }
  if (value > 0) {
    return <span className={`${styles.gain} ${cls}`}>+{formatCurrency(value, "USD")}</span>;
  }
  return <span className={`${styles.loss} ${cls}`}>{formatCurrency(value, "USD")}</span>;
}

/**
 * The Rate P/L sum with this row's numbers:
 * £pounds (= $balance ÷ starting rate) × (rate − starting rate).
 */
function PoundsFormula({
  balanceUsd,
  basisRate,
  rate,
}: {
  balanceUsd: number;
  basisRate: number | null;
  rate: number;
}) {
  const pounds = poundsAtRate(balanceUsd, basisRate);
  if (pounds == null || basisRate == null || !(balanceUsd > 0)) return null;
  return (
    <div className={styles.eventSub}>
      {formatCurrency(pounds, "GBP")} (= {formatCurrency(balanceUsd, "USD")} ÷{" "}
      {formatRate(basisRate)}) × ({formatRate(rate)} − {formatRate(basisRate)})
    </div>
  );
}

function DayRow({ s }: { s: PlSnapshot }) {
  return (
    <TableRow>
      <TableCell className={styles.nowrap}>{formatLongDate(new Date(s.businessDate))}</TableCell>
      <TableCell className={styles.muted}>
        Daily position
        <PoundsFormula
          balanceUsd={s.balanceUsd}
          basisRate={s.basisRate}
          rate={s.receiveRate}
        />
      </TableCell>
      <TableCell className={styles.num}>
        {s.basisRate != null ? `${formatRate(s.basisRate)} → ` : ""}
        {formatRate(s.receiveRate)}
      </TableCell>
      <TableCell className={styles.num}>{formatCurrency(s.balanceUsd, "USD")}</TableCell>
      <TableCell className={styles.right}>
        <Signed value={s.unrealisedPl} />
      </TableCell>
      <TableCell className={styles.right}>
        {s.changePl == null ? (
          <span className={styles.muted}>First day</span>
        ) : (
          <Signed value={s.changePl} />
        )}
      </TableCell>
    </TableRow>
  );
}

function PaymentRow({ r }: { r: PlRealised }) {
  return (
    <TableRow className={styles.paymentRow}>
      <TableCell className={styles.nowrap}>
        <div className={styles.dateCell}>
          <span>{formatLongDate(new Date(r.businessDate))}</span>
          <span className={styles.time}>{timeFormat.format(new Date(r.paidAt))}</span>
        </div>
      </TableCell>
      <TableCell>
        <span className={styles.lockedBadge}>Locked in</span>
        <div className={styles.eventText}>
          Agent paid {formatCurrency(r.amountReceivedGbp, "GBP")} ={" "}
          {formatCurrency(r.amountPaidUsd, "USD")}
        </div>
        <PoundsFormula
          balanceUsd={r.balanceBeforeUsd}
          basisRate={r.basisRate}
          rate={r.paymentRate}
        />
        {!isZero(r.carriedPl) && (
          <div className={styles.eventSub}>
            <Signed value={r.realisedPl} /> on the amount paid,{" "}
            <Signed value={r.carriedPl} /> on the{" "}
            {formatCurrency(Math.max(r.balanceAfterUsd, 0), "USD")} still owed (now
            measured from {formatRate(r.paymentRate)})
          </div>
        )}
        {r.basisRate == null && (
          <div className={styles.eventSub}>First deposit: no earlier rate to measure from.</div>
        )}
      </TableCell>
      <TableCell className={styles.num}>
        {r.basisRate != null ? `${formatRate(r.basisRate)} → ` : ""}
        {formatRate(r.paymentRate)}
      </TableCell>
      <TableCell className={styles.num}>
        {formatCurrency(r.balanceBeforeUsd, "USD")} →{" "}
        {formatCurrency(r.balanceAfterUsd, "USD")}
      </TableCell>
      <TableCell className={styles.right}>
        <Signed value={r.lockedInPl} strong />
      </TableCell>
      <TableCell className={`${styles.right} ${styles.muted}`}>—</TableCell>
    </TableRow>
  );
}

/**
 * The stored, dated Rate P/L history for one agent: a row for every day the
 * receive rate was entered (that day's P/L and the change since the previous
 * day) and a row for every payment, with the gain or loss locked in.
 */
export function AgentProfitLossHistory({ agent }: AgentProfitLossHistoryProps) {
  const [snapshots, setSnapshots] = useState<PlSnapshot[] | null>(null);
  const [realised, setRealised] = useState<PlRealised[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = toDateString();

  useEffect(() => {
    let cancelled = false;
    setSnapshots(null);
    setRealised(null);
    setError(null);
    const supabase = createClient();

    (async () => {
      const orgId = await getOrganisationId();
      if (!orgId) {
        if (!cancelled) setError("Your account is not attached to an organisation.");
        return;
      }
      const [snapRes, realRes] = await Promise.all([
        supabase
          .from("agent_pl_snapshots")
          .select(
            "business_date, receive_rate, basis_rate, balance_usd, unrealised_pl, previous_date, locked_in_since_previous, change_pl, updated_at"
          )
          .eq("organisation_id", orgId)
          .eq("agent_id", agent.id)
          .order("business_date", { ascending: false })
          .limit(SNAPSHOT_LIMIT),
        supabase
          .from("agent_pl_realised")
          .select(
            "id, business_date, paid_at, amount_received_gbp, amount_paid_usd, basis_rate, payment_rate, balance_before_usd, balance_after_usd, realised_pl, carried_pl, locked_in_pl"
          )
          .eq("organisation_id", orgId)
          .eq("agent_id", agent.id)
          .order("paid_at", { ascending: false }),
      ]);
      if (cancelled) return;
      if (snapRes.error || realRes.error) {
        setError("The stored P/L history could not be loaded.");
        return;
      }
      setSnapshots((snapRes.data ?? []).map(mapSnapshotRow));
      setRealised((realRes.data ?? []).map(mapRealisedRow));
    })();

    return () => {
      cancelled = true;
    };
  }, [agent.id, agent.balance_usd]);

  const liveTotal = agent.profit_loss ?? null;
  const loaded = snapshots && realised;
  const summary = loaded
    ? summarisePlHistory({ snapshots, realised, liveTotal, today })
    : null;
  const allRealised = realised ?? [];
  // Only show payments inside the loaded window of daily rows, so the list
  // does not run past the oldest day shown. Totals still count every payment.
  const oldestDay =
    snapshots && snapshots.length === SNAPSHOT_LIMIT
      ? snapshots[snapshots.length - 1].businessDate
      : null;
  const items = loaded
    ? buildPlHistory(
        snapshots,
        oldestDay ? allRealised.filter((r) => r.businessDate >= oldestDay) : allRealised
      )
    : [];

  return (
    <div className={styles.section}>
      <div className={styles.titleRow}>
        <div className={styles.sectionTitle}>Rate profit / loss</div>
        <Signed value={liveTotal} strong />
      </div>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <div className={styles.statLabel}>Unrealised now</div>
          <div className={styles.statValue}>
            {liveTotal == null ? <span className={styles.muted}>—</span> : <Signed value={liveTotal} />}
          </div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>Change today</div>
          <div className={styles.statValue}>
            {summary?.today?.changePl != null ? (
              <Signed value={summary.today.changePl} />
            ) : (
              <span className={styles.muted}>—</span>
            )}
          </div>
        </div>
        <div className={styles.stat}>
          <div className={styles.statLabel}>
            Locked in at payments{summary ? ` (${summary.paymentCount})` : ""}
          </div>
          <div className={styles.statValue}>
            {summary ? <Signed value={summary.totalLockedIn} /> : <span className={styles.muted}>—</span>}
          </div>
        </div>
      </div>

      {error && <p className={styles.note}>{error}</p>}
      {!error && !loaded && (
        <div className={styles.note}>
          <LoadingStatus label="Loading history" />
          <SkeletonText lines={3} width="55%" />
        </div>
      )}

      {summary?.mismatch && summary.today && (
        <p className={styles.warn}>
          Today&apos;s stored figure is {formatCurrency(summary.today.unrealisedPl, "USD")},
          the live figure is {formatCurrency(liveTotal ?? 0, "USD")}. Reload the page; if
          they still differ, the stored figure updates at the next rate entry, payment or
          balance change.
        </p>
      )}

      {loaded && items.length === 0 && (
        <p className={styles.note}>
          No history yet. History starts from the day it was switched on: a row is
          stored each day the receive rate is entered while this agent owes money,
          and whenever the agent pays.
        </p>
      )}

      {loaded && items.length > 0 && (
        <>
          <div className={styles.scroll}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Rate</TableHead>
                  <TableHead>Outstanding</TableHead>
                  <TableHead className={styles.right}>P/L</TableHead>
                  <TableHead className={styles.right}>Change</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) =>
                  item.kind === "day" ? (
                    <DayRow key={item.key} s={item.snapshot} />
                  ) : (
                    <PaymentRow key={item.key} r={item.realised} />
                  )
                )}
              </TableBody>
            </Table>
          </div>
          <p className={styles.note}>
            Daily P/L = pounds × (that day&apos;s receive rate − rate on the
            agent&apos;s last deposit), where pounds = outstanding dollars ÷ rate
            on the last deposit. Change is the move since the previous day,
            including anything locked in by a payment in between. When the agent
            pays, the P/L at the payment rate is locked in and the new deposit
            becomes the starting rate.
            {summary?.trackingSince &&
              ` Tracked since ${formatLongDate(new Date(summary.trackingSince))}.`}
          </p>
        </>
      )}
    </div>
  );
}
