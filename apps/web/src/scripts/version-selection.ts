import type { State } from "./listing-rules.ts";

export type Figures = [
  slug: string,
  grams: number,
  litres: number,
  price: number | "",
  gpl: number,
  ...details: [fabric: string] | [pounds: number, label: string, metric: string],
];

type Row = { el: HTMLElement; versions: { slug: string }[]; figures?: Figures[] };

/** Masks follow modelSummary order, including its tie breakers. Sort alone keeps the whole bag. */
export function selection(row: Row, mask: boolean[], state?: State) {
  if (mask.length < 2 || (!state?.g.length && !state?.v.length) || !mask.includes(true)) return;
  if (!row.figures) {
    const data: Figures[] = JSON.parse(row.el.dataset.figures ?? "null");
    if (
      !Array.isArray(data) ||
      data.length !== mask.length ||
      row.versions.some(({ slug }, i) => !slug || data[i]?.[0] !== slug)
    )
      throw new Error("Version order mismatch");
    row.figures = data;
  }
  return row.figures.filter((_, i) => mask[i]);
}

export function directoryValue(row: Row, mask: boolean[], state: State | undefined, fallback: string | undefined) {
  const matches = selection(row, mask, state);
  const all = matches ?? row.figures;
  if (!all) return fallback;
  for (const [selector, key, labelKey, unit] of [
    [".litres", 2, 2, "L"],
    [".u-m", 1, 7, "g"],
    [".u-i", 5, 6, "lb"],
  ] as const) {
    const span = row.el.querySelector(selector);
    if (!span) continue;
    // Equal pounds may have different printed precision. modelSummary keeps the first label at each end.
    const low = all.reduce((a, b) => (Number(b[key]) < Number(a[key]) ? b : a));
    const high = all.reduce((a, b) => (Number(b[key]) > Number(a[key]) ? b : a));
    const start = String(low[labelKey] ?? "");
    const end = String(high[labelKey] ?? "");
    span.textContent = `${start === end ? start : `${start}–${end}`} ${unit}`;
  }
  return selectedValue(matches?.[0], state?.o, fallback);
}

export function selectedValue(pick: Figures | undefined, sort: string | undefined, fallback: string | undefined) {
  const key = sort?.split("-")[0] ?? "";
  const index = ["", "weight", "capacity", "price", "gpl", "fabric"].indexOf(key);
  return pick && index > 0 ? String(pick[index]) : fallback;
}
