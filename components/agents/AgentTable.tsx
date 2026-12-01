"use client";

import { useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatLongDate } from "@/lib/utils";
import { useMoney } from "@/lib/use-money";
import { AGENTS_PAGE_SIZE, paginate } from "@/lib/paginate";
import { UNCOLLECTED_BALANCE_THRESHOLD } from "@/lib/constants";
import { ImportNoteButton } from "./ImportNoteButton";
import { importNoteOf } from "./importQuestions";
import type { Agent } from "./types";
import styles from "./AgentTable.module.css";

interface AgentTableProps {
  agents: Agent[];
  onRowClick: (agent: Agent) => void;
  sortField: string | null;
  sortDir: "asc" | "desc";
  onSortChange: (field: string) => void;
  onEditAgent: (agent: Agent) => void;
  onAddAgent: () => void;
  onDeleteAgent: (agentId: string) => void;
  /** Changes whenever the search text or status filter changes; sends the table back to page 1. */
  resetKey?: string;
}

function balanceVariant(
  balance: number
): "default" | "secondary" | "destructive" {
  if (balance === 0) return "secondary";
  if (balance >= UNCOLLECTED_BALANCE_THRESHOLD) return "destructive";
  return "default";
}

function balanceClass(balance: number): string {
  if (balance === 0) return styles.green;
  if (balance >= UNCOLLECTED_BALANCE_THRESHOLD) return styles.red;
  return styles.amber;
}

export function AgentTable({
  agents,
  onRowClick,
  sortField,
  sortDir,
  onSortChange,
  onEditAgent,
  onAddAgent,
  onDeleteAgent,
  resetKey = "",
}: AgentTableProps) {
  // Balances are stored in USD; the Owes column follows the display switch.
  const money = useMoney();

  // Client-side paging over the list the page already filtered and sorted.
  const [requestedPage, setRequestedPage] = useState(1);
  const [seenResetKey, setSeenResetKey] = useState(resetKey);
  const paged = paginate(
    agents,
    seenResetKey === resetKey ? requestedPage : 1,
    AGENTS_PAGE_SIZE
  );
  // Adjust state while rendering (no extra effect pass): new search/filter goes
  // back to page 1, and a list that shrank (e.g. after a delete) never leaves
  // the stored page past the end.
  if (seenResetKey !== resetKey) {
    setSeenResetKey(resetKey);
    setRequestedPage(1);
  } else if (requestedPage !== paged.page) {
    setRequestedPage(paged.page);
  }

  if (agents.length === 0) {
    return (
      <div className={styles.empty}>
        <p>No agents found</p>
        <Button onClick={onAddAgent}>Add Agent</Button>
      </div>
    );
  }

  return (
    <div className={styles.tableCard}>
    <div className={styles.tableWrap}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Code</TableHead>
            <TableHead>Agent</TableHead>
            <TableHead>Company</TableHead>
            <TableHead>Owes</TableHead>
            <TableHead>Rate P/L</TableHead>
            <TableHead
              className={styles.sortableHead}
              onClick={() => onSortChange("created_at")}
            >
              Date Added
              {sortField === "created_at" && (
                <span className={styles.sortArrow}>
                  {sortDir === "asc" ? "▲" : "▼"}
                </span>
              )}
            </TableHead>
            <TableHead>Status</TableHead>
            <TableHead className={styles.actionHead} />
          </TableRow>
        </TableHeader>
        <TableBody>
          {paged.pageItems.map((agent) => {
            const inactive = agent.status === "inactive";
            const note = importNoteOf(agent);

            return (
              <TableRow
                key={agent.id}
                onClick={() => onRowClick(agent)}
                className={`${styles.row} ${inactive ? styles.inactive : ""}`}
              >
                <TableCell className={styles.codeCell}>{agent.code || "—"}</TableCell>
                <TableCell className={`${styles.nameCell} ${styles.oneLine}`}>
                  <span className={styles.nameWrap}>
                    <span>{agent.name}</span>
                    {note && <ImportNoteButton note={note} />}
                  </span>
                </TableCell>
                <TableCell className={styles.nameCell}>
                  {agent.collection_company_name || "—"}
                </TableCell>
                <TableCell>
                  <Badge
                    variant={balanceVariant(agent.balance_usd)}
                    className={balanceClass(agent.balance_usd)}
                  >
                    {money.format(agent.balance_usd, "USD")}
                  </Badge>
                </TableCell>
                <TableCell>
                  <ProfitLossIndicator
                    value={agent.profit_loss ?? null}
                    changeToday={agent.pl_change_today ?? null}
                  />
                </TableCell>
                <TableCell>
                  {formatLongDate(new Date(agent.created_at))}
                </TableCell>
                <TableCell>
                  <span
                    className={`${styles.statusPill} ${
                      inactive ? styles.statusInactive : styles.statusActive
                    }`}
                  >
                    {agent.status}
                  </span>
                </TableCell>
                <TableCell className={styles.actionCell}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRowClick(agent);
                    }}
                  >
                    More Info
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
    {paged.pageCount > 1 && (
      <nav className={styles.pagination} aria-label="Agents pages">
        <span className={styles.rangeInfo}>
          Showing {paged.from}–{paged.to} of {paged.total} agents
        </span>
        <div className={styles.pageControls}>
          <Button
            size="sm"
            variant="outline"
            disabled={paged.page <= 1}
            onClick={() => setRequestedPage(paged.page - 1)}
          >
            Previous
          </Button>
          <span className={styles.pageInfo} aria-live="polite">
            Page {paged.page} of {paged.pageCount}
          </span>
          <Button
            size="sm"
            variant="outline"
            disabled={paged.page >= paged.pageCount}
            onClick={() => setRequestedPage(paged.page + 1)}
          >
            Next
          </Button>
        </div>
      </nav>
    )}
    </div>
  );
}

function ProfitLossIndicator({
  value,
  changeToday,
}: {
  value: number | null;
  changeToday: number | null;
}) {
  // Rate P/L is computed in USD; only its display follows the switch.
  const money = useMoney();
  let main;
  if (value == null || Math.abs(value) < 0.005) {
    main = <span className={styles.plNeutral}>{money.format(0, "USD")}</span>;
  } else if (value > 0) {
    main = (
      <span className={`${styles.plPill} ${styles.plProfit}`}>
        {money.format(value, "USD", { signed: true })}
      </span>
    );
  } else {
    main = (
      <span className={`${styles.plPill} ${styles.plLoss}`}>
        {money.format(value, "USD")}
      </span>
    );
  }

  // Day-on-day move from the stored snapshot, e.g. "+$9.00 today".
  const showChange = changeToday != null && Math.abs(changeToday) >= 0.005;
  return (
    <div className={styles.plCell}>
      {main}
      {showChange && (
        <span
          className={`${styles.plChange} ${
            changeToday > 0 ? styles.plProfit : styles.plLoss
          }`}
        >
          {money.format(changeToday, "USD", { signed: true })} today
        </span>
      )}
    </div>
  );
}
