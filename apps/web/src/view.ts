import type { Bag, CatalogueModel, Fabric } from "@cj/schema";
import { NNBSP } from "./format.ts";

/**
 * The figures the listing and bag pages show, worked out from the public catalogue only (a `Bag`'s weight, capacity
 * and fabric, and its model's slug, name and maker). Nothing here reads anything the public surface does not hold.
 */

export type Range = readonly [number, number];

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Lightest first, then by name, maker and slug: a total order, 0 only for builds equal in all four. */
export const byWeight = (a: Bag, b: Bag): number =>
  a.weightGrams - b.weightGrams ||
  byCodeUnit(a.name, b.name) ||
  byCodeUnit(a.brand, b.brand) ||
  byCodeUnit(a.slug, b.slug);

/** Grams per litre, rounded to the one decimal the page shows, so marks and ties match what a visitor reads. */
export function gramsPerLitre(bag: Bag): number {
  return Math.round((bag.weightGrams / bag.capacityLitres) * 10) / 10;
}

export function formatGramsPerLitre(value: number): string {
  return `${value.toFixed(1)}${NNBSP}g/L`;
}

const rangeOf = (values: readonly number[]): Range => [Math.min(...values), Math.max(...values)];

export interface ListingStats {
  models: number;
  builds: number;
  makers: number;
  weight: Range;
  capacity: Range;
}

/** Counts and ranges across the listed builds, for the hero. */
export function listingStats(models: readonly CatalogueModel[]): ListingStats {
  const builds = models.flatMap((model) => model.builds);
  return {
    models: models.length,
    builds: builds.length,
    makers: new Set(models.map((model) => model.brand)).size,
    weight: rangeOf(builds.map((b) => b.weightGrams)),
    capacity: rangeOf(builds.map((b) => b.capacityLitres)),
  };
}

export interface ModelSummary {
  weight: Range;
  capacity: Range;
  gramsPerLitre: Range;
  /** Each fabric once, in build order. */
  fabrics: Fabric[];
}

/** The ranges of one model's builds, for its spec sheet. */
export function modelSummary(model: CatalogueModel): ModelSummary {
  return {
    weight: rangeOf(model.builds.map((b) => b.weightGrams)),
    capacity: rangeOf(model.builds.map((b) => b.capacityLitres)),
    gramsPerLitre: rangeOf(model.builds.map(gramsPerLitre)),
    fabrics: [...new Set(model.builds.map((b) => b.fabric))],
  };
}

/** A model's lightest build; undefined for a model with none. */
export const lightest = <M extends CatalogueModel>(model: M): M["builds"][number] | undefined =>
  [...model.builds].sort(byWeight)[0];

/** Models with at least one build, by their lightest build (v29's default card order), then name and slug. */
export function modelsByLightest<M extends CatalogueModel>(models: readonly M[]): M[] {
  return models
    .flatMap((model) => {
      const first = lightest(model);
      return first ? [{ model, first }] : [];
    })
    .sort(
      (a, b) =>
        a.first.weightGrams - b.first.weightGrams ||
        byCodeUnit(a.model.name, b.model.name) ||
        byCodeUnit(a.model.slug, b.model.slug),
    )
    .map(({ model }) => model);
}

export type Mark = "best" | "worst" | "";

export interface TableRow<M extends CatalogueModel = CatalogueModel> {
  model: M;
  build: M["builds"][number];
  gramsPerLitre: number;
  marks: { weight: Mark; gramsPerLitre: Mark };
}

/** Lowest is best; every row tied at an end is marked; a column with one value marks nothing. */
function mark(value: number, [low, high]: Range): Mark {
  if (low === high) return "";
  return value === low ? "best" : value === high ? "worst" : "";
}

/**
 * A value's mark among `values` (lowest best, highest weakest); a missing value, or a column with fewer than two
 * distinct values, marks nothing.
 */
export function rangeMark(value: number | null, values: readonly (number | null)[]): Mark {
  const known = values.filter((v): v is number => v !== null);
  return value === null || known.length === 0 ? "" : mark(value, rangeOf(known));
}

/** The comparison table: one row per listed build, lightest first, with the best and weakest marked per column. */
export function tableRows<M extends CatalogueModel>(models: readonly M[]): TableRow<M>[] {
  const rows = models
    .flatMap((model) =>
      model.builds.map((build: M["builds"][number]) => ({ model, build, gramsPerLitre: gramsPerLitre(build) })),
    )
    .sort((a, b) => byWeight(a.build, b.build));
  const weights = rangeOf(rows.map((r) => r.build.weightGrams));
  const rates = rangeOf(rows.map((r) => r.gramsPerLitre));
  return rows.map((row) => ({
    ...row,
    marks: { weight: mark(row.build.weightGrams, weights), gramsPerLitre: mark(row.gramsPerLitre, rates) },
  }));
}
