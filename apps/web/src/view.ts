import type { BagEndpoint, BagRange, BagSummary, LaptopFigure, PublicBuild, PublicModel } from "@cj/schema";
import { laptopFigure, openingFact } from "./card-facts.ts";
import type { Range } from "./comparison-marks.ts";
import { fabricGrade, formatCapacity, formatFabric, formatRange, markEstimate } from "./format.ts";
import { formatPounds } from "./scripts/units.ts";

export { formatGramsPerLitre, type Range, rangeMark } from "./comparison-marks.ts";

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export const versionName = (build: PublicBuild): string => build.shortName ?? build.name;

/** Every version of the bag, also on a list that shows only some of them (`filterModels`). */
export const allVersions = (model: PublicModel & { catalogueBuilds?: PublicModel["builds"] }): PublicModel["builds"] =>
  model.catalogueBuilds ?? model.builds;

/** "Limited edition", "Discontinued", both, or "": a limited release and a discontinued build are separate facts. */
export const statusText = (limited: boolean | undefined, discontinued: boolean): string =>
  [limited && "Limited edition", discontinued && "Discontinued"].filter(Boolean).join(" · ");

export const buildStatus = (build: PublicBuild) => statusText(build.limited, build.discontinued !== undefined);

/**
 * What goes before a status shown for `builds` alone, as on a fabric's list: their names, unless `has` is true of every
 * version of the bag. Without them the status would read as the whole bag's.
 */
export function statusScope(model: PublicModel, builds: readonly PublicBuild[], has: (b: PublicBuild) => boolean) {
  return allVersions(model).every(has) ? "" : `${builds.map(versionName).join(", ")} · `;
}

function byVersion(a: PublicBuild, b: PublicBuild): number {
  return (
    a.weightGrams - b.weightGrams ||
    Number(b.shortName === "Standard") - Number(a.shortName === "Standard") ||
    byCodeUnit(versionName(a).toLowerCase(), versionName(b).toLowerCase()) ||
    byCodeUnit(a.slug, b.slug)
  );
}

/**
 * The version the bag opens on: one on sale before a discontinued one, then a regular one before a limited edition, then
 * one with a photo, then the lightest. The others on sale follow by weight, then the discontinued ones.
 */
function orderedVersions(model: PublicModel): PublicBuild[] {
  const versions = [...model.builds].sort(byVersion);
  const pictured = new Set(model.photos?.flatMap((photo) => photo.versions.map(({ slug }) => slug)));
  const falseFirst = (a: unknown, b: unknown) => Number(Boolean(a)) - Number(Boolean(b));
  const [opening] = [...versions].sort(
    (a, b) =>
      falseFirst(a.discontinued, b.discontinued) ||
      falseFirst(a.limited, b.limited) ||
      falseFirst(pictured.has(b.slug), pictured.has(a.slug)),
  );
  const rank = (b: PublicBuild) => (b === opening ? 0 : b.discontinued ? 2 : 1);
  return versions.sort((a, b) => rank(a) - rank(b));
}

function groupFigures<T>(
  versions: readonly PublicBuild[],
  read: (build: PublicBuild) => T,
  keyOf: (value: T) => unknown = (value) => value,
): BagEndpoint<T>[] {
  const groups = new Map<unknown, { value: T; versions: [PublicBuild, ...PublicBuild[]] }>();
  for (const version of versions) {
    const value = read(version);
    const key = keyOf(value);
    const matching = groups.get(key);
    if (matching) matching.versions.push(version);
    else groups.set(key, { value, versions: [version] });
  }
  return [...groups.values()];
}

function orderedFigures(versions: readonly PublicBuild[], read: (build: PublicBuild) => number): BagEndpoint<number>[] {
  return groupFigures(versions, read).sort((a, b) => a.value - b.value);
}

/** A version whose maker publishes its volume: what the charts and the size groups are made of. */
export type SizedBuild = PublicBuild & { capacityLitres: number };
export const isSized = (build: PublicBuild): build is SizedBuild => build.capacityLitres !== null;

/** Whether a bag's volumes are our estimates; the catalogue refuses a bag that mixes them with published ones. */
export const isEstimated = (model: PublicModel) => model.builds.some((build) => build.capacityEstimated);

/** The volume to put with a bag's name in a chart when it is an estimate, whose mark alone would read as measured. */
export function estimateOf(model: PublicModel): string | undefined {
  const range = valuesOf(modelSummary(model).capacity);
  if (!range || !isEstimated(model)) return;
  return markEstimate(formatRange(formatCapacity(range[0]), formatCapacity(range[1])), true);
}

/** The least and the most `versions` hold, with the sizes they compress and expand to; null when none has a volume. */
export function volumeRange(versions: readonly PublicBuild[]): Range | null {
  const litres = versions.flatMap((b) =>
    isSized(b) ? [b.compressesTo?.litres ?? b.capacityLitres, b.expandsTo?.litres ?? b.capacityLitres] : [],
  );
  return litres.length > 0 ? [Math.min(...litres), Math.max(...litres)] : null;
}

