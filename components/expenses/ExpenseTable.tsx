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
import { formatGBP, formatLongDate } from "@/lib/utils";
import type { Expense } from "./types";
import styles from "@/components/shared/Ledger.module.css";

export function ExpenseTable({
  expenses,
  loading,
  onEdit,
  onDelete,
}: {
  expenses: Expense[];
  loading?: boolean;
  onEdit: (e: Expense) => void;
  onDelete: (e: Expense) => void;
}) {
  return (
    <div className={styles.tableCard}>
      <Table className={styles.table}>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Notes</TableHead>
            <TableHead className={styles.numeric}>Money in</TableHead>
            <TableHead className={styles.numeric}>Money out</TableHead>
            <TableHead className={styles.actionsHead}>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {loading ? (
            <SkeletonTableRows
              rows={5}
              label="Loading expenses"
              columns={[
                { width: "7rem" },
                { width: "6rem" },
                { width: "9rem" },
                { numeric: true },
                { numeric: true },
                { shape: "button", width: "8rem" },
              ]}
            />
          ) : expenses.length === 0 ? (
            <TableRow>
              <TableCell colSpan={6} className={styles.empty}>
                No entries added this month
              </TableCell>
            </TableRow>
          ) : (
            expenses.map((e) => (
              <TableRow key={e.id}>
                <TableCell>{formatLongDate(new Date(e.date))}</TableCell>
                <TableCell className={styles.strong}>{e.category}</TableCell>
                <TableCell className={styles.truncate} title={e.description ?? undefined}>
                  {e.description || "—"}
                </TableCell>
                <TableCell className={styles.numeric}>
                  {e.direction === "in" ? formatGBP(e.amount_gbp) : ""}
                </TableCell>
                <TableCell className={styles.numeric}>
                  {e.direction === "out" ? formatGBP(e.amount_gbp) : ""}
                </TableCell>
                <TableCell>
                  <div className={styles.actions}>
                    <Button size="sm" variant="outline" onClick={() => onEdit(e)}>
                      Edit
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => onDelete(e)}>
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
