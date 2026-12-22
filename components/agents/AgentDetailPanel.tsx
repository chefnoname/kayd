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
import { Button } from "@/components/ui/button";
import { HelpCircle } from "lucide-react";
import { formatCurrency, formatLongDate } from "@/lib/utils";
import { formatAgentBalance } from "@/lib/cash-day";
import { useMoney } from "@/lib/use-money";
import type { Agent, AgentDepositRow } from "./types";
import type { CustomColumn } from "./agentTableModel";
import { AgentProfitLossHistory } from "./AgentProfitLossHistory";
import { importNoteOf } from "./importQuestions";
import { SkeletonTableRows } from "@/components/shared/Skeleton";
import styles from "./AgentDetailPanel.module.css";

/**
 * "+$130.88" in green, "−$45.10" in red, "$0.00" plain, "—" when it cannot be
 * worked out (the first deposit has no earlier rate).
 */
function DepositGainLoss({ value }: { value: number | null }) {
  if (value == null) {
    return (
      <span className={styles.neutral} title="No earlier deposit rate to measure from">
        —
      </span>
    );
  }
  const amount = formatCurrency(Math.abs(value), "USD");
  if (Math.abs(value) < 0.005) return <span className={styles.neutral}>{amount}</span>;
  if (value > 0) return <span className={styles.gain}>+{amount}</span>;
  return <span className={styles.loss}>{"−"}{amount}</span>;
}

