import { basename } from "node:path";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import type { PublicCatalogue, PublicModel } from "@cj/schema";
import { headerValues } from "../../../packages/deploy/src/headers.ts";
import { bagStylesheet, hasScopedSources, maxBuilds } from "../src/build-switch.ts";
import { pagePath, SITE_ORIGIN } from "../src/content-routes.ts";
import {
  combinedListings,
  directoryPages,
  directoryTotal,
  filterModels,
  mainListings,
  TYPE_SECTIONS,
} from "../src/directory.ts";
import { openingKey, pagePanels } from "../src/drawing-sets.ts";
import type { DrawingSet, PageSet } from "../src/drawings.ts";
import { formatCapacity, markEstimate } from "../src/format.ts";
import { LANDING_DESCRIPTION } from "../src/landing.ts";
import type { MakerSections } from "../src/listing-view.ts";
import { joinAnd, makerLine } from "../src/listing-view.ts";
import { panelRules, photoRules } from "../src/photos.ts";
import type { StaticPage } from "../src/render.tsx";
import {
  BACKPACKS_FILE,
  BACKPACKS_PATH,
  BAGS_FILE,
  BAGS_PATH,
  backpackFallbacks,
  bagFile,
  bagsPagePath,
  fabricTitle,
  HOME_FILE,
  listPath,
  NOT_FOUND_FILE,
  pageNumber,
  TYPE_GROUPS,
} from "../src/routes.ts";
import { EARLY_ROWS } from "../src/scripts/early-rows.ts";
import { isSized, listingRanks, listingStats, modelsByLightest } from "../src/view.ts";
import { checkBackpacksPage } from "./backpack-size.ts";
import {
  checkServedPolicy,
  cspPolicy,
  hasExternalScripts,
  inlineHashes,
  POLICY_SECTIONS,
  sha256,
  withCsp,
} from "./csp.ts";
import { omitEndTags } from "./end-tags.ts";
import {
  BAGS_PAGE_LINKS_CSS,
  CARDS_IN_HTML,
  fabricLists,
  isBackpack,
  laterList,
  NUMBERED_LINKS_CSS,
} from "./later-cards.ts";

/**
 * N2 (ADR-0017): the whole site's CSS under 10 KB compressed, read as 10,000 bytes at the levels Cloudflare
 * recompresses at the edge, Brotli 4 or gzip 8, whichever is larger (as `packages/checks/src/edge.ts` measures).
 */
export const CSS_BUDGET_BYTES = 10_000;

/** ADR-0015 / ADR-0017: inline boot snippet under 1 KB; content JS under 8 KB; listing JS under 15 KB. */
export const INLINE_SCRIPT_BUDGET_BYTES = 1_000;
export const CONTENT_JS_BUDGET_BYTES = 8_000;
export const LISTING_JS_BUDGET_BYTES = 15_000;

const ALLOWED_SCRIPT_SRC = /^\/assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.js$/;
/** The site's one font file (ADR-0050): a hashed same-origin WOFF2 under `/assets/`, so the immutable cache rule applies. */
const ALLOWED_FONT_HREF = /^\/assets\/[a-z0-9_-]+-[A-Za-z0-9_-]{8}\.woff2$/;

// Only the comparison renderer may add inert content. Reduce its single-version cells to a fixed row shape.
export function validVersionRows(body: string): boolean {
  const rest = body.replace(
    /<\/table><template data-vrows(?:="")?><table><tbody>(.*?)<\/tbody><\/table><\/template>/s,
    (whole, rows: string) => {
      // Solid's DOM renderer leaves empty text boundaries and writes static attributes first.
      let cells = rows
        .replaceAll("<!---->", "")
        .replace(/<tr (data-c="[\d.,[\]]+") (data-model="[a-z0-9-]+" data-version="[a-z0-9-]+")>/g, "<tr $2 $1>");
      // A deciding-grams note sits inside the imperial wrapper inside the figure.
      for (let depth = 0; depth < 3; depth++) {
        cells = cells.replace(
          /<span(?: (?:class|aria-hidden|data-g|data-i|data-mark-values|data-deciding-grams|data-mark-text)="[^"<]*")+>(?:[^<]|<>)*<\/span>/g,
          "<>",
        );
      }
      const header =
        /<tr data-model="([a-z0-9-]+)" data-version="[a-z0-9-]+" data-c="[\d.,[\]]+"><th scope="row" class="sticky" data-sort-value="[^"<]*"><a href="\/bags\/\1"(?: class="long-word"(?=>[^<]*\p{L}{11}))?>[^<]*<\/a><><\/th>/u;
      const cell = /<td(?: class="num(?: price-cell)?")?(?: data-sort-value(?:="[^"<]*")?)?>(?:[^<]|<>)*<\/td>/u;
      return new RegExp(`^(?:${header.source}(?:${cell.source}){9}</tr>)+$`, "u").test(cells) ? "" : whole;
    },
  );
  return !/<template\b/i.test(rest);
}

const edgeBrotli = (bytes: Buffer): number =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 4 } }).length;
const edgeGzip = (bytes: Buffer): number => gzipSync(bytes, { level: 8 }).length;

/** The larger of a text's Brotli 4 and gzip 8 sizes: what the edge may send. */
export function edgeBytes(text: string): number {
  const bytes = Buffer.from(text);
  return Math.max(edgeBrotli(bytes), edgeGzip(bytes));
}

/** Whether `edgeBytes(a) < edgeBytes(b)`; the gzip of `b`, the slowest part, is left out when its Brotli settles it. */
export function lighterAtEdge(a: string, b: string): boolean {
  const most = edgeBytes(a);
  const bytes = Buffer.from(b);
  return most < edgeBrotli(bytes) || most < edgeGzip(bytes);
}

/** Over this size at the edge, the directory's rows drop their weights. */
export const DIRECTORY_BRIEF_BYTES = 30_000;

const SITE = "Carry Journal";

/** The page background in each theme (`--pp` in `src/styles.css`), for the browser's own `theme-color`. */
export const PAGE_COLOURS = { light: "#f3f5f4", dark: "#0b1117" } as const;

/**
 * Where a build's catalogue export goes: beside its output folder, as the build-graph report is
 * (`<outDir>.catalogue.json`), so a build with another `--outDir` never writes into this checkout's `dist/`.
 */
export function cataloguePath(outDir: string): string {
  return `${outDir.replace(/\/+$/, "")}.catalogue.json`;
}

/**
 * Where a build writes its inline stylesheets as pages are given them (`<outDir>.sheets/<name>.css`), beside its
 * output folder like the catalogue export, so they are measured by the size check but never served.
 */
export function sheetsDir(outDir: string): string {
  return `${outDir.replace(/\/+$/, "")}.sheets`;
}

export interface SharingImage {
  file: string;
  alt: string;
}

export interface PageSpec {
  file: string;
  title: string;
  description: string;
  page: StaticPage;
  /** The page its canonical link names when that is another page, which the sitemap then lists in its place. */
  canonical?: string;
  /** The page whose sharing image it has, when it has none of its own. */
  sharing?: string;
}

function listDescription(models: readonly PublicModel[], what: string): string {
  const { capacity, capacityEstimated } = listingStats(models);
  const range = capacity && markEstimate(`${capacity[0]} to ${formatCapacity(capacity[1])}`, capacityEstimated);
  const sizes = range ? ` from ${range},` : "";
  return `${models.length} ${what},${sizes} compared by weight, volume and price.`;
}

/**
 * Every page of the site: the listing, one page per model, the directory, and the 404 page. Throws on a slug used twice. `drawings`
 * holds each model's line drawings by slug; a model without one shows none. `states` holds those of the bags' states.
 * `makerSections` is where a bag's page links a maker's own fabric, by the bag's slug.
 */
