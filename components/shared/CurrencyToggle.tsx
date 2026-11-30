"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useMoney } from "@/lib/use-money";
import { CURRENCY_SYMBOL, type Currency } from "@/lib/display-currency";
import { Skeleton, SkeletonText } from "./Skeleton";
import styles from "./CurrencyToggle.module.css";

const OPTIONS: { value: Currency; label: string }[] = [
  { value: "GBP", label: "pounds" },
  { value: "USD", label: "US dollars" },
];

/**
 * The saved choice is read from localStorage just after the first mount, so
 * the very first render always shows the default. Until that has happened the
 * thumb stays hidden (no flash of the wrong option) and it never slides into
 * place: it simply appears where the saved choice puts it. Module level so
 * later mounts (navigating between pages) show the thumb immediately.
 */
let choiceRestored = false;

/**
 * Pound/dollar display switch shown next to a page title: a two-option
 * segmented control (a radio group) whose thumb slides between £ and $.
 * Display only: amounts are converted at today's receive rate; nothing stored
 * changes. Disabled (amounts stay in their own currency) when there is no
 * rate today.
 */
export function CurrencyToggle() {
  const { display, setDisplay, rate, canConvert } = useMoney();
  const hintId = useId();
  const [restored, setRestored] = useState(choiceRestored);
  // Sliding starts a frame after the thumb first appears, so restoring the
  // saved choice is never animated.
  const [animate, setAnimate] = useState(choiceRestored);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Runs after jotai has mounted the stored atom (useMoney subscribes first),
  // so the re-render that applies the saved choice also reveals the thumb.
  useEffect(() => {
    choiceRestored = true;
    setRestored(true);
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setAnimate(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, []);

  const hint = rate !== null ? `At today's rate ${rate.toFixed(4)}` : "No rate today";
  const explanation =
    rate !== null
      ? `Amounts are shown in ${display === "GBP" ? "pounds" : "US dollars"}. ` +
        `Anything recorded in the other currency is converted at today's receive rate ` +
        `(${rate.toFixed(4)} USD per GBP), so older figures are estimates at today's rate, ` +
        `not the rate on the day. Nothing stored is changed.`
      : "Today's rate has not been set, so amounts are shown in the currency they were recorded in.";

  function choose(index: number) {
    const i = (index + OPTIONS.length) % OPTIONS.length;
    setDisplay(OPTIONS[i].value);
    optionRefs.current[i]?.focus();
  }

  // Radio-group keyboard model: arrows move the selection (and focus) and
  // wrap; Home/End jump to the ends. Tab enters and leaves the group once.
  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        e.preventDefault();
        choose(index + 1);
        break;
      case "ArrowLeft":
      case "ArrowUp":
        e.preventDefault();
        choose(index - 1);
        break;
      case "Home":
        e.preventDefault();
        choose(0);
        break;
      case "End":
        e.preventDefault();
        choose(OPTIONS.length - 1);
        break;
    }
  }

  return (
    <div className={styles.wrap} title={explanation}>
      <div
        className={styles.group}
        role="radiogroup"
        aria-label="Display currency"
        aria-describedby={hintId}
        aria-disabled={!canConvert || undefined}
        data-selected={canConvert ? display : "none"}
        data-ready={restored ? "" : undefined}
        data-animate={animate ? "" : undefined}
      >
        <span className={styles.thumb} aria-hidden />
        {OPTIONS.map((o, i) => {
          const active = canConvert && display === o.value;
          return (
            <button
              key={o.value}
              ref={(el) => {
                optionRefs.current[i] = el;
              }}
              type="button"
              role="radio"
              className={`${styles.option} ${active ? styles.active : ""}`}
              aria-checked={active}
              aria-label={`Show amounts in ${o.label}`}
              tabIndex={active || !canConvert ? 0 : -1}
              disabled={!canConvert}
              onClick={() => setDisplay(o.value)}
              onKeyDown={(e) => onKeyDown(e, i)}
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

/** Same footprint as <CurrencyToggle>, for page-level loading skeletons. */
export function CurrencyToggleSkeleton() {
  return (
    <div className={styles.wrap} aria-hidden>
      <Skeleton radius="pill" className={styles.groupPlaceholder} />
      <span className={styles.hint}>
        <SkeletonText inline width="8.5rem" />
      </span>
    </div>
  );
}
