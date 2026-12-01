"use client";

import { useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase";
import { resetToPath } from "@/lib/session-reset";

/** Milliseconds until the next local midnight (00:00:00.000). */
function msUntilMidnight(): number {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime() - now.getTime();
}

/** Session keys to clear on sign-out so the rate gate / warning modals re-fire. */
const SESSION_KEYS_TO_CLEAR = [
  "rateGateCleared",
  "highBalanceWarningShown",
] as const;

/**
 * Signs the user out at local midnight (a fixed daily cut-off, not an
 * inactivity timeout). Renders nothing.
 */
export function MidnightSignOut() {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signingOutRef = useRef(false);

  useEffect(() => {
    async function signOut() {
      if (signingOutRef.current) return;
      signingOutRef.current = true;
      SESSION_KEYS_TO_CLEAR.forEach((k) => sessionStorage.removeItem(k));
      await createClient().auth.signOut();
      resetToPath("/login");
    }

    function schedule() {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(signOut, msUntilMidnight());
    }

    schedule();

    // Re-schedule when a suspended tab wakes up, since timers drift while hidden.
    function onVisibility() {
      if (document.visibilityState === "visible") schedule();
    }
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  return null;
}