export function sitePages(
  catalogue: PublicCatalogue,
  drawings: Readonly<Record<string, DrawingSet>> = {},
  states: Readonly<Record<string, PageSet>> = {},
  makerSections?: (slug: string) => MakerSections,
): PageSpec[] {
  const slugs = new Set<string>();
  const backpacks = catalogue.models.filter(isBackpack);
  const ranks = listingRanks(backpacks);
  const listed = new Map((catalogue.listing ?? []).map((model) => [model.slug, model]));
  const bags = catalogue.models.map((record): PageSpec => {
    const selection = listed.get(record.slug);
    const model = selection?.builds.length === record.builds.length ? selection : record;
    if (slugs.has(model.slug)) throw new Error(`two models share the slug ${model.slug}`);
    slugs.add(model.slug);
    // A collaboration names both makers, as the listing's maker line does (F-8).
    const name = `${makerLine(model)} ${model.name}`;
    const panels = pagePanels(model, drawings, states);
    return {
      file: bagFile(model.slug),
      title: `${name} · ${SITE}`,
      description: `${model.builds.every(isSized) ? "Weight, volume and fabric" : "Weight and fabric"} of every version of the ${name}.`,
      page: {
        kind: "bag",
        model,
        drawing: drawings[openingKey(model)],
        ...(panels.length > 0 && { panels }),
        references: catalogue.references,
        rank: ranks.get(model.slug),
        makerSections: makerSections?.(model.slug),
      },
    };
  });
  const fabrics = fabricLists(catalogue.models);
  const graflyte = filterModels(catalogue.models, "?fabric=graflyte");
  // A fabric page comes first wherever listings match (ADR-0056, point 5).
  const main = mainListings([
    ...fabrics,
    { file: BAGS_FILE, models: catalogue.models },
    { file: BACKPACKS_FILE, models: backpacks },
  ]);
  const canonicalFor = (file: string) => {
    const canonical = main.get(file);
    return canonical === undefined ? {} : { canonical };
  };
  const listings = combinedListings(catalogue.models);
  // Each number comes from the list its page is built from and is counted as that page counts it, so the two always
  // match (owner, 21 Dec 2026). A listing's number appears exactly when its page is built, and Slings counts the whole
  // listing, crossbodies and hip packs included, not one category.
  const counts = [
    { name: "Backpacks", path: BACKPACKS_PATH, total: modelsByLightest(backpacks).length },
    ...listings.map(({ types, path, models }) => ({
      name: TYPE_SECTIONS[types[0]].name,
      path,
      total: modelsByLightest(models).length,
    })),
    { name: "All bags", path: BAGS_PATH, total: directoryTotal(catalogue.models) },
  ];
  const pages: PageSpec[] = [
    ...listings.map(
      (group): PageSpec => ({
        file: group.file,
        title: `${group.title} · ${SITE}`,
        description: `${group.title}, compared by weight, volume and fabric.`,
        page: {
          kind: "backpacks",
          group,
          models: group.models,
          references: catalogue.references,
          drawings,
        },
      }),
    ),
    {
      file: HOME_FILE,
      title: SITE,
      description: LANDING_DESCRIPTION,
      page: { kind: "home", models: catalogue.models, backpacks: false, counts },
    },
    ...bags,
    {
      file: BAGS_FILE,
      title: `Bags · ${SITE}`,
      description: "Bags by type and maker, with the volume of each.",
      page: { kind: "bags", models: catalogue.models },
      ...canonicalFor(BAGS_FILE),
    },
    ...directoryPages(catalogue.models)
      .slice(1)
      .map((_, i): PageSpec => {
        const number = i + 2;
        return {
          file: `${bagsPagePath(number).slice(1)}.html`,
          title: `Bags · Page ${number} · ${SITE}`,
          description: "Bags by type and maker, with the volume of each.",
          page: { kind: "bags", models: catalogue.models, number },
        };
      }),
    {
      file: BACKPACKS_FILE,
      title: `Backpacks · ${SITE}`,
      description:
        backpacks.length > 0
          ? listDescription(backpacks, `backpacks in ${joinAnd(fabrics.map(({ fabric }) => fabric.name))}`)
          : "Backpacks, compared by weight, volume and price.",
      page: {
        kind: "backpacks",
        models: backpacks,
        graflyte,
        references: catalogue.references,
        drawings,
      },
      ...canonicalFor(BACKPACKS_FILE),
    },
    ...fabrics.map(
      ({ fabric, file, models }): PageSpec => ({
        file,
        title: `${fabricTitle(fabric)} · ${SITE}`,
        description: listDescription(models, `${fabric.name} backpacks`),
        page: {
          kind: "backpacks",
          fabric,
          models,
          graflyte,
          references: catalogue.references,
          drawings,
        },
        ...canonicalFor(file),
      }),
    ),
    {
      file: NOT_FOUND_FILE,
      title: `Page not found · ${SITE}`,
      description: "There is no Carry Journal page at this address.",
      page: { kind: "notFound" },
    },
  ];
  return pages.flatMap((spec) => {
    const { page } = spec;
    if (page.kind !== "backpacks" || page.models.length <= CARDS_IN_HTML) return [spec];
    const name = page.group?.title ?? (page.fabric ? fabricTitle(page.fabric) : "Backpacks");
    return [
      spec,
      ...backpackFallbacks(page.models.length).map(
        (fallback): PageSpec => ({
          file: `${listPath(page).slice(1)}/${fallback}.html`,
          ...(fallback === "compare" ? { canonical: spec.canonical ?? spec.file } : {}),
          title: `${name} · ${fallback === "compare" ? "Comparison" : `Page ${pageNumber(fallback)}`} · ${SITE}`,
          description: spec.description,
          page: { ...page, fallback },
        }),
      ),
    ];
  });
}

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const isArticle = (page: StaticPage): boolean =>
  page.kind === "bag" || (page.kind === "content" && (page.content.kind === "article" || page.content.kind === "post"));

/** Whether a page's markup leaves out optional end tags: lists, `/bags`, and the fabric notes, sources and other text pages. */
const omitsEndTags = (page: StaticPage): boolean =>
  page.kind === "bags" || page.kind === "content" || (page.kind === "backpacks" && page.fallback !== "compare");

/** A page's body as it is served: the same document in fewer bytes. */
function compactBody(page: StaticPage, body: string): string {
  if (!omitsEndTags(page)) return body;
  return omitEndTags(body).replace(/(<t[dh](?:\s[^>]*?)?)\sdata-quoted=""/g, "$1 data-quoted");
}

/**
 * A complete page: metadata, the site stylesheet inlined (ADR-0018), optional inline boot snippet (under 1 KB,
 * ADR-0015; it loads the controls module after the first paint, ADR-0051, so the head names no script file), and the
 * rendered body. Throws if the stylesheet holds `</style`, or if `inlineScript` holds `</script` or reaches 1 KB. The
 * head preloads nothing: the stylesheet names the site's font, and a preload would hold first paint (ADR-0050
 * amendment).
 *
 * `file` is the page's file in the site: it gives the page its absolute self-canonical link and `og:url` on
 * `SITE_ORIGIN`, so a copy served from another host points back to the site. The 404 page, served at every unknown
 * path, gets neither. `canonical` names another page's file in its place. Throws if `file` is not a page file. `page` sets `og:type`: `article` for bag pages, fabric
 * notes and journal posts, else `website`.
 */
