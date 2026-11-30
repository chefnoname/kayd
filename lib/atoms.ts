import { atom } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";
import { DEFAULT_DISPLAY_CURRENCY, isCurrency, type Currency } from "./display-currency";

export interface RateState {
  sendRate: number | null;
  receiveRate: number | null;
  timestamp: string | null;
}

/** Shared rate state — written by RateGateProvider + AppHeader polling, read by Sidebar + AppHeader. */
export const rateAtom = atom<RateState>({
  sendRate: null,
  receiveRate: null,
  timestamp: null,
});

export interface AttentionAgent {
  id: string;
  name: string;
  balance_usd: number;
}

export interface AttentionOffice {
  id: string;
  name: string;
  cash_held_gbp: number;
  /** null = no collection has ever been logged */
  days: number | null;
}

export interface AttentionState {
  /** Active agents with a balance above zero. */
  owingCount: number;
  /** Active agents at or above the uncollected-balance threshold. */
  highBalanceAgents: AttentionAgent[];
  /** Offices whose last collection is overdue (red status). */
  overdueOffices: AttentionOffice[];
  loaded: boolean;
}

/** Things that need action today — written by AppHeader, read by Sidebar + dashboard. */
export const attentionAtom = atom<AttentionState>({
  owingCount: 0,
  highBalanceAgents: [],
  overdueOffices: [],
  loaded: false,
});

/**
 * Pound/dollar display switch. Display only: stored values, inputs and
 * calculations keep their native currency. Persisted per browser in
 * localStorage; read after mount (jotai's default), so the server render and
 * first client render both use the default and hydration stays consistent.
 */
const displayCurrencyStorage = createJSONStorage<Currency>(() => {
  // Guard every access: storage can be missing (SSR) or throw (private mode).
  const noop = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };
  if (typeof window === "undefined") return noop;
  try {
    return window.localStorage;
  } catch {
    return noop;
  }
});

const rawDisplayCurrencyAtom = atomWithStorage<Currency>(
  "kayd.displayCurrency",
  DEFAULT_DISPLAY_CURRENCY,
  displayCurrencyStorage
);

/** Validated view of the stored choice (ignores junk in localStorage). */
export const displayCurrencyAtom = atom(
  (get) => {
    const v = get(rawDisplayCurrencyAtom);
    return isCurrency(v) ? v : DEFAULT_DISPLAY_CURRENCY;
  },
  (_get, set, next: Currency) => set(rawDisplayCurrencyAtom, next)
);
