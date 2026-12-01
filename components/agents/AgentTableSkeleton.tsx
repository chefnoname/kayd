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
import { AGENTS_PAGE_SIZE } from "@/lib/paginate";
import styles from "./AgentTableSkeleton.module.css";

// Shaped like the Agents grid's default columns. Plain HTML, so the page can
// show it before the grid (loaded on demand) has arrived.
const COLUMNS: SkeletonColumn[] = [
  { width: "3.75rem", className: styles.codeCell }, // Code
  { width: "6.5rem", className: styles.nameCell }, // Agent
  { width: "4.5rem" }, // City
  { width: "6rem", className: styles.nameCell }, // Company
  { shape: "pill", width: "5.5rem" }, // Owes
  { width: "4.5rem" }, // Rate P/L
  { width: "6.5rem" }, // Date Added
  { shape: "pill", width: "3.75rem" }, // Status
  { shape: "button", width: "5.25rem", className: styles.actionCell }, // More Info
];

/** The agents grid while the list (or the grid itself) loads. */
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
          <SkeletonTableRows rows={Math.min(rows, AGENTS_PAGE_SIZE)} columns={COLUMNS} label="Loading agents" />
        </TableBody>
      </Table>
    </div>
  );
}
