"use client";

import { useEffect, useId, useMemo, useState } from "react";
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
import { Button } from "@/components/ui/button";
import { formatCurrency, formatLongDate, toDateString } from "@/lib/utils";
import {
  buildPlHistory,
  lastBusinessDays,
  mapRealisedRow,
  mapSnapshotRow,
  summarisePlHistory,
  type PlRealised,
  type PlSnapshot,
} from "./profitLossHistory";
import { poundsAtRate } from "./profitLoss";
import {
  CSV_MAX_MONTHS,
  STORED_HISTORY_START,
  buildPlCsvRows,
  monthsBefore,
  plCsvFilename,
  plCsvToString,
  plCsvWindow,
  type CsvLastDeposit,
  type CsvRateEntry,
} from "./plHistoryCsv";
import type { Agent } from "./types";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import styles from "./AgentProfitLossHistory.module.css";

interface AgentProfitLossHistoryProps {
  agent: Agent;
}

/** Dates shown in the table; older history is in the download. */
const SHOWN_DAYS = 3;

/**
 * Safety cap on daily rows loaded (they are loaded back to CSV_MAX_MONTHS for
 * the download; about 185 at most). Payments are always loaded in full for
 * the totals.
 */
const SNAPSHOT_LIMIT = 400;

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

interface CsvSource {
  lastDeposit: CsvLastDeposit | null;
  rateEntries: CsvRateEntry[];
}

/** Hand the CSV text to the browser as a file download. */
function saveCsv(csv: string, filename: string) {
  // The byte-order mark lets Excel read the £ signs in Notes as UTF-8.
  const blob = new Blob(["﻿", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * The stored, dated Rate P/L history for one agent: a row for every day the
 * receive rate was entered (that day's P/L and the change since the previous
 * day) and a row for every payment, with the gain or loss locked in. Only the
 * last SHOWN_DAYS dates are shown; "Download history" gives the daily history
 * back to the agent's last deposit as a CSV (see plHistoryCsv.ts).
 */
export function AgentProfitLossHistory({ agent }: AgentProfitLossHistoryProps) {
  const [snapshots, setSnapshots] = useState<PlSnapshot[] | null>(null);
  const [realised, setRealised] = useState<PlRealised[] | null>(null);
  const [csvSource, setCsvSource] = useState<CsvSource | null>(null);
  const [error, setError] = useState<string | null>(null);
  const today = toDateString();
  const downloadHintId = useId();

  useEffect(() => {
    let cancelled = false;
    setSnapshots(null);
    setRealised(null);
    setCsvSource(null);
    setError(null);
    const supabase = createClient();
    const day = toDateString();
    const earliest = monthsBefore(day, CSV_MAX_MONTHS);

    (async () => {
      const orgId = await getOrganisationId();
      if (!orgId) {
        if (!cancelled) setError("Your account is not attached to an organisation.");
        return;
      }
      const [snapRes, realRes, depRes, rateRes] = await Promise.all([
        supabase
          .from("agent_pl_snapshots")
          .select(
            "business_date, receive_rate, basis_rate, balance_usd, unrealised_pl, previous_date, locked_in_since_previous, change_pl, updated_at"
          )
          .eq("organisation_id", orgId)
          .eq("agent_id", agent.id)
          .gte("business_date", earliest)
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
        // The agent's last deposit: where the download starts, and the
        // starting rate for days before stored history began.
        supabase
          .from("agent_deposits")
          .select("date, created_at, rate_used")
          .eq("organisation_id", orgId)
          .eq("agent_id", agent.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
        // Receive rates for the days before stored history began.
        earliest < STORED_HISTORY_START
          ? supabase
              .from("rate_entries")
              .select("date, created_at, receive_rate")
              .eq("organisation_id", orgId)
              .gte("date", earliest)
              .lt("date", STORED_HISTORY_START)
              .order("date", { ascending: false })
              .order("created_at", { ascending: false })
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (cancelled) return;
      if (snapRes.error || realRes.error) {
        setError("The stored P/L history could not be loaded.");
        return;
      }
      setSnapshots((snapRes.data ?? []).map(mapSnapshotRow));
      setRealised((realRes.data ?? []).map(mapRealisedRow));
      if (!depRes.error && !rateRes.error) {
        const dep = depRes.data as { date: string; rate_used: number | string } | null;
        setCsvSource({
          lastDeposit: dep ? { date: dep.date, rate: Number(dep.rate_used) } : null,
          rateEntries: ((rateRes.data ?? []) as any[]).map((r) => ({
            date: r.date,
            createdAt: r.created_at,
            receiveRate: Number(r.receive_rate),
          })),
        });
      }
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
  const items = loaded ? lastBusinessDays(buildPlHistory(snapshots, realised), SHOWN_DAYS) : [];

  const csvRows = useMemo(
    () =>
      snapshots && realised && csvSource
        ? buildPlCsvRows({
            today,
            lastDeposit: csvSource.lastDeposit,
            balanceUsd: agent.balance_usd,
            snapshots,
            realised,
            rateEntries: csvSource.rateEntries,
          })
        : null,
    [snapshots, realised, csvSource, today, agent.balance_usd]
  );
  const csvWindow = csvSource ? plCsvWindow(today, csvSource.lastDeposit?.date ?? null) : null;
  let downloadReason: string | null = null;
  if (error || (loaded && !csvSource)) {
    downloadReason = "The history could not be loaded for download.";
  } else if (csvSource && !csvSource.lastDeposit) {
    downloadReason = "No agent deposits yet, so there is no history to download.";
  } else if (csvRows && csvRows.length === 0) {
    downloadReason = "Nothing recorded since the last deposit.";
  }
  const canDownload = Boolean(csvRows && csvRows.length > 0 && csvWindow);

  function download() {
    if (!csvRows || !csvWindow || csvRows.length === 0) return;
    saveCsv(plCsvToString(csvRows), plCsvFilename(agent.name, csvWindow));
  }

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
            Daily P/L = £ × (that day&apos;s receive rate − rate on the last deposit)
            <br />£ = $ owed ÷ rate on the last deposit
          </p>
        </>
      )}

      {(loaded || error) && (
        <div className={styles.downloadRow}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={download}
            disabled={!canDownload}
            aria-describedby={downloadReason ? downloadHintId : undefined}
          >
            Download history
          </Button>
          {downloadReason ? (
            <span id={downloadHintId} className={styles.downloadHint}>
              {downloadReason}
            </span>
          ) : (
            csvWindow &&
            canDownload && (
              <span className={styles.downloadHint}>
                CSV, daily from {formatLongDate(new Date(csvWindow.from))} (the last
                deposit, up to {CSV_MAX_MONTHS} months back)
              </span>
            )
          )}
        </div>
      )}
    </div>
  );
}
