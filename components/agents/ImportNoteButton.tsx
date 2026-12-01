"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle } from "lucide-react";
import styles from "./ImportNoteButton.module.css";

const GAP = 6;
const EDGE = 8;
const MAX_WIDTH = 280;
/** Time to move the pointer from the "?" onto the note before it closes. */
const HOVER_GRACE_MS = 180;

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
 *
 * With `onResolve`, the note also has a "Mark as resolved" button (the same
 * as the Edit modal's checkbox). From the keyboard, Tab on the "?" moves into
 * the note; Tab, Shift+Tab or Escape there returns to the "?".
 */
export function ImportNoteButton({
  note,
  onResolve,
}: {
  note: string;
  onResolve?: () => void;
}) {
  const id = useId();
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const resolveRef = useRef<HTMLButtonElement>(null);
  const hoverTimer = useRef<number | null>(null);
  const skipFocusOpen = useRef(false);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [pos, setPos] = useState<Position | null>(null);
  const open = hover || focused || pinned;
  const interactive = !!onResolve;

  const close = useCallback(() => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    setHover(false);
    setFocused(false);
    setPinned(false);
  }, []);

  const hoverOn = useCallback(() => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    setHover(true);
  }, []);
  const hoverOff = useCallback(() => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    // A short grace period lets the pointer travel onto the note's button.
    hoverTimer.current = window.setTimeout(() => setHover(false), interactive ? HOVER_GRACE_MS : 0);
  }, [interactive]);

  useEffect(() => () => {
    if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
  }, []);

  const backToButton = useCallback(() => {
    close();
    skipFocusOpen.current = true;
    btnRef.current?.focus();
  }, [close]);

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
        r.bottom + 140 > vh
          ? { left, bottom: vh - r.top + GAP }
          : { left, top: r.bottom + GAP }
      );
    };
    place();
    // The page or table scrolling would leave the note behind: hide it.
    const onScroll = (e: Event) => {
      if (popRef.current && e.target instanceof Node && popRef.current.contains(e.target)) return;
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (popRef.current?.contains(document.activeElement)) backToButton();
      else close();
    };
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !popRef.current?.contains(t)) close();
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
  }, [open, close, backToButton]);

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
          if (e.pointerType === "mouse") hoverOn();
        }}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") hoverOff();
        }}
        onFocus={() => {
          if (skipFocusOpen.current) {
            skipFocusOpen.current = false;
            return;
          }
          setFocused(true);
        }}
        onBlur={(e) => {
          // Moving into the note keeps it open.
          if (popRef.current && popRef.current.contains(e.relatedTarget as Node)) return;
          close();
        }}
        onClick={(e) => {
          // The row behind opens the agent; this button only shows the note.
          e.stopPropagation();
          if (pinned) close();
          else setPinned(true);
        }}
        onKeyDown={(e) => {
          // Enter/Space toggle the note, not the row.
          if (e.key === "Enter" || e.key === " ") e.stopPropagation();
          if (e.key === "Tab" && !e.shiftKey && open && interactive && resolveRef.current) {
            e.preventDefault();
            e.stopPropagation();
            resolveRef.current.focus();
          }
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
            ref={popRef}
            data-import-note-tooltip
            className={`${styles.tooltip} ${interactive ? styles.interactive : ""}`}
            style={{ ...pos, maxWidth: Math.min(MAX_WIDTH, window.innerWidth - EDGE * 2) }}
            onPointerEnter={(e) => {
              if (e.pointerType === "mouse") hoverOn();
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") hoverOff();
            }}
          >
            <div aria-hidden>{note}</div>
            {interactive && (
              <button
                ref={resolveRef}
                type="button"
                className={styles.resolve}
                onClick={(e) => {
                  e.stopPropagation();
                  close();
                  onResolve?.();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Tab") {
                    e.preventDefault();
                    backToButton();
                  }
                }}
                onBlur={(e) => {
                  const to = e.relatedTarget as Node | null;
                  if (to && (btnRef.current?.contains(to) || popRef.current?.contains(to))) return;
                  close();
                }}
              >
                Mark as resolved
              </button>
            )}
          </div>,
          document.body
        )}
    </>
  );
}
