import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { SkeletonButton, SkeletonText } from "@/components/shared/Skeleton";
import styles from "@/components/shared/Ledger.module.css";

/** Shown instantly on navigation while this page's code and data load. */
export default function Loading() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Payouts"
        description="Money paid out to customers, each at the rate your office set."
        actions={<SkeletonButton width="7rem" />}
      />
      <SkeletonText lines={6} />
    </div>
  );
}