export function litresOf(build: PublicBuild): number {
  if (!isSized(build)) throw new Error(`${build.slug} has no volume`);
  return build.capacityLitres;
}

/** The bags with only their versions that have a volume, for the charts; a bag with none is left out. */
export function sizedModels(models: readonly PublicModel[]): PublicModel[] {
  return models.flatMap((model) => {
    const builds = model.builds.filter(isSized);
    if (builds.length === model.builds.length) return [model];
    return builds.length ? [{ ...model, builds, catalogueBuilds: allVersions(model) }] : [];
  });
}

/** Sizes in order, then a pocket with no size, then not known. */
const laptopOrder = (figure: LaptopFigure | null) => (figure ? (figure.inches ?? 1000) : 1001);

function ends(figures: readonly BagEndpoint<number>[]): BagRange {
  const low = figures[0];
  const high = figures.at(-1);
  if (!low || !high) throw new Error("a range needs at least one figure");
  return [low, high];
}

/** The ends of a figure some versions go without, or null when none has it. */
function endsOfStated(versions: readonly PublicBuild[], read: (build: PublicBuild) => number | null): BagRange | null {
  const figures = groupFigures(versions, read).flatMap(({ value, versions }) =>
    value === null ? [] : [{ value, versions }],
  );
  return figures.length > 0 ? ends(figures.sort((a, b) => a.value - b.value)) : null;
}

export function valuesOf(range: BagRange): Range;
export function valuesOf(range: BagRange | null): Range | null;
export function valuesOf(range: BagRange | null): Range | null {
  return range && [range[0].value, range[1].value];
}

export function poundsOf([low, high]: BagRange): readonly [string, string] {
  const first = formatPounds(low.versions[0].imperialWeight);
  return [first, low.value === high.value ? first : formatPounds(high.versions[0].imperialWeight)];
}

const summaries = new WeakMap<PublicModel, BagSummary>();

/** Built once per catalogue model or section selection, then shared by each static surface. */
export function modelSummary(model: PublicModel): BagSummary {
  const cached = summaries.get(model);
  if (cached) return cached;
  const [first, ...other] = orderedVersions(model);
  if (!first) throw new Error(`${model.slug} has no version`);
  const versions = [first, ...other] as const;
  const [available, ...others] = versions.filter((b) => !b.discontinued);
  const current = available ? ([available, ...others] as const) : versions;
  const prices = groupFigures(current, (build) => build.listPrice?.currency).flatMap((group) => {
    if (group.value === undefined) return [];
    return [
      { currency: group.value, range: ends(orderedFigures(group.versions, (build) => build.listPrice?.amount ?? 0)) },
    ];
  });
  const poundValues = orderedFigures(current, (b) => b.imperialWeight.pounds);
  const summary = {
    versions,
    current,
    onSale: available !== undefined,
    count: versions.length,
    weight: ends(orderedFigures(current, (b) => b.weightGrams)),
    pounds: ends(poundValues),
    poundValues,
    capacity: endsOfStated(current, (b) => b.capacityLitres),
    gramsPerLitre: endsOfStated(current, (b) => b.gramsPerLitre),
    prices,
    priced: current.filter((b) => b.listPrice !== null).length,
    fabrics: groupFigures(versions, (b) => fabricGrade(b) || formatFabric(b.fabric)),
    laptops: groupFigures(versions, laptopFigure, JSON.stringify).sort(
      (a, b) => laptopOrder(a.value) - laptopOrder(b.value),
    ),
    openings: groupFigures(versions, (b) => openingFact(b).text),
  };
  summaries.set(model, summary);
  return summary;
}

/**
 * The size a bag expands to, or compresses to, for the lines that give one volume for all its versions: undefined unless each of them has
 * that volume and that larger size, so a version that does not expand never seems to.
 */
export function bagExpandsTo(model: PublicModel, size: "expandsTo" | "compressesTo" = "expandsTo"): number | undefined {
  const { capacity, current } = modelSummary(model);
  if (!capacity) return undefined;
  const litres = current[0][size]?.litres;
  const shared = capacity[0].value === capacity[1].value && current.every((b) => b[size]?.litres === litres);
  return shared ? litres : undefined;
}

/** "1 of 2 stated" for a bag with a volume on some of the versions its range covers, else "". */
export function volumesStated(model: PublicModel): string {
  const { current } = modelSummary(model);
  const stated = current.filter(isSized).length;
  return stated > 0 && stated < current.length ? `${stated} of ${current.length} stated` : "";
}

/** Bags of one weight go by name, or with `keepTies` stay in the order given. */
export function modelsByLightest(models: readonly PublicModel[], keepTies = false): PublicModel[] {
  return models
    .filter((model) => model.builds.length > 0)
    .sort(
      (a, b) =>
        modelSummary(a).weight[0].value - modelSummary(b).weight[0].value ||
        (keepTies ? 0 : byCodeUnit(a.name, b.name) || byCodeUnit(a.slug, b.slug)),
    );
}

