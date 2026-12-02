/**
 * Pure unit conversion and formatting for `<span data-unit="g|mm|gpl" data-v="<number>">` measurements, run when the
 * pages are built: each span carries its imperial text in `data-i`, and the boot snippet and controls script only
 * swap the text (docs/units.md). Rule 1 (a maker's own imperial figure, shown as printed) and rule 2 (ours, marked
 * converted) need the publish export's `imperialWeight` and `dimensionsInches`; `formatImperial` converts a metric
 * figure where there is no imperial one (a range, a difference between builds, grams per litre).
 *
 * Volume is never converted: it reads in litres in both unit systems (docs/units.md, rule 5; ADR-0052), so a volume
 * span carries no `data-unit` and there is no `l` unit here.
 *
 * Exact international conversion factors:
 * - 1 lb = 453.59237 g (exact avoirdupois pound)
 * - 1 oz = 28.349523125 g (1/16 lb, exact)
 * - 1 in = 25.4 mm (exact)
 *
 * Rounding and typography rules (a number and its unit are joined by U+202F, the narrow no-break space, so they never
 * wrap apart):
 * - `g` below 1 lb (`< 453.59237 g`): ounces rounded to 1 decimal place (`"12.0 oz"`).
 * - `g` at or above 1 lb (`>= 453.59237 g`): pounds rounded to 2 decimal places (`"1.15 lb"`).
 * - `mm`: inches rounded to 1 decimal place (`"18.9 in"`).
 * - `gpl` (grams per litre, always positive): litres per pound to 1 decimal place (`"12.5 L/lb"`), as v29 shows it.
 */

import { NNBSP } from "../format.ts";

export type MeasureUnit = "g" | "mm" | "gpl";

export const GRAMS_PER_POUND = 453.59237;
export const GRAMS_PER_OUNCE = 28.349523125;
export const MM_PER_INCH = 25.4;

const CANONICAL_NUMBER = /^\d+(?:\.\d+)?$/;

/** Parses a `data-unit` attribute, returning `null` for anything outside `"g" | "mm" | "gpl"`. */
export function parseUnit(raw: string | null | undefined): MeasureUnit | null {
  return raw === "g" || raw === "mm" || raw === "gpl" ? raw : null;
}

