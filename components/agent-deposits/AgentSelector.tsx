"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { agentMatchesQuery } from "@/lib/agent-search";
import { formatCurrency } from "@/lib/utils";
import type { AgentDepositAgent } from "./types";
import styles from "./AgentSelector.module.css";

interface AgentSelectorProps {
  agents: AgentDepositAgent[];
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}

function balanceText(balance: number): string {
  return balance < 0
    ? `${formatCurrency(-balance, "USD")} in credit`
    : `owes ${formatCurrency(balance, "USD")}`;
}

export function AgentSelector({
  agents,
  value,
  onChange,
  disabled,
}: AgentSelectorProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(
    () => agents.find((a) => a.id === value) ?? null,
    [agents, value]
  );

  const filtered = useMemo(() => {
    return agents.filter((a) => agentMatchesQuery(a, query));
  }, [agents, query]);

  // Close on outside click
  useEffect(() => {
    function handler(e: MouseEvent) {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    if (open) document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div className={styles.field}>
      <Label htmlFor="agent-trigger">Agent</Label>
      <div className={styles.wrap} ref={containerRef}>
        <button
          id="agent-trigger"
          type="button"
          className={styles.trigger}
          onClick={() => setOpen((v) => !v)}
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
        >
          <span className={selected ? styles.triggerValue : styles.placeholder}>
            {selected
              ? `${selected.name}${selected.code ? ` (${selected.code})` : ""} — ${balanceText(selected.balance_usd)}`
              : "Select an agent…"}
          </span>
          <ChevronDown size={16} className={styles.chev} aria-hidden />
        </button>

        {open && (
          <div className={styles.menu} role="listbox">
            <div className={styles.searchRow}>
              <Search size={14} className={styles.searchIcon} aria-hidden />
              <Input
                autoFocus
                placeholder="Search by name, code or city…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={styles.search}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className={styles.clear}
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            <ul className={styles.list}>
              {filtered.length === 0 && (
                <li className={styles.empty}>No matching agents.</li>
              )}
              {filtered.map((a) => {
                const active = a.id === value;
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`${styles.option} ${active ? styles.optionActive : ""}`}
                      onClick={() => {
                        onChange(a.id);
                        setOpen(false);
                        setQuery("");
                      }}
                    >
                      <span className={styles.optName}>
                        {a.name}
                        {a.code && <span className={styles.optCode}> {a.code}</span>}
                      </span>
                      <span className={styles.optMeta}>
                        {balanceText(a.balance_usd)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