export function documentHtml(options: {
  file?: string;
  canonical?: string;
  page?: StaticPage;
  image?: SharingImage;
  title: string;
  description: string;
  body: string;
  css: string;
  inlineScript?: string;
}): string {
  if (/<\/style/i.test(options.css)) throw new Error("the stylesheet holds </style and cannot be inlined");
  if (options.inlineScript !== undefined) {
    if (/<\/script/i.test(options.inlineScript)) {
      throw new Error("the inline script holds </script and cannot be inlined");
    }
    const rawBytes = Buffer.byteLength(options.inlineScript, "utf8");
    if (rawBytes >= INLINE_SCRIPT_BUDGET_BYTES) {
      throw new Error(`the inline script is ${rawBytes} B, over the 1 KB inline snippet budget (ADR-0015)`);
    }
  }
  const url =
    options.file === undefined || options.file === NOT_FOUND_FILE
      ? undefined
      : escapeHtml(`${SITE_ORIGIN}${pagePath(options.canonical ?? options.file)}`);
  const title = escapeHtml(options.title);
  const description = escapeHtml(options.description);
  const image = url && options.image;
  const head = [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="color-scheme" content="light dark">',
    ...Object.entries(PAGE_COLOURS).map(
      ([scheme, colour]) => `<meta name="theme-color" media="(prefers-color-scheme: ${scheme})" content="${colour}">`,
    ),
    `<title>${title}</title>`,
    `<meta name="description" content="${description}">`,
    url === undefined ? "" : `<link rel="canonical" href="${url}">`,
    `<meta property="og:title" content="${title}">`,
    `<meta property="og:description" content="${description}">`,
    url === undefined ? "" : `<meta property="og:url" content="${url}">`,
    `<meta property="og:type" content="${options.page && isArticle(options.page) ? "article" : "website"}">`,
    `<meta property="og:site_name" content="${SITE}">`,
    '<meta property="og:locale" content="en_GB">',
    ...(image
      ? [
          `<meta property="og:image" content="${SITE_ORIGIN}/${escapeHtml(image.file)}">`,
          '<meta property="og:image:width" content="1200">',
          '<meta property="og:image:height" content="630">',
          `<meta property="og:image:alt" content="${escapeHtml(image.alt)}">`,
          '<meta name="twitter:card" content="summary_large_image">',
        ]
      : ['<meta name="twitter:card" content="summary">']),
    '<link rel="icon" href="/favicon.ico" sizes="32x32">',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml" sizes="any">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    options.inlineScript !== undefined ? `<script>${options.inlineScript}</script>` : "",
    `<style>${options.css}</style>`,
  ].join("");
  return `<!DOCTYPE html><html lang="en"><head>${head}</head><body>${options.body}</body></html>`;
}

/**
 * The site's inline stylesheets, smallest first, each holding every rule of the one before it: the shared sheet
 * (`src/styles.css`), the bag pages' (`src/bag.css`, which imports it) and the listing's (`src/listing.css`, which
 * imports `bag.css`).
 */
export const SHEETS = ["shared", "bag", "listing"] as const;
export type SheetName = (typeof SHEETS)[number];

/** Every stylesheet file the build writes into `<outDir>.sheets/<name>.css` (`notes` is `shared` with note extras). */
export const SERVED_SHEET_NAMES = [
  "notes",
  "home",
  "bags",
  ...SHEETS,
  "large-list",
  "fabric-list",
  ...TYPE_GROUPS.map((group) => TYPE_SECTIONS[group.types[0]].id),
] as const;

/** Which inline stylesheet a page takes: the listing and the directory (without its cards, `assembleSite`) the listing's, a bag page the bag sheet, every other the shared one. */
export const sheetFor = (page: StaticPage): SheetName =>
  page.kind === "bags" || page.kind === "backpacks" ? "listing" : page.kind === "bag" ? "bag" : "shared";

/** A sheet's rules as "selector{declarations}", at-rule preludes dropped, comments removed. */
const rulesOf = (css: string): string[] =>
  css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}")
    .map((segment) => segment.split("{").slice(-2))
    .filter((parts) => parts.length === 2 && (parts[0] ?? "").trim() !== "" && !(parts[0] ?? "").trim().startsWith("@"))
    .map(([selector = "", declarations = ""]) => `${selector.trim()}{${declarations.trim()}`);

/**
 * The rules only some fabric notes use (the at-a-glance box, figures, code and notes) sit in the shared sheet inside
 * `@supports (--note-extras: 1) { … }`, a condition every browser passes (`src/notes.css`). The build strips that block
 * from the sheet of every page that uses none of them, so the fabric notes hub, about, sources, 404, listing and bag
 * pages do not carry it. Returns the sheet without the block, or the
 * sheet as it is when it has none; throws on a block that does not close.
 */
export function withoutNoteExtras(css: string): string {
  return withoutFlagBlocks(css, "note-extras", "note extras");
}

/**
 * The rest of the fabric notes' rules (the notes' row of pages, contents, headings, pager and the like) sit in the
 * shared sheet inside `@supports (--notes: 1) { … }`, another condition every browser passes (`src/notes.css`). Bag
 * pages and the listing use none of them, so the build strips that block from their sheets (as it strips the note
 * extras), and fails a page on either that matches a rule it lost (`assembleSite`). Throws on a block that does not
 * close.
 */
export function withoutNotes(css: string): string {
  return withoutFlagBlocks(css, "notes", "notes");
}

/** The sheet with the notes block's marker taken off and its rules kept, as the pages that use them get it. */
export function unmarkNotes(css: string): string {
  return withoutFlagBlocks(css, "notes", "notes", true);
}

/** The sheet with the rules a menu with Journal needs (`src/styles.css`) when the site has a post, else without them. */
export function withJournalRules(css: string, journal: boolean): string {
  return withoutFlagBlocks(withoutFlagBlocks(css, "journal", "journal", journal), "no-journal", "no-journal", !journal);
}

/**
 * The sheet without any `@supports (--<flag>: 1) { … }` block, or with `keepRules` without only its marker; throws,
 * naming `what`, on one that does not close.
 */
function withoutFlagBlocks(css: string, flag: string, what: string, keepRules = false): string {
  const open = new RegExp(`@supports\\s*\\(\\s*--${flag}\\s*:\\s*1\\s*\\)\\s*\\{`).exec(css);
  if (!open) return css;
  let depth = 1;
  let at = open.index + open[0].length;
  for (; at < css.length && depth > 0; at++) {
    if (css[at] === "{") depth++;
    else if (css[at] === "}") depth--;
  }
  if (depth !== 0) throw new Error(`the stylesheet's ${what} block does not close`);
  const kept = keepRules ? css.slice(open.index + open[0].length, at - 1) : "";
  return withoutFlagBlocks(css.slice(0, open.index) + kept + css.slice(at), flag, what, keepRules);
}

/**
 * Galleries, open or packed views, missing drawings, unverified figures and multiple builds cost enough to strip where
 * unused.
 * Each optional block sits inside `@supports (--<flag>: 1) { … }` so pages do not carry all of
 * them. A page that draws one on a sheet without it fails the build (`assembleSite`). Throws on a block that does not
 * close.
 */
export function withBagBlocks(css: string, keep: { unscaled?: boolean; photos?: boolean }): string {
  return BAG_BLOCKS.reduce((sheet, { flag, key }) => withoutFlagBlocks(sheet, flag, flag, keep[key] ?? false), css);
}

/** The bag sheet's optional blocks (`withBagBlocks`): each one's flag, and the class a page that needs it draws. */
export const BAG_BLOCKS = [
  { flag: "unscaled-panel", cls: "unscaled-panel", key: "unscaled" },
  { flag: "bag-photos", cls: "media-col", key: "photos" },
] as const;

// Other sheets keep these blocks in full. On bag pages check the actual rule, since
// .bsw also occurs in radio selectors and .unv shares a label style outside its block.
const CARD_BLOCKS = [
  { flag: "multi-build", selectors: [".bsw", ".rng", ".num", "table"] },
  { flag: "no-draw", selectors: [".no-draw"] },
  { flag: "unv", selectors: [".unv"] },
] as const;

const FIGURE = /<figure[\s>]/;

/**
 * Whether a page's body uses any of the note extras: an element they style (`figure`, `code`) or one of their classes
 * (`glance`, `note`, `figs`). `src/notes.css` lists the same names beside the block.
 */
