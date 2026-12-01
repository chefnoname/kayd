"use client";

import { useEffect, useState } from "react";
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
import { createClient } from "@/lib/supabase";
import { getOrganisationId } from "@/lib/org";
import { agentSaveErrorMessage } from "./agentForm";
import { importNoteOf } from "./importQuestions";
import { mergeCustomValues, type CustomColumn } from "./agentTableModel";
import { CustomColumnFields } from "./CustomColumnFields";
import type { Agent, CollectionCompany } from "./types";
import styles from "./AgentModal.module.css";

interface EditAgentModalProps {
  agent: Agent | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
  /** The organisation's own columns (empty until migration 025 is applied). */
  customColumns?: CustomColumn[];
}

export function EditAgentModal({
  agent,
  open,
  onOpenChange,
  onSaved,
  customColumns = [],
}: EditAgentModalProps) {
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [balance, setBalance] = useState("0");
  const [active, setActive] = useState(true);
  const [resolveNote, setResolveNote] = useState(false);
  const [collectionCompanyId, setCollectionCompanyId] = useState("");
  const [companies, setCompanies] = useState<CollectionCompany[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!agent) return;
    setName(agent.name);
    setCode(agent.code ?? "");
    setCity(agent.city ?? "");
    setCustomValues({ ...(agent.custom_values ?? {}) });
    setResolveNote(false);
    setPhone(agent.phone ?? "");
    setBalance(String(agent.balance_usd));
    setActive(agent.status === "active");
    setCollectionCompanyId(agent.collection_company_id ?? "");
    setError(null);
  }, [agent]);

  useEffect(() => {
    if (!open) return;
    (async () => {
      const supabase = createClient();
      const orgId = await getOrganisationId();
      if (!orgId) return;
      const { data } = await supabase
        .from("collection_companies")
        .select("id, name")
        .eq("organisation_id", orgId)
        .order("name");
      setCompanies(data ?? []);
    })();
  }, [open]);

  const importNote = agent ? importNoteOf(agent) : null;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!agent) return;
    setError(null);

    const trimmedName = name.trim();
    const trimmedCity = city.trim();
    const trimmedCode = code.trim();
    const numericBalance = Number(balance);

    if (!trimmedName) return setError("Name is required.");
    if (!Number.isFinite(numericBalance) || numericBalance < 0) {
      return setError("Balance must be 0 or greater.");
    }

    setSaving(true);
    const supabase = createClient();
    const orgId = await getOrganisationId();
    if (!orgId) {
      setSaving(false);
      return setError("Your account is not attached to an organisation.");
    }
    const { error: updateError } = await supabase
      .from("agents")
      .update({
        name: trimmedName,
        code: trimmedCode || null,
        city: trimmedCity || null,
        phone: phone.trim() || null,
        balance_usd: numericBalance,
        status: active ? "active" : "inactive",
        collection_company_id: collectionCompanyId || null,
        ...(resolveNote ? { import_note: null } : {}),
        ...(customColumns.length
          ? { custom_values: mergeCustomValues(agent.custom_values, customColumns, customValues) }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("organisation_id", orgId)
      .eq("id", agent.id);
    setSaving(false);

    if (updateError) {
      setError(agentSaveErrorMessage(updateError));
      return;
    }

    onOpenChange(false);
    onSaved();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit agent</DialogTitle>
          <DialogDescription>
            Update this agent's details or change their status.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className={styles.form}>
          <div className={styles.field}>
            <Label htmlFor="edit-name">Agent name</Label>
            <Input
              id="edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div className={styles.field}>
            <Label htmlFor="edit-code">Agent code (optional)</Label>
            <Input
              id="edit-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. UKGLW"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </div>
          <div className={styles.field}>
            <Label htmlFor="edit-city">City (optional)</Label>
            <Input
              id="edit-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </div>
          <CustomColumnFields
            idPrefix="edit"
            columns={customColumns}
            values={customValues}
            onChange={setCustomValues}
          />
          <div className={styles.field}>
            <Label htmlFor="edit-phone">Phone</Label>
            <Input
              id="edit-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <Label htmlFor="edit-balance">Balance (USD)</Label>
            <Input
              id="edit-balance"
              type="number"
              min="0"
              step="0.01"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
              onFocus={() => { if (balance === "0") setBalance(""); }}
              onBlur={() => { if (balance === "") setBalance("0"); }}
              required
            />
          </div>

          <div className={styles.field}>
            <Label htmlFor="edit-company">Collection Company</Label>
            <select
              id="edit-company"
              className={styles.select}
              value={collectionCompanyId}
              onChange={(e) => setCollectionCompanyId(e.target.value)}
            >
              <option value="">
                {companies.length === 0
                  ? "No companies — add one on Agents page"
                  : "None (optional)"}
              </option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {importNote && (
            <label className={`${styles.toggle} ${styles.noteToggle}`}>
              <input
                type="checkbox"
                checked={resolveNote}
                onChange={(e) => setResolveNote(e.target.checked)}
              />
              <span>Mark question as resolved</span>
              <span className={styles.toggleHint}>{importNote}</span>
            </label>
          )}

          <label className={styles.toggle}>
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            <span>Active</span>
            <span className={styles.toggleHint}>
              {active
                ? "Agent is active and counted in totals."
                : "Inactive agents are greyed out and excluded from In-Debt filter."}
            </span>
          </label>

          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
