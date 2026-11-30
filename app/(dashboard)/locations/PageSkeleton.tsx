import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { CurrencyToggleSkeleton } from "@/components/shared/CurrencyToggle";
import { SkeletonButton, SkeletonText } from "@/components/shared/Skeleton";
import { LocationGridSkeleton } from "@/components/locations/LocationGrid";
import styles from "./locations.module.css";

/** Regional offices before anything has loaded (route change, app start). */
export function LocationsPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="Regional offices"
        titleAside={<CurrencyToggleSkeleton />}
        description="Cash held at each hub between collections."
        actions={<SkeletonButton width="7rem" />}
      />
      <div className={styles.summaryCard} aria-hidden>
        <div>
          <div className={styles.summaryLabel}>Total held across all offices</div>
          <div className={styles.summaryValue}>
            <SkeletonText tone="inverse" width="9rem" />
          </div>
        </div>
        <div className={styles.summaryHint}>
          <SkeletonText tone="inverse" width="7rem" />
        </div>
      </div>
      <LocationGridSkeleton />
    </div>
  );
}
