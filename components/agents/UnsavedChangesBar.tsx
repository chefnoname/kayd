"use client";

import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Problem } from "./agentTableModel";
import styles from "./UnsavedChangesBar.module.css";

/**
 * Sticky bar under the Agents table while there are staged changes:
 * "You have unsaved changes (N)" with Save changes / Discard, plus whatever
 * blocks saving (duplicate code, empty name) or the server's error.
 */
export function UnsavedChangesBar({
  count,
  problems,
  error,
  saving,
  onSave,
  onDiscard,
}: {
  count: number;
  problems: Problem[];
  error: string | null;
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
}) {
  if (count === 0 && !error) return null;
  const message = error ?? (problems.length ? problems[0].message : null);
  const more = !error && problems.length > 1 ? problems.length - 1 : 0;

  return (
    <div className={styles.bar} role="region" aria-label="Unsaved changes">
      <div className={styles.text}>
        <span className={styles.count} aria-live="polite">
          You have unsaved changes ({count})
        </span>
        <span className={styles.problem} role="alert">
          {message && (
            <>
              <AlertCircle size={15} aria-hidden className={styles.problemIcon} />
              <span>
                {message}
                {more > 0 && ` (and ${more} more)`}
              </span>
            </>
          )}
        </span>
      </div>
      <div className={styles.actions}>
        <Button type="button" variant="outline" onClick={onDiscard} disabled={saving}>
          Discard
        </Button>
        <Button type="button" onClick={onSave} disabled={saving || problems.length > 0}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </div>
  );
}
