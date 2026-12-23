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
import { SkeletonTableRows } from "@/components/shared/Skeleton";
import { formatGBP, formatLongDate, formatUSD } from "@/lib/utils";
import type { Payout } from "./types";
import styles from "@/components/shared/Ledger.module.css";

export function PayoutTable({
  payouts,
  loading,
  emptyText,
  onEdit,
  onDelete,
}: {
  payouts: Payout[];
  loading?: boolean;
  emptyText: string;
  onEdit: (p: Payout) => void;
  onDelete: (p: Payout) => void;
}) {
  return (
    <div className={styles.tableCard}>
      <Table className={`${styles.table} ${styles.wideTable}`}>
        <TableHeader>
          <TableRow>
            <TableHead>Reference</TableHead>
            <TableHead>Customer</TableHead>
            <TableHead>Location</TableHead>
            <TableHead>Date</TableHead>
            <TableHead className={styles.numeric}>Rate</TableHead>
            <TableHead className={styles.numeric}>Pounds out</TableHead>
            <TableHead className={styles.numeric}>Dollars in</TableHead>
            <TableHead className={styles.actionsHead}>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <SkeletonTableRows
              rows={6}
              label="Loading payouts"
              columns={[
                { width: "6rem" },
                { width: "8rem" },
                { width: "6rem" },
                { width: "7rem" },
                { numeric: true, width: "3.5rem" },
                { numeric: true },
                { numeric: true },
                { shape: "button", width: "8rem" },
              ]}
            />
          ) : payouts.length === 0 ? (
            <TableRow>
              <TableCell colSpan={8} className={styles.empty}>
                {emptyText}
              </TableCell>
            </TableRow>
          ) : (
            payouts.map((p) => (
              <TableRow key={p.id} title={p.notes ?? undefined}>
                <TableCell className={styles.strong}>{p.reference}</TableCell>
                <TableCell className={styles.truncate}>{p.customer_name}</TableCell>
                <TableCell className={styles.truncate}>{p.location}</TableCell>
                <TableCell>{formatLongDate(new Date(p.date))}</TableCell>
                <TableCell className={styles.numeric}>{p.rate.toFixed(4)}</TableCell>
                <TableCell className={styles.numeric}>− {formatGBP(p.amount_gbp)}</TableCell>
                <TableCell className={styles.numeric}>+ {formatUSD(p.amount_usd)}</TableCell>
                <TableCell>
                  <div className={styles.actions}>
                    <Button size="sm" variant="outline" onClick={() => onEdit(p)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => onDelete(p)}>
                      Delete
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
