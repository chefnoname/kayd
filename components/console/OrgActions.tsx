"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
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
}: {
  organisationId: string;
  name: string;
  suspended: boolean;
  people: number;
  /** Only the master account can open a client's account. */
  canOpen: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      {canOpen && <Button onClick={() => setOpening(true)}>Open account</Button>}
      <ReasonDialog
        open={opening}
        onOpenChange={setOpening}
        title={`Open ${name}?`}
        description="You will see everything this client's admin sees, including amounts, and you can change their records. It stays open until you close it, for up to 8 hours. Your name, your reason and every change you make are logged, and the client's admin sees them in their Kayd access list."
        placeholder="e.g. Fair-use check for December, or client reported a wrong End of Day total"
        confirmLabel="Open account"
        minLength={10}
        onConfirm={async (reason) => {
          await consoleAction("open_account", { organisationId, reason });
          resetToPath("/dashboard");
        }}
      />
      {suspended ? (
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
        description={`All ${people} ${people === 1 ? "person is" : "people are"} signed out and can't sign in until you reactivate the organisation. Their data is kept. The client's admin will see this in their Kayd access list.`}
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