/** Parses a non-negative finite canonical `data-v` number string; rejects empty, negative, or non-numeric strings. */
export function parseCanonicalValue(raw: string | null | undefined): number | null {
  if (!raw || !CANONICAL_NUMBER.test(raw)) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** Formats a canonical metric measurement into its imperial text rendering. */
export function formatImperial(unit: MeasureUnit, value: number): string {
  switch (unit) {
    case "g":
      return value < GRAMS_PER_POUND
        ? `${(Math.round((value / GRAMS_PER_OUNCE) * 10) / 10).toFixed(1)}${NNBSP}oz`
        : `${(Math.round((value / GRAMS_PER_POUND) * 100) / 100).toFixed(2)}${NNBSP}lb`;
    case "mm":
      return `${(Math.round((value / MM_PER_INCH) * 10) / 10).toFixed(1)}${NNBSP}in`;
    case "gpl":
      return `${(Math.round((GRAMS_PER_POUND / value) * 10) / 10).toFixed(1)}${NNBSP}L/lb`;
    default:
      return unknownUnit(unit);
  }
}

/**
 * A weight in pounds from the publish export (`imperialWeight`): the maker's own figure when it prints pounds, else
 * ours, with the maker's wording when it prints ounces (`asPrinted`).
 */
export interface ImperialWeight {
  pounds: number;
  asPrinted: string | null;
  converted: boolean;
}

/**
 * Pounds as the tables show them (docs/units.md, rounding table): a maker's own pounds as printed ("2.6 lb"), ours
 * (converted from grams, or from the maker's ounces) to two decimals ("1.71 lb").
 */
export function formatPounds(weight: ImperialWeight): string {
  const ours = weight.converted || weight.asPrinted !== null;
  return `${ours ? weight.pounds.toFixed(2) : String(weight.pounds)}${NNBSP}lb`;
}

/**
 * A weight as the card shows it: the maker's ounces with our pounds beside them, "27.4 oz (1.71 lb)"; else pounds. The
 * maker's text keeps its words; each of its numbers is joined to its unit as ours are.
 */
export function formatCardWeight(weight: ImperialWeight): string {
  if (weight.asPrinted === null) return formatPounds(weight);
  return `${weight.asPrinted.replace(/(\d) /g, `$1${NNBSP}`)} (${formatPounds(weight)})`;
}

/** A size in inches: a maker's own as printed ("19.25 in", "18 in"), ours to one decimal ("20.5 in", "18.0 in"). */
export function formatInches(inches: number, converted: boolean): string {
  return `${converted ? inches.toFixed(1) : String(inches)}${NNBSP}in`;
}

/** A maker's imperial weight in ounces: its printed ounces when it prints them ("3 lb 3.5 oz" is 51.5), else pounds. */
function ounces(weight: ImperialWeight): number {
  const match = weight.asPrinted === null ? null : /^(?:(\d+) lb )?(\d+(?:\.\d+)?) oz$/.exec(weight.asPrinted);
  return match ? Number(match[1] ?? 0) * 16 + Number(match[2]) : weight.pounds * 16;
}

/**
 * `a` minus `b` in ounces from the makers' own imperial figures, or null when either figure is ours or the printed
 * figures disagree with the grams (`grams`, `a` minus `b`): no difference, or one the other way. The pipeline accepts
 * printed pounds within 3% of the grams, so two builds a few grams apart can print the same pounds, or pounds the
 * other way round.
 */
function printedDifference(a: ImperialWeight, b: ImperialWeight, grams: number): number | null {
  if (a.converted || b.converted) return null;
  const oz = Math.round((ounces(a) - ounces(b)) * 1000) / 1000;
  // A printed difference that rounds to 0.0 oz says nothing; the grams decide (rule 3).
  return Math.sign(oz) === Math.sign(grams) && Math.round(Math.abs(oz) * 10) > 0 ? oz : null;
}

/** Whether `grams` is too small to show as a tenth of an ounce ("0.0 oz"), so it shows in grams in imperial too. */
function belowTenthOunce(grams: number): boolean {
  return Math.round((Math.abs(grams) / GRAMS_PER_OUNCE) * 10) === 0;
}

/**
 * Whether `formatWeightDifference` gives the difference in grams: worked out from the grams (`differenceFromGrams`)
 * and too small for a tenth of an ounce. The grams are then as exact in imperial as in metric, so the line reads
 * "About" only where either build's grams are converted, as it does in metric.
 */
export function differenceInGrams(a: ImperialWeight, b: ImperialWeight, grams: number): boolean {
  return printedDifference(a, b, grams) === null && belowTenthOunce(grams);
}

/** Whether `formatWeightDifference` works the difference out from the grams, so the line reads "About". */
export function differenceFromGrams(a: ImperialWeight, b: ImperialWeight, grams: number): boolean {
  return printedDifference(a, b, grams) === null;
}

/**
 * The difference between two builds' weights in imperial (rounding table): ounces to one decimal under a pound, else
 * pounds to two decimals. Worked out from the makers' own imperial figures when both builds have them and they agree
 * with the grams, so the line adds up against the figures beside it (31 oz against 27.4 oz is 3.6 oz); otherwise from
 * the gram difference (`differenceFromGrams`), since the verdict, lighter or heavier, comes from the grams (rule 3).
 * A gram difference too small for a tenth of an ounce (1 g is 0.04 oz) stays in grams ("1 g", `differenceInGrams`),
 * never "0.0 oz".
 */
export function formatWeightDifference(a: ImperialWeight, b: ImperialWeight, grams: number): string {
  const printed = printedDifference(a, b, grams);
  if (printed === null) {
    return belowTenthOunce(grams) ? `${Math.abs(grams)}${NNBSP}g` : formatImperial("g", Math.abs(grams));
  }
  const oz = Math.abs(printed);
  return oz < 16
    ? `${(Math.round(oz * 10) / 10).toFixed(1)}${NNBSP}oz`
    : `${(Math.round((oz / 16) * 100) / 100).toFixed(2)}${NNBSP}lb`;
}

/** Every unit is handled above; anything else (a volume, say) is a caller's mistake, never formatted silently. */
function unknownUnit(unit: never): never {
  throw new Error(`no conversion for unit ${String(unit)}`);
}
