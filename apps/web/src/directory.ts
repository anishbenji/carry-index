import type { PublicBuild, PublicModel } from "@cj/schema";
import { fabricNoteId } from "./listing-view.ts";
import { BACKPACK_FALLBACK_FILE, BAGS_PATH } from "./routes.ts";
import { parse, passes, range, VOLUME_BANDS } from "./scripts/listing-rules.ts";
import { modelSummary } from "./view.ts";

/** A bag type's section of `/bags`: its name, and its id there, which is also its short address (ADR-0056). */
interface TypeSection {
  id: string;
  name: string;
}

/** The bag types in the order of `docs/bag-types.md`, which is the order of the sections. */
export const TYPE_SECTIONS: Readonly<Record<PublicModel["category"], TypeSection>> = {
  backpack: { id: "backpacks", name: "Backpacks" },
  sling: { id: "slings", name: "Slings" },
  crossbody: { id: "crossbodies", name: "Crossbodies" },
  "hip-pack": { id: "hip-packs", name: "Hip packs" },
  messenger: { id: "messengers", name: "Messengers" },
  satchel: { id: "satchels", name: "Satchels" },
  briefcase: { id: "briefcases", name: "Briefcases" },
  tote: { id: "totes", name: "Totes" },
  duffel: { id: "duffels", name: "Duffels" },
  weekender: { id: "weekenders", name: "Weekenders" },
  "garment-bag": { id: "garment-bags", name: "Garment bags" },
  roller: { id: "rollers", name: "Rollers" },
  pouch: { id: "pouches", name: "Pouches" },
  "dopp-kit": { id: "dopp-kits", name: "Dopp kits" },
  "packing-cube": { id: "packing-cubes", name: "Packing cubes" },
  "laptop-sleeve": { id: "laptop-sleeves", name: "Laptop sleeves" },
};

const byText = (a: string, b: string): number => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x < y ? -1 : x > y ? 1 : 0;
};

/** The sections `/bags` shows: each type with a bag, in type order, its bags by maker then model. */
export function directorySections(
  models: readonly PublicModel[],
): (TypeSection & { models: [PublicModel, ...PublicModel[]] })[] {
  return Object.entries(TYPE_SECTIONS).flatMap(([category, section]) => {
    const [first, ...rest] = models
      .filter((model) => model.category === category && model.builds.length > 0)
      .sort((a, b) => byText(a.brand, b.brand) || byText(a.name, b.name) || byText(a.slug, b.slug));
    return first ? [{ ...section, models: [first, ...rest] }] : [];
  });
}

/** The tokens a filter link matches on the bag as a whole (`scripts/listing-rules.ts`): its sub-styles and carry modes. */
export const entryTokens = (model: PublicModel): string =>
  [...(model.subStyles ?? []).map((style) => `s${style}`), ...model.carryModes.map((mode) => `c${mode}`)].join(" ");

/** A version's family token, plus its fabric note id when its shell grade has a note of its own. */
export function versionTokens(build: PublicModel["builds"][number]) {
  const fabrics = new Set<string>([build.fabric]);
  for (const { style } of build.shellFabrics) {
    const id = fabricNoteId(style);
    if (id) fabrics.add(id);
  }
  return { t: [...fabrics].map((id) => `f${id}`).join(" "), vol: String(build.capacityLitres) };
}

/** The bags and versions a filter link leaves showing, by the rules the browser applies to the same link. */
export function filterModels(models: readonly PublicModel[], link: string): PublicModel[] {
  const state = parse(link);
  if (!state) throw new Error(`not a filter link: ${link}`);
  return models.flatMap((model) => {
    const builds = model.builds.filter((build) => {
      const { t, vol } = versionTokens(build);
      return passes(state, `${entryTokens(model)} ${t}`, vol);
    });
    return builds.length > 0 ? [{ ...model, builds }] : [];
  });
}

const filterKey = (build: PublicBuild): string => {
  const { t, vol } = versionTokens(build);
  return `${t}|${vol}`;
};

/**
 * Whether some filter link shows part of the bag: its versions differ in what a filter reads (fabric or volume). Only
 * such a bag's versions carry figures of their own, so every other bag's markup is as it was before S4.
 */
