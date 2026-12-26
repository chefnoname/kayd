import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getConsoleStaff } from "@/lib/console/server";
import { ConsoleNav } from "@/components/console/ConsoleNav";
import { ConsoleSearch } from "@/components/console/ConsoleSearch";
import { ConsoleBell } from "@/components/console/ConsoleBell";
import { AuthBoundary } from "@/components/shared/AuthBoundary";
import { ToastProvider } from "@/components/ui/toast";
import styles from "../console.module.css";

export const dynamic = "force-dynamic";

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const staff = await getConsoleStaff();
  if (!staff) redirect("/console/login?denied=1");

  return (
    <AuthBoundary loginPath="/console/login" homePath="/console">
      <ToastProvider>
        <div className={styles.shell}>
          <ConsoleNav staffName={staff.name} />
          <div className={styles.column}>
            <div className={styles.topbar}>
              <ConsoleSearch />
              <Suspense fallback={null}>
                <ConsoleBell />
              </Suspense>
            </div>
            <main className={styles.main}>{children}</main>
          </div>
        </div>
      </ToastProvider>
    </AuthBoundary>
  );
}
