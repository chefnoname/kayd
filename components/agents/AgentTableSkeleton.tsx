import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  SkeletonTableRows,
  SkeletonText,
  type SkeletonColumn,
} from "@/components/shared/Skeleton";
import styles from "./AgentTable.module.css";

// Shaped like <AgentTable>'s columns; kept separate from that component so the
// table itself can change without touching its loading state.
const COLUMNS: SkeletonColumn[] = [
  { width: "6.5rem", className: styles.nameCell },
  { width: "6rem", className: styles.nameCell },
  { shape: "pill", width: "5.5rem" },
  { width: "4.5rem" },
  { shape: "pill", width: "5rem" },
  { width: "6.5rem" },
  { shape: "pill", width: "3.75rem" },
  { shape: "button", width: "5.25rem", className: styles.actionCell },
];

/** The agents table while the list loads. */
export function AgentTableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className={styles.tableWrap} aria-busy>
      <Table>
        <TableHeader>
          <TableRow aria-hidden>
            {COLUMNS.map((c, i) => (
              <TableHead key={i}>
                {i < COLUMNS.length - 1 && <SkeletonText inline width="4rem" />}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          <SkeletonTableRows rows={rows} columns={COLUMNS} label="Loading agents" />
        </TableBody>
      </Table>
    </div>
  );
}
