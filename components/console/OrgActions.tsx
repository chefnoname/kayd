"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ReasonDialog } from "./ReasonDialog";
import { consoleAction } from "./consoleApi";
import { resetToPath } from "@/lib/session-reset";
import styles from "@/app/console/console.module.css";

export function OrgActions({
  organisationId,
  name,
  suspended,
  people,
  canOpen,
  part,
}: {
  organisationId: string;
  name: string;
  suspended: boolean;
  people: number;
  /** Only the master account can open a client's account. */
  canOpen: boolean;
  /** "open" is the header button; "status" is suspend or reactivate, for the danger zone. */
  part: "open" | "status";
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openAccount() {
    setBusy(true);
    setError(null);
    try {
      await consoleAction("open_account", { organisationId });
      resetToPath("/dashboard");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  }

  async function reactivate() {
    setBusy(true);
    setError(null);
    try {
      const r = await consoleAction("reactivate", { organisationId });
      toast({ title: r.message ?? "Reactivated." });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {part === "open" && canOpen && (
        <Button onClick={openAccount} disabled={busy} className={styles.withIcon}>
          <LogIn size={18} aria-hidden="true" />
          {busy ? "Opening…" : "Open account"}
        </Button>
      )}
      {part === "open" ? null : suspended ? (
        <Button variant="outline" onClick={reactivate} disabled={busy}>
          Reactivate
        </Button>
      ) : (
        <Button variant="destructive" onClick={() => setOpen(true)}>
          Suspend organisation
        </Button>
      )}
      <ReasonDialog
        open={open}
        onOpenChange={setOpen}
        title={`Suspend ${name}?`}
        description={`All ${people} ${people === 1 ? "person is" : "people are"} signed out and can't sign in until you reactivate the organisation. Their data is kept.`}
        placeholder="e.g. Unpaid since 1 Nov, client told on 20 Nov"
        confirmLabel="Suspend organisation"
        destructive
        onConfirm={async (reason) => {
          const r = await consoleAction("suspend", { organisationId, reason });
          toast({ title: r.message ?? "Suspended." });
          router.refresh();
        }}
      />
    </>
  );
}
