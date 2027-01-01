import type { PublicBuild, PublicModel } from "@cj/schema";
import type { Listed } from "../src/directory.ts";
import { byText, cutPages, directorySections, filterModels } from "../src/directory.ts";
import { joinAnd } from "../src/listing-view.ts";
import type { Block, Inline } from "../src/markdown.ts";
import { bagPath, versionPath } from "../src/routes.ts";
import { allVersions, buildStatus, versionName } from "../src/view.ts";

/** A bag in one row of a list: the versions of it the row is about. */
interface Entry {
  model: PublicModel;
  builds: PublicBuild[];
}

export function grouped<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const item of items) by.set(key(item), [...(by.get(key(item)) ?? []), item]);
  return by;
}

const text = (value: string): Inline => ({ kind: "text", text: value });

/** The items as "A, B and C". */
export const inlineAnd = (items: readonly Inline[][]): Inline[] =>
  items.flatMap((item, i) => [...(i === 0 ? [] : [text(i === items.length - 1 ? " and " : ", ")]), ...item]);

/**
 * Each maker, A to Z, with its bags in the order `/bags` shows them. A bag made with a second maker (`collab`) is under
 * both (F-8).
 */
export function byMaker(models: readonly PublicModel[]): [maker: string, models: PublicModel[]][] {
  const by = new Map<string, PublicModel[]>();
  for (const model of directorySections(models).flatMap((section) => section.models)) {
    for (const brand of model.collab === undefined ? [model.brand] : [model.brand, model.collab]) {
      by.set(brand, [...(by.get(brand) ?? []), model]);
    }
  }
  return [...by].sort(([a], [b]) => byText(a, b));
}

/** " (limited edition)" when it is true of every version in the row, else " (Tan, limited edition)" for each it is true of. */
function statuses(builds: readonly PublicBuild[]): string {
  const by = grouped(builds, (build) => buildStatus(build).toLowerCase().replace(" · ", ", "));
  const notes = [...by].flatMap(([status, some]) => {
    if (status === "") return [];
    return by.size === 1 ? [status] : [`${joinAnd(some.map(versionName))}, ${status}`];
  });
  return notes.length ? ` (${notes.join("; ")})` : "";
}

/** The bag's link, to the version when the row is about one of several, and what is true of the versions in the row. */
function entryLink({ model, builds }: Entry, shown: string): Inline[] {
  const [only, ...others] = builds;
  const one = only && !others.length && allVersions(model).length > 1;
  const status = statuses(builds);
  return [
    {
      kind: "link",
      href: one ? versionPath(model.slug, only.slug) : bagPath(model.slug),
      content: [text(shown)],
      ...(shown !== model.name && { label: model.name }),
    },
    ...(status ? [text(status)] : []),
  ];
}

const SIZE = / \(?\d+(?:\.\d+)?L\)?$/;

/** The bags, the sizes of one joined: "City Pack 2, Travel Pack 4 28L and 35L". */
function bagLinks(entries: readonly Entry[]): Inline[] {
  // A name before a size keeps its space, so it never equals the name of a bag without one.
  const by = grouped(entries, ({ model }) => model.name.replace(SIZE, " "));
  return inlineAnd(
    [...by].map(([name, sizes]) => {
      const [first, ...others] = sizes;
      if (first && !others.length) return entryLink(first, first.model.name);
      return [text(name), ...inlineAnd(sizes.map((size) => entryLink(size, size.model.name.slice(name.length))))];
    }),
  );
}

/**
 * The fabrics with too many bags to name on their note (its page budget, N2): each has a page of its own for them,
 * `/fabrics/<id>-makers`. A list, not a measurement: every new address needs a line in `data/published-addresses.json`.
 */
export const MAKER_PAGES: readonly string[] = ["nylon", "x-pac", "ultra", "polyester"];

/** A maker's bags in one fabric: all of them, or those one page lists. */
export type MakerBags = { maker: string } & Listed;

/**
 * The most bags one page of a fabric's makers' page lists, so that the longest notes and sources still fit its size
 * limit. A bag counts once under each of its makers, however many of its versions are listed.
 */
export const MAKER_BAGS_PER_PAGE = 150;

/** Each maker, A to Z, with its bags that have a version mainly of the fabric. */
function makersIn(models: readonly PublicModel[], fabric: string): MakerBags[] {
  return byMaker(filterModels(models, `?fabric=${fabric}`)).flatMap(([maker, [first, ...rest]]) =>
    first ? [{ maker, models: [first, ...rest] }] : [],
  );
}

/** The makers on each numbered page of a fabric's makers' page. */
export const makerPages = (models: readonly PublicModel[], fabric: string) =>
  cutPages(makersIn(models, fabric), MAKER_BAGS_PER_PAGE);

/** An item for each exact fabric, with the bags it is on. */
export function fabricItems(models: readonly PublicModel[]): Inline[][] {
  const byFabric = new Map<string, Entry[]>();
  for (const model of models) {
    const styles = grouped(model.builds, (build) =>
      joinAnd([...new Set(build.shellFabrics.map(({ style }) => style))]),
    );
    for (const [style, builds] of styles) byFabric.set(style, [...(byFabric.get(style) ?? []), { model, builds }]);
  }
  return [...byFabric].map(([style, entries]) => [
    { kind: "strong", content: [text(`${style}:`)] },
    text(" "),
    ...bagLinks(entries),
    text("."),
  ]);
}

/** The bags with a version mainly of the fabric, as a note lists them: a heading for each maker, then its fabrics. */
export const makerLists = (models: readonly PublicModel[], fabric: string): Block[] =>
  makersIn(models, fabric).flatMap(({ maker, models: bags }): Block[] => [
    { kind: "heading", level: 3, content: [text(maker)] },
    { kind: "list", ordered: false, start: 1, items: fabricItems(bags) },
  ]);
