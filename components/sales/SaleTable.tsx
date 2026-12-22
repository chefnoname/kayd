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
import type { Sale } from "./types";
import styles from "@/components/shared/Ledger.module.css";

export function SaleTable({
  sales,
  loading,
  emptyText,
  onEdit,
  onDelete,
}: {
  sales: Sale[];
  loading?: boolean;
  emptyText: string;
  onEdit: (s: Sale) => void;
  onDelete: (s: Sale) => void;
}) {
  return (
    <div className={styles.tableCard}>
      <Table className={`${styles.table} ${styles.wideTable}`}>
        <TableHeader>
          <TableRow>
            <TableHead>Sent to</TableHead>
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
              label="Loading sales"
              columns={[
                { width: "8rem" },
                { width: "7rem" },
                { numeric: true, width: "3.5rem" },
                { numeric: true },
                { numeric: true },
                { shape: "button", width: "8rem" },
              ]}
            />
          ) : sales.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className={styles.empty}>
                {emptyText}
              </TableCell>
            </TableRow>
          ) : (
            sales.map((s) => (
              <TableRow key={s.id} title={s.notes ?? undefined}>
                <TableCell className={`${styles.strong} ${styles.truncate}`}>{s.sent_to}</TableCell>
                <TableCell>{formatLongDate(new Date(s.date))}</TableCell>
                <TableCell className={styles.numeric}>{s.rate.toFixed(4)}</TableCell>
                <TableCell className={styles.numeric}>− {formatGBP(s.amount_gbp)}</TableCell>
                <TableCell className={styles.numeric}>+ {formatUSD(s.amount_usd)}</TableCell>
                <TableCell>
                  <div className={styles.actions}>
                    <Button size="sm" variant="outline" onClick={() => onEdit(s)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => onDelete(s)}>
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
