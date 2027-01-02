import type { PublicModel } from "@cj/schema";
import { MAKERS_PATH, pagePath, SITE_ORIGIN } from "../src/content-routes.ts";
import { filterModels, TYPE_SECTIONS, typePath, versionTokens } from "../src/directory.ts";
import {
  BACKPACKS_PATH,
  BAGS_PATH,
  bagPath,
  FABRIC_PAGES,
  HOME_FILE,
  numberedPath,
  TYPE_GROUPS,
  versionId,
} from "../src/routes.ts";
import { VOLUME_BANDS } from "../src/scripts/listing-rules.ts";
import { laterPath } from "./later-cards.ts";
import { MAKER_BAGS_PER_PAGE, MAKER_PAGES } from "./maker-lists.ts";

/*
 * What a reader relies on for every bag, read from the finished pages and compared with the catalogue, without a
 * browser: a bag is once in each list it belongs to, a link reaches what it names, and a count is the number of bags
 * there. What belongs where is worked out here from the bags' records, not taken from the page being checked.
 *
 * A message names pages and bags by their addresses, which the site publishes, and a link only by its length: a build's
 * log is public, and the text of a wrong link may be anything.
 */

type Files = ReadonlyMap<string, string>;

const TAG = `(?:[^>"]|"[^"]*")*`;
const LINK = new RegExp(String.raw`<a(\s${TAG})>`, "g");
const CARDS = new RegExp(String.raw`<ol(\s${TAG})>`, "g");
const ROW = new RegExp(String.raw`<(?:li|tr)(\s${TAG})>`, "g");
const PAGE_LINK = new RegExp(String.raw`<a(\s${TAG})>Page (\d+)</a>`, "g");

const attribute = (tag: string, name: string): string | undefined =>
  new RegExp(String.raw`\s${name}="([^"]*)"`).exec(tag)?.[1]?.replaceAll("&amp;", "&");

const text = (html: string): string =>
  [...html.matchAll(/(?:^|>)([^<]*)/g)]
    .map(([, run = ""]) => run)
    .join("")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replaceAll("&amp;", "&")
    .trim();

/** What follows `start` in the page, up to the next `end` or the end of the page. */
function part(html: string, start: string, end: string): string {
  const from = html.indexOf(start);
  if (from < 0) return "";
  const to = html.indexOf(end, from + start.length);
  return html.slice(from, to < 0 ? undefined : to);
}

