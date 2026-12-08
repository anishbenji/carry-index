import type { ClaimSourceRef, PublicBuild, PublicCatalogue, PublicModel, SourceRef } from "@cj/schema";
import { fabricPath } from "./content-routes.ts";
import { NNBSP } from "./format.ts";
import { formatPounds } from "./scripts/units.ts";

/** A reference-list entry: a cited page with its kind (`data/sources.yaml`). */
export type ReferenceRef = PublicCatalogue["references"]["reviews"][number];

/**
 * The listing's words and figures that are worked out from the public catalogue export (`PublicCatalogue`): prices,
 * dimensions, dates, support lines, link names, the chart's class ranges and the cards' sort and filter keys. Pure,
 * so the page and its tests share them; nothing here reads anything the export does not carry.
 */

export type BuildClass = PublicModel["buildClass"];
export const BUILD_CLASSES: readonly BuildClass[] = ["structured", "ultralight", "packable"];
export const CLASS_NAMES: Readonly<Record<BuildClass, string>> = {
  structured: "Structured",
  ultralight: "Ultralight",
  packable: "Packable",
};

/** A list price as the maker lists it: "$289", "$349.99"; whole amounts drop the cents. */
export function formatPrice(price: { amount: number; currency: string }): string {
  const whole = Number.isInteger(price.amount);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: price.currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(price.amount);
}

