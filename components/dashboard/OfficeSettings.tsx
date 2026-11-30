"use client";

import { LoadingStatus, SkeletonText } from "@/components/shared/Skeleton";
import styles from "./OfficeSettings.module.css";
import statStyles from "./EditableStatCard.module.css";

/** Settings that rarely change, kept quieter than the day's figures. */
export function OfficeSettings({ children }: { children: React.ReactNode }) {
  return (
    <section className={styles.card} aria-labelledby="office-settings-title">
      <h2 id="office-settings-title" className={styles.title}>
        Office settings
      </h2>
      <div>{children}</div>
    </section>
  );
}

/** Office settings before today's balance (and so the limit) has loaded. */
export function OfficeSettingsSkeleton() {
  return (
    <section className={styles.card} aria-labelledby="office-settings-title" aria-busy>
      <h2 id="office-settings-title" className={styles.title}>
        Office settings
      </h2>
      <LoadingStatus label="Loading office settings" />
      <div aria-hidden>
        {["System limit", "Bank details"].map((label) => (
          <div key={label} className={statStyles.row}>
            <span className={statStyles.rowLabel}>{label}</span>
            <span className={statStyles.rowValue}>
              <SkeletonText inline width="6rem" />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
