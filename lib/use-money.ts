"use client";

import { useMemo } from "react";
import { useAtom, useAtomValue } from "jotai";
import { displayCurrencyAtom, rateAtom } from "./atoms";
import {
  formatDisplayMoney,
  formatSecondaryMoney,
  todaysRate,
  toDisplayAmount,
  type Currency,
  type FormatOptions,
} from "./display-currency";

/**
 * The pound/dollar display switch for components. Every page that shows money
 * uses this so they all behave the same way.
 *
 * `format(amount, native)` takes the amount in the currency it is stored in.
 * Never pass an already-converted figure.
 */
export function useMoney() {
  const [display, setDisplay] = useAtom(displayCurrencyAtom);
  const rateState = useAtomValue(rateAtom);
  const rate = todaysRate(rateState);

  return useMemo(
    () => ({
      /** The currency the user chose. */
      display,
      setDisplay,
      /** Today's receive rate (USD per GBP), or null when there is none. */
      rate,
      canConvert: rate !== null,
      /** Format in the display currency (native when there is no rate). */
      format: (amount: number, native: Currency, opts?: FormatOptions) =>
        formatDisplayMoney(amount, native, display, rate, opts),
      /** Same amount in the other currency, or null if it needs a missing rate. */
      secondary: (amount: number, native: Currency, opts?: FormatOptions) =>
        formatSecondaryMoney(amount, native, display, rate, opts),
      /** The currency an amount stored in `native` is actually shown in. */
      shownCurrency: (native: Currency): Currency =>
        toDisplayAmount(0, native, display, rate).currency,
    }),
    [display, setDisplay, rate]
  );
}
