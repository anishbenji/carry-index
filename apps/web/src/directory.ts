import type { PublicModel } from "@cj/schema";
import { buildFabrics } from "./format.ts";
import { fabricNoteId } from "./listing-view.ts";
import type { TypeGroup } from "./routes.ts";
import { BACKPACK_FALLBACK_FILE, BAGS_PATH, BAGS_PER_PAGE, bagsPagePath, TYPE_GROUPS, UHMWPE_PATH } from "./routes.ts";
import { makerId, NO_VOLUME, parse, passes, range, VOLUME_BANDS } from "./scripts/listing-rules.ts";
import { volumeRange } from "./view.ts";

/** A bag type's section of `/bags`: its name, and its id there, which is also its short address (ADR-0056). */
export interface TypeSection {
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
  "dopp-kit": { id: "wash-bags", name: "Wash bags" },
  "packing-cube": { id: "packing-cubes", name: "Packing cubes" },
  "laptop-sleeve": { id: "laptop-sleeves", name: "Laptop sleeves" },
};

/** A type's short address (ADR-0056): `/bags#<id>` until the type has a page of its own, then that page. */
export const typePath = (section: TypeSection): string => `/${section.id}`;

export function combinedListings(models: readonly PublicModel[], groups: readonly TypeGroup[] = TYPE_GROUPS) {
  const taken = new Set<PublicModel["category"]>(["backpack"]);
  return groups.flatMap((group) => {
    for (const type of group.types) {
      if (taken.has(type)) throw new Error(`Two listings claim ${type}`);
      taken.add(type);
    }
    const first = group.types[0];
    const members = models.filter((m) => m.builds.length && group.types.includes(m.category));
    if (!members.some((m) => m.category === first)) return [];
    const id = TYPE_SECTIONS[first].id;
    return [{ ...group, path: typePath(TYPE_SECTIONS[first]), file: `${id}.html`, models: members }];
  });
}
export type CombinedListing = ReturnType<typeof combinedListings>[number];

/** Where a type without a page of its own shows on the list it shares: that page with its Type filter on. */
const sharedPath = (group: TypeGroup, type: PublicModel["category"]): string =>
  `${typePath(TYPE_SECTIONS[group.types[0]])}#type=${type}`;

/** The link of a section's heading on `/bags`, if one of `typePages` lists the type; `label` when its name alone is not enough. */
export function headingLink(
  section: TypeSection,
  typePages: readonly string[] = [],
): { href: string; label?: string } | undefined {
  if (typePages.includes(section.id)) return { href: typePath(section) };
  for (const group of TYPE_GROUPS) {
    const type = group.types.find((type) => TYPE_SECTIONS[type].id === section.id);
    if (type && typePages.includes(TYPE_SECTIONS[group.types[0]].id))
      return { href: sharedPath(group, type), label: `${section.name}, on the ${group.title} page` };
  }
  return undefined;
}

/** A to Z, whatever the capitals. */
export const byText = (a: string, b: string): number => {
  const [x, y] = [a.toLowerCase(), b.toLowerCase()];
  return x < y ? -1 : x > y ? 1 : 0;
};

/** What a section of a page lists: at least one bag. */
export interface Listed {
  models: [PublicModel, ...PublicModel[]];
}

/** The sections `/bags` shows: each type with a bag, in type order, its bags by maker then model. */
export function directorySections(models: readonly PublicModel[]): (TypeSection & Listed)[] {
  return Object.entries(TYPE_SECTIONS).flatMap(([category, section]) => {
    const [first, ...rest] = models
      .filter((model) => model.category === category && model.builds.length > 0)
      .sort((a, b) => byText(a.brand, b.brand) || byText(a.name, b.name) || byText(a.slug, b.slug));
    return first ? [{ ...section, models: [first, ...rest] }] : [];
  });
}

/**
 * The sections cut into pages of at most `perPage` bags, in the one order. A section that does not fit in what is left
 * of a page starts the next one, and only a section longer than a whole page is cut: it goes on at the top of the next
 * page, where the sections after it follow.
 */
export function cutPages<T>(sections: readonly (T & Listed)[], perPage: number): [(T & Listed)[], ...(T & Listed)[][]] {
  const pages: [(T & Listed)[], ...(T & Listed)[][]] = [[]];
  let page = pages[0];
  let room = perPage;
  for (const section of sections) {
    for (let from = 0; from < section.models.length; from += perPage) {
      const [first, ...rest] = section.models.slice(from, from + perPage);
      if (!first) break;
      if (rest.length >= room) {
        page = [];
        pages.push(page);
        room = perPage;
      }
      page.push({ ...section, models: [first, ...rest] });
      room -= rest.length + 1;
    }
  }
  return pages;
}

/** The sections on each page of `/bags`: one a type. */
export const directoryPages = (models: readonly PublicModel[]) => cutPages(directorySections(models), BAGS_PER_PAGE);

