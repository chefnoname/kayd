"use client";

import { useId } from "react";
import { useMoney } from "@/lib/use-money";
import { CURRENCY_SYMBOL, type Currency } from "@/lib/display-currency";
import styles from "./CurrencyToggle.module.css";

const OPTIONS: { value: Currency; label: string }[] = [
  { value: "GBP", label: "pounds" },
  { value: "USD", label: "US dollars" },
];

/**
 * Pound/dollar display switch shown next to a page title. Display only:
 * amounts are converted at today's receive rate; nothing stored changes.
 * Disabled (amounts stay in their own currency) when there is no rate today.
 */
export function CurrencyToggle() {
  const { display, setDisplay, rate, canConvert } = useMoney();
  const hintId = useId();

  const hint = rate !== null ? `At today's rate ${rate.toFixed(4)}` : "No rate today";
  const explanation =
    rate !== null
      ? `Amounts are shown in ${display === "GBP" ? "pounds" : "US dollars"}. ` +
        `Anything recorded in the other currency is converted at today's receive rate ` +
        `(${rate.toFixed(4)} USD per GBP), so older figures are estimates at today's rate, ` +
        `not the rate on the day. Nothing stored is changed.`
      : "Today's rate has not been set, so amounts are shown in the currency they were recorded in.";

  return (
    <div className={styles.wrap} title={explanation}>
      <div
        className={styles.group}
        role="group"
        aria-label="Display currency"
        aria-describedby={hintId}
      >
        {OPTIONS.map((o) => {
          const active = canConvert && display === o.value;
          return (
            <button
              key={o.value}
              type="button"
              className={`${styles.option} ${active ? styles.active : ""}`}
              aria-pressed={active}
              aria-label={`Show amounts in ${o.label}`}
              disabled={!canConvert}
              onClick={() => setDisplay(o.value)}
            >
              {CURRENCY_SYMBOL[o.value]}
            </button>
          );
        })}
      </div>
      <span id={hintId} className={styles.hint}>
        {hint}
        <span className={styles.srOnly}>. {explanation}</span>
      </span>
    </div>
  );
}
