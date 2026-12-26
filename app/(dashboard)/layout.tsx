import { AppHeader } from "@/components/layout/AppHeader";
import { Sidebar } from "@/components/layout/Sidebar";
import {
  AppHeaderSkeleton,
  SidebarSkeleton,
} from "@/components/layout/AppShellSkeleton";
import { ToastProvider } from "@/components/ui/toast";
import { AccessDeniedToast } from "@/components/shared/AccessDeniedToast";
import { EmailVerificationToast } from "@/components/shared/EmailVerificationToast";
import { RateGateProvider } from "@/components/shared/RateGateProvider";
import { MidnightSignOut } from "@/components/shared/MidnightSignOut";
import { JotaiProvider } from "@/components/shared/JotaiProvider";
import { AuthBoundary } from "@/components/shared/AuthBoundary";
import { MasterAccessProvider } from "@/components/shared/MasterAccessProvider";
import { HiddenPageGate } from "@/components/shared/HiddenPageGate";
import { Suspense } from "react";
import { RouteSkeleton } from "./RouteSkeleton";
import styles from "./layout.module.css";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Shown while the sign-in and then today's rates are checked, instead of a
  // blank screen: the shell and the page being opened, as placeholders.
  const shellSkeleton = (
    <div className={styles.shell} aria-busy>
      <SidebarSkeleton />
      <div className={styles.content}>
        <AppHeaderSkeleton />
        <main className={styles.main}>
          <RouteSkeleton />
        </main>
      </div>
    </div>
  );

  return (
    <AuthBoundary fallback={shellSkeleton}>
    <MasterAccessProvider fallback={shellSkeleton}>
    <ToastProvider>
      <Suspense fallback={null}>
        <AccessDeniedToast />
        <EmailVerificationToast />
      </Suspense>
      <JotaiProvider>
        <MidnightSignOut />
        <RateGateProvider fallback={shellSkeleton}>
          <div className={styles.shell}>
            <Sidebar />
            <div className={styles.content}>
              <AppHeader />
              <main className={styles.main}>
                <HiddenPageGate>{children}</HiddenPageGate>
              </main>
            </div>
          </div>
        </RateGateProvider>
      </JotaiProvider>
    </ToastProvider>
    </MasterAccessProvider>
    </AuthBoundary>
  );
}
