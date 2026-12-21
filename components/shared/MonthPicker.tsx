"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { monthLabel, shiftMonth } from "@/lib/month";
import styles from "./MonthPicker.module.css";

/** Previous month / "December 2026" / next month. */
export function MonthPicker({
  month,
  onChange,
}: {
  month: string;
  onChange: (month: string) => void;
}) {
  return (
    <div className={styles.wrap} role="group" aria-label="Month">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label="Previous month"
        onClick={() => onChange(shiftMonth(month, -1))}
      >
        <ChevronLeft size={16} aria-hidden />
      </Button>
      <span className={styles.label} aria-live="polite">
        {monthLabel(month)}
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label="Next month"
        onClick={() => onChange(shiftMonth(month, 1))}
      >
        <ChevronRight size={16} aria-hidden />
      </Button>
    </div>
  );
}