export function needsNoteExtras(body: string): boolean {
  return /<(?:figure|code)[\s>]|\sclass="(?:[^"]*\s)?(?:glance|note|figs)(?:\s[^"]*)?"/.test(body);
}

/**
 * Whether a page's body renders a unit label: a measurement span (`data-i`), text shown in one unit system only
 * (class `u-m` or `u-i`), or a units control (`data-units-set`, `data-units-select`). Such a page takes the full boot
 * snippet, which applies the saved units before first paint; every other page takes the footer one (ADR-0015
 * amendment, 2026-11-30).
 */
export function usesUnits(body: string): boolean {
  return /\s(?:data-i|data-units-(?:set|select))[\s=>]|\sclass="(?:[^"]*\s)?u-[mi](?:\s[^"]*)?"/.test(body);
}

/**
 * Whether a page's body holds a listing of backpack cards or a sortable table. Only such a page
 * takes the listing's boot snippet, which loads `listing-controls`: it fetches the first card's drawings first. A page of
 * backpack cards past 30 bags has no table: the comparison has a page of its own.
 */
export function hasListingSurface(body: string): boolean {
  return /\sdata-facet-list="backpacks"|<table\s[^>]*\bdata-sortable\b/.test(body);
}

export interface LargerSheetSelector {
  selector: string;
  classes: string[];
  /** The attributes it requires: those it names in square brackets, outside `:not(…)`. */
  attributes: string[];
  /** The ids it requires: those it names with `#`, outside `:not(…)`. */
  ids: string[];
}

/**
 * Attributes the page's scripts set or change after it loads (the theme and units on the root, pressed toggles, sorted
 * columns, shown or hidden parts): a page's built markup may not carry them yet, so a rule that needs one still counts
 * as matching the page. Attributes on `:root` or `html` are treated the same way.
 */
const SET_AFTER_LOAD = new Set(["aria-pressed", "aria-sort", "aria-expanded", "hidden", "data-units", "data-theme"]);

/** A selector without its `:not(…)` parts (one level of nested parentheses inside each). */
const withoutNot = (selector: string): string => selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, "");

/**
 * Every selector (one per comma-separated part) of the rules a larger sheet has and a smaller one does not (the
 * listing's and the shared sheet, say), with the classes, attributes and ids it names. A page on the smaller sheet
 * whose classes, attributes and ids include all of one such selector's would lose that rule; selectors that name no
 * class and no id are left out (they cannot be matched to a page's markup), but an id alone is matched (`#map` needs
 * an element with `id="map"`). An attribute or id named only inside `:not(…)` is not required.
 */
export function largerOnlySelectors(smallerCss: string, largerCss: string): LargerSheetSelector[] {
  const smaller = new Set(rulesOf(smallerCss));
  return rulesOf(largerCss)
    .filter((rule) => !smaller.has(rule))
    .flatMap((rule) => rule.slice(0, rule.indexOf("{")).split(","))
    .map((part) => ({
      selector: part.trim(),
      classes: [...new Set([...part.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1] ?? ""))],
      attributes: [
        ...new Set(
          [
            ...withoutNot(part)
              .replace(/(?:^|\s)(?::root|html)(?:\[[^\]]*\])+/g, " ")
              .matchAll(/\[\s*([\w-]+)/g),
          ]
            .map((m) => m[1] ?? "")
            .filter((name) => !SET_AFTER_LOAD.has(name)),
        ),
      ],
      // Outside attribute values too: `[href="#x"]` requires no id.
      ids: [
        ...new Set(
          [
            ...withoutNot(part)
              .replace(/\[[^\]]*\]/g, "")
              .matchAll(/#(-?[_a-zA-Z][\w-]*)/g),
          ].map((m) => m[1] ?? ""),
        ),
      ],
    }))
    .filter((entry) => entry.classes.length > 0 || entry.ids.length > 0);
}

const classesUsed = (html: string): Set<string> =>
  new Set([...html.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => (m[1] ?? "").split(/\s+/).filter(Boolean)));

/** Every id on the page's elements. */
const idsUsed = (html: string): Set<string> => new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1] ?? ""));

