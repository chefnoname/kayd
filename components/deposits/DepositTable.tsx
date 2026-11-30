"use client";

import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useMoney } from "@/lib/use-money";
import { DepositStatusBadge } from "./DepositStatusBadge";
import type { Deposit, DepositFilter } from "./types";
import { SkeletonTableRows } from "@/components/shared/Skeleton";
import styles from "./DepositTable.module.css";

interface DepositTableProps {
  deposits: Deposit[];
  filter: DepositFilter;
  onFilterChange: (f: DepositFilter) => void;
  onRelease: (d: Deposit) => void;
  onEdit: (d: Deposit) => void;
  /** First load still running: placeholder rows instead of "no deposits". */
  loading?: boolean;
  onRowClick: (d: Deposit) => void;
}

const FILTERS: { key: DepositFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "held", label: "Held" },
  { key: "released", label: "Released" },
];

function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function DepositTable({
  deposits,
  filter,
  onFilterChange,
  onRelease,
  onEdit,
  onRowClick,
  loading,
}: DepositTableProps) {
  // Deposits are stored in USD; the columns follow the display switch.
  const money = useMoney();
  const shown = money.shownCurrency("USD");
  return (
    <div className={styles.wrap}>
      <div className={styles.tabs} role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="tab"
            aria-selected={filter === f.key}
            className={`${styles.tab} ${
              filter === f.key ? styles.tabActive : ""
            }`}
            onClick={() => onFilterChange(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className={styles.tableCard}>
        <Table className={styles.table}>
          <TableHeader>
            <TableRow>
              <TableHead className={styles.holderHead}>Holder name</TableHead>
              <TableHead className={styles.numericHead}>Deposited ({shown})</TableHead>
              <TableHead className={styles.numericHead}>Remaining ({shown})</TableHead>
              <TableHead>Date received</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className={styles.actionsHead}>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <SkeletonTableRows
                rows={6}
                label="Loading deposits"
                columns={[
                  { width: "7rem", className: styles.holder },
                  { numeric: true, width: "5rem" },
                  { numeric: true, width: "5rem" },
                  { width: "6rem" },
                  { width: "5rem" },
                  { shape: "pill", width: "4.5rem" },
                  { shape: "button", width: "9rem" },
                ]}
              />
            ) : deposits.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className={styles.empty}>
                  No deposits recorded yet
                </TableCell>
              </TableRow>
            ) : (
              deposits.map((d) => (
                <TableRow
                  key={d.id}
                  className={styles.clickableRow}
                  onClick={() => onRowClick(d)}
                >
                  <TableCell className={styles.holder}>
                    <button
                      type="button"
                      className={styles.holderBtn}
                      title={d.holder_name}
                      aria-label={`View deposit details for ${d.holder_name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRowClick(d);
                      }}
                    >
                      {d.holder_name}
                    </button>
                  </TableCell>
                  <TableCell className={styles.numeric}>
                    {money.format(d.amount_usd, "USD")}
                  </TableCell>
                  <TableCell className={`${styles.numeric} ${styles.remaining}`}>
                    {money.format(d.balance_usd, "USD")}
                  </TableCell>
                  <TableCell>{formatDate(d.date_received)}</TableCell>
                  <TableCell>{d.location || "—"}</TableCell>
                  <TableCell>
                    <DepositStatusBadge deposit={d} />
                  </TableCell>
                  <TableCell>
                    <div className={styles.actions}>
                      {d.status === "held" && (
                        <Button
                          size="sm"
                          onClick={(e) => { e.stopPropagation(); onRelease(d); }}
                          className={styles.releaseBtn}
                        >
                          Release
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => { e.stopPropagation(); onEdit(d); }}
                        disabled={d.status === "released"}
                      >
                        Edit
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
