export type ExpenseDirection = "in" | "out";

/** One row of public.expenses (pounds). */
export interface Expense {
  id: string;
  direction: ExpenseDirection;
  category: string;
  description: string | null;
  amount_gbp: number;
  date: string;
  created_at: string;
}

/** Suggested categories; staff can type their own under "Other…". */
export const CATEGORIES: Record<ExpenseDirection, string[]> = {
  out: ["Rent", "Utility bills", "Salaries", "Insurance", "Travel", "Office supplies", "Tax"],
  in: ["Commission", "Loan or funding", "Refund"],
};
