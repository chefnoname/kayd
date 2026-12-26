"use client";

/**
 * The console's grids, loaded on demand so AG Grid stays out of every other
 * bundle. Server pages import from here and pass ready-to-show rows.
 */
import dynamic from "next/dynamic";
import styles from "./ConsoleGrid.module.css";

function Loading() {
  return (
    <p className={styles.empty} role="status">
      Loading…
    </p>
  );
}

export const OrgGrid = dynamic(() => import("./ConsoleGrid").then((m) => m.OrgGrid), {
  ssr: false,
  loading: Loading,
});
export const PeopleGrid = dynamic(() => import("./ConsoleGrid").then((m) => m.PeopleGrid), {
  ssr: false,
  loading: Loading,
});
export const ActivityGrid = dynamic(() => import("./ConsoleGrid").then((m) => m.ActivityGrid), {
  ssr: false,
  loading: Loading,
});
export const SubscriptionGrid = dynamic(() => import("./ConsoleGrid").then((m) => m.SubscriptionGrid), {
  ssr: false,
  loading: Loading,
});

export type { OrgRow, PersonRow, ActivityGridRow, SubscriptionRow } from "./ConsoleGrid";