/** The bag a link's tag opens, at the top or at a version, if it opens one. */
const bagOf = (tag = ""): string | undefined => /^\/bags\/([a-z0-9-]+)(?:#|$)/.exec(attribute(tag, "href") ?? "")?.[1];

const bagsIn = (html: string): string[] => [...html.matchAll(LINK)].flatMap(([, tag]) => bagOf(tag) ?? []);

interface Row {
  slug: string;
  /** The bag its first link to one opens. */
  opens: string | undefined;
}

/** The rows of bags in a list or table. A table's hidden version rows aren't rows of bags. */
function rowsOf(html: string): Row[] {
  const rows = [...html.matchAll(ROW)].flatMap(({ 0: whole, 1: tag = "", index }) => {
    const slug = attribute(tag, "data-model");
    if (slug === undefined || attribute(tag, "data-version") !== undefined) return [];
    return [{ slug, from: index + whole.length }];
  });
  return rows.map(({ slug, from }, i) => ({ slug, opens: bagsIn(html.slice(from, rows[i + 1]?.from))[0] }));
}

/** Every list of bags the catalogue calls for, by address, with the bags on it and the versions it lists of each. */
function listsOf(models: readonly PublicModel[]): Map<string, PublicModel[]> {
  const live = models.filter(({ builds }) => builds.length > 0);
  const backpacks = live.filter(({ category }) => category === "backpack");
  const lists = new Map([
    [BAGS_PATH, live],
    [BACKPACKS_PATH, backpacks],
  ]);
  for (const { id } of FABRIC_PAGES) {
    const own = inFabric(backpacks, id);
    if (own.length > 0) lists.set(`${BACKPACKS_PATH}/${id}`, own);
  }
  for (const { types } of TYPE_GROUPS) {
    const own = live.filter(({ category }) => types.includes(category));
    if (own.some(({ category }) => category === types[0])) lists.set(typePath(TYPE_SECTIONS[types[0]]), own);
  }
  return lists;
}

const fabricsOf = (build: PublicModel["builds"][number]): string[] =>
  versionTokens(build)
    .t.split(" ")
    .map((token) => token.slice(1));

/** The bags with a version in the fabric, each with those versions alone. */
const inFabric = (models: readonly PublicModel[], id: string): PublicModel[] =>
  models.flatMap((model) => {
    const builds = model.builds.filter((build) => fabricsOf(build).includes(id));
    return builds.length > 0 ? [{ ...model, builds }] : [];
  });

/**
 * How the bags found differ from those expected, one line a fault, or nothing when each is there once. `mentions` are
 * allowed: the place also has written text, which may name any bag.
 */
function onceEach(where: string, found: readonly string[], expected: Iterable<string>, mentions = false): string[] {
  const times = new Map<string, number>();
  for (const slug of found) times.set(slug, (times.get(slug) ?? 0) + 1);
  const wanted = new Set(expected);
  return [
    ...[...wanted].filter((slug) => !times.has(slug)).map((slug) => `${where} leaves out ${BAGS_PATH}/${slug}`),
    ...[...times].flatMap(([slug, n]) => [
      ...(n > 1 ? [`${where} has ${BAGS_PATH}/${slug} ${n} times`] : []),
      ...(mentions || wanted.has(slug) ? [] : [`${where} has ${BAGS_PATH}/${slug}, which doesn't belong there`]),
    ]),
  ];
}

/** The pages of a numbered list, in order, by address. */
function pagesOf(pages: Files, base: string): [path: string, html: string][] {
  const found: [string, string][] = [];
  for (let n = 1; ; n++) {
    const path = numberedPath(base, n);
    const html = pages.get(path);
    if (html === undefined) return found;
    found.push([path, html]);
  }
}

/** Faults in the lists: a bag missing, twice or out of place, and a row that opens another bag. */
function listProblems(pages: Files, files: Files, lists: ReadonlyMap<string, readonly PublicModel[]>): string[] {
  return [...lists].flatMap(([base, models]) => {
    const all = models.map(({ slug }) => slug);
    const own = pagesOf(pages, base);
    if (own.length === 0) return [`${base} has no page`];
    const rows = own.map(([path, html]) => {
      const list = base === BAGS_PATH ? html : part(html, '<ol class="cards"', "</ol>");
      return { path, html, list: rowsOf(list) };
    });
    const problems = onceEach(
      base,
      rows.flatMap(({ list }) => list.map(({ slug }) => slug)),
      all,
    );
    const opens = (path: string, list: readonly Row[]) =>
      list
        .filter((row) => row.opens !== row.slug)
        .map((row) => `${path}: the row of ${bagPath(row.slug)} opens another page`);
    for (const { path, html, list } of rows) {
      problems.push(...opens(path, list));
      if (base === BAGS_PATH) {
        const sections = html.split(/<section id="/).slice(1);
        const placed = new Map(
          sections.flatMap((section) => rowsOf(section).map(({ slug }) => [slug, section.split('"', 1)[0]] as const)),
        );
        for (const { slug, category } of models)
          if (placed.has(slug) && placed.get(slug) !== TYPE_SECTIONS[category].id)
            problems.push(`${path} has ${bagPath(slug)} under another type`);
      } else if (own.length > 1) {
        // Without scripts the other pages' bags are plain links; with them, they come from the page's own data file.
        const shown = list.map(({ slug }) => slug);
        const others = bagsIn(part(html, "<ul data-other", "</ul>"));
        problems.push(...onceEach(`${path} with its links to other pages`, [...shown, ...others], all));
        const [, cards = ""] =
          [...html.matchAll(CARDS)].find(([, tag = ""]) => attribute(tag, "class") === "cards") ?? [];
        const build = attribute(cards, "data-later") ?? "";
        const index = files.get(laterPath("index", build));
        const later = index === undefined ? [] : (JSON.parse(index) as { rows: [slug: string][] }).rows;
        problems.push(
          ...onceEach(`${path} with its data file`, [...new Set(shown), ...later.map(([slug]) => slug)], all),
        );
      }
    }
    if (base !== BAGS_PATH && models.length > 0) {
      const path = own.length > 1 ? `${base}/compare` : base;
      const table = rowsOf(part(pages.get(path) ?? "", "<table data-sortable", "</table>"));
      problems.push(
        ...onceEach(
          `the comparison table on ${path}`,
          table.map(({ slug }) => slug),
          all,
        ),
        ...opens(path, table),
      );
    }
    return problems;
  });
}

/** Faults in the lists of a fabric's bags by maker, on its note or on its makers' pages: once under each maker. */
function makerProblems(pages: Files, models: readonly PublicModel[]): string[] {
  const live = models.filter(({ builds }) => builds.length > 0);
  return [...new Set(live.flatMap(({ builds }) => builds.flatMap(fabricsOf)))].flatMap((id) => {
    const note = `/fabrics/${id}`;
    const html = pages.get(note);
    if (html === undefined) return [];
    const written = MAKER_PAGES.includes(id);
    const base = written ? `${note}-makers` : note;
    const blocks = written
      ? pagesOf(pages, base).flatMap(([, page]) => page.split(/(?=<h2[\s>])/))
      : part(html, '<h2 id="fabric-bags"', "<h2").split(/(?=<h3[\s>])/);
    const found = blocks.flatMap((block) => {
      const maker = text(/^<h[23][^>]*>(.*?)<\/h[23]>/.exec(block)?.[1] ?? "");
      // A bag in several of the maker's fabrics has a link for each.
      return [...new Set(bagsIn(block))].map((slug) => ({ maker, slug }));
    });
    const makers = new Map<string, string[]>();
    for (const { brand, collab, slug } of inFabric(live, id))
      for (const maker of collab === undefined ? [brand] : [brand, collab])
        makers.set(maker, [...(makers.get(maker) ?? []), slug]);
    return [...new Set([...makers.keys(), ...found.map(({ maker }) => maker)])].flatMap((maker) => {
      const expected = makers.get(maker) ?? [];
      const slugs = found.filter((entry) => entry.maker === maker).map(({ slug }) => slug);
      // Only a maker too long for one page is on several, and a note of its own may name a bag listed on another.
      const long = written && expected.length > MAKER_BAGS_PER_PAGE;
      return onceEach(`${base}, under one of its makers,`, long ? [...new Set(slugs)] : slugs, expected, written);
    });
  });
}

/** Faults in the list of every maker with its bags (`/sources/makers`): once under each of a bag's makers. */
function makersListProblems(pages: Files, models: readonly PublicModel[]): string[] {
  const html = pages.get(MAKERS_PATH);
  if (html === undefined) return [];
  const live = models.filter(({ builds }) => builds.length > 0);
  return onceEach(
    `${MAKERS_PATH}, for each maker,`,
    part(html, '<ul class="makers"', "</ul>")
      .split(/(?=<li[\s>])/)
      .flatMap((row) => {
        const maker = text(row.split("<a", 1)[0] ?? "").replace(/:$/, "");
        return bagsIn(row).map((slug) => `${slug} (${maker})`);
      }),
    live.flatMap(({ slug, brand, collab }) =>
      (collab === undefined ? [brand] : [brand, collab]).map((maker) => `${slug} (${maker})`),
    ),
  );
}

/** Faults in the numbers shown: on Home, beside a list's filters, on its volume buttons, and a bag's versions. */
function countProblems(
  pages: Files,
  lists: ReadonlyMap<string, readonly PublicModel[]>,
  models: readonly PublicModel[],
): string[] {
  const problems: string[] = [];
  const same = (where: string, shown: number, real: number) => {
    if (shown !== real) problems.push(`${where} says ${shown}, not ${real}`);
  };
  for (const [base, bags] of lists) {
    const counted = VOLUME_BANDS.map((band) => [band, filterModels(bags, `?volume=${band}`).length] as const);
    // A list of one volume has no buttons, as they would narrow nothing.
    const some = counted.filter(([, count]) => count > 0);
    const bands = new Map<string, number>(some.length > 1 ? some : []);
    for (const [path, html] of pagesOf(pages, base)) {
      same(`${path}: its count`, Number(/\sdata-count>(\d+) (?:bag|backpack)s?</.exec(html)?.[1]), bags.length);
      const buttons = new Map(
        [...html.matchAll(/\sdata-volume="([\d-]+)"[^>]*>(?:[^<]*\((\d+)\)<)?/g)].map(([, band = "", shown]) => [
          band,
          Number(shown),
        ]),
      );
      for (const band of new Set([...bands.keys(), ...buttons.keys()]))
        same(`${path}: its ${band} L button`, buttons.get(band) ?? Number.NaN, bands.get(band) ?? 0);
    }
  }
  const home = pages.get(pagePath(HOME_FILE));
  if (home !== undefined) {
    const counts = new Map(
      [...part(home, '<ul class="counts"', "</ul>").matchAll(/<a href="([^"]*)"><b>(\d+)<\/b>/g)].map(
        ([, path = "", shown]) => [path, Number(shown)],
      ),
    );
    // A fabric's list is not on Home.
    for (const [base, bags] of lists)
      if (!base.startsWith(`${BACKPACKS_PATH}/`))
        same(`Home: its count of ${base}`, counts.get(base) ?? 0, bags.length);
  }
  for (const { slug, builds } of models) {
    const html = pages.get(bagPath(slug));
    if (html === undefined || builds.length === 0) continue;
    const shown = /<p class="lede">(\d+) versions? /.exec(html)?.[1];
    // One version has no count where the page compares it with others of the same bag, which the count would contradict.
    const counted = builds.length > 1 || builds.every(({ otherBuilds }) => otherBuilds.length === 0);
    if (counted || shown !== undefined) same(`${bagPath(slug)}: its count of versions`, Number(shown), builds.length);
  }
  return problems;
}

/** Faults in the links: to a page, a file, a place, a version or a filter that isn't there, and a page number that misleads. */
function linkProblems(
  pages: Files,
  isFile: (file: string) => boolean,
  redirects: ReadonlyMap<string, string>,
  lists: ReadonlyMap<string, readonly PublicModel[]>,
  models: readonly PublicModel[],
): string[] {
  const ids = new Map<string, Set<string>>();
  const hasPlace = (path: string, html: string, id: string): boolean => {
    let own = ids.get(path);
    if (!own) {
      own = new Set([...html.matchAll(/\sid="([^"]*)"/g)].map(([, found = ""]) => found));
      ids.set(path, own);
    }
    // A version's radio button has the `#` in its id (`scripts/boot.ts`).
    return own.has(id) || own.has(`#${id}`);
  };
  const bags = new Map(models.map((model) => [bagPath(model.slug), model]));
  /** What is wrong with a link, or undefined. */
  const fault = (url: URL, forwarded: boolean): string | undefined => {
    const { pathname, search, hash } = url;
    let id = "";
    let file = "";
    try {
      [id, file] = [decodeURIComponent(hash.slice(1)), decodeURIComponent(pathname.slice(1))];
    } catch {
      return "can't be read";
    }
    const to = redirects.get(pathname);
    if (to !== undefined && !forwarded) {
      const next = new URL(to, SITE_ORIGIN);
      // As the browser does: the query goes along, and so does the place unless the forwarding names one.
      if (!next.search) next.search = search;
      if (!next.hash) next.hash = hash;
      return fault(next, true);
    }
    const html = pages.get(pathname);
    if (html === undefined) return isFile(file) ? undefined : "goes to a page or file the site doesn't have";
    const type = /^type=([a-z-]+)$/.exec(id)?.[1];
    if (search || type) {
      const listed = lists.get(pathname)?.filter(({ category }) => type === undefined || category === type) ?? [];
      const shown = () => (search ? filterModels(listed, search) : listed).length;
      try {
        if (listed.length > 0 && shown() > 0) return undefined;
        // A type that has lost its last bag keeps its short address, and its list then opens with no filter.
        const shared = TYPE_GROUPS.some(
          ({ types }) =>
            typePath(TYPE_SECTIONS[types[0]]) === pathname &&
            types.some((other) => other !== types[0] && other === type),
        );
        if (forwarded && shared && !search) return undefined;
      } catch {
        // Not a filter any list has.
      }
      return `filters ${pathname} down to nothing`;
    }
    if (!id || hasPlace(pathname, html, id)) {
      const bag = bags.get(pathname);
      if (!id.startsWith("v-") || !bag || bag.builds.some(({ slug }) => versionId(slug) === id)) return undefined;
      return `names a version ${pathname} doesn't have`;
    }
    // A bag with one version has no switch, so the link to it opens the page at the top.
    const [only, ...others] = bags.get(pathname)?.builds ?? [];
    if (only && others.length === 0 && versionId(only.slug) === id) return undefined;
    return id.startsWith("v-") && bags.has(pathname)
      ? `names a version ${pathname} doesn't have`
      : `goes to a place ${pathname} doesn't have`;
  };
  const known = new Map<string, string | undefined>();
  const problems: string[] = [];
  for (const [path, html] of pages) {
    let links = 0;
    for (const [, tag = ""] of html.matchAll(LINK)) {
      links++;
      const href = attribute(tag, "href") ?? "";
      if (!URL.canParse(href, `${SITE_ORIGIN}${path}`)) {
        problems.push(`${path}: a link of ${href.length} characters can't be read`);
        continue;
      }
      const url = new URL(href, `${SITE_ORIGIN}${path}`);
      if (url.hostname !== new URL(SITE_ORIGIN).hostname) continue;
      if (!known.has(url.href)) known.set(url.href, fault(url, false));
      const wrong = known.get(url.href);
      if (wrong !== undefined) problems.push(`${path}: a link of ${href.length} characters ${wrong}`);
    }
    if (links === 0) problems.push(`${path} has no links`);
    const base = path.replace(/\/(?:page\/\d+|compare)$/, "");
    const numbers = [...html.matchAll(PAGE_LINK)].map(([, tag = "", n]) => ({ href: attribute(tag, "href"), n }));
    for (const { href, n } of numbers)
      if (href !== numberedPath(base, Number(n))) problems.push(`${path}: its link to page ${n} goes elsewhere`);
  }
  for (const [from, to] of redirects) {
    const wrong = fault(new URL(to, SITE_ORIGIN), true);
    if (wrong !== undefined) problems.push(`${from}: where it forwards to ${wrong}`);
  }
  return problems;
}

/**
 * Every fault found, one line each. `files` are the site's pages, data and `_redirects`, by path; `others` are the paths
 * of any more files it ships.
 */
export function everyBagProblems(
  files: Files,
  models: readonly PublicModel[],
  others: ReadonlySet<string> = new Set(),
): string[] {
  const pages = new Map(
    [...files].flatMap(([file, html]) => (file.endsWith(".html") ? [[pagePath(file), html] as const] : [])),
  );
  const redirects = new Map(
    (files.get("_redirects") ?? "").split("\n").flatMap((rule) => {
      const [from, to] = rule.split(" ");
      return from && to ? [[from, to] as const] : [];
    }),
  );
  // Photos are kept apart from the site's own files, so a link to one is compared with the bags' records.
  const photos = new Set(models.flatMap((model) => (model.photos ?? []).flatMap(({ paths }) => Object.values(paths))));
  const isFile = (file: string) =>
    !file.endsWith(".html") && (files.has(file) || others.has(file) || photos.has(`/${file}`));
  const lists = listsOf(models);
  return [
    ...listProblems(pages, files, lists),
    ...makerProblems(pages, models),
    ...makersListProblems(pages, models),
    ...countProblems(pages, lists, models),
    ...linkProblems(pages, isFile, redirects, lists, models),
  ];
}
