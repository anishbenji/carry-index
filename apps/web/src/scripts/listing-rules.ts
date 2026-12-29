/**
 * The rules of a shared listing link (ADR-0056): which query values count, which versions match them, and the order.
 * Pure functions over plain data, with no DOM, so every listing reads a link the same way.
 *
 * Link form: `type` holds one live type. `maker`, `build`, `fabric`, `style` and `carry` hold comma-joined lowercase tokens; `volume` holds comma-joined whole-litre
 * ranges `lo-hi` or `lo-` (0 to 999, lo ≤ hi, `hi` meaning up to but not including hi + 1); `sort` holds one key of
 * `SORT`. Values within a key match any, keys combine, and a malformed value is dropped without dropping the rest.
 *
 * Data form: `data-t` holds tokens prefixed by their key's first letter (`sdaypack chand fuhmwpe fultra`). A shell
 * can match both a family note and a specific fabric note. `data-vol` holds a
 * version's litres: `22`, `24.5`, `35-45` (expands to 45) or `35,30-45` (compresses to 30 too), or `NO_VOLUME`. It is
 * sorted by the first.
 */

/** Token groups (one per key present, any token matches), volume ranges [lo, end), and a sort key or "". */
export interface State {
  g: string[][];
  v: [number, number][];
  o: string;
}

/**
 * Sort keys in links, each with the place in `Figures` a bag of several versions reads (`bagValue`; 0 for none), then
 * the data attributes (`dataset` names) of any other entry, read in order.
 */
export const SORT: Readonly<Record<string, readonly [figure: number, ...names: string[]]>> = {
  "weight-asc": [1, "weightG"],
  "weight-desc": [1, "weightG"],
  "capacity-asc": [5, "capacityL", "vol"],
  "capacity-desc": [5, "capacityL", "vol"],
  "price-asc": [2, "price"],
  "gpl-asc": [3, "gpl"],
  "maker-asc": [0, "maker"],
  "fabric-asc": [4, "fabricSort"],
};

export function makerId(name: string) {
  const id = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!id || id.length > 40) throw new Error(`Invalid maker ID for ${name}`);
  return id;
}

/**
 * `data-vol` of a version whose maker publishes no volume, and what `/bags` shows in place of its litres. It is one
 * text for both to keep the script small. It is not a number, so it is in no volume range and sorts last.
 */
export const NO_VOLUME = "Volume not stated";

/** The volume bands offered, as link values in ascending order. */
export const VOLUME_BANDS = ["0-9", "10-19", "20-24", "25-29", "30-34", "35-45", "46-"] as const;

/** A link longer than this is treated as bare: no real one comes near it. */
const MAX_SEARCH = 1000;

const TOKEN = /^[a-z0-9_-]{1,40}$/;

/** A whole-litre link range as [low, exclusive end), or undefined when malformed. */
export function range(value: string): [number, number] | undefined {
  const [, lo, hi] = /^(\d{1,3})-(\d{0,3})$/.exec(value) ?? [];
  if (lo === undefined || (hi && +lo > +hi)) return undefined;
  return [+lo, hi ? +hi + 1 : Number.POSITIVE_INFINITY];
}

type Makers = Readonly<Record<string, string>>;

/** The state a query string holds, or undefined when no key has a valid value. */
export function parse(
  search: string,
  types: readonly string[] = [],
  fragment = "",
  makers?: Makers,
): State | undefined {
  const safe = search.length > MAX_SEARCH ? "" : search;
  const type = types.find((value) => fragment === `#type=${value}`) ?? new URLSearchParams(safe).get("type");
  return read(safe, type && types.includes(type) ? type : "", makers);
}

/** Token filter keys in canonical query order. */
export const GROUP_KEYS = ["maker", "build", "fabric", "style", "carry"] as const;

