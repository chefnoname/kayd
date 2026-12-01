import { themeQuartz } from "ag-grid-community";

/**
 * AG Grid's Quartz theme dressed in Kayd's tokens (styles/theme.css), so the
 * Agents grid looks like the rest of the app's tables. Only imported by
 * AgentGrid, which the Agents page loads on demand.
 */
export const kaydGridTheme = themeQuartz.withParams({
  fontFamily: "var(--kayd-font-sans)",
  fontSize: 13,
  headerFontSize: 13,
  headerFontWeight: 500,
  foregroundColor: "var(--kayd-text)",
  textColor: "var(--kayd-text)",
  backgroundColor: "var(--kayd-surface)",
  chromeBackgroundColor: "var(--kayd-surface-sunken)",
  headerBackgroundColor: "var(--kayd-surface-sunken)",
  headerTextColor: "var(--kayd-text-muted)",
  headerCellHoverBackgroundColor: "var(--kayd-sand-50)",
  headerCellMovingBackgroundColor: "var(--kayd-sand-100)",
  headerColumnResizeHandleColor: "var(--kayd-border-strong)",
  headerColumnBorder: false,
  headerRowBorder: { color: "var(--kayd-border)" },
  borderColor: "var(--kayd-border)",
  rowBorder: { color: "var(--kayd-border)" },
  columnBorder: false,
  wrapperBorder: { color: "var(--kayd-border)" },
  wrapperBorderRadius: 10,
  borderRadius: 8,
  rowHeight: 48,
  headerHeight: 44,
  cellHorizontalPadding: 12,
  accentColor: "var(--kayd-night)",
  rowHoverColor: "var(--kayd-sand-50)",
  oddRowBackgroundColor: "var(--kayd-surface)",
  selectedRowBackgroundColor: "var(--kayd-sand-100)",
  rangeSelectionBorderColor: "var(--kayd-night)",
  columnDragIndicatorColor: "var(--kayd-night)",
  cellEditingBorder: { color: "var(--kayd-night)", width: 2 },
  cellEditingShadow: { radius: 0, spread: 0, color: "transparent" },
  inputBorder: { color: "var(--kayd-border-strong)" },
  inputFocusBorder: { color: "var(--kayd-night)" },
  inputFocusShadow: "var(--kayd-focus-ring)",
  iconButtonHoverColor: "var(--kayd-night)",
  iconSize: 14,
  focusShadow: "var(--kayd-focus-ring)",
});