/** Every attribute name on the page's elements. */
const attributesUsed = (html: string): Set<string> =>
  new Set(
    [...html.matchAll(/<[a-zA-Z][^\s/>]*([^>]*)>/g)].flatMap((tag) =>
      [...(tag[1] ?? "").matchAll(/\s([^\s"'=/>]+)/g)].map((m) => (m[1] ?? "").toLowerCase()),
    ),
  );

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Renders every page into its document with its stylesheet (`sheetFor`): the shared one (`css`), the bag pages'
 * `bagCss` with the bag's own drawing and photo rules after it, and the listing's `listingCss` when given (a page whose sheet is not
 * given takes the next larger one that is, or else the shared one). The bag pages' CSP holds the hashes of their own
 * inline styles and scripts and every other page's holds the rest (`POLICY_SECTIONS`); the 404 page is served for
 * every unknown path, so both hold its hashes. A page that renders a unit label (`usesUnits`) takes `inlineScript`, the full boot snippet; with
 * `themeScript` given, every other page takes that instead (ADR-0015 amendment, 2026-11-30), and with `listingScript`
 * given, a page with a listing on it (`hasListingSurface`) takes that. The build fails if a page
 * has an inline style or script its own policy does not allow, if a sheet given is one no page uses, or if a page on a
 * smaller sheet has every class of a selector in a rule only a larger sheet has (it would lose that rule). Writes
 * `_headers` with those policies and `_redirects` with the short-address rules. Fails if a stylesheet is over the CSS budget
 * (the listing sheet holds every rule, so it is the whole site's CSS). Returns the sheets as pages are given them, by
 * name, so the size check can measure them; `bag` is the one with the longest drawing and photo rules. The two shared sheets bound
 * their per-page variants with optional note rules still present.
 */
export function assembleSite(options: {
  pages: readonly PageSpec[];
  renderBody: (page: StaticPage) => string;
  css: string;
  /** The home page’s stylesheet; without it the home page takes the shared rules. */
  homeCss?: string;
  /** The bag pages' stylesheet; without it they take `listingCss`, or `css`. */
  bagCss?: string;
  perBagSwitch?: boolean;
  /** The listing's stylesheet; without it the listing takes `css`. */
  listingCss?: string;
  /** The separate sheet for /backpacks and every fabric list with later cards. */
  largeListCss?: string;
  /** The one sheet of every fabric list whose cards are all in its page. */
  fabricListCss?: string;
  compareCss?: string;
  combinedCss?: ReadonlyMap<string, string>;
  headers: string;
  /** `/bags`'s hashed script, in a template there for the controls to insert. */
  directorySrc?: string;
  /** The hashed script `/bags` takes in its place once it has numbered pages (`numbered-bags.ts`). */
  numberedBagsSrc?: string;
  /** The hashed script `/backpacks` takes in its place when some of its cards come from data (`large-list.ts`). */
  largeListSrc?: string;
  /** The same for a combined listing in numbered pages (`large-combined.ts`). */
  largeCombinedSrc?: string;
  /** `_redirects` rules from `shortAddressRules`. */
  redirects?: string;
  /** Other files to ship as they are, by site path (the cleaned drawings). */
  assets?: ReadonlyMap<string, string>;
  images?: ReadonlyMap<string, SharingImage>;
  /** The full boot snippet: theme and units (`bootScript` in `src/scripts/boot.ts`). */
  inlineScript?: string;
  /** The footer boot snippet, for pages with only footer units (`footerBootScript`); needs `inlineScript`. */
  themeScript?: string;
  /** The full boot snippet for the home page, isolating it from bag-only code; needs `inlineScript`. */
  homeScript?: string;
  /** The full boot snippet for the listing; needs `inlineScript`. */
  listingScript?: string;
  /**
   * The hashed same-origin module the boot snippet loads after the first paint (ADR-0051): the policy then allows
   * same-origin scripts, and the build fails unless the snippet names it. `themeScriptSrc`, `homeScriptSrc` and
   * `listingScriptSrc` override it for the footer, home and listing boot snippets when each page type has its own entry.
   */
  scriptSrc?: string;
  themeScriptSrc?: string;
  homeScriptSrc?: string;
  listingScriptSrc?: string;
  /** The hashed font file the stylesheets name; with it the policy allows same-origin fonts (ADR-0050). */
  fontHref?: string;
  /**
   * Tests only: build bag pages without a bag sheet (`bagCss`), on the shared one. A build with bag pages and no bag
   * sheet stops otherwise, since its pages would draw classes (`BAG_BLOCKS`) no rule of theirs serves.
   */
  testWithoutBagSheet?: true;
  /** Checks each backpack list page; the build gives one that measures them side by side. */
  checkList?: (count: number, html: string, page: { file: string }) => void;
}): {
  files: Map<string, string>;
  /** The site's policy, for every page outside `sections`. */
  policy: string;
  /** The policy of each section with pages, by address pattern. */
  sections: Map<string, string>;
  served: Map<string, string>;
} {
  if (options.fontHref !== undefined && !ALLOWED_FONT_HREF.test(options.fontHref)) {
    throw new Error(`fontHref ${JSON.stringify(options.fontHref)} must be a hashed /assets/*.woff2 path`);
  }
  if (options.themeScript !== undefined && options.inlineScript === undefined) {
    throw new Error("a footer boot snippet needs the full one for pages with unit labels");
  }
  if (options.homeScript !== undefined && options.inlineScript === undefined) {
    throw new Error("the home page's boot snippet needs the full one for the other pages");
  }
  if (options.listingScript !== undefined && options.inlineScript === undefined) {
    throw new Error("the listing's boot snippet needs the full one for the other pages");
  }
  const checkScript = (src: string | undefined, snippet: string | undefined, label: string, who: string): void => {
    if (src === undefined) return;
    if (!ALLOWED_SCRIPT_SRC.test(src)) {
      throw new Error(`scriptSrc ${JSON.stringify(src)} must be a hashed /assets/*.js path`);
    }
    if (!snippet?.includes(`"${src}"`)) {
      throw new Error(`${label} does not load ${src}, so ${who} would not run it`);
    }
  };
  checkScript(options.scriptSrc, options.inlineScript, "the boot snippet", "no page");
  if (options.themeScript !== undefined) {
    checkScript(
      options.themeScriptSrc ?? options.scriptSrc,
      options.themeScript,
      "the footer boot snippet",
      "those pages",
    );
  }
  if (options.homeScript !== undefined) {
    checkScript(
      options.homeScriptSrc ?? options.scriptSrc,
      options.homeScript,
      "the home page's boot snippet",
      "the home page",
    );
  }
  if (options.listingScript !== undefined) {
    checkScript(
      options.listingScriptSrc ?? options.scriptSrc,
      options.listingScript,
      "the listing's boot snippet",
      "the listing",
    );
  }
  if (
    options.bagCss === undefined &&
    !options.testWithoutBagSheet &&
    options.pages.some(({ page }) => page.kind === "bag")
  )
    throw new Error("the site has bag pages but no bag stylesheet (src/bag.css, the styles-bag input)");
  const { directorySrc, numberedBagsSrc, largeListSrc, largeCombinedSrc } = options;
  for (const [name, src] of Object.entries({ directorySrc, numberedBagsSrc, largeListSrc, largeCombinedSrc })) {
    if (src !== undefined && !ALLOWED_SCRIPT_SRC.test(src))
      throw new Error(`${name} ${JSON.stringify(src)} must be a hashed /assets/*.js path`);
  }
  // The sheets given, smallest first, as built (with the note extras) and as pages get them.
  const whole: Partial<Record<SheetName, string>> = { shared: options.css };
  // Bags of up to six versions share one size per switch type, and the few with more take the largest: a size for each
  // count would add a hash for each to the bag pages' policy, whose line has a limit (`csp.ts`). Extra selectors require
  // a checked radio whose value the shorter switch lacks.
  const models = options.pages.flatMap(({ page }) => (page.kind === "bag" ? [page.model] : []));
  const switchSize = (model: PublicModel): number => {
    if (model.builds.length === 1) return 1;
    const scoped = hasScopedSources(model);
    const most = maxBuilds(models.filter((other) => hasScopedSources(other) === scoped));
    return model.builds.length > 6 ? most : Math.min(6, most);
  };
  const bagPageRules = (page: Extract<StaticPage, { kind: "bag" }>): string => {
    const count = switchSize(page.model);
    return (
      (options.perBagSwitch ? bagStylesheet("", count, hasScopedSources(page.model)) : "") +
      (page.drawing || page.model.photos?.length ? photoRules([page.model], count) : "") +
      (page.panels ? panelRules(page.model) : "")
    );
  };
  // Distinct bag-page rule suffixes, longest first: the photos' rules ("" when a bag has none).
  const bagExtraRules = [
    ...new Set(options.pages.flatMap(({ page }) => (page.kind === "bag" ? [bagPageRules(page)] : []))),
  ].sort((a, b) => b.length - a.length);
  if (options.bagCss !== undefined) whole.bag = options.bagCss + (bagExtraRules[0] ?? "");
  // The full listing keeps every rule. Remove only the build markers before measuring it.
  if (options.listingCss !== undefined)
    whole.listing = ["card", "facets", "catalogue", "comparison", "other-lists"].reduce(
      (css, flag) => withoutFlagBlocks(css, flag, flag, true),
      options.listingCss,
    );
  const fabricRules = ["card", "facets", "catalogue", "comparison", "other-lists"].reduce(
    (css, flag) => withoutFlagBlocks(css, flag, flag, true),
    options.listingCss ?? "",
  );
  const ladder = SHEETS.filter((name) => whole[name] !== undefined);
  const hasHome = options.pages.some(({ page }) => page.kind === "home");
  const withoutPageActions = (css: string) => withoutFlagBlocks(css, "page-actions", "page actions");
  const withThin = (css: string, keep: boolean) => withoutFlagBlocks(css, "thin", "thin", keep);
  const withFlags = (css: string, flags: readonly (readonly [string, boolean])[]) => {
    let out = css;
    for (const [flag, keep] of flags) out = withoutFlagBlocks(out, flag, flag, keep);
    return out;
  };
  const cardFlags = (multi = true, undrawn = true, unv = true) =>
    CARD_BLOCKS.map(({ flag }) => [flag, { "multi-build": multi, "no-draw": undrawn, unv }[flag]] as const);
  const ofPage = (
    css: string,
    keepThin = true,
    keep: Parameters<typeof withBagBlocks>[1] = {},
    flags: readonly (readonly [string, boolean])[] = [],
    features: ReturnType<typeof cardFlags> = cardFlags(),
  ) =>
    withFlags(withBagBlocks(withThin(withoutPageActions(withoutNotes(withoutNoteExtras(css))), keepThin), keep), [
      ...features,
      ...flags,
    ]);
  const homeCss = ofPage(options.homeCss ?? options.css);
  // Before pagination the renderer includes every card, including those later built from data.
  const wholeLists = new Map<PageSpec, string>();
  const laterLists = new Map<string, ReturnType<typeof laterList>>();
  for (const spec of options.pages) {
    const { page } = spec;
    if (page.kind === "backpacks" && !page.fallback && page.models.length > CARDS_IN_HTML)
      wholeLists.set(spec, options.renderBody(page));
  }
  // The long fabric lists share the backpacks page's sheet.
  const largeLists = [...wholeLists]
    .flatMap(([{ page }, html]) => (page.kind === "backpacks" && !page.group ? [html] : []))
    .join("");
  const listingSheet = (source: string, mode: "full" | "numbered" | "compare", whole?: string) => {
    const classes = mode === "numbered" && whole ? classesUsed(whole) : undefined;
    const features = cardFlags().map(
      ([flag, keep]) => [flag, classes && flag !== "multi-build" ? classes.has(flag) : keep] as const,
    );
    // These selectors share declarations with the cards. Keep the remaining selectors in their original order.
    if (classes) {
      source = source
        .replace(/:where\(\[data-group\]\) h2\.display,\s*/g, "")
        .replace(/,\s*tbody tr\[hidden\](?=\s*\{)/g, "")
        .replace(/,\s*\.table-scroll(?=\s*\{)/g, "")
        .replace(":is(.table-scroll,", ":is(")
        .replace(/,\s*\.(media\s*>\s*figure|unv|cv)(?=\s*[,{}])/g, (selector, name: string) =>
          classes.has(name.split(/\s*>/)[0] ?? "") ? selector : "",
        );
    }
    return ofPage(
      source,
      true,
      undefined,
      [
        ["dir", false],
        ["card", true],
        ["facets", mode !== "compare"],
        ["catalogue", mode !== "compare"],
        ["comparison", mode !== "numbered"],
        ["other-lists", mode === "full"],
      ],
      features,
    );
  };
  const compareCss = options.compareCss === undefined ? undefined : listingSheet(options.compareCss, "compare");
  // Like the home page's, a sheet of one page, measured as that page gets it.
  const largeListCss =
    options.largeListCss === undefined
      ? undefined
      : listingSheet(options.largeListCss, largeLists ? "numbered" : "full", largeLists);
  const combined = new Map<string, string>();
  for (const [file, css] of options.combinedCss ?? []) {
    const spec = options.pages.find((page) => page.file === file);
    const whole = spec && wholeLists.get(spec);
    combined.set(file, listingSheet(css, whole ? "numbered" : "full", whole));
  }
  const fabricListCss = options.fabricListCss === undefined ? undefined : listingSheet(options.fabricListCss, "full");
  for (const sheet of [
    ...combined.values(),
    fabricListCss ?? "",
    ...Object.values(whole),
    ...(hasHome ? [homeCss] : []),
    largeListCss ?? "",
    compareCss ?? "",
  ]) {
    const cssBytes = edgeBytes(sheet);
    if (cssBytes > CSS_BUDGET_BYTES) {
      throw new Error(`the stylesheet is ${cssBytes} B at edge compression, over the 10 KB whole-site CSS budget (N2)`);
    }
  }
  // What pages are given: the shared sheet with the note extras (pages that use them) or without (the rest), its notes
  // block unmarked, and the bag and listing sheets without the extras or the rest of the notes' rules (those pages use
  // neither; checked below). The budget above is on the whole sheets.
  const notes = withFlags(withThin(unmarkNotes(options.css), true), cardFlags());
  const lite = withoutNoteExtras(notes);
  const served = new Map<string, string>([["notes", notes]]);
  const listingFlags = [["dir", true]] as const;
  const bagFlags = [["catalogue", true]] as const;
  const bagBase = ofPage(options.bagCss ?? "", false, undefined, bagFlags, cardFlags(false, false, false));
  const bagBodies = new Map(
    options.pages.flatMap(({ page }) => (page.kind === "bag" ? [[page, options.renderBody(page)] as const] : [])),
  );
  const bagSheetOf = (page: Extract<StaticPage, { kind: "bag" }>) => {
    const classes = classesUsed(bagBodies.get(page) ?? "");
    const flags = cardFlags(
      page.model.builds.length > 1 || classes.has("bsw") || classes.has("rng"),
      classes.has("no-draw"),
      classes.has("unv"),
    );
    const blocks = {
      unscaled: classes.has("unscaled-panel"),
      photos: !!page.model.photos?.length || classes.has("media-col"),
    };
    return ofPage(options.bagCss ?? "", false, blocks, bagFlags, flags) + bagPageRules(page);
  };
  // The bag sheet as the heaviest bag page gets it at the edge (`edgeBytes`, as the size check measures), so the size
  // check measures the most a bag page carries.
  const bagSheets = options.pages.flatMap(({ page }) => (page.kind === "bag" ? [bagSheetOf(page)] : []));
  const heaviestBag = [...new Set(bagSheets)]
    .map((sheet) => ({ sheet, bytes: edgeBytes(sheet) }))
    .reduce<{ sheet: string; bytes: number } | undefined>(
      (most, next) => (most && most.bytes >= next.bytes ? most : next),
      undefined,
    );
  for (const name of ladder) {
    served.set(
      name,
      name === "shared"
        ? lite
        : name === "bag" && heaviestBag
          ? heaviestBag.sheet
          : ofPage(whole[name] as string, name !== "bag", {}, name === "bag" ? bagFlags : listingFlags),
    );
  }
  // The directory (`/bags`) draws no card, chart or table, so it takes the listing's sheet without their blocks, and,
  // from `compareCss`, without the rules added for each list's cards. A rule it lost and matches fails the build below.
  const bagsPages = options.pages.flatMap(({ page }) => (page.kind === "bags" ? [bagsPagePath(page.number ?? 1)] : []));
  if (options.listingCss !== undefined && bagsPages.length > 0)
    served.set(
      "bags",
      ofPage(
        options.compareCss ?? options.listingCss,
        false,
        undefined,
        [
          ["dir", true],
          ["facets", true],
          ...(["card", "catalogue", "comparison", "other-lists"] as const).map((flag) => [flag, false] as const),
        ],
        CARD_BLOCKS.map(({ flag }) => [flag, false] as const),
      ) + (bagsPages.length > 1 ? BAGS_PAGE_LINKS_CSS : ""),
    );
  /** The sheet a page gets: its own, else the next larger one given, else the shared one. */
  const sheetOf = (page: StaticPage): SheetName =>
    ladder.find((name) => SHEETS.indexOf(name) >= SHEETS.indexOf(sheetFor(page))) ?? "shared";
  // For each sheet, the selectors of every larger sheet's rules it lacks, and of the rules stripped from it as served
  // (the bag and listing sheets' notes rules): a page on it must use none of them. Against a larger sheet only
  // selectors with a class count: an id alone there names that sheet's own section (the listing's `#map` chart), and a
  // page on a smaller sheet may use the same id for something else (the fabric hub's `## … {#map}` heading), which
  // must not get that rule. A notes rule names the notes' own markup, so an id alone counts there.
  const lacks = new Map(
    ladder.map((name, at) => [
      name,
      [
        ...ladder.slice(at + 1).flatMap((larger) =>
          largerOnlySelectors(whole[name] as string, whole[larger] as string)
            .filter((entry) => entry.classes.length > 0)
            .map((entry) => ({ ...entry, larger: larger as string })),
        ),
        ...(name === "shared"
          ? []
          : largerOnlySelectors(served.get(name) as string, whole[name] as string).map((entry) => ({
              ...entry,
              larger: "notes",
            }))),
      ],
    ]),
  );
  // The fabric lists' own sheet holds rules which no sheet above does, so check against it as well.
  const lacksFabricList = (css: string) =>
    fabricListCss === undefined
      ? []
      : largerOnlySelectors(css, fabricListCss)
          .filter((entry) => entry.classes.length > 0)
          .map((entry) => ({ ...entry, larger: "fabric-list" }));
  for (const name of ladder) lacks.get(name)?.push(...lacksFabricList(whole[name] as string));
  for (const [file, css] of combined) served.set(basename(file, ".html"), css);
  if (fabricListCss !== undefined) served.set("fabric-list", fabricListCss);
  if (hasHome) served.set("home", homeCss);
  if (largeListCss !== undefined) served.set("large-list", largeListCss);
  // Shared documents take only the optional note rules matched by their rendered markup.
  const optionalNotes = (css: string, body: string) => {
    const classes = classesUsed(body);
    for (const [flag, keep] of [
      ["note-overview", ["note-links", "sources-count", "makers"].some((name) => classes.has(name))],
      ["note-plain", !classes.has("article")],
      ["note-article", classes.has("article")],
      ["source-list", classes.has("srclist")],
      ["note-code", /<code[\s>]/.test(body)],
      ["note-figures", FIGURE.test(body)],
      ["note-box", classes.has("note")],
      ["page-actions", classes.has("learn") || classes.has("nf")],
    ] as const)
      css = withoutFlagBlocks(css, flag, flag, keep);
    return css;
  };
  const actualStyles = new Set<string>();
  const snippets = [options.inlineScript, options.themeScript, options.homeScript, options.listingScript].filter(
    (text) => text !== undefined,
  );
  const site = {
    // Explicit bag, listing and home sheets must each be used when they are given.
    styles: [
      ...new Set(
        [...served]
          // With a directory, no page need take the whole listing sheet: the directory's own must be used.
          .filter(([name]) => name !== "notes" && name !== "shared" && !(name === "listing" && served.has("bags")))
          .flatMap(([name, css]) => (name === "bag" && bagSheets.length > 0 ? bagSheets : [css]))
          .map(sha256),
      ),
    ],
    scripts: [...new Set([...snippets, ...(bagsPages.length > 1 ? [EARLY_ROWS] : [])].map(sha256))].sort(byCodeUnit),
  };
  const used = new Set<string>();
  const files = new Map<string, string>();
  // Every page's boot snippet loads the controls module from the site's origin.
  let usesSelfScripts = options.scriptSrc !== undefined;
  const backpacks = options.pages.some(({ file }) => file === BACKPACKS_FILE);
  const typePages = Object.values(TYPE_SECTIONS)
    .map(({ id }) => id)
    .filter((id) => options.pages.some(({ file }) => file === `${id}.html`));
  for (const spec of options.pages) {
    if (files.has(spec.file)) throw new Error(`two pages write ${spec.file}`);
    const sheet = sheetOf(spec.page);
    // A script of the page's own stays inert in a template, so it starts only once the controls, after the first paint
    // (ADR-0051), insert it. An `import()` in the controls would count it against every page.
    const large = spec.page.kind === "backpacks" && spec.page.models.length > CARDS_IN_HTML;
    const ownSheet = spec.page.kind === "backpacks" && (!spec.page.fabric || large);
    const shortFabricCss = spec.page.kind === "backpacks" && spec.page.fabric && !large ? fabricListCss : undefined;
    const fallback = spec.page.kind === "backpacks" && spec.page.fallback;
    const group = spec.page.kind === "backpacks" ? spec.page.group : undefined;
    const largeSrc = group ? largeCombinedSrc : largeListSrc;
    if (large && fallback !== "compare" && directorySrc !== undefined && largeSrc === undefined)
      throw new Error(`${spec.file}: a list of over ${CARDS_IN_HTML} bags needs its own script`);
    const numbered = spec.page.kind === "bags" && bagsPages.length > 1;
    if (numbered && directorySrc !== undefined && numberedBagsSrc === undefined)
      throw new Error(`${spec.file}: /bags in numbered pages needs its own script`);
    const lateSrc = fallback === "compare" ? undefined : large ? largeSrc : numbered ? numberedBagsSrc : directorySrc;
    // Inert, server-written URLs let the directory start the module under Trusted Types.
    const chart = spec.page.kind === "backpacks" && spec.page.plot?.script;
    const deferred = chart
      ? `<template data-plot><script type="module" src="${chart}"></script><script type="module" src="${chart}#retry"></script></template>`
      : "";
    const late =
      (spec.page.kind === "bags" || spec.page.kind === "backpacks") && lateSrc !== undefined
        ? `<template><script type="module" src="${lateSrc}"></script></template>${deferred}`
        : "";
    // The addresses are in an attribute, so the script is one text, with one hash, on every page.
    const early = numbered
      ? `<script data-early="${bagsPages.filter((path) => path !== pagePath(spec.file)).join(" ")}">${EARLY_ROWS}</script>`
      : "";
    const documentOf = (body: string) => {
      if (!validVersionRows(body.replace(late, ""))) throw new Error(`${spec.file}: a page's body holds a <template>`);
      const docOptions: Parameters<typeof documentHtml>[0] = {
        ...spec,
        body: early + compactBody(spec.page, body),
        css:
          spec.page.kind === "home"
            ? homeCss
            : (shortFabricCss ??
              combined.get(group && fallback && fallback !== "compare" ? group.file : spec.file) ??
              (ownSheet && largeListCss !== undefined
                ? fallback === "compare"
                  ? (compareCss ?? largeListCss)
                  : largeListCss
                : sheet === "bag" && spec.page.kind === "bag"
                  ? bagSheetOf(spec.page)
                  : sheet !== "shared"
                    ? (served.get(spec.page.kind === "bags" && served.has("bags") ? "bags" : sheet) as string)
                    : optionalNotes(needsNoteExtras(body) ? notes : lite, body) +
                      (body.includes(" data-pages>") ? NUMBERED_LINKS_CSS : ""))),
      };
      const image = options.images?.get(
        fallback && spec.page.kind === "backpacks"
          ? `${listPath(spec.page).slice(1)}.html`
          : spec.page.kind === "bags"
            ? BAGS_FILE
            : (spec.sharing ?? spec.file),
      );
      if (image) docOptions.image = image;
      const snippet =
        options.listingScript !== undefined && hasListingSurface(body)
          ? options.listingScript
          : options.homeScript !== undefined && (spec.page.kind === "home" || spec.page.kind === "bags")
            ? options.homeScript
            : options.themeScript !== undefined && !usesUnits(body)
              ? options.themeScript
              : options.inlineScript;
      if (snippet !== undefined) docOptions.inlineScript = snippet;
      return { html: documentHtml(docOptions), css: docOptions.css };
    };
    const page: StaticPage =
      spec.page.kind === "home"
        ? { ...spec.page, backpacks }
        : spec.page.kind === "bags"
          ? { ...spec.page, typePages }
          : spec.page;
    const offset = page.kind === "backpacks" ? (pageNumber(page.fallback) - 1) * CARDS_IN_HTML : 0;
    let body: string;
    if (page.kind === "backpacks" && large && fallback !== "compare") {
      // A list's cards are the same on each of its numbered pages, so the first page's whole list serves them all.
      const list = listPath(page);
      const laterOf = laterLists.get(list) ?? laterList(wholeLists.get(spec) ?? options.renderBody(page));
      laterLists.set(list, laterOf);
      const later = laterOf(offset, late);
      for (const [file, text] of later.files) files.set(file, text);
      body = options.renderBody({ ...page, later: { build: later.build, after: CARDS_IN_HTML } }) + late;
    } else body = ((page.kind === "bag" && bagBodies.get(page)) || options.renderBody(page)) + late;
    let { html, css } = documentOf(body);
    if (spec.page.kind === "backpacks") {
      const page = spec.page;
      const complete = backpackFallbacks(page.models.length).every((part) =>
        options.pages.some(
          (other) =>
            other.file === `${listPath(page).slice(1)}/${part}.html` &&
            other.page.kind === "backpacks" &&
            other.page.fallback === part &&
            other.page.models === page.models,
        ),
      );
      let count = page.models.length;
      if (complete && large) {
        const expected = fallback === "compare" ? 0 : Math.min(count - offset, CARDS_IN_HTML);
        count = body.match(/<li class="card"/g)?.length ?? 0;
        if (count !== expected) throw new Error(`${spec.file}: expected ${expected} full cards, got ${count}`);
      }
      (options.checkList ?? checkBackpacksPage)(count, html, { file: spec.file });
    }
    if (page.kind === "bags" && edgeBytes(html) > DIRECTORY_BRIEF_BYTES) {
      body = options.renderBody({ ...page, brief: true }) + late;
      ({ html, css } = documentOf(body));
    }
    if (sheet === "shared" || css === served.get("listing") || (fallback === "compare" && compareCss !== undefined))
      actualStyles.add(sha256(css));
    files.set(spec.file, html);
    const hashes = inlineHashes(html);
    for (const [kind, list, allowed] of [
      ["style", hashes.styles, [...site.styles, ...actualStyles]],
      ["script", hashes.scripts, site.scripts],
    ] as const) {
      for (const h of list) {
        if (!allowed.includes(h)) throw new Error(`${spec.file}: inline ${kind} hash ${h} is not in the site's set`);
        used.add(h);
      }
    }
    const pageClasses = classesUsed(body);
    // Fixed here, not read from the sheets: a bag sheet that lost a block entirely would otherwise pass unseen.
    for (const { flag, cls } of options.testWithoutBagSheet ? [] : BAG_BLOCKS) {
      if (pageClasses.has(cls) && !new RegExp(`\\.${cls}(?![\\w-])`).test(css))
        throw new Error(`${spec.file} draws .${cls} but its stylesheet has no --${flag} rules for it`);
    }
    if (spec.page.kind === "bag" && !options.testWithoutBagSheet) {
      for (const { flag, selectors } of CARD_BLOCKS) {
        for (const selector of selectors) {
          const used = selector === "table" ? /<table[\s>]/.test(body) : pageClasses.has(selector.slice(1));
          const rule = selector === "table" ? /\btable\s*\{/ : new RegExp(`\\${selector}\\s*\\{`);
          if (used && !rule.test(css))
            throw new Error(`${spec.file} draws ${selector} but its stylesheet has no --${flag} rules for it`);
        }
      }
    }
    const pageAttributes = attributesUsed(body);
    const pageIds = idsUsed(body);
    const candidates =
      spec.page.kind === "home" && options.homeCss !== undefined
        ? [
            ...ladder.slice(1).flatMap((larger) =>
              largerOnlySelectors(homeCss, whole[larger] as string)
                .filter((entry) => entry.classes.length > 0)
                .map((entry) => ({ ...entry, larger })),
            ),
            ...lacksFabricList(homeCss),
          ]
        : [
            // A list with a sheet of its own has its own bags' rules in place of these.
            ...(lacks.get(sheet) ?? []).filter(
              ({ larger }) => larger !== "fabric-list" || !(ownSheet || shortFabricCss !== undefined),
            ),
            ...(spec.page.kind === "bags" && whole.listing !== undefined
              ? largerOnlySelectors(css, whole.listing).map((entry) => ({ ...entry, larger: "listing" }))
              : []),
            ...(shortFabricCss !== undefined
              ? largerOnlySelectors(css, fabricRules).map((entry) => ({ ...entry, larger: "listing" }))
              : []),
            ...(sheet === "shared"
              ? largerOnlySelectors(css, needsNoteExtras(body) ? notes : lite)
                  // The selector matcher ignores element types and combinators, so check these rules' exact shapes.
                  .filter((entry) => {
                    // Compared without spaces around combinators, so minified and source CSS give the same answer.
                    const shape = entry.selector.replace(/[ \t\n\r\f]*([>+~])[ \t\n\r\f]*/g, "$1");
                    return (
                      (shape !== ".notes code" || /<code[\s>]/.test(body)) &&
                      (!/ fig(?:ure|caption)\b/.test(shape) || FIGURE.test(body)) &&
                      (shape !== ".notes>h1" || !pageClasses.has("article")) &&
                      (shape !== ".notes h1+p:not(.lede)" || !pageClasses.has("article"))
                    );
                  })
                  .map((entry) => ({ ...entry, larger: "notes" }))
              : []),
          ];
    const kept = spec.page.kind === "bag" ? largerOnlySelectors(bagBase, css).map((entry) => entry.selector) : [];
    // Photo rules come from the longest sheet. Only positive input values constrain a switch,
    // since the default pane also mentions value="1" inside :not().
    const inputValues = new Set(
      [...body.matchAll(/<input\b[^>]*?\svalue=(?:"(\d+)"|'(\d+)'|(\d+))(?=[\s/>])/gi)].map(
        ([, quoted, single, bare]) => quoted ?? single ?? bare,
      ),
    );
    const misplaced = candidates.filter(
      (entry) =>
        !kept.includes(entry.selector) &&
        [...withoutNot(entry.selector).matchAll(/\.bsw input\[value=["']?(\d+)["']?\]/g)].every(([, value]) =>
          inputValues.has(value),
        ) &&
        entry.classes.every((name) => pageClasses.has(name)) &&
        entry.attributes.every((name) => pageAttributes.has(name)) &&
        entry.ids.every((name) => pageIds.has(name)),
    );
    if (misplaced.length > 0) {
      const selectors = misplaced.map((entry) => `${entry.selector} (${entry.larger})`).join(", ");
      throw new Error(
        `${spec.file} is on the ${sheet} stylesheet but matches rules only a larger one has: ${selectors}`,
      );
    }
    if (hasExternalScripts(html)) usesSelfScripts = true;
  }
  if (bagsPages.length > 1) {
    // One name for all of them, from all their text: the filters join rows only from pages of one build.
    const numbered = bagsPages.map((path) => `${path.slice(1)}.html`);
    const build = sha256(numbered.map((file) => files.get(file)).join("")).slice(8, 16);
    for (const file of numbered)
      files.set(
        file,
        (files.get(file) as string).replace("<script data-early=", `<script data-build="${build}" data-early=`),
      );
  }
  const stray = [...site.styles, ...site.scripts].filter((h) => !used.has(h));
  if (stray.length > 0) throw new Error(`the site's CSP set holds hashes no page uses: ${stray.join(" ")}`);
  for (const [file, text] of options.assets ?? []) {
    if (files.has(file)) throw new Error(`two files write ${file}`);
    files.set(file, text);
  }
  const policyOf = (htmls: readonly string[]) => {
    const found = htmls.map(inlineHashes);
    const all = (kind: "scripts" | "styles") => [...new Set(found.flatMap((hashes) => hashes[kind]))].sort(byCodeUnit);
    return cspPolicy({
      scripts: all("scripts"),
      styles: all("styles"),
      ...(usesSelfScripts ? { selfScripts: true } : {}),
      ...(options.fontHref !== undefined ? { selfFonts: true } : {}),
    });
  };
  const htmlOf = (inSection: (file: string) => boolean) =>
    options.pages.filter(({ file }) => inSection(file)).map(({ file }) => files.get(file) as string);
  const policy = policyOf(htmlOf((file) => !POLICY_SECTIONS.some((section) => file.startsWith(section))));
  const sections = new Map<string, string>();
  for (const section of POLICY_SECTIONS) {
    const own = htmlOf((file) => file.startsWith(section));
    if (own.length > 0) sections.set(`/${section}*`, policyOf([...own, ...htmlOf((file) => file === NOT_FOUND_FILE)]));
  }
  const headers = withCsp(options.headers, policy, sections);
  for (const { file } of options.pages) {
    // The host serves the 404 page at every unknown address, so it has a policy in each section.
    const paths =
      file === NOT_FOUND_FILE ? ["", ...POLICY_SECTIONS].map((at) => `/${at}no-such-page`) : [pagePath(file)];
    for (const path of paths) {
      const section = POLICY_SECTIONS.find((at) => path.startsWith(`/${at}`));
      checkServedPolicy(
        path,
        files.get(file) as string,
        headerValues(headers, `${SITE_ORIGIN}${path}`, "content-security-policy"),
        (section && sections.get(`/${section}*`)) ?? policy,
      );
    }
  }
  files.set("_headers", headers);
  files.set("_redirects", options.redirects ?? "");
  return { files, policy, sections, served };
}
