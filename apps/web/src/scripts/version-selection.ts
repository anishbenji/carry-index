import type { State } from "./listing-rules.ts";
import { compare, NO_VOLUME, SORT } from "./listing-rules.ts";

/** One version's figures, as `figuresText` (`listing-view.ts`) wrote them, with its litres or `NO_VOLUME`. */
export type Figures = [
  slug: string,
  grams: string,
  price: string,
  gpl: string,
  fabric: string,
  litres: string,
  /** The pounds as printed, only on `/bags`; then, on a discontinued version of a bag that has others on sale, one more. */
  ...rest: string[],
];

type Row = { el: HTMLElement; versions: { slug: string; vol: string }[]; figures?: Figures[] };

/** Every volume in a version's `vol`, the one in its record first. */
const sizes = (vol = "") => vol.split(/[,-]/);

/**
 * A bag's figures, one row a version, checked once against the versions on the page; undefined for a bag of one. The
 * litres are not in the attribute, as each version's own element holds them.
 */
function figuresOf(row: Row): Figures[] | undefined {
  const { versions } = row;
  if (!row.figures && versions.length > 1) {
    const data = (row.el.dataset.figures ?? "").split(";").map((version, i) => {
      const figures = version.split("|");
      figures.splice(5, 0, sizes(versions[i]?.vol)[0] ?? "");
      return figures as Figures;
    });
    if (`${data.map(([slug]) => slug)}` !== `${versions.map(({ slug }) => slug)}`)
      throw new Error("Version order mismatch");
    row.figures = data;
  }
  return row.figures;
}

/**
 * The versions a filter keeps, those on sale first: a bag is sorted, measured and marked by the first. Masks follow
 * modelSummary order, including its tie breakers. Sort alone keeps the whole bag.
 */
export function selection(row: Row, mask: boolean[], state?: State) {
  if ((!state?.g.length && !state?.v.length) || !mask.includes(true)) return;
  return figuresOf(row)
    ?.filter((_, i) => mask[i])
    .sort((a, b) => a.length - b.length);
}

/**
 * The figure at the low or (`high`) high end of a range: the first version's there, as `modelSummary` has it. A version
 * without the figure is at neither end while another has it. A longer row, a discontinued version's, counts only when
 * `all` has no shorter one.
 */
const endOf = (all: Figures[], key: number, high?: boolean) =>
  [...all].sort((a, b) => a.length - b.length || compare(a[key], b[key], high))[0]?.[key];

export function directoryValue(row: Row, mask: boolean[], state: State | undefined, fallback: string | undefined) {
  const matches = selection(row, mask, state);
  const all = matches ?? row.figures;
  if (!all) return fallback;
  for (const [selector, key, unit] of [
    [".litres", 5, "L"],
    [".u-m", 1, "g"],
    [".u-i", 6, "lb"],
  ] as const) {
    const span = row.el.querySelector(selector);
    if (!span) continue;
    const each =
      key === 5
        ? all.flatMap((f) => sizes(row.versions.find((v) => v.slug === f[0])?.vol).map((v) => f.with(5, v) as Figures))
        : all;
    // Equal pounds may have different printed precision; each end shows its first version's.
    const low = endOf(each, key);
    const high = endOf(each, key, true);
    // Grams alone are grouped, as `groupThousands` does when the page is built; none reaches seven digits.
    span.textContent =
      low !== NO_VOLUME
        ? `${low === high ? low : `${low}–${high}`}\u202f${unit}`.replace(/\B(?=\d{3}\b.*g)/g, "\u202f")
        : low;
  }
  return selectedValue(matches?.[0], state?.o, fallback);
}

const fieldOf = (sort = "") => SORT[sort]?.[0];

export function selectedValue(pick: Figures | undefined, sort: string | undefined, fallback: string | undefined) {
  const index = fieldOf(sort);
  return pick && index ? pick[index] : fallback;
}

/**
 * What a whole bag of several versions sorts by: the end of its range the order starts from, or its fabrics, each
 * once. `cardKeys` gives the same values for a bag of one, whose element carries them.
 */
export function bagValue(row: Row, sort: string): string | undefined {
  const index = fieldOf(sort);
  const all = index && figuresOf(row);
  if (all)
    // The fabric.
    return index === 4
      ? [...new Set(all.map((version) => version[index]))].join(" / ")
      : endOf(all, index, sort.endsWith("-desc"));
}
