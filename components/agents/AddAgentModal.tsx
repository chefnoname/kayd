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
import { mergeCustomValues, type CustomColumn } from "./agentTableModel";
import { CustomColumnFields } from "./CustomColumnFields";
import type { CollectionCompany } from "./types";
import styles from "./AgentModal.module.css";

interface AddAgentModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
  /** The organisation's own columns (empty until migration 025 is applied). */
  customColumns?: CustomColumn[];
}

export function AddAgentModal({
  open,
  onOpenChange,
  onCreated,
  customColumns = [],
}: AddAgentModalProps) {
  const [customValues, setCustomValues] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [city, setCity] = useState("");
  const [phone, setPhone] = useState("");
  const [balance, setBalance] = useState("0");
  const [collectionCompanyId, setCollectionCompanyId] = useState("");
  const [companies, setCompanies] = useState<CollectionCompany[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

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

  function reset() {
    setName("");
    setCode("");
    setCity("");
    setCustomValues({});
    setPhone("");
    setBalance("0");
    setCollectionCompanyId("");
    setError(null);
    setSaving(false);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedCity = city.trim();
    const trimmedCode = code.trim();
    const numericBalance = Number(balance);

    if (!trimmedName) return setError("Name is required.");
    if (!Number.isFinite(numericBalance) || numericBalance < 0) {
      return setError("Opening balance must be 0 or greater.");
    }

    setSaving(true);
    const supabase = createClient();
    const orgId = await getOrganisationId();
    if (!orgId) {
      setSaving(false);
      return setError("Your account is not attached to an organisation.");
    }
    const { error: insertError } = await supabase.from("agents").insert({
      organisation_id: orgId,
      name: trimmedName,
      code: trimmedCode || null,
      city: trimmedCity || null,
      phone: phone.trim() || null,
      balance_usd: numericBalance,
      status: "active",
      collection_company_id: collectionCompanyId || null,
      ...(customColumns.length
        ? { custom_values: mergeCustomValues({}, customColumns, customValues) }
        : {}),
    });
    setSaving(false);

    if (insertError) {
      setError(agentSaveErrorMessage(insertError));
      return;
    }

    reset();
    onOpenChange(false);
    onCreated();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add agent</DialogTitle>
          <DialogDescription>
            Add a new agent to the network.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={onSubmit} className={styles.form}>
          <div className={styles.field}>
            <Label htmlFor="agent-name">Agent name</Label>
            <Input
              id="agent-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className={styles.field}>
            <Label htmlFor="agent-code">Agent code (optional)</Label>
            <Input
              id="agent-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. UKGLW"
              autoCapitalize="characters"
              spellCheck={false}
            />
          </div>
          <div className={styles.field}>
            <Label htmlFor="agent-city">City (optional)</Label>
            <Input
              id="agent-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
            />
          </div>
          <CustomColumnFields
            idPrefix="agent"
            columns={customColumns}
            values={customValues}
            onChange={setCustomValues}
          />
          <div className={styles.field}>
            <Label htmlFor="agent-phone">Phone</Label>
            <Input
              id="agent-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <Label htmlFor="agent-balance">Opening Balance (USD)</Label>
            <Input
              id="agent-balance"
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
            <Label htmlFor="agent-company">Collection Company</Label>
            <select
              id="agent-company"
              className={styles.select}
              value={collectionCompanyId}
              onChange={(e) => setCollectionCompanyId(e.target.value)}
            >
              <option value="">
                {companies.length === 0
                  ? "No companies — add one below"
                  : "Select collection company (optional)"}
              </option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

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
              {saving ? "Saving…" : "Add agent"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
