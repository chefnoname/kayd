import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { SkeletonButton } from "@/components/shared/Skeleton";
import { MonthSummary } from "@/components/expenses/MonthSummary";
import styles from "@/components/shared/Ledger.module.css";

/** Shown instantly on navigation while this page's code and data load. */
export default function Loading() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Expenses"
        description="Money coming in and going out each month, in pounds."
        actions={<SkeletonButton width="6rem" />}
      />
      <MonthSummary totals={null} />
    </div>
  );
}