/** A price range in one currency: "$215 – $425", or one price when both ends match. */
export function formatPriceRange(range: { currency: string; min: number; max: number }): string {
  const low = formatPrice({ amount: range.min, currency: range.currency });
  return range.min === range.max ? low : `${low} – ${formatPrice({ amount: range.max, currency: range.currency })}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** An ISO date as the page shows it: "2026-11-13" is "13 Nov 2026". Throws on anything else. */
export function formatDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = MONTHS[Number(match?.[2]) - 1];
  if (!match || month === undefined) throw new Error(`not an ISO date: ${iso}`);
  return `${Number(match[3])} ${month} ${match[1]}`;
}

/**
 * A shown date back as an ISO date, for `<time datetime>` and the sitemap: "23 Oct 2026" is "2026-10-23". Throws on
 * anything else, a day the month does not have included.
 */
export function isoFromDate(shown: string): string {
  const [, day = "", name = "", year] = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(shown) ?? [];
  const month = String(MONTHS.indexOf(name) + 1).padStart(2, "0");
  const iso = `${year}-${month}-${day.padStart(2, "0")}`;
  if (!isIsoDate(iso)) throw new Error(`not a date: ${shown}`);
  return iso;
}

/** Whether the text is a real day written `YYYY-MM-DD`, in year 1 or later (HTML and sitemaps have no year zero). */
export function isIsoDate(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(text) &&
    !text.startsWith("0000") &&
    !Number.isNaN(time) &&
    new Date(time).toISOString().startsWith(text)
  );
}

/**
 * Millimetres as centimetres: "49 cm", "48.2 cm". A size converted from the maker's inches is rounded to the whole
 * centimetre, as the about text says.
 */
export function formatCm(mm: number, converted: boolean): string {
  const cm = converted ? Math.round(mm / 10) : Math.round(mm) / 10;
  return `${cm}${NNBSP}cm`;
}

/** A nominal laptop size in inches, marked with a double prime (U+2033): 16 is `16″`, 15.5 is `15.5″`. */
export function formatLaptop(inches: number): string {
  return `${inches}\u2033`;
}

/** A page's host name without a leading "www.": what the page shows for a link to it. */
export function hostOf(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

/**
 * An outbound link's address, checked where it is written into the page: only `https:` with a host. The export's
 * schema already refuses anything else; this keeps the page from ever writing another scheme if that changes.
 */
export function externalHref(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname === "") throw new Error(`not an https link: ${url}`);
  return parsed.href;
}

/** A build's exact fabrics and grades, from its listed shell fabrics in order, each style once ("ULTRA 400X"). */
export function fabricGrades(build: Pick<PublicBuild, "shellFabrics">): string[] {
  return [...new Set(build.shellFabrics.map((fabric) => fabric.style))];
}

/** The grades as one string ("ULTRA 400X", or "ULTRA 400X · ULTRA 200X" for a shell in two); empty when none is listed. */
export function fabricGrade(build: Pick<PublicBuild, "shellFabrics">): string {
  return fabricGrades(build).join(" · ");
}

/**
 * The fabric note that covers a grade: every ULTRA style is on `/fabrics/ultra`, Graflyte on `/fabrics/graflyte`. A
 * grade with no note of its own has none, and is shown as plain text.
 */
export function fabricNotePath(style: string): string | undefined {
  if (/^ultra\b/i.test(style)) return fabricPath("ultra");
  if (/\bgraflyte\b/i.test(style)) return fabricPath("graflyte");
  return undefined;
}

/**
 * The tag after one of a claim's sources when it covered another version of the bag (" – first EDX", an en dash
 * the owner chose on 1 Dec 2026), else empty. It follows that source only, so no other source reads as covering
 * another version (voice review, rule 2). The build note stays in the export; the card states the sources, never how
 * many agree (site audit 0.16).
 */
export function sourceVersion(source: Pick<ClaimSourceRef, "version">): string {
  return source.version === null ? "" : ` – ${source.version}`;
}

/** A cited source's link name, which makes sense out of context: "Pack Hacker on the Travel Pack 4 28L". */
export function sourceLinkName(source: Pick<SourceRef, "name">, subject: string): string {
  return `${source.name} on the ${subject}`;
}

/**
 * The card-wide number of each cited page whose publisher has more than one page cited on the card, publisher by
 * publisher in the order first cited. A number stands for one page, so link names that carry it are unambiguous.
 */
export function sourcePageNumbers(sources: readonly Pick<SourceRef, "name" | "url">[]): ReadonlyMap<string, number> {
  const numbers = new Map<string, number>();
  for (const group of groupSources(sources)) {
    if (group.urls.length === 1) continue;
    // A page two publishers both cite keeps the number it got first, so no number stands for two pages.
    for (const url of group.urls) if (!numbers.has(url)) numbers.set(url, numbers.size + 1);
  }
  return numbers;
}

/** Sources by publisher, in the order first cited, each publisher's pages once. */
export function groupSources(sources: readonly Pick<SourceRef, "name" | "url">[]): { name: string; urls: string[] }[] {
  const byName = new Map<string, Set<string>>();
  for (const source of sources) byName.set(source.name, (byName.get(source.name) ?? new Set()).add(source.url));
  return [...byName].map(([name, urls]) => ({ name, urls: [...urls] }));
}

/** The maker link's name: its visible text first ("View on aersf.com"), then the build it is for. */
export function productLinkName(url: string, build: string): string {
  return `View on ${hostOf(url)}: ${build}`;
}

/** The Source row's link name (the price's page): its visible text (the host) first, then what it is. */
export function priceSourceLinkName(url: string, build: string): string {
  return `${hostOf(url)}: price source for the ${build}`;
}

/** A figure's source link name: the publisher first, then which figure of which build, and when it was checked. */
export function sourceCreditName(source: { name: string; checked: string }, what: string, build: string): string {
  return `${source.name}: ${what} source for the ${build}, checked ${formatDate(source.checked)}`;
}

/**
 * The references' groups by source kind, in the order the page lists them; retailer pages are not reviews. A maker's
 * own page (`maker-page`, `maker-other`) that `groupReferences` does not leave out goes under "Other sources".
 */
export const REFERENCE_GROUPS: readonly { title: string; kinds: readonly ReferenceRef["kind"][] }[] = [
  { title: "Reviews", kinds: ["review"] },
  { title: "Video reviews", kinds: ["video"] },
  { title: "Owner posts", kinds: ["forum"] },
  { title: "Owner reviews on retailers' pages", kinds: ["retailer"] },
  { title: "Other sources", kinds: ["launch-coverage", "other", "maker-page", "maker-other"] },
];

/**
 * The cited sources by group, each group's entries in export order; a group with none is left out. A maker's own page
 * is left out only when every link its entry would render (the page and its archived copy) is already rendered on the
 * page, `rendered` (hrefs as `externalHref` writes them): it adds nothing a reader could not reach (owner, 3 Dec 2026).
 */
export function groupReferences(
  refs: readonly ReferenceRef[],
  rendered: ReadonlySet<string>,
): { title: string; items: ReferenceRef[] }[] {
  const redundant = (r: ReferenceRef) =>
    (r.kind === "maker-page" || r.kind === "maker-other") &&
    [r.url, r.archived].every((href) => href === undefined || rendered.has(externalHref(href)));
  const shown = refs.filter((r) => !redundant(r));
  return REFERENCE_GROUPS.map((g) => ({ title: g.title, items: shown.filter((r) => g.kinds.includes(r.kind)) })).filter(
    (g) => g.items.length > 0,
  );
}

/**
 * The references a bag's page lists: the entries of `references` that the model's own lines (For, Against, Notes and
 * Maker says) cite, in export order. A page only its specs link is not one of them.
 */
export function bagReferences(
  model: PublicModel,
  references: Pick<PublicCatalogue["references"], "reviews" | "launchCoverage">,
): { reviews: ReferenceRef[]; launchCoverage: ReferenceRef[] } {
  const lines = [...model.claims.for, ...model.claims.against, ...model.claims.notes, ...model.makerSays];
  const cited = new Set(lines.flatMap((line) => line.sources.map((source) => source.url)));
  return {
    reviews: references.reviews.filter((r) => cited.has(r.url)),
    launchCoverage: references.launchCoverage.filter((r) => cited.has(r.url)),
  };
}

/** The made-in source link's name: its visible text (the publisher) first, then what it states. */
export function madeInLinkName(source: Pick<SourceRef, "name">, build: string): string {
  return `${source.name}: where the ${build} is made`;
}

/** A reference list entry's link name: the publisher and the page title when on file. */
export function referenceName(source: Pick<SourceRef, "name" | "title">): string {
  return source.title === null ? source.name : `${source.name}: ${source.title}`;
}

export type Range = readonly [number, number];

/** Grams per litre, lowest and highest, across each build class's listed builds; a class with no build is absent. */
export function classRanges(models: readonly PublicModel[]): Partial<Record<BuildClass, Range>> {
  const out: Partial<Record<BuildClass, Range>> = {};
  for (const model of models) {
    for (const build of model.builds) {
      const range = out[model.buildClass];
      const v = build.gramsPerLitre;
      out[model.buildClass] = range ? [Math.min(range[0], v), Math.max(range[1], v)] : [v, v];
    }
  }
  return out;
}

/**
 * The fabric strip's "Used by" line for a fabric card covering `styles`: the listed models with a build in one of
 * them, grouped by maker line (`makerLine`) in listing order ("Aer City Pack Pro 2 24L and Travel Pack 4 28L; Ctactical
 * CT21 Lite"), so a model made with a second maker is listed under both ("Matador × Carryology"), apart from its
 * brand's own models. With more than one style, each model names the style it uses. Empty when no listed build uses
 * them.
 */
export function usedBy(models: readonly PublicModel[], styles: readonly string[]): string {
  const byMaker = new Map<string, string[]>();
  for (const model of models) {
    const used = styles.filter((style) =>
      model.builds.some((build) => build.shellFabrics.some((fabric) => fabric.style === style)),
    );
    if (used.length === 0) continue;
    const name = styles.length > 1 ? `${model.name} (${used.join(", ")})` : model.name;
    const maker = makerLine(model);
    byMaker.set(maker, [...(byMaker.get(maker) ?? []), name]);
  }
  return [...byMaker].map(([maker, names]) => `${maker} ${joinAnd(names)}`).join("; ");
}

/**
 * The model's maker line: its brand, then the maker it was made with after "×" when it has one ("Matador ×
 * Carryology"). A collaborator named on a model is a maker of it (F-8).
 */
export function makerLine(model: { brand: string; collab?: string | undefined }): string {
  return model.collab === undefined ? model.brand : `${model.brand} × ${model.collab}`;
}

/** "a", "a and b", "a, b and c". */
export function joinAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The build a model's card shows first: its lightest, then by name and slug. */
export function defaultBuild(model: PublicModel): PublicBuild {
  const [first] = [...model.builds].sort(
    (a, b) =>
      a.weightGrams - b.weightGrams || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.slug < b.slug ? -1 : 1),
  );
  if (!first) throw new Error(`${model.slug} has no build`);
  return first;
}

/**
 * The single currency every listed price is in, or null when prices are in more than one (a price sort would then
 * compare unlike amounts) or none is listed.
 */
export function singleCurrency(models: readonly PublicModel[]): string | null {
  const currencies = new Set(
    models.flatMap((model) => model.builds.flatMap((build) => (build.listPrice ? [build.listPrice.currency] : []))),
  );
  return currencies.size === 1 ? ([...currencies][0] as string) : null;
}

/** What a listing card carries for the island's sort and filter: its default build's figures and its class. */
export interface CardKeys {
  build: string;
  weightGrams: number;
  capacityLitres: number;
  /** The model's own brand: the sort key for "maker A to Z". */
  maker: string;
  /** The maker the model was made with, when it has one: the maker filter matches it too. */
  collab?: string;
  price: number | null;
  gramsPerLitre: number;
  buildClass: BuildClass;
}

export function cardKeys(model: PublicModel): CardKeys {
  const build = defaultBuild(model);
  return {
    build: build.slug,
    weightGrams: build.weightGrams,
    capacityLitres: build.capacityLitres,
    maker: model.brand,
    ...(model.collab === undefined ? {} : { collab: model.collab }),
    price: build.listPrice?.amount ?? null,
    gramsPerLitre: build.gramsPerLitre,
    buildClass: model.buildClass,
  };
}

/**
 * The listed weights (grams) shared by builds whose makers' own imperial figures differ: their joint rank, a verdict
 * from the grams (units rule 3), carries the deciding metric figure in imperial, "(520 g each)".
 */
export function tiedAcrossUnits(builds: readonly PublicBuild[]): ReadonlySet<number> {
  const pounds = new Map<number, Set<string>>();
  for (const b of builds) {
    const seen = pounds.get(b.weightGrams) ?? new Set<string>();
    seen.add(formatPounds(b.imperialWeight));
    pounds.set(b.weightGrams, seen);
  }
  return new Set([...pounds].filter(([, seen]) => seen.size > 1).map(([grams]) => grams));
}
