import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { CurrencyToggleSkeleton } from "@/components/shared/CurrencyToggle";
import { SkeletonButton } from "@/components/shared/Skeleton";
import { CashPositionSkeleton } from "@/components/dashboard/CashPosition";
import { NeedsAttentionSkeleton } from "@/components/dashboard/NeedsAttention";
import { CollectionMetricsSkeleton } from "@/components/dashboard/CollectionMetrics";
import { ActivityFeed } from "@/components/dashboard/ActivityFeed";
import { OfficeSettingsSkeleton } from "@/components/dashboard/OfficeSettings";
import styles from "./dashboard.module.css";

/** The dashboard before anything has loaded (route change, app start). */
export function DashboardPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Dashboard"
        titleAside={<CurrencyToggleSkeleton />}
        description={{ placeholder: "16rem" }}
        actions={
          <>
            <SkeletonButton width="6.5rem" className={styles.headerAction} />
            <SkeletonButton width="12.5rem" className={styles.headerAction} />
          </>
        }
      />
      <CashPositionSkeleton />
      <div className={styles.split}>
        <NeedsAttentionSkeleton />
        <CollectionMetricsSkeleton />
      </div>
      <div className={styles.split}>
        <ActivityFeed rows={[]} loading />
        <OfficeSettingsSkeleton />
      </div>
    </div>
  );
}
