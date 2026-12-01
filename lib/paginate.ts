/** Rows per page on the Agents table. */
export const AGENTS_PAGE_SIZE = 15;

export interface Paginated<T> {
  pageItems: T[];
  /** Always at least 1, even for an empty list. */
  pageCount: number;
  /** 1-based position of the first / last item shown (both 0 for an empty list). */
  from: number;
  to: number;
  total: number;
  /** The requested page, clamped into 1..pageCount. */
  page: number;
}

/** Slice a list into one page. Out-of-range or non-numeric pages are clamped. */
export function paginate<T>(items: T[], page: number, size: number): Paginated<T> {
  const total = items.length;
  const safeSize = Math.max(1, Math.floor(size) || 1);
  const pageCount = Math.max(1, Math.ceil(total / safeSize));
  const requested = Number.isFinite(page) ? Math.floor(page) : 1;
  const clamped = Math.min(Math.max(requested, 1), pageCount);
  const start = (clamped - 1) * safeSize;
  const pageItems = items.slice(start, start + safeSize);
  return {
    pageItems,
    pageCount,
    from: total === 0 ? 0 : start + 1,
    to: start + pageItems.length,
    total,
    page: clamped,
  };
}
