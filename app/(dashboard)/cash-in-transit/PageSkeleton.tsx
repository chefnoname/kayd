import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { CurrencyToggleSkeleton } from "@/components/shared/CurrencyToggle";
import { CITCollectionFormSkeleton } from "@/components/cash-in-transit/CITCollectionForm";
import { CITHistoryTable } from "@/components/cash-in-transit/CITHistoryTable";
import styles from "./cash-in-transit.module.css";

/** HQ collections before anything has loaded (route change, app start). */
export function CashInTransitPageSkeleton() {
  return (
    <div className={styles.page}>
      <PageHeaderSkeleton
        title="HQ Collections"
        titleAside={<CurrencyToggleSkeleton />}
        description="Track HQ collections via cash-in-transit companies and compare against agent rates."
      />
      <div className={styles.sections}>
        <CITCollectionFormSkeleton />
        <CITHistoryTable collections={[]} loading />
      </div>
    </div>
  );
}
