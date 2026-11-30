/**
 * Pure sort and filter logic for the listing cards (`data-list="builds"`) and comparison tables (`<table data-sortable>`).
 *
 * Every comparator defines a deterministic total order with stable tie-breaking, places missing numeric values at the
 * end regardless of sort direction, and depends on no browser APIs.
 */

export type BuildSortKey =
  | "weight-asc"
  | "weight-desc"
  | "capacity-asc"
  | "capacity-desc"
  | "price-asc"
  | "gpl-asc"
  | "maker-asc"
  | "fabric-asc";

export type SortDirection = "asc" | "desc";

export interface BuildCardData {
  build: string;
  weightGrams: number | null;
  capacityLitres: number | null;
  /** The model's own brand (`data-maker`): what "maker A to Z" sorts by. */
  maker: string;
  /** The maker the model was made with (`data-collab`), when it has one: the maker filter matches it as well. */
  collab?: string;
  fabric: string;
  /** The list price, in the one currency the listing's prices share (`data-price`); null or absent when not listed. */
  price?: number | null;
  /** Grams per litre (`data-gpl`); null or absent when unknown. */
  gramsPerLitre?: number | null;
  /** The build class (`data-class`: structured, ultralight or packable). */
  buildClass?: string;
}

export interface BuildFilter {
  maker: string;
  fabric: string;
  /** The build classes to show; empty or absent shows every class. */
  classes?: readonly string[];
}

const VALID_SORT_KEYS: ReadonlySet<string> = new Set<BuildSortKey>([
  "weight-asc",
  "weight-desc",
  "capacity-asc",
  "capacity-desc",
  "price-asc",
  "gpl-asc",
  "maker-asc",
  "fabric-asc",
]);

const SORT_LABELS: Readonly<Record<BuildSortKey, string>> = {
  "weight-asc": "lightest first",
  "weight-desc": "heaviest first",
  "capacity-asc": "smallest volume first",
  "capacity-desc": "largest volume first",
  "price-asc": "lowest price first",
  "gpl-asc": "lowest grams per litre first",
  "maker-asc": "maker A to Z",
  "fabric-asc": "fabric A to Z",
};

const DECIMAL_NUMBER = /^-?\d+(?:\.\d+)?$/;

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const byText = (a: string, b: string): number => byCodeUnit(a.toLowerCase(), b.toLowerCase()) || byCodeUnit(a, b);

function compareNullableNumber(a: number | null, b: number | null, dir: SortDirection): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return dir === "asc" ? a - b : b - a;
}

/** Parses a listing sort key, defaulting malformed or unknown values to `"weight-asc"`. */
export function parseSortKey(raw: string | null | undefined): BuildSortKey {
  return raw && VALID_SORT_KEYS.has(raw) ? (raw as BuildSortKey) : "weight-asc";
}

/** Total-order comparator for listing build cards, falling back to lightest first and then build slug. */
export function compareBuildCards(a: BuildCardData, b: BuildCardData, key: BuildSortKey): number {
  let primary = 0;
  switch (key) {
    case "weight-asc":
      primary = compareNullableNumber(a.weightGrams, b.weightGrams, "asc");
      break;
    case "weight-desc":
      primary = compareNullableNumber(a.weightGrams, b.weightGrams, "desc");
      break;
    case "capacity-asc":
      primary = compareNullableNumber(a.capacityLitres, b.capacityLitres, "asc");
      break;
    case "capacity-desc":
      primary = compareNullableNumber(a.capacityLitres, b.capacityLitres, "desc");
      break;
    case "price-asc":
      primary = compareNullableNumber(a.price ?? null, b.price ?? null, "asc");
      break;
    case "gpl-asc":
      primary = compareNullableNumber(a.gramsPerLitre ?? null, b.gramsPerLitre ?? null, "asc");
      break;
    case "maker-asc":
      primary = byText(a.maker, b.maker);
      break;
    case "fabric-asc":
      primary = byText(a.fabric, b.fabric);
      break;
  }
  return primary || compareNullableNumber(a.weightGrams, b.weightGrams, "asc") || byCodeUnit(a.build, b.build);
}

/**
 * Whether a build card passes the active maker and fabric filters (`""` matches all) and class filter (empty matches
 * all; otherwise the card's class must be one of those chosen). A card matches the maker filter by its brand or by the
 * maker it was made with.
 */
export function matchesBuildFilter(card: BuildCardData, filter: BuildFilter): boolean {
  if (filter.maker !== "" && card.maker !== filter.maker && card.collab !== filter.maker) return false;
  if (filter.fabric !== "" && card.fabric !== filter.fabric) return false;
  const classes = filter.classes ?? [];
  if (classes.length > 0 && !classes.includes(card.buildClass ?? "")) return false;
  return true;
}

/** Sorted distinct non-empty makers (brands and the makers models were made with) and fabrics from the listing cards. */
export function distinctOptions(cards: readonly BuildCardData[]): { makers: string[]; fabrics: string[] } {
  const makers = new Set<string>();
  const fabrics = new Set<string>();
  for (const card of cards) {
    if (card.maker !== "") makers.add(card.maker);
    if (card.collab !== undefined && card.collab !== "") makers.add(card.collab);
    if (card.fabric !== "") fabrics.add(card.fabric);
  }
  return {
    makers: [...makers].sort(byText),
    fabrics: [...fabrics].sort(byText),
  };
}

/** Partitions cards into sorted visible items and hidden items according to `filter` and `sortKey`. */
export function filterAndSortBuilds<T extends BuildCardData>(
  cards: readonly T[],
  filter: BuildFilter,
  sortKey: BuildSortKey,
): { visible: T[]; hidden: T[] } {
  const visible: T[] = [];
  const hidden: T[] = [];
  for (const card of cards) {
    if (matchesBuildFilter(card, filter)) visible.push(card);
    else hidden.push(card);
  }
  visible.sort((a, b) => compareBuildCards(a, b, sortKey));
  return { visible, hidden };
}

/** Polite status announcement describing the active result count and sort order. */
export function formatListingStatus(
  shown: number,
  total: number,
  sortKey: BuildSortKey,
  noun: "backpacks" | "packs" = "backpacks",
): string {
  if (shown === 0) return `No ${noun} match the selected filters.`;
  return `Showing ${shown} of ${total} ${noun}, ${SORT_LABELS[sortKey]}.`;
}

/**
 * Compares two `data-sort-value` strings for a `<table data-sortable>` column.
 * Blank/missing values always sort last. Numeric pairs compare numerically; all other pairs compare case-insensitively.
 */
export function compareSortValues(a: string | null, b: string | null, direction: SortDirection): number {
  const va = a?.trim() ?? "";
  const vb = b?.trim() ?? "";
  if (va === "" && vb === "") return 0;
  if (va === "") return 1;
  if (vb === "") return -1;
  let cmp: number;
  if (DECIMAL_NUMBER.test(va) && DECIMAL_NUMBER.test(vb)) {
    cmp = Number(va) - Number(vb);
  } else {
    cmp = byText(va, vb);
  }
  return direction === "asc" ? cmp : -cmp;
}

/** Stably sorts table rows by `readValue(row)` in `direction`, preserving original order on ties. */
export function sortTableRows<T>(
  rows: readonly T[],
  readValue: (row: T) => string | null,
  direction: SortDirection,
): T[] {
  return rows
    .map((row, index) => ({ row, index, value: readValue(row) }))
    .sort((a, b) => compareSortValues(a.value, b.value, direction) || a.index - b.index)
    .map((entry) => entry.row);
}
