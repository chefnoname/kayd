"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  ALWAYS_VISIBLE_COLUMN_ID,
  BUILTIN_LABELS,
  COLUMN_LABEL_MAX,
  MAX_CUSTOM_COLUMNS,
  columnLabelError,
  customColId,
  isCustomColId,
  type BuiltinColumnId,
  type CustomColumn,
  type TableLayout,
} from "./agentTableModel";
import styles from "./ColumnDialogs.module.css";

// ── Add column ─────────────────────────────────────────────────────────────

export function AddColumnDialog({
  open,
  onOpenChange,
  columns,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: CustomColumn[];
  onAdd: (label: string) => void;
}) {
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  const full = columns.length >= MAX_CUSTOM_COLUMNS;

  useEffect(() => {
    if (open) {
      setLabel("");
      setError(null);
    }
  }, [open]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (full) return setError(`You can have at most ${MAX_CUSTOM_COLUMNS} extra columns.`);
    const err = columnLabelError(label, columns.map((c) => c.label));
    if (err) return setError(err);
    onAdd(label.trim());
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a column</DialogTitle>
          <DialogDescription>
            A text column for every agent, for example Location. Everyone in your
            organisation sees it once you save.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className={styles.form} noValidate>
          <div className={styles.field}>
            <Label htmlFor="new-column-label">Column name</Label>
            <Input
              id="new-column-label"
              value={label}
              maxLength={COLUMN_LABEL_MAX}
              placeholder="e.g. Location"
              autoComplete="off"
              aria-invalid={!!error}
              aria-describedby={error ? "new-column-error" : undefined}
              onChange={(e) => {
                setLabel(e.target.value);
                setError(null);
              }}
              disabled={full}
              autoFocus
            />
            <span className={styles.hint}>
              {full
                ? `You already have ${MAX_CUSTOM_COLUMNS} extra columns, the most allowed.`
                : `Up to ${COLUMN_LABEL_MAX} characters. ${columns.length} of ${MAX_CUSTOM_COLUMNS} extra columns used.`}
            </span>
          </div>
          {error && (
            <Alert variant="destructive" id="new-column-error" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={full}>
              Add column
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Manage columns ─────────────────────────────────────────────────────────

function RenameField({
  column,
  others,
  onRename,
}: {
  column: CustomColumn;
  others: string[];
  onRename: (label: string) => void;
}) {
  const [value, setValue] = useState(column.label);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setValue(column.label), [column.label]);
  const inputId = `rename-${column.id}`;

  function commit() {
    if (value.trim() === column.label) {
      setValue(column.label);
      setError(null);
      return;
    }
    const err = columnLabelError(value, others);
    if (err) return setError(err);
    setError(null);
    onRename(value.trim());
  }

  return (
    <div className={styles.renameWrap}>
      <Input
        id={inputId}
        aria-label={`Name of the ${column.label} column`}
        value={value}
        maxLength={COLUMN_LABEL_MAX}
        className={styles.renameInput}
        aria-invalid={!!error}
        onChange={(e) => {
          setValue(e.target.value);
          setError(null);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
          if (e.key === "Escape" && value !== column.label) {
            e.preventDefault();
            e.stopPropagation();
            setValue(column.label);
            setError(null);
          }
        }}
      />
      {error && (
        <span className={styles.fieldError} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export function ManageColumnsDialog({
  open,
  onOpenChange,
  columns,
  layout,
  onLayoutChange,
  onRename,
  onDelete,
  canEditColumns,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: CustomColumn[];
  layout: TableLayout;
  onLayoutChange: (layout: TableLayout) => void;
  onRename: (id: string, label: string) => void;
  onDelete: (id: string) => void;
  /** False until migration 025 is applied. */
  canEditColumns: boolean;
}) {
  const [confirming, setConfirming] = useState<CustomColumn | null>(null);
  useEffect(() => {
    if (!open) setConfirming(null);
  }, [open]);

  const labelOf = (colId: string) =>
    isCustomColId(colId)
      ? columns.find((c) => customColId(c.id) === colId)?.label ?? ""
      : BUILTIN_LABELS[colId as BuiltinColumnId];

  function toggle(colId: string, visible: boolean) {
    const hidden = visible ? layout.hidden.filter((h) => h !== colId) : [...layout.hidden, colId];
    onLayoutChange({ ...layout, hidden });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Manage columns</DialogTitle>
          <DialogDescription>
            Show or hide columns{canEditColumns ? ", and rename or delete the ones you added" : ""}.
            Drag a column header in the table to move it. Changes are saved with
            &ldquo;Save changes&rdquo;.
          </DialogDescription>
        </DialogHeader>

        {confirming ? (
          <div className={styles.confirm} role="alertdialog" aria-labelledby="confirm-delete-title">
            <p id="confirm-delete-title" className={styles.confirmTitle}>
              Delete the &ldquo;{confirming.label}&rdquo; column?
            </p>
            <p className={styles.confirmText}>
              The values for all agents in this column will be removed when you save.
              This cannot be undone after saving.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirming(null)} autoFocus>
                Keep column
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => {
                  onDelete(confirming.id);
                  setConfirming(null);
                }}
              >
                Delete column
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <>
            <ul className={styles.list} aria-label="Columns">
              {layout.order.map((colId) => {
                const label = labelOf(colId);
                const custom = isCustomColId(colId);
                const column = custom ? columns.find((c) => customColId(c.id) === colId) : undefined;
                const locked = colId === ALWAYS_VISIBLE_COLUMN_ID;
                const visible = !layout.hidden.includes(colId);
                const checkboxId = `show-${colId}`;
                return (
                  <li key={colId} className={styles.item}>
                    <input
                      id={checkboxId}
                      type="checkbox"
                      className={styles.checkbox}
                      checked={visible}
                      disabled={locked}
                      onChange={(e) => toggle(colId, e.target.checked)}
                      aria-label={`Show the ${label} column`}
                    />
                    {custom && column && canEditColumns ? (
                      <>
                        <RenameField
                          column={column}
                          others={columns.filter((c) => c.id !== column.id).map((c) => c.label)}
                          onRename={(l) => onRename(column.id, l)}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className={styles.delete}
                          aria-label={`Delete the ${column.label} column`}
                          onClick={() => setConfirming(column)}
                        >
                          <Trash2 size={15} aria-hidden />
                        </Button>
                      </>
                    ) : (
                      <label htmlFor={checkboxId} className={styles.itemLabel}>
                        {label}
                        {locked && <span className={styles.tag}>Always shown</span>}
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
            <DialogFooter>
              <Button type="button" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

