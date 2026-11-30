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
  buildRateProfitLossBreakdown,
  type DepositAnchor,
  type ProfitLossBreakdown,
  type RatePoint,
} from "./profitLoss";
import type { Agent } from "./types";
import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import styles from "./AgentProfitLossBreakdown.module.css";

interface AgentProfitLossBreakdownProps {
  agent: Agent;
}

interface LoadedData {
  breakdown: ProfitLossBreakdown;
  lastDeposit: DepositAnchor | null;
  todayRate: RatePoint | null;
}

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});

function formatRate(rate: number): string {
  return rate.toFixed(4);
}

function formatSignedRate(change: number): string {
  return `${change > 0 ? "+" : ""}${change.toFixed(4)}`;
}

function Amount({ value }: { value: number | null }) {
  if (value == null || Math.abs(value) < 0.005) {
    return <span className={styles.neutral}>{formatCurrency(0, "USD")}</span>;
  }
  if (value > 0) {
    return <span className={styles.gain}>+{formatCurrency(value, "USD")}</span>;
  }
  return <span className={styles.loss}>{formatCurrency(value, "USD")}</span>;
}

function EntryDate({ date, createdAt }: { date: string; createdAt: string }) {
  return (
    <div className={styles.dateCell}>
      <span>{formatLongDate(new Date(date))}</span>
      <span className={styles.time}>{timeFormat.format(new Date(createdAt))}</span>
    </div>
  );
}

const EMPTY_MESSAGES: Record<Exclude<ProfitLossBreakdown["status"], "ok">, string> = {
  no_deposit:
    "No agent deposits yet. Rate P/L is measured from the rate of the agent's most recent deposit.",
  no_rate_today:
    "No receive rate has been entered for today, so there is no Rate P/L to show.",
  no_balance:
    "This agent owes nothing, so there is no rate exposure and no Rate P/L.",
};

/**
 * Explains the "Rate P/L" figure from the Agents table: which deposit it is
 * measured from, and each receive-rate change since then with its gain or
 * loss. The entries add up to the figure shown in the table.
 */
