"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase";
import { resetToPath } from "@/lib/session-reset";
import { isKaydStaff, loadMasterAccess, type MasterAccess } from "@/lib/master-access";
import { consoleAction } from "@/components/console/consoleApi";
import styles from "./MasterAccessProvider.module.css";

const MasterAccessContext = createContext<MasterAccess | null>(null);

/** The client account Kayd's master login has open, or null for client logins. */
export function useMasterAccess(): MasterAccess | null {
  return useContext(MasterAccessContext);
}

/**
 * For client logins this renders its children and nothing else. For Kayd's
 * master account it keeps a banner on every page that names the client whose
 * account is open, and leaves for the console when the time runs out or a different
 * client is opened in another tab.
 */
export function MasterAccessProvider({
  children,
  fallback = null,
}: {
  children: React.ReactNode;
  /** Shown while the login is being checked. */
  fallback?: React.ReactNode;
}) {
  const [state, setState] = useState<{ access: MasterAccess | null } | null>(null);
  const openOrg = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const supabase = createClient();

    async function check() {
      // The session cookie is enough here: AuthBoundary has verified the user,
      // and the database makes the real decision.
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!isKaydStaff(session?.user)) {
        setState((s) => s ?? { access: null });
        return;
      }
      const access = await loadMasterAccess(supabase);
      if (cancelled) return;
      if (!access) return resetToPath("/console");
      if (openOrg.current && openOrg.current !== access.organisationId) return resetToPath("/dashboard");
      openOrg.current = access.organisationId;
      setState({ access });
      clearTimeout(timer);
      timer = setTimeout(
        () => resetToPath("/console"),
        Math.max(0, new Date(access.expiresAt).getTime() - Date.now())
      );
    }

    void check();
    function onVisible() {
      if (document.visibilityState === "visible") void check();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!state) return <>{fallback}</>;
  if (!state.access) return <>{children}</>;

  return (
    <MasterAccessContext.Provider value={state.access}>
      <div className={styles.viewing}>
        <MasterBanner access={state.access} />
        {children}
      </div>
    </MasterAccessContext.Provider>
  );
}

function MasterBanner({ access }: { access: MasterAccess }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const until = new Date(access.expiresAt).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });

  async function close() {
    setBusy(true);
    setError(false);
    try {
      await consoleAction("close_account");
      resetToPath("/console");
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  return (
    <div role="region" aria-label="Kayd master account" className={styles.banner}>
      <p className={styles.text}>
        <strong className={styles.name}>Viewing {access.organisationName}</strong>
        <span className={styles.detail} role={error ? "alert" : undefined}>
          {error ? "Could not close the account. Try again." : `Kayd master account · Changes are logged · Until ${until}`}
        </span>
      </p>
      <button type="button" className={styles.close} onClick={close} disabled={busy}>
        {busy ? "Closing…" : "Close account"}
      </button>
    </div>
  );
}
