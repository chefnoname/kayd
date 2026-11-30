"use client";

import { usePathname } from "next/navigation";
import { PageHeaderSkeleton } from "@/components/shared/PageHeader";
import { Skeleton } from "@/components/shared/Skeleton";
import { DashboardPageSkeleton } from "./dashboard/PageSkeleton";
import { ProfilePageSkeleton } from "./dashboard/profile/PageSkeleton";
import { AgentsPageSkeleton } from "./agents/PageSkeleton";
import { AgentDepositsPageSkeleton } from "./agent-deposits/PageSkeleton";
import { DepositsPageSkeleton } from "./deposits/PageSkeleton";
import { CashInTransitPageSkeleton } from "./cash-in-transit/PageSkeleton";
import { LocationsPageSkeleton } from "./locations/PageSkeleton";
import { EndOfDayPageSkeleton } from "./end-of-day/PageSkeleton";
import { AdminPageSkeleton } from "./admin/PageSkeleton";
import { TeamPageSkeleton } from "./admin/team/PageSkeleton";

const BY_PATH: Record<string, () => JSX.Element> = {
  "/dashboard": DashboardPageSkeleton,
  "/dashboard/profile": ProfilePageSkeleton,
  "/agents": AgentsPageSkeleton,
  "/agent-deposits": AgentDepositsPageSkeleton,
  "/deposits": DepositsPageSkeleton,
  "/cash-in-transit": CashInTransitPageSkeleton,
  "/locations": LocationsPageSkeleton,
  "/end-of-day": EndOfDayPageSkeleton,
  "/admin": AdminPageSkeleton,
  "/admin/team": TeamPageSkeleton,
};

/**
 * The skeleton of whichever page is being opened, for the app-start screen
 * (while the sign-in and today's rates are checked), so the page that then
 * loads has the same shape and nothing jumps.
 */
export function RouteSkeleton() {
  const pathname = usePathname();
  const Page = BY_PATH[pathname.replace(/\/+$/, "")];
  if (Page) return <Page />;
  return (
    <div>
      <PageHeaderSkeleton title="Kayd" description={{ placeholder: "18rem" }} />
      <Skeleton radius="lg" width="100%" height="16rem" />
    </div>
  );
}