export function AgentProfitLossBreakdown({ agent }: AgentProfitLossBreakdownProps) {
  const [data, setData] = useState<LoadedData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError(null);
    const supabase = createClient();
    const today = toDateString();

    (async () => {
      const orgId = await getOrganisationId();
      if (!orgId) {
        if (!cancelled) setError("Your account is not attached to an organisation.");
        return;
      }

      // Same sources the Agents page uses for the headline figure.
      const [{ data: depositRow, error: depErr }, { data: todayRow, error: rateErr }] =
        await Promise.all([
          supabase
            .from("agent_deposits")
            .select("date, created_at, rate_used, amount_received_gbp, amount_usd_equivalent")
            .eq("organisation_id", orgId)
            .eq("agent_id", agent.id)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from("rate_entries")
            .select("date, created_at, receive_rate")
            .eq("organisation_id", orgId)
            .eq("date", today)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

      if (cancelled) return;
      if (depErr || rateErr) {
        setError((depErr ?? rateErr)?.message ?? "Could not load rate history.");
        return;
      }

      const lastDeposit: DepositAnchor | null = depositRow
        ? {
            rate: Number(depositRow.rate_used),
            date: depositRow.date,
            createdAt: depositRow.created_at,
            amountReceivedGbp: Number(depositRow.amount_received_gbp),
            amountUsdEquivalent: Number(depositRow.amount_usd_equivalent),
          }
        : null;
      const todayRate: RatePoint | null = todayRow
        ? {
            rate: Number(todayRow.receive_rate),
            date: todayRow.date,
            createdAt: todayRow.created_at,
          }
        : null;

      let rateEntries: RatePoint[] = [];
      if (lastDeposit && todayRate && agent.balance_usd > 0) {
        const { data: entryRows, error: entriesErr } = await supabase
          .from("rate_entries")
          .select("date, created_at, receive_rate")
          .eq("organisation_id", orgId)
          .gt("created_at", lastDeposit.createdAt)
          .lte("created_at", todayRate.createdAt)
          .order("created_at", { ascending: false });
        if (cancelled) return;
        if (entriesErr) {
          setError(entriesErr.message);
          return;
        }
        rateEntries = (entryRows ?? []).map((r: any) => ({
          rate: Number(r.receive_rate),
          date: r.date,
          createdAt: r.created_at,
        }));
      }

      setData({
        breakdown: buildRateProfitLossBreakdown({
          balanceUsd: agent.balance_usd,
          lastDeposit,
          todayRate,
          rateEntries,
        }),
        lastDeposit,
        todayRate,
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [agent.id, agent.balance_usd]);

  return (
    <div className={styles.section}>
      <div className={styles.titleRow}>
        <div className={styles.sectionTitle}>Today&apos;s figure since the last deposit</div>
        {data && <Amount value={data.breakdown.total} />}
      </div>

      {error && <p className={styles.note}>{error}</p>}
      {!error && !data && (
        <div className={styles.note}>
          <LoadingStatus label="Loading today's figure" />
          <SkeletonText lines={3} width="60%" />
        </div>
      )}

      {data && data.breakdown.status !== "ok" && (
        <p className={styles.note}>{EMPTY_MESSAGES[data.breakdown.status]}</p>
      )}

      {data && data.breakdown.status === "ok" && data.lastDeposit && data.todayRate && (
        <>
          <p className={styles.formula}>
            The {formatCurrency(agent.balance_usd, "USD")} outstanding was taken
            at the last deposit&apos;s rate, so it stands for{" "}
            {formatCurrency(data.breakdown.poundsAtBasis ?? 0, "GBP")}. Converted
            at today&apos;s rate instead:{" "}
            {formatCurrency(data.breakdown.poundsAtBasis ?? 0, "GBP")} (={" "}
            {formatCurrency(agent.balance_usd, "USD")} ÷{" "}
            {formatRate(data.lastDeposit.rate)}) × (today&apos;s receive rate{" "}
            {formatRate(data.todayRate.rate)} − rate on the last deposit{" "}
            {formatRate(data.lastDeposit.rate)}) ={" "}
            <Amount value={data.breakdown.total} />. Each change in the receive
            rate since that deposit is listed below, newest first.
          </p>

          {agent.profit_loss != null &&
            data.breakdown.total != null &&
            Math.abs(agent.profit_loss - data.breakdown.total) >= 0.005 && (
              <p className={styles.warn}>
                The figures have changed since the agents list was loaded
                (it shows {formatCurrency(agent.profit_loss, "USD")}). Reload the
                page to bring the list up to date.
              </p>
            )}

          <div className={styles.scroll}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Receive rate</TableHead>
                  <TableHead>Change</TableHead>
                  <TableHead>Pounds</TableHead>
                  <TableHead className={styles.right}>Gain / loss</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.breakdown.entries.map((e, i) => (
                  <TableRow key={`${e.createdAt}-${i}`}>
                    <TableCell>
                      <EntryDate date={e.date} createdAt={e.createdAt} />
                    </TableCell>
                    <TableCell className={styles.num}>
                      {formatRate(e.fromRate)} → {formatRate(e.toRate)}
                    </TableCell>
                    <TableCell className={styles.num}>
                      {formatSignedRate(e.rateChange)}
                    </TableCell>
                    <TableCell className={styles.num}>
                      {formatCurrency(data.breakdown.poundsAtBasis ?? 0, "GBP")}
                    </TableCell>
                    <TableCell className={styles.right}>
                      <Amount value={e.amount} />
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell>
                    <EntryDate
                      date={data.lastDeposit.date}
                      createdAt={data.lastDeposit.createdAt}
                    />
                  </TableCell>
                  <TableCell className={styles.num}>
                    {formatRate(data.lastDeposit.rate)}
                  </TableCell>
                  <TableCell colSpan={2} className={styles.muted}>
                    Last agent deposit:{" "}
                    {formatCurrency(data.lastDeposit.amountReceivedGbp, "GBP")} →{" "}
                    {formatCurrency(data.lastDeposit.amountUsdEquivalent, "USD")}.
                    Starting rate.
                  </TableCell>
                  <TableCell className={`${styles.right} ${styles.muted}`}>—</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          {data.breakdown.entries.length === 0 && (
            <p className={styles.note}>
              The receive rate has not changed since the last deposit.
            </p>
          )}
          <div className={styles.totalRow}>
            <span>Total ({data.breakdown.entries.length} rate change
              {data.breakdown.entries.length === 1 ? "" : "s"})</span>
            <Amount value={data.breakdown.total} />
          </div>
        </>
      )}
    </div>
  );
}
