/**
 * Pure unit conversion and formatting for `<span data-unit="g|l|mm" data-v="<number>">` measurements.
 *
 * Exact international conversion factors:
 * - 1 lb = 453.59237 g (exact avoirdupois pound)
 * - 1 oz = 28.349523125 g (1/16 lb, exact)
 * - 1 in = 25.4 mm (exact)
 * - 1 L  = 1,000,000 / 25.4^3 cu in = 61.02374409473228 cu in
 *
 * Rounding and typography rules (mirrored in `boot.ts`; a number and its unit are joined by U+202F, "cu in" by U+00A0):
 * - `g` below 1 lb (`< 453.59237 g`): ounces rounded to 1 decimal place (`"12.0 oz"`).
 * - `g` at or above 1 lb (`>= 453.59237 g`): pounds rounded to 2 decimal places (`"1.15 lb"`).
 * - `l`: cubic inches rounded to the nearest whole integer, thousands separated by U+202F (`"1 831 cu in"`).
 * - `mm`: inches rounded to 1 decimal place (`"18.9 in"`).
 * - `gpl` (grams per litre, always positive): litres per pound to 1 decimal place (`"12.5 L/lb"`), as v29 shows it.
 */

import { groupThousands, NNBSP } from "../format.ts";

export type MeasureUnit = "g" | "l" | "mm" | "gpl";

export const GRAMS_PER_POUND = 453.59237;
export const GRAMS_PER_OUNCE = 28.349523125;
export const MM_PER_INCH = 25.4;
export const CUBIC_INCHES_PER_LITRE = 1_000_000 / 25.4 ** 3;

const CANONICAL_NUMBER = /^\d+(?:\.\d+)?$/;

/** Parses a `data-unit` attribute, returning `null` for anything outside `"g" | "l" | "mm" | "gpl"`. */
export function parseUnit(raw: string | null | undefined): MeasureUnit | null {
  return raw === "g" || raw === "l" || raw === "mm" || raw === "gpl" ? raw : null;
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
    case "l":
      return `${groupThousands(Math.round(value * CUBIC_INCHES_PER_LITRE))}${NNBSP}cu\u00a0in`;
    case "mm":
      return `${(Math.round((value / MM_PER_INCH) * 10) / 10).toFixed(1)}${NNBSP}in`;
    case "gpl":
      return `${(Math.round((GRAMS_PER_POUND / value) * 10) / 10).toFixed(1)}${NNBSP}L/lb`;
  }
}

/**
 * Fallback metric formatter when an element's original static text (`data-m`) was not captured before conversion.
 * Matches `apps/web/src/format.ts`: grams below 1 kg, kilograms to 2 decimals from 1 kg up, litres with `L`, mm with `mm`.
 */
export function formatMetric(unit: MeasureUnit, value: number): string {
  switch (unit) {
    case "g":
      return value < 1000 ? `${value}${NNBSP}g` : `${(Math.round(value / 10) / 100).toFixed(2)}${NNBSP}kg`;
    case "l":
      return `${value}${NNBSP}L`;
    case "mm":
      return `${value}${NNBSP}mm`;
    case "gpl":
      return `${value.toFixed(1)}${NNBSP}g/L`;
  }
}
