/**
 * Display-currency helpers (pound/dollar switch).
 *
 * DISPLAY ONLY. Nothing here is used for stored values, inputs or
 * calculations: callers pass the amount in its native currency (the currency
 * it is stored in) and get back what to show in the user's chosen display
 * currency.
 *
 * The rate is today's receive rate (rate_entries.receive_rate, mirrored to
 * daily_rates.gbp_to_usd): US dollars per pound. So
 *   GBP = USD / rate     and     USD = GBP × rate.
 *
 * A converted figure is an estimate at today's rate, not a historical figure,
 * so the result carries `estimated: true` whenever a conversion happened.
 */

import { formatCurrency, toDateString } from "./utils";

export type Currency = "GBP" | "USD";

export const DEFAULT_DISPLAY_CURRENCY: Currency = "GBP";

export const CURRENCY_SYMBOL: Record<Currency, string> = {
  GBP: "£",
  USD: "$",
};

export function otherCurrency(c: Currency): Currency {
  return c === "GBP" ? "USD" : "GBP";
}

export function isCurrency(value: unknown): value is Currency {
  return value === "GBP" || value === "USD";
}

/** A rate is usable only when it is a finite number above zero. */
export function isUsableRate(rate: number | null | undefined): rate is number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0;
}

/** Round to 2 dp, half away from zero, never returning -0. */
export function roundMoney(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  const r = (Math.sign(amount) * Math.round((Math.abs(amount) + Number.EPSILON) * 100)) / 100;
  return r === 0 ? 0 : r;
}

/**
 * Today's conversion rate from the header's rate state, or null when there is
 * none for today (not entered yet, invalid, or left over from a previous day
 * in a tab that stayed open past midnight).
 */
export function todaysRate(
  state: { receiveRate: number | null; timestamp: string | null },
  today: string = toDateString()
): number | null {
  if (!isUsableRate(state.receiveRate)) return null;
  if (state.timestamp && state.timestamp.slice(0, 10) !== today) return null;
  return state.receiveRate;
}

export interface DisplayAmount {
  amount: number;
  /** The currency actually shown. Falls back to the native one with no rate. */
  currency: Currency;
  /** True when the figure was converted at today's rate. */
  estimated: boolean;
}

export interface DisplayOptions {
  /**
   * Stored equivalents for this row, e.g. `{ USD: amount_usd_equivalent }` on
   * an agent deposit. Used in preference to converting at today's rate.
   */
  known?: Partial<Record<Currency, number | null | undefined>>;
}

/**
 * Work out what to show for an amount stored in `native`.
 *
 * - Same currency as the display: shown as stored.
 * - A stored equivalent in the display currency exists: shown as stored.
 * - No usable rate: shown in its native currency (never a wrong number).
 * - Otherwise converted at today's rate and flagged as an estimate.
 */
export function toDisplayAmount(
  amount: number,
  native: Currency,
  display: Currency,
  rate: number | null | undefined,
  opts: DisplayOptions = {}
): DisplayAmount {
  if (display === native) {
    return { amount: roundMoney(amount), currency: native, estimated: false };
  }
  const stored = opts.known?.[display];
  if (typeof stored === "number" && Number.isFinite(stored)) {
    return { amount: roundMoney(stored), currency: display, estimated: false };
  }
  if (!isUsableRate(rate) || !Number.isFinite(amount)) {
    return { amount: roundMoney(amount), currency: native, estimated: false };
  }
  const converted = native === "USD" ? amount / rate : amount * rate;
  return { amount: roundMoney(converted), currency: display, estimated: true };
}

export interface FormatOptions extends DisplayOptions {
  /** Prefix positive amounts with "+" (for gains/changes). */
  signed?: boolean;
}

function formatShown(shown: DisplayAmount, signed?: boolean): string {
  const text = formatCurrency(shown.amount, shown.currency);
  return signed && shown.amount > 0 ? `+${text}` : text;
}

/** Format an amount for display. See `toDisplayAmount` for the rules. */
export function formatDisplayMoney(
  amount: number,
  native: Currency,
  display: Currency,
  rate: number | null | undefined,
  opts: FormatOptions = {}
): string {
  return formatShown(toDisplayAmount(amount, native, display, rate, opts), opts.signed);
}

/**
 * The same amount in the *other* currency from the one the primary display
 * shows, for a secondary column or note. Null when that would need a rate
 * and there is none.
 */
export function formatSecondaryMoney(
  amount: number,
  native: Currency,
  display: Currency,
  rate: number | null | undefined,
  opts: FormatOptions = {}
): string | null {
  const primary = toDisplayAmount(amount, native, display, rate, opts);
  const target = otherCurrency(primary.currency);
  const shown = toDisplayAmount(amount, native, target, rate, opts);
  if (shown.currency !== target) return null;
  return formatShown(shown, opts.signed);
}
