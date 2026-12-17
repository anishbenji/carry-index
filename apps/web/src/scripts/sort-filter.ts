/** Comparison table order. The backpack filters and card order live in listing-rules.ts. */
export type SortDirection = "asc" | "desc";

const DECIMAL_NUMBER = /^-?\d+(?:\.\d+)?$/;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const byText = (a: string, b: string): number => byCodeUnit(a.toLowerCase(), b.toLowerCase()) || byCodeUnit(a, b);

/**
 * Compares two `data-sort-value` strings for a `<table data-sortable>` column.
 * Blank/missing values always sort last. Numeric pairs compare numerically; all other pairs compare case-insensitively.
 */
export function compareSortValues(a: string | null, b: string | null, direction: SortDirection): number {
  const va = a?.trim() ?? "";
  const vb = b?.trim() ?? "";
  if (!va || !vb) return va === vb ? 0 : va ? -1 : 1;
  const cmp = DECIMAL_NUMBER.test(va) && DECIMAL_NUMBER.test(vb) ? Number(va) - Number(vb) : byText(va, vb);
  return direction === "asc" ? cmp : -cmp;
}

/** Stably sorts table rows by `readValue(row)` in `direction`, preserving original order on ties. */
export function sortTableRows<T>(
  rows: readonly T[],
  readValue: (row: T) => string | null,
  direction: SortDirection,
): T[] {
  return [...rows].sort((a, b) => compareSortValues(readValue(a), readValue(b), direction));
}
