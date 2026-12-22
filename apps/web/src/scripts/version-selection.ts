import type { State } from "./listing-rules.ts";

export type Figures = [
  slug: string,
  grams: number,
  litres: number,
  price: number | "",
  gpl: number,
  /** The fabric on a card; on `/bags`, the pounds as printed. */
  detail: string,
];

type Row = { el: HTMLElement; versions: { slug: string; vol: string }[]; figures?: Figures[] };

/**
 * A bag's figures, one row a version, checked once against the versions on the page; undefined for a bag of one.
 * `figuresText` (`listing-view.ts`) writes them; each version's own element already holds its litres.
 */
function figuresOf(row: Row): Figures[] | undefined {
  const text = row.el.dataset.figures;
  if (!row.figures && text) {
    const data = text.split(";").map((version) => version.split("|"));
    if (data.length !== row.versions.length || row.versions.some(({ slug }, i) => !slug || data[i]?.[0] !== slug))
      throw new Error("Version order mismatch");
    row.figures = data.map(([slug = "", grams, price, gpl, detail = ""], i) => [
      slug,
      Number(grams),
      Number(row.versions[i]?.vol),
      price ? Number(price) : "",
      Number(gpl),
      detail,
    ]);
  }
  return row.figures;
}

/** Masks follow modelSummary order, including its tie breakers. Sort alone keeps the whole bag. */
export function selection(row: Row, mask: boolean[], state?: State) {
  if (mask.length < 2 || (!state?.g.length && !state?.v.length) || !mask.includes(true)) return;
  const figures = figuresOf(row);
  if (figures?.length !== mask.length) throw new Error("Version order mismatch");
  return figures.filter((_, i) => mask[i]);
}

export function directoryValue(row: Row, mask: boolean[], state: State | undefined, fallback: string | undefined) {
  const matches = selection(row, mask, state);
  const all = matches ?? row.figures;
  if (!all) return fallback;
  for (const [selector, key, unit] of [
    [".litres", 2, "L"],
    [".u-m", 1, "g"],
    [".u-i", 5, "lb"],
  ] as const) {
    const span = row.el.querySelector(selector);
    if (!span) continue;
    // Equal pounds may have different printed precision. modelSummary keeps the first label at each end.
    const low = all.reduce((a, b) => (Number(b[key]) < Number(a[key]) ? b : a));
    const high = all.reduce((a, b) => (Number(b[key]) > Number(a[key]) ? b : a));
    // Grams are grouped as `groupThousands` does when the page is built.
    const [start, end] = [low, high].map((version) =>
      key === 1 ? String(version[key]).replace(/\B(?=(\d{3})+$)/g, "\u202f") : String(version[key]),
    );
    span.textContent = `${start === end ? start : `${start}–${end}`}\u202f${unit}`;
  }
  return selectedValue(matches?.[0], state?.o, fallback);
}

const FIELDS = ["", "weight", "capacity", "price", "gpl", "fabric"];

export function selectedValue(pick: Figures | undefined, sort: string | undefined, fallback: string | undefined) {
  const index = FIELDS.indexOf(sort?.split("-")[0] ?? "");
  return pick && index > 0 ? String(pick[index]) : fallback;
}

/**
 * What a whole bag of several versions sorts by: the end of its range the order starts from, or its fabrics, each
 * once. `cardKeys` gives the same values for a bag of one, whose element carries them.
 */
export function bagValue(row: Row, sort: string): string | undefined {
  const [field = "", way] = sort.split("-");
  const index = FIELDS.indexOf(field);
  const figures = index > 0 ? figuresOf(row) : undefined;
  if (!figures) return;
  const values = figures.map((version) => version[index]).filter((value) => value !== "");
  if (field === "fabric") return [...new Set(values)].join(" / ");
  return values.length ? String(Math[way === "desc" ? "max" : "min"](...values.map(Number))) : "";
}