export const splits = (model: PublicModel): boolean => new Set(model.builds.map(filterKey)).size > 1;

/**
 * The versions some filter link can select (D359): the lightest of each set of versions a filter cannot tell apart.
 * A heavier one in a set is never selected, since the lighter passes wherever it does.
 */
export function selectableVersions(model: PublicModel): PublicBuild[] {
  const seen = new Set<string>();
  return modelSummary(model).versions.filter((build) => !seen.has(filterKey(build)) && seen.add(filterKey(build)));
}

/** The version a bag shows under a filter link (D359): its lightest passing version, the one the browser selects. */
export function selectedVersion(model: PublicModel, link: string): PublicBuild | undefined {
  const [shown] = filterModels([model], link);
  return shown && modelSummary(shown).versions[0];
}

/**
 * A version's own sort figures, named as the bag's are (`cardKeys`), for a bag a filter can split: once a filter
 * hides some of its versions, the bag sorts by its selected one. Its volume is its `data-vol`.
 */
export function versionSortData(model: PublicModel, build: PublicBuild) {
  return splits(model)
    ? { "data-weight-g": build.weightGrams, "data-price": build.listPrice?.amount, "data-gpl": build.gramsPerLitre }
    : {};
}

/** The initial counts use the same version predicate as the enhanced list. */
export function volumePills(models: readonly PublicModel[]) {
  return VOLUME_BANDS.map((value) => {
    const band = range(value);
    if (!band) throw new Error(`Invalid volume band: ${value}`);
    const count = models.filter((model) =>
      model.builds.some((build) => passes({ g: [], v: [band], o: "" }, "", versionTokens(build).vol)),
    ).length;
    return { value, count };
  }).filter(({ count }) => count > 0);
}

/**
 * The `_redirects` rules of the types' short addresses: temporary, to the type's section while it has a bag, and to
 * `/bags` once it has none but `published` (`data/published-addresses.json`) still promises the address. A type with a
 * page of its own (`files`) has no rule. Cloudflare carries the query over.
 */
export function shortAddressRules(
  models: readonly PublicModel[],
  published: readonly string[],
  files: readonly string[],
): string {
  const live = new Set(directorySections(models).map((section) => section.id));
  const types = Object.values(TYPE_SECTIONS)
    .filter(({ id }) => !files.includes(`${id}.html`) && (live.has(id) || published.includes(`/${id}`)))
    .flatMap(({ id }) => {
      const to = live.has(id) ? `${BAGS_PATH}#${id}` : BAGS_PATH;
      return [`/${id} ${to} 302\n`, `/${id}/ ${to} 302\n`];
    })
    .join("");
  // Once a fallback address has shipped, a shorter list must still answer it. Leave the fragment
  // off a numbered page’s destination so the browser carries an old bag link through the temporary redirect.
  let fallbacks = "";
  for (const from of published) {
    const file = `${from.slice(1)}.html`;
    const match = BACKPACK_FALLBACK_FILE.exec(file);
    if (!from.startsWith("/") || !match || files.includes(file)) continue;
    const to = `/${match[1]}${match[2] === "compare" ? "#table" : ""}`;
    fallbacks += `${from} ${to} 302\n${from}/ ${to} 302\n`;
  }
  return types + fallbacks;
}

/** A listing page's file and the bags it lists, with the versions it lists of each. */
export interface ListedPage {
  file: string;
  models: readonly PublicModel[];
}

/**
 * The main page of each listing that shows the same bags in the same versions as an earlier one (ADR-0056, point 5):
 * by file, the file its canonical link names. `listings` is in order of precedence; a main page has no entry.
 */
export function mainListings(listings: readonly ListedPage[]): Map<string, string> {
  const mains = new Map<string, string>();
  const found = new Map<string, string>();
  for (const { file, models } of listings) {
    const key = JSON.stringify(models.flatMap((m) => m.builds.map((build) => [m.slug, build.slug].join(" "))).sort());
    const main = found.get(key);
    if (main === undefined) found.set(key, file);
    else mains.set(file, main);
  }
  return mains;
}
