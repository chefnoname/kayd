import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { SkeletonButton, SkeletonText } from "@/components/shared/Skeleton";
import styles from "@/components/shared/Ledger.module.css";

/** Shown instantly on navigation while this page's code and data load. */
export default function Loading() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Sales Transactions"
        description="Collected pounds sold and sent on, and the dollars that brings in, each at its own rate."
        actions={<SkeletonButton width="6rem" />}
      />
      <SkeletonText lines={6} />
    </div>
  );
}
