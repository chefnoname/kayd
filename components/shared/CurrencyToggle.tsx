"use client";

import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { useMoney } from "@/lib/use-money";
import { CURRENCY_SYMBOL, type Currency } from "@/lib/display-currency";
import { Skeleton, SkeletonText } from "./Skeleton";
import styles from "./CurrencyToggle.module.css";

const SEGMENTS: Currency[] = ["GBP", "USD"];

/**
 * The saved choice is read from localStorage just after the first mount, so
 * the very first render always shows the default. Until that has happened the
 * thumb stays hidden (no flash of the wrong option) and it never slides into
 * place: it simply appears where the saved choice puts it. Module level so
 * later mounts (navigating between pages) show the thumb immediately.
 */
let choiceRestored = false;

/**
 * Pound/dollar display switch shown next to a page title: a pill with £ and $
 * and a thumb that slides between them.
 *
 * Clicking anywhere on it (either side, the selected one included, or the
 * padding between) flips it to the other currency, so it is ONE button with
 * role="switch": "Show amounts in dollars", checked = dollars, unchecked =
 * pounds. A radio group would be wrong here: clicking a checked radio must not
 * change the selection. The £ and $ labels are decoration for sighted users
 * (aria-hidden); the switch's name and checked state carry the meaning.
 *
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

  function flip() {
    setDisplay(display === "USD" ? "GBP" : "USD");
  }

  // Space and Enter flip through the button's own click. The arrow keys flip
  // too (with two options, moving either way lands on the other one, as the
  // old radio group did); Home / End pick pounds / dollars.
  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
      case "ArrowLeft":
      case "ArrowUp":
        e.preventDefault();
        flip();
        break;
      case "Home":
        e.preventDefault();
        setDisplay("GBP");
        break;
      case "End":
        e.preventDefault();
        setDisplay("USD");
        break;
    }
  }

  return (
    <div className={styles.wrap} title={explanation}>
      <button
        type="button"
        role="switch"
        className={styles.group}
        aria-checked={canConvert && display === "USD"}
        aria-label="Show amounts in dollars"
        aria-describedby={hintId}
        disabled={!canConvert}
        data-selected={canConvert ? display : "none"}
        data-ready={restored ? "" : undefined}
        data-animate={animate ? "" : undefined}
        onClick={flip}
        onKeyDown={onKeyDown}
      >
        <span className={styles.thumb} aria-hidden />
        {SEGMENTS.map((c) => (
          <span
            key={c}
            aria-hidden
            className={`${styles.option} ${canConvert && display === c ? styles.active : ""}`}
          >
            {CURRENCY_SYMBOL[c]}
          </span>
        ))}
      </button>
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