/** The page each section starts on, by its id: of `/bags`, unless `pathOf` gives another list's pages. */
export function sectionPages(
  pages: readonly (readonly { id: string }[])[],
  pathOf: (n: number) => string = bagsPagePath,
): Map<string, string> {
  const paths = new Map<string, string>();
  pages.forEach((sections, i) => {
    for (const { id } of sections) if (!paths.has(id)) paths.set(id, pathOf(i + 1));
  });
  return paths;
}

/** The number of bags `/bags` shows beside its filters; the home page shows the same one. */
export const directoryTotal = (models: readonly PublicModel[]): number =>
  directorySections(models).reduce((sum, section) => sum + section.models.length, 0);

const makersOf = (model: PublicModel) => (model.collab === undefined ? [model.brand] : [model.brand, model.collab]);

export function makerLabels(models: readonly PublicModel[]) {
  const labels: Record<string, string> = {};
  for (const name of models.flatMap(makersOf)) {
    const id = makerId(name);
    if (Object.hasOwn(labels, id) && labels[id] !== name) throw new Error(`Conflicting maker ID: ${id}`);
    labels[id] = name;
  }
  return labels;
}

/** The tokens a filter link matches on the bag as a whole. */
export const entryTokens = (model: PublicModel): string =>
  [
    ...makersOf(model).map((name) => `m${makerId(name)}`),
    `b${model.buildClass}`,
    ...(model.subStyles ?? []).map((style) => `s${style}`),
    ...model.carryModes.map((mode) => `c${mode}`),
  ].join(" ");

/**
 * A token for each family a version is listed under, plus a token for each shell grade that has a filter of its own.
 * `vol` starts with the volume in the record, which sorts, and goes on to any smaller or larger size: `35-45` or
 * `35,30-45`.
 */
export function versionTokens(build: PublicModel["builds"][number]) {
  const fabrics = new Set<string>(buildFabrics(build));
  for (const { style } of build.shellFabrics) {
    // Axodyne has no fabric note of its own, only a section of the UHMWPE one.
    const id = style === "Axodyne" ? "axodyne" : fabricNoteId(style);
    if (id) fabrics.add(id);
  }
  const litres = build.capacityLitres;
  const [low, high] = volumeRange([build]) ?? [];
  const span = low === high ? low : `${low}-${high}`;
  const vol = String(litres === null ? NO_VOLUME : low === litres ? span : `${litres},${span}`);
  return { t: [...fabrics].map((id) => `f${id}`).join(" "), vol };
}

/** The bags and versions a filter link leaves showing, by the rules the browser applies to the same link. */
export function filterModels(models: readonly PublicModel[], link: string): PublicModel[] {
  const state = parse(link, [], "", makerLabels(models));
  if (!state && parse(link)) return [...models];
  if (!state) throw new Error(`not a filter link: ${link}`);
  return models.flatMap((model) => {
    const builds = model.builds.filter((build) => {
      const { t, vol } = versionTokens(build);
      return passes(state, `${entryTokens(model)} ${t}`, vol);
    });
    if (!builds.length) return [];
    if (builds.length === model.builds.length) return [model];
    return [{ ...model, builds, catalogueBuilds: model.builds }];
  });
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
 * The `_redirects` rules of the types' short addresses: temporary, to the type's section, on the page of
 * `/bags` it starts on, while it has a bag, and to `/bags` once it has none but `published` (`data/published-addresses.json`) still promises the address. A type with a
 * page of its own (`files`) has no rule. The retired UHMWPE address moves permanently. Cloudflare carries the query over.
 */
export function shortAddressRules(
  models: readonly PublicModel[],
  published: readonly string[],
  files: readonly string[],
): string {
  const live = sectionPages(directoryPages(models));
  const aliases = new Map<string, string>();
  for (const group of combinedListings(models)) {
    if (files.includes(group.file))
      for (const type of group.types.slice(1)) aliases.set(TYPE_SECTIONS[type].id, sharedPath(group, type));
  }
  const types = Object.values(TYPE_SECTIONS)
    .filter(
      ({ id }) => !files.includes(`${id}.html`) && (aliases.has(id) || live.has(id) || published.includes(`/${id}`)),
    )
    .flatMap(({ id }) => {
      const page = live.get(id);
      const to = aliases.get(id) ?? (page ? `${page}#${id}` : BAGS_PATH);
      return [`/${id} ${to} 302\n`, `/${id}/ ${to} 302\n`];
    })
    .join("");
  // Once a fallback address has shipped, a shorter list must still answer it. Leave the fragment
  // off a numbered page’s destination so the browser carries an old bag link through the temporary redirect.
  let fallbacks = "";
  for (const from of published) {
    if (from === "/uhmwpe-backpacks") {
      fallbacks += `${from} ${UHMWPE_PATH} 301\n${from}/ ${UHMWPE_PATH} 301\n`;
      continue;
    }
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
