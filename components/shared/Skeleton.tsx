import type { CSSProperties } from "react";
import { TableCell, TableRow } from "@/components/ui/table";
import styles from "./Skeleton.module.css";

/**
 * Loading placeholders. Compose these per page so the placeholder has the
 * same shape as the content that replaces it (same rows, same columns, same
 * line heights) and nothing jumps when the data arrives.
 *
 * Placeholders are hidden from assistive technology; pair them with a
 * <LoadingStatus> so screen readers hear one "Loading …" message instead.
 * Never use a skeleton for an empty result: that has its own wording.
 */

type Radius = "sm" | "md" | "lg" | "pill" | "circle";

function cx(...names: (string | false | null | undefined)[]) {
  return names.filter(Boolean).join(" ");
}

export interface SkeletonProps {
  width?: CSSProperties["width"];
  height?: CSSProperties["height"];
  radius?: Radius;
  /** "inverse" for placeholders on the night-blue header. */
  tone?: "default" | "inverse";
  /** Sit inline (e.g. inside a sentence or next to an icon). */
  inline?: boolean;
  className?: string;
  style?: CSSProperties;
}

/** A plain block: inputs, buttons, pills, avatars, chart areas. */
export function Skeleton({
  width,
  height,
  radius = "sm",
  tone = "default",
  inline,
  className,
  style,
}: SkeletonProps) {
  return (
    <span
      aria-hidden
      className={cx(
        styles.block,
        styles[radius],
        tone === "inverse" && styles.inverse,
        inline && styles.inline,
        className
      )}
      style={{
        width,
        height,
        ...(radius === "circle" ? { aspectRatio: "1" } : null),
        ...style,
      }}
    />
  );
}

export interface SkeletonTextProps {
  /** Width of the (last) line: "60%", "8ch", "6rem"… */
  width?: CSSProperties["width"];
  /** Number of lines; earlier lines are full width. */
  lines?: number;
  tone?: "default" | "inverse";
  /** Use inside inline content (a <span>, a sentence). */
  inline?: boolean;
  className?: string;
}

/**
 * Text placeholder that inherits the surrounding font size and line height,
 * so it occupies exactly the space of the text it stands in for.
 */
export function SkeletonText({
  width = "100%",
  lines = 1,
  tone = "default",
  inline,
  className,
}: SkeletonTextProps) {
  const line = (key: number, w: CSSProperties["width"]) => (
    <span
      key={key}
      aria-hidden
      className={cx(inline ? styles.textLineInline : styles.textLine, className)}
      style={{ width: w }}
    >
      <Skeleton tone={tone} height="0.8em" className={styles.textBar} />
    </span>
  );
  if (lines <= 1) return line(0, width);
  return (
    <span aria-hidden className={styles.textStack}>
      {Array.from({ length: lines }, (_, i) =>
        line(i, i === lines - 1 ? width : "100%")
      )}
    </span>
  );
}

/**
 * A form control (input, select trigger, textarea) at the app's control
 * height, including the taller touch-size controls on phones.
 */
export function SkeletonControl({
  multiline,
  className,
}: {
  multiline?: boolean;
  className?: string;
}) {
  return (
    <Skeleton
      radius="md"
      width="100%"
      className={cx(multiline ? styles.controlMultiline : styles.control, className)}
    />
  );
}

/** A button at the app's button height (touch size on phones). */
export function SkeletonButton({
  width = "7rem",
  className,
}: {
  width?: CSSProperties["width"];
  className?: string;
}) {
  return (
    <Skeleton
      radius="md"
      width={width}
      className={cx(styles.control, className)}
    />
  );
}

/** One screen-reader announcement for a region that is loading. */
export function LoadingStatus({ label = "Loading" }: { label?: string }) {
  return (
    <span role="status" className={styles.srOnly}>
      {label}
    </span>
  );
}

export interface SkeletonColumn {
  /** Placeholder width inside the cell. */
  width?: CSSProperties["width"];
  /** Right-align (money and other figures). */
  numeric?: boolean;
  /** "pill" for status badges, "button" for row actions. */
  shape?: "text" | "pill" | "button";
  /** The real column's cell class, so padding and alignment match exactly. */
  className?: string;
}

// Rows vary a little so a table of placeholders reads as rows of text rather
// than a grid of identical bars. Deterministic, so server and client agree.
const ROW_VARIATION = [1, 0.75, 0.9, 0.65, 0.85, 0.7];

function scaled(width: CSSProperties["width"], factor: number) {
  if (typeof width === "string" && width.endsWith("%")) {
    return `${Math.round(parseFloat(width) * factor)}%`;
  }
  if (typeof width === "string") return `calc(${width} * ${factor})`;
  if (typeof width === "number") return width * factor;
  return width;
}

/**
 * Placeholder rows for a shadcn <Table> body. Render the table's real header
 * above them so the columns line up with what loads.
 */
export function SkeletonTableRows({
  columns,
  rows = 5,
  label,
  rowClassName,
}: {
  /** A column count, or a description of each column. */
  columns: number | SkeletonColumn[];
  rows?: number;
  /** Screen-reader text, e.g. "Loading deposits". */
  label?: string;
  rowClassName?: string;
}) {
  const cols: SkeletonColumn[] =
    typeof columns === "number"
      ? Array.from({ length: columns }, () => ({}))
      : columns;

  return (
    <>
      {Array.from({ length: rows }, (_, r) => (
        <TableRow key={r} aria-hidden={r > 0 || !label} className={rowClassName}>
          {cols.map((c, i) => {
            const factor = ROW_VARIATION[(r + i) % ROW_VARIATION.length];
            const shape = c.shape ?? "text";
            return (
              <TableCell
                key={i}
                className={cx(c.numeric && styles.cellEnd, c.className)}
              >
                {r === 0 && i === 0 && label && <LoadingStatus label={label} />}
                {shape === "text" ? (
                  <SkeletonText
                    inline
                    width={scaled(c.width ?? (c.numeric ? "5rem" : "70%"), factor)}
                  />
                ) : shape === "pill" ? (
                  <Skeleton
                    inline
                    radius="pill"
                    width={c.width ?? "4.5rem"}
                    height="1.375rem"
                  />
                ) : (
                  <Skeleton
                    inline
                    radius="md"
                    width={c.width ?? "4rem"}
                    height="2.25rem"
                  />
                )}
              </TableCell>
            );
          })}
        </TableRow>
      ))}
    </>
  );
}
