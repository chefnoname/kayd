import { toDateString } from "./utils";

/** Calendar months as "YYYY-MM". Dates are UTC, like toDateString(). */

export function currentMonth(): string {
  return toDateString().slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** First day of the month, and first day of the next one (exclusive end). */
export function monthRange(month: string): { from: string; before: string } {
  return { from: `${month}-01`, before: `${shiftMonth(month, 1)}-01` };
}

/** "December 2026" */
export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

/** A new entry's date: today in the current month, else the month's first day. */
export function defaultDateIn(month: string): string {
  return month === currentMonth() ? toDateString() : `${month}-01`;
}