const rangeOf = (values: readonly number[]): Range => [Math.min(...values), Math.max(...values)];

export function listingStats(models: readonly PublicModel[]) {
  const summaries = models.map(modelSummary);
  const volumes = summaries.flatMap((s) => valuesOf(s.capacity) ?? []);
  const capacity = volumes.length > 0 ? rangeOf(volumes) : null;
  const published = summaries.flatMap((s) => (s.current[0].capacityEstimated ? [] : (valuesOf(s.capacity) ?? [])));
  return {
    weight: rangeOf(summaries.flatMap((s) => valuesOf(s.weight))),
    pounds: poundsOf(ends(summaries.flatMap((s) => s.pounds).sort((a, b) => a.value - b.value))),
    capacity,
    /** True where only an estimate gives an end of the range; otherwise absent, as in the public data. */
    capacityEstimated: capacity?.some((end) => !published.includes(end)) || undefined,
    gramsPerLitre: rangeOf(summaries.flatMap((s) => valuesOf(s.gramsPerLitre) ?? [])),
    price: rangeOf(summaries.flatMap((s) => s.prices.flatMap((p) => valuesOf(p.range)))),
  };
}

export interface BagRank {
  position: number;
  of: number;
  line: string;
  weightGrams: number;
  decidingGrams?: number;
}

function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? "th" : (({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th");
  return `${n}${suffix}`;
}

interface RankedBag {
  slug: string;
  low: number;
  high: number;
  poundsAtLow?: readonly number[];
}

/** The places a bag is told exactly. Past them its line gives a share, so that one more bag rewrites a few pages, not half. */
const EXACT_PLACES = 10;

/**
 * A bag shares its position with other bags whose lightest versions match its own. `listed` counts the bags beside them
 * that have no rank too: a bag is "the only" one only in a list of one. A share counts from the nearer end, takes in every bag of the same
 * weight and is rounded up to a tenth, so the line holds for them all.
 */
export function rankBags(bags: readonly RankedBag[], noun = "bag", listed = bags.length): Map<string, BagRank> {
  if (!bags.every(({ low, high }) => Number.isFinite(low) && Number.isFinite(high))) {
    throw new Error("a bag’s weight range needs finite figures");
  }
  const byLow = [...bags].sort((a, b) => a.low - b.low);
  const [heaviest, next] = [...bags].sort((a, b) => b.high - a.high);
  const ranks = new Map<string, BagRank>();
  for (let start = 0; start < byLow.length; ) {
    const low = byLow[start]?.low;
    let end = start + 1;
    while (end < byLow.length && byLow[end]?.low === low) end++;
    const tied = byLow.slice(start, end);
    const joint = tied.length > 1;
    const pounds = new Set(tied.flatMap((bag) => bag.poundsAtLow ?? []));
    const position = start + 1;
    // Whole numbers are divided last, so exactly a tenth stays 10%. At most one end can be within half the list.
    const percent = (count: number) => Math.ceil((count * 10) / bags.length) * 10;
    const [fromLight, fromHeavy] = [percent(end), percent(bags.length - start)];
    const share =
      fromLight <= 50
        ? `In the lightest ${fromLight}% of`
        : fromHeavy <= 50
          ? `In the heaviest ${fromHeavy}% of`
          : "In the middle of the";
    for (const bag of tied) {
      const otherMax = (!joint && heaviest === bag ? next : heaviest)?.high ?? 0;
      const order = position === 1 ? "lightest" : bag.low >= otherMax ? "heaviest" : `${ordinal(position)} lightest`;
      const exact = position <= EXACT_PLACES || order === "heaviest";
      const phrase = joint ? `Joint ${order}` : order.charAt(0).toUpperCase() + order.slice(1);
      ranks.set(bag.slug, {
        position,
        of: bags.length,
        weightGrams: bag.low,
        line: exact ? `${listed === 1 ? "The only" : phrase} ${noun} listed` : `${share} ${noun}s listed`,
        ...(exact && joint && pounds.size > 1 ? { decidingGrams: bag.low } : {}),
      });
    }
    start = end;
  }
  return ranks;
}

const ranks = new WeakMap<readonly PublicModel[], { noun: string; ranked: Map<string, BagRank> }>();

/** Ranks the bags on sale among themselves; a bag with nothing on sale has no rank. */
export function listingRanks(models: readonly PublicModel[], noun = "backpack"): ReadonlyMap<string, BagRank> {
  const cached = ranks.get(models);
  if (cached?.noun === noun) return cached.ranked;
  const listed = models.filter((model) => model.builds.length > 0);
  const ranked = rankBags(
    listed.flatMap((model) => {
      const { onSale, weight } = modelSummary(model);
      if (!onSale) return [];
      const [low, high] = weight;
      return {
        slug: model.slug,
        low: low.value,
        high: high.value,
        poundsAtLow: low.versions.map((b) => b.imperialWeight.pounds),
      };
    }),
    noun,
    listed.length,
  );
  ranks.set(models, { noun, ranked });
  return ranked;
}
