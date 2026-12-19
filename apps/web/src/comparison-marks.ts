import type { PublicBuild } from "@cj/schema";
import { formatGrams, NNBSP } from "./format.ts";
import { formatImperial } from "./scripts/units.ts";

export type Range = readonly [number, number];
export type Mark = "best" | "worst";

export const METRIC_CONVERTED = 1;
export const IMPERIAL_CONVERTED = 2;
export const WEIGHT_UNVERIFIED = 4;

type Weight = readonly [grams: number, pounds: number, imperial: string, flags?: number];
type Weights = readonly [Weight, ...Weight[]];
type Price = readonly [
  amount: number,
  currency: string,
  unverified?: boolean,
  rate?: NonNullable<PublicBuild["listPrice"]>["rate"],
];

export type ComparisonRow = readonly [weights: Weights, rate: Range, prices: readonly Price[]];

/** The numeric figures and currencies needed to rerank a row in the browser. */
export type ComparisonInputs = readonly [
  weights: readonly (readonly [grams: number, pounds?: number, ...unknown[]])[],
  rate: readonly number[],
  prices: readonly (readonly [amount: number, currency?: string | number, ...unknown[]])[],
];

export interface Figure {
  text: string;
  values: readonly number[];
  marks: readonly Mark[];
  foreign?: boolean;
  unverified?: boolean;
  converted?: boolean;
  decidingGrams?: readonly number[];
  imperialGrams?: readonly number[];
}

const rangeOf = (values: readonly number[]): Range => [Math.min(...values), Math.max(...values)];

export function rangeMark(value: number, [low, high]: Range): Mark | "" {
  if (low === high) return "";
  return value === low ? "best" : value === high ? "worst" : "";
}

export function marksFor(values: readonly number[], range?: Range): Mark[] {
  return range ? [...new Set(values.map((value) => rangeMark(value, range)))].filter((mark) => mark !== "") : [];
}

/** Extrema use the figures shown in the visible rows. */
export function comparisonExtrema(rows: readonly ComparisonInputs[]) {
  const poundsAtWeight = new Map<number, number | undefined>();
  const tied = new Set<number>();
  const prices = rows.flatMap(([, , prices]) => prices);
  const currencies = new Set(prices.map(([, currency]) => currency));
  const mixed = currencies.size > 1;
  const ranked = mixed ? prices.filter(([, currency]) => currency === undefined || currency === "USD") : prices;
  const weights = rows.flatMap(([weights]) => weights);
  const weight = rangeOf(weights.map(([grams]) => grams));
  // A single shared gram weight still needs the note when printed pounds differ, even without marks.
  for (const [grams, pounds] of weights) {
    if (!weight.includes(grams)) continue;
    const first = poundsAtWeight.get(grams);
    if (first === undefined) poundsAtWeight.set(grams, pounds);
    else if (first !== pounds) tied.add(grams);
  }
  return {
    weight,
    rate: rangeOf(rows.flatMap(([, rate]) => rate)),
    mixed,
    price: ranked.length > (mixed ? 1 : 0) ? rangeOf(ranked.map(([price]) => price)) : undefined,
    tied,
  };
}

type Extrema = ReturnType<typeof comparisonExtrema>;

export function weightFigures(weights: Weights, { weight, tied }: Extrema) {
  const imperialGroups = new Map<number, Weight[]>();
  const metricGroups = new Map<number, Weight[]>();
  for (const version of weights) {
    const [grams, pounds] = version;
    for (const [value, groups] of [
      [grams, metricGroups],
      [pounds, imperialGroups],
    ] as const) {
      const group = groups.get(value);
      if (group) group.push(version);
      else groups.set(value, [version]);
    }
  }
  const figure = (versions: readonly Weight[], text: string, imperial: boolean): Figure => {
    const grams = [...new Set(versions.map(([g]) => g))];
    return {
      text,
      values: grams,
      marks: marksFor(grams, weight),
      unverified: versions.some(([, , , flags = 0]) => flags & WEIGHT_UNVERIFIED),
      converted: versions.some(([, , , flags = 0]) => flags & (imperial ? IMPERIAL_CONVERTED : METRIC_CONVERTED)),
      decidingGrams: imperial ? grams.filter((g) => tied.has(g)) : [],
      imperialGrams: imperial ? grams : [],
    };
  };
  const byValue = ([a]: [number, Weight[]], [b]: [number, Weight[]]) => a - b;
  const metric = [...metricGroups]
    .sort(byValue)
    .map(([grams, versions]) => figure(versions, formatGrams(grams), false));
  const pounds = [...imperialGroups]
    .sort(byValue)
    .map(([, versions]) => figure(versions, versions[0]?.[2] ?? "", true));
  const ends = (figures: Figure[]) => (figures.length > 1 ? [figures[0] as Figure, figures.at(-1) as Figure] : figures);
  return {
    metric: ends(metric),
    imperial: ends(pounds),
    // A maker's pounds can place a metric extreme between the imperial endpoints.
    interior: pounds.slice(1, -1),
  };
}

export function formatGramsPerLitre(value: number): string {
  return `${value.toFixed(1)}${NNBSP}g/L`;
}

export function rateFigures([low, high]: Range, global: Range) {
  const figure = (values: number[], text: string): Figure => ({ text, values, marks: marksFor(values, global) });
  const first = formatImperial("gpl", high);
  const last = formatImperial("gpl", low);
  return {
    metric: [...new Set([low, high])].map((value) => figure([value], formatGramsPerLitre(value))),
    imperial: first === last ? [figure([high, low], first)] : [figure([high], first), figure([low], last)],
  };
}

export function priceFigures(
  prices: readonly Price[],
  global: Range | undefined,
  mixed: boolean,
  format: (price: NonNullable<PublicBuild["listPrice"]>) => string,
) {
  return prices.map(
    ([amount, currency, unverified, rate]): Figure => ({
      text: format({ amount, currency, rate }),
      foreign: currency !== "USD",
      values: [amount],
      marks: marksFor([amount], mixed && currency !== "USD" ? undefined : global),
      unverified: unverified ?? false,
    }),
  );
}

export function figureJoin(figures: readonly Figure[]): string {
  const first = figures[0];
  return first && (first.converted || first.unverified || first.decidingGrams?.length) ? " – " : "–";
}

export function figureText(figure: Figure, join: string, followed: boolean): string {
  return join === "–" && followed ? figure.text.replace(/\u202f(?:g|lb|g\/L|L\/lb)$/, "") : figure.text;
}

export const markGlyph = (mark: Mark): string => (mark === "best" ? "●" : "○");
export const markLabel = (mark: Mark): string => (mark === "best" ? " (best)" : " (weakest)");
export const primaryMark = (marks: readonly Mark[]): Mark | "" => (marks.includes("best") ? "best" : (marks[0] ?? ""));