/** `parse` without its length limit, for a query this site wrote. */
export function read(search: string, type = "", makers?: Makers): State | undefined {
  const query = new URLSearchParams(search);
  const values = (key: string): string[] => [...new Set((query.get(key) ?? "").split(","))];
  const g = GROUP_KEYS.map((key) =>
    values(key)
      .filter(
        (token) =>
          TOKEN.test(token) &&
          (key !== "maker" || !makers || Object.hasOwn(makers, token)) &&
          (key !== "build" || ["structured", "packable", "ultralight"].includes(token)),
      )
      .map((token) => key.charAt(0) + token),
  ).filter((group) => group.length > 0);
  if (type) g.unshift([`t${type}`]);
  const v = values("volume").flatMap((value) => {
    const found = range(value);
    return found ? [found] : [];
  });
  const sort = query.get("sort") ?? "";
  const o = Object.hasOwn(SORT, sort) ? sort : "";
  return g.length > 0 || v.length > 0 || o ? { g, v, o } : undefined;
}

/** The query string for a state; `parse(format(s))` equals `s`. */
export function format(st: State): string {
  const keys = ["type", ...GROUP_KEYS];
  const parts = [
    ...st.g.map(
      (group) => `${keys.find((key) => key[0] === group[0]?.[0]) ?? ""}=${group.map((token) => token.slice(1)).join()}`,
    ),
    ...(st.v.length > 0
      ? [`volume=${st.v.map(([lo, end]) => `${lo}-${end === Number.POSITIVE_INFINITY ? "" : end - 1}`).join()}`]
      : []),
    ...(st.o ? [`sort=${st.o}`] : []),
  ];
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/**
 * Whether one version passes: every token group has a token among the entry's and this version's `tokens`, and any
 * volume the version can have is in a range.
 */
export function passes(st: State, tokens: string | readonly string[], vol: string): boolean {
  const has = typeof tokens === "string" ? tokens.split(" ") : tokens;
  return (
    st.g.every((group) => group.some((token) => has.includes(token))) &&
    (st.v.length === 0 ||
      vol.split(",").some((size) => {
        const [low = Number.NaN, high = low] = size.split("-").map(Number);
        return st.v.some(([lo, end]) => high >= lo && low < end);
      }))
  );
}

/** Every number in a version's `data-vol`, the volume in its record first. */
export const sizes = (vol = ""): string[] => vol.split(/[,-]/);

/**
 * Blank last in either direction; numbers numerically, a `data-vol` by its first, text ignoring case. As `compareSortValues`, which is not
 * imported: code the two listing scripts shared would become a third file.
 */
export function compare(a = "", b = "", desc = false): number {
  const [x, y] = [a, b].map((value) => (value === NO_VOLUME ? "" : value.toLowerCase())) as [string, string];
  if (!x || !y) return x ? -1 : y ? 1 : 0;
  const text = x < y ? -1 : x > y ? 1 : 0;
  const gap = Number(sizes(x)[0]) - Number(sizes(y)[0]);
  const order = Number.isNaN(gap) ? text : gap;
  return desc ? -order : order;
}

/**
 * The plan for entries under `st`: each entry is its versions' pass results and its sort value. `order` holds entry
 * indices (ties keep page order); `hide` the entries with no passing version; `vhide` the failing versions of the
 * entries that show.
 */
export function plan(
  entries: readonly { m: readonly boolean[]; o?: string | undefined }[],
  st: State,
): { order: number[]; hide: boolean[]; vhide: boolean[][]; shown: number } {
  const hide = entries.map((entry) => !entry.m.includes(true));
  const order = entries.map((_, i) => i);
  if (st.o) order.sort((a, b) => compare(entries[a]?.o, entries[b]?.o, st.o.endsWith("-desc")) || a - b);
  return {
    order,
    hide,
    vhide: entries.map((entry, i) => entry.m.map((pass) => !hide[i] && !pass)),
    shown: hide.filter((hidden) => !hidden).length,
  };
}

/** A volume value's label: "Under 10 L", "20–24 L", "Above 45 L". */
export function volumeLabel(value: string): string {
  const [lo = 0, end = 0] = range(value) ?? [];
  if (value === "46-") return "Above 45 L";
  if (end === Number.POSITIVE_INFINITY) return `${lo} L and over`;
  if (lo === 0) return `Under ${end} L`;
  return `${lo === end - 1 ? lo : `${lo}–${end - 1}`} L`;
}

/** Scale group zero is reserved for cards without measured drawings. */
export function sharedScale(groups: readonly number[]): boolean {
  return groups.length > 1 && !!groups[0] && groups.every((group) => group === groups[0]);
}
