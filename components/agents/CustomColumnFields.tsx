"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CUSTOM_VALUE_MAX, type CustomColumn } from "./agentTableModel";
import styles from "./AgentModal.module.css";

/** Optional text fields for the organisation's own Agents-table columns. */
export function CustomColumnFields({
  idPrefix,
  columns,
  values,
  onChange,
}: {
  idPrefix: string;
  columns: CustomColumn[];
  values: Record<string, string>;
  onChange: (values: Record<string, string>) => void;
}) {
  return (
    <>
      {columns.map((c) => {
        const id = `${idPrefix}-custom-${c.id}`;
        return (
          <div key={c.id} className={styles.field}>
            <Label htmlFor={id}>{c.label} (optional)</Label>
            <Input
              id={id}
              value={values[c.id] ?? ""}
              maxLength={CUSTOM_VALUE_MAX}
              onChange={(e) => onChange({ ...values, [c.id]: e.target.value })}
            />
          </div>
        );
      })}
    </>
  );
}
