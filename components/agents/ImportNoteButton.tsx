"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle } from "lucide-react";
import styles from "./ImportNoteButton.module.css";

const GAP = 6;
const EDGE = 8;
const MAX_WIDTH = 280;

interface Position {
  left: number;
  top?: number;
  bottom?: number;
}

/**
 * Small "?" next to an agent's name when the agent has an open import
 * question. Hover (mouse), keyboard focus or a tap shows the note; Escape,
 * a second tap/click, or tapping elsewhere hides it. The note is drawn in a
 * portal with fixed positioning, so it is never clipped by the scrolling
 * table and never changes the row's size.
 */
export function ImportNoteButton({ note }: { note: string }) {
  const id = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<Position | null>(null);
  const open = hover || focused || pinned;

  const close = useCallback(() => {
    setHover(false);
    setFocused(false);
    setPinned(false);
  }, []);

  // Place the note under the button (above it near the bottom of the screen).
  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(MAX_WIDTH, vw - EDGE * 2);
      const left = Math.max(EDGE, Math.min(r.left - 10, vw - width - EDGE));
      setPos(
        r.bottom + 120 > vh
          ? { left, bottom: vh - r.top + GAP }
          : { left, top: r.bottom + GAP }
      );
    };
    place();
    // The page or table scrolling would leave the note behind: hide it.
    const onScroll = () => close();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    const onPointerDown = (e: PointerEvent) => {
      if (!btnRef.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, close]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={styles.button}
        aria-label="Question about this agent"
        aria-describedby={id}
        aria-expanded={open}
        onPointerEnter={(e) => {
          if (e.pointerType === "mouse") setHover(true);
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setHover(false);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => close()}
        onClick={(e) => {
          // The row behind opens the agent; this button only shows the note.
          e.stopPropagation();
          if (pinned) close();
          else setPinned(true);
        }}
        onKeyDown={(e) => {
          // Enter/Space toggle the note, not the row.
          if (e.key === "Enter" || e.key === " ") e.stopPropagation();
        }}
      >
        <HelpCircle size={15} aria-hidden />
      </button>
      {/* Always present for screen readers, whether or not the note is shown. */}
      <span id={id} className={styles.srOnly}>
        {note}
      </span>
      {open &&
        pos &&
        createPortal(
          <div
            aria-hidden
            data-import-note-tooltip
            className={styles.tooltip}
            style={{ ...pos, maxWidth: Math.min(MAX_WIDTH, window.innerWidth - EDGE * 2) }}
          >
            {note}
          </div>,
          document.body
        )}
    </>
  );
}