interface AgentDetailPanelProps {
  agent: Agent;
  /** The organisation's own columns (saved ones); their values are listed too. */
  customColumns?: CustomColumn[];
  onSettle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

export function AgentDetailPanel({
  agent,
  customColumns = [],
  onSettle,
  onEdit,
  onDelete,
}: AgentDetailPanelProps) {
  const [rows, setRows] = useState<AgentDepositRow[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const money = useMoney();

  useEffect(() => {
    let cancelled = false;
    const supabase = createClient();

    (async () => {
      const orgId = await getOrganisationId();
      if (!orgId) {
        if (!cancelled) setRows([]);
        return;
      }
      const { data } = await supabase
        .from("agent_deposits")
        .select(
          "id, agent_id, date, amount_received_gbp, amount_usd_equivalent, rate_used, rate_type, receipt_number, recorded_by, staff_users:recorded_by ( name )"
        )
        .eq("organisation_id", orgId)
        .eq("agent_id", agent.id)
        .order("date", { ascending: false })
        .limit(7);

      if (cancelled) return;

      // Gain / loss on the money paid in each deposit (agent_pl_realised,
      // one row per deposit). Missing rows just show "—".
      const ids = (data ?? []).map((r: any) => r.id as string);
      const realisedByDeposit = new Map<string, number | null>();
      if (ids.length > 0) {
        const { data: realisedRows } = await supabase
          .from("agent_pl_realised")
          .select("deposit_id, realised_pl, basis_rate")
          .eq("organisation_id", orgId)
          .in("deposit_id", ids);
        if (cancelled) return;
        for (const x of (realisedRows ?? []) as any[]) {
          // No earlier rate (the first deposit): nothing to measure from.
          realisedByDeposit.set(x.deposit_id, x.basis_rate == null ? null : Number(x.realised_pl));
        }
      }

      const mapped: AgentDepositRow[] = (data ?? []).map((r: any) => ({
        id: r.id,
        agent_id: r.agent_id,
        date: r.date,
        amount_received_gbp: Number(r.amount_received_gbp),
        amount_usd_equivalent: Number(r.amount_usd_equivalent),
        rate_used: Number(r.rate_used),
        rate_type: (r.rate_type ?? "receive") as "send" | "receive",
        receipt_number: r.receipt_number,
        recorded_by: r.recorded_by,
        recorded_by_name: r.staff_users?.name ?? null,
        realised_pl: realisedByDeposit.get(r.id) ?? null,
      }));
      setRows(mapped);
    })();

    return () => {
      cancelled = true;
    };
  }, [agent.id]);

  const importNote = importNoteOf(agent);

  return (
    <div className={styles.panel}>
      {importNote && (
        <div className={styles.importNote} role="note">
          <HelpCircle size={16} aria-hidden className={styles.importNoteIcon} />
          <div>
            <div className={styles.importNoteTitle}>Question about this agent</div>
            <div>{importNote}</div>
          </div>
        </div>
      )}
      <div className={styles.grid}>
        <div>
          <div className={styles.label}>Full name</div>
          <div className={styles.value}>{agent.name}</div>
        </div>
        <div>
          <div className={styles.label}>Code</div>
          <div className={styles.value}>{agent.code || "—"}</div>
        </div>
        <div>
          <div className={styles.label}>City</div>
          <div className={styles.value}>{agent.city || "—"}</div>
        </div>
        {customColumns.map((c) => (
          <div key={c.id}>
            <div className={styles.label}>{c.label}</div>
            <div className={styles.value}>{agent.custom_values?.[c.id] || "—"}</div>
          </div>
        ))}
        <div>
          <div className={styles.label}>Phone</div>
          <div className={styles.value}>{agent.phone ?? "—"}</div>
        </div>
        <div>
          <div className={styles.label}>Status</div>
          <div className={styles.value}>{agent.status}</div>
        </div>
        <div>
          <div className={styles.label}>Outstanding</div>
          <div className={styles.value}>
            {formatAgentBalance(agent.balance_usd, (n) => money.format(n, "USD"))}
          </div>
        </div>
        <div>
          <div className={styles.label}>Last agent deposit</div>
          <div className={styles.value}>
            {agent.last_agent_deposit
              ? formatLongDate(new Date(agent.last_agent_deposit))
              : "Never"}
          </div>
        </div>
      </div>

      {money.shownCurrency("USD") !== "USD" && (
        <p className={styles.currencyNote}>
          Rate P/L details and agent deposits below are shown in the currencies
          they were calculated and recorded in.
        </p>
      )}

      <AgentProfitLossHistory agent={agent} />

      <div className={styles.section}>
        <div className={styles.sectionTitle}>Recent agent deposits</div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Received</TableHead>
              <TableHead>Rate</TableHead>
              <TableHead>Converted</TableHead>
              <TableHead title="Gain or loss on the money paid, against the rate on the deposit before it">
                Gain / loss
              </TableHead>
              <TableHead>Receipt No.</TableHead>
              <TableHead>Recorded By</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows === null && (
              <SkeletonTableRows
                rows={3}
                label="Loading agent deposits"
                columns={[
                  { width: "6.5rem" },
                  { width: "4.5rem" },
                  { width: "4rem" },
                  { width: "4.5rem" },
                  { width: "4rem" },
                  { width: "4rem" },
                  { width: "5rem" },
                ]}
              />
            )}
            {rows && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className={styles.muted}>
                  No agent deposits recorded yet.
                </TableCell>
              </TableRow>
            )}
            {rows?.map((r) => (
              <TableRow key={r.id}>
                <TableCell>{formatLongDate(new Date(r.date))}</TableCell>
                <TableCell>
                  {formatCurrency(r.amount_received_gbp, "GBP")}
                </TableCell>
                <TableCell className={styles.rateCell}>
                  <span>{r.rate_used.toFixed(4)}</span>
                  <span className={r.rate_type === "send" ? styles.rateLabelSend : styles.rateLabelReceive}>
                    {r.rate_type === "send" ? "Send" : "Receive"}
                  </span>
                </TableCell>
                <TableCell>
                  {formatCurrency(r.amount_usd_equivalent, "USD")}
                </TableCell>
                <TableCell>
                  <DepositGainLoss value={r.realised_pl ?? null} />
                </TableCell>
                <TableCell>{r.receipt_number ?? "—"}</TableCell>
                <TableCell>{r.recorded_by_name ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className={styles.actions}>
        <Button onClick={onSettle}>Record Agent Deposit</Button>
        <Button variant="outline" onClick={onEdit}>
          Edit Agent
        </Button>
        {confirmDelete ? (
          <div className={styles.deleteConfirm}>
            <span className={styles.deleteWarn}>Permanently delete this agent? This cannot be undone.</span>
            <Button
              variant="destructive"
              onClick={() => { setConfirmDelete(false); onDelete(); }}
            >
              Confirm Delete
            </Button>
            <Button variant="outline" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant="outline"
            className={styles.deleteBtn}
            onClick={() => setConfirmDelete(true)}
          >
            Delete Agent
          </Button>
        )}
      </div>
    </div>
  );
}
