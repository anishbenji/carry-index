import { relative, sep } from "node:path";
import type { PublicCatalogue, PublicModel } from "@cj/schema";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import { articleAnchors, sourceAnchors } from "../src/anchors.ts";
import {
  ABOUT_FILE,
  ABOUT_PATH,
  COMPARE_FABRICS_PATH,
  FABRICS_PATH,
  fabricPath,
  figureFile,
  GLOSSARY_PATH,
  HUB_SOURCES_ID,
  JOURNAL_FILE,
  JOURNAL_PATH,
  LEARN_FILE,
  MAKERS_FILE,
  MAKERS_PATH,
  pagePath,
  SITE_ORIGIN,
  SOURCES_FILE,
  SOURCES_PATH,
} from "../src/content-routes.ts";
import { sectionPages } from "../src/directory.ts";
import type { MakerSections } from "../src/listing-view.ts";
import { isIsoDate, isoFromDate, sectionKey } from "../src/listing-view.ts";
import type { Block, Inline } from "../src/markdown.ts";
import { inlineText, parseMarkdown } from "../src/markdown.ts";
import type { Article, Post, Sheet } from "../src/notes.tsx";
import { FABRIC_PAGES, NOT_FOUND_FILE, numberedPath, UHMWPE_FILE } from "../src/routes.ts";
import { makerId } from "../src/scripts/listing-rules.ts";
import { cleanFigure, readSvgFile, shortLines } from "./drawings.ts";
import type { MakerBags } from "./maker-lists.ts";
import { byMaker, fabricItems, grouped, inlineAnd, MAKER_PAGES, makerLists, makerPages } from "./maker-lists.ts";
import { NYLON_SOURCE_IDS } from "./nylon-source-ids.ts";
import { POLYESTER_SOURCE_IDS } from "./polyester-source-ids.ts";
import type { PageSpec } from "./site.ts";

/**
 * The fabric notes: one article per sheet in `content/materials/articles/<id>.md` (the prose, ported from the mock's
 * `materials/v1` pages), and its research note in `content/materials/<id>.md`, which holds the article's sources,
 * the series credit and the date. Only these files are read, by name: `factcheck/` and
 * `research/` never reach the site.
 */

const FABRIC_SHEETS: readonly [string, string][] = [
  ["nylon", "Nylon"],
  ["polyester", "Polyester"],
  ["x-pac", "X-Pac"],
  ["ecopak", "ECOPAK"],
  ["uhmwpe", "UHMWPE"],
  ["ultra", "ULTRA"],
  ["graflyte", "Graflyte"],
  ["dcf", "DCF"],
  ["canvas", "Canvas"],
];

const FABRIC_IDS: ReadonlySet<string> = new Set(FABRIC_SHEETS.map(([id]) => id));

/** Every sheet in the mock's order: the hub, each fabric, the comparison and the glossary. */
export const SHEETS: readonly Sheet[] = [
  { id: "index", path: FABRICS_PATH, label: "Start here" },
  ...FABRIC_SHEETS.map(([id, label]) => ({ id, path: fabricPath(id), label })),
  { id: "nylon-makers", path: fabricPath("nylon-makers"), label: "Nylon by maker", parent: fabricPath("nylon") },
  {
    id: "polyester-makers",
    path: fabricPath("polyester-makers"),
    label: "Polyester by maker",
    parent: fabricPath("polyester"),
  },
  { id: "compare", path: COMPARE_FABRICS_PATH, label: "Compare" },
  { id: "glossary", path: GLOSSARY_PATH, label: "Glossary" },
];

const sheetFile = ({ path }: Sheet): string => `${path.slice(1)}.html`;

const SITE = "Carry Journal";
const DATE = /\bwritten (\d{1,2} [A-Z][a-z]{2} \d{4})\b/;

const headingText = (block: Block): string | undefined =>
  block.kind === "heading" ? inlineText(block.content) : undefined;

export interface ResearchNote {
  sources: Inline[][];
  sourceKeys?: ReadonlyMap<string, number>;
  credit?: Inline[] | undefined;
  written: string;
}

const SOURCE_KEY = /^(?=.{1,80}$)[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

function makerSources(path: string, items: Inline[][]): Pick<ResearchNote, "sources" | "sourceKeys"> {
  const sourceKeys = new Map<string, number>();
  const sources = items.map(([key, gap, ...rest], i) => {
    const number = i + 1;
    if (key?.kind !== "code" || !SOURCE_KEY.test(key.text)) throw new Error(`${path}: source ${number} needs a key`);
    if (sourceKeys.has(key.text)) throw new Error(`${path}: duplicate source key at source ${number}`);
    sourceKeys.set(key.text, number);
    if (gap?.kind !== "text" || !gap.text.startsWith(" ")) {
      throw new Error(`${path}: source ${number} needs text after its key`);
    }
    const text = gap.text.trimStart();
    if (!text && rest.length === 0) throw new Error(`${path}: source ${number} needs text after its key`);
    return markCitedTitles(text ? [{ kind: "text", text }, ...rest] : rest);
  });
  return { sources, sourceKeys };
}

/** A label whose whole text is wrapped in one matching pair of quotes (no unquoted text beside or between quotes). */
const QUOTED_TITLE = /^(?:"([^"]+)"|“([^“”]+)”)$/;

function isQuotedTitle(text: string): boolean {
  const match = QUOTED_TITLE.exec(text.trim());
  return match !== null && (match[1] ?? match[2] ?? "").trim() !== "";
}

function wrappedInQuotes(prev: Inline | undefined, next: Inline | undefined): boolean {
  if (prev?.kind !== "text" || next?.kind !== "text") return false;
  return (
    (prev.text.endsWith('"') && next.text.startsWith('"')) || (prev.text.endsWith("“") && next.text.startsWith("”"))
  );
}

/**
 * If `node` is a single outbound `https:` link (optionally wrapped in `em` or `strong`), returns a copy with
 * `cite: true` on that link; otherwise undefined so commentary beside a link is never marked as a quoted title.
 */
function citeSingleLink(node: Inline): Inline | undefined {
  if (node.kind === "link") {
    return node.href.startsWith("https://") ? { ...node, cite: true } : undefined;
  }
  if ((node.kind === "em" || node.kind === "strong") && node.content.length === 1) {
    const inner = node.content[0];
    const cited = inner ? citeSingleLink(inner) : undefined;
    return cited ? { ...node, content: [cited] } : undefined;
  }
  return undefined;
}

/**
 * Marks outbound links in a numbered Sources item that are explicitly quoted titles: either the link's own text is
 * wrapped in matching quotes (`["Title"](https://…)` or `[“Title”](https://…)`), or a single outbound link (plain or
 * emphasised with `*…*`/`**…**`) sits directly between matching quotes (`"[Title](https://…)"`,
 * `“*[Title](https://…)*”`). Ordinary unquoted links stay unmarked so `copy-check`'s process voice group reads their
 * labels; inside `.srclist` only process voice reads them, as the AI idiom and claim-tag groups skip source lists
 * (security-sol P2).
 */
export function markCitedTitles(content: readonly Inline[]): Inline[] {
  return content.map((node, i) => {
    if (wrappedInQuotes(content[i - 1], content[i + 1])) {
      const cited = citeSingleLink(node);
      if (cited) return cited;
    }
    if (node.kind === "link") {
      return node.href.startsWith("https://") && isQuotedTitle(inlineText(node.content))
        ? { ...node, cite: true }
        : node;
    }
    if (node.kind === "em" || node.kind === "strong") {
      return { ...node, content: markCitedTitles(node.content) };
    }
    return node;
  });
}

/**
 * The series credit's opening, as `content/materials/README.md` documents it. Matched on the series phrase, not the
 * handle alone, so an unrelated "Thanks to u/strandedvariable …" paragraph in a note is never published in its place
 * or accepted when the real credit is missing.
 */
const SERIES_CREDIT = /^Thanks to u\/strandedvariable for the r\/ManyBaggers series\b/;

/**
 * The parts of a research note the site shows: its "Sources" list, its series credit paragraph ("Thanks to
 * u/strandedvariable for the r/ManyBaggers series ...") and the date on its `Page:` line. Throws when any is missing;
 * a maker note needs no credit of its own, as its parent article carries it.
 */
export function noteFromMarkdown(
  path: string,
  source: string,
  credited = true,
  format: "numbered" | "keyed" = "numbered",
): ResearchNote {
  const blocks = parseMarkdown(source);
  const at = blocks.findIndex((b) => headingText(b)?.startsWith("Sources") === true);
  const list = blocks[at + 1];
  const keyed = format === "keyed";
  if (at === -1 || list?.kind !== "list" || list.ordered === keyed || list.start !== 1) {
    throw new Error(`${path}: no ${format} Sources list`);
  }
  const credit = blocks.find((b) => b.kind === "paragraph" && SERIES_CREDIT.test(inlineText(b.content)));
  if (credited && credit?.kind !== "paragraph") throw new Error(`${path}: the research note has no series credit`);
  const page = blocks.find((b) => b.kind === "paragraph" && inlineText(b.content).startsWith("Page: "));
  const written = page?.kind === "paragraph" ? DATE.exec(inlineText(page.content))?.[1] : undefined;
  if (!written) throw new Error(`${path}: the research note has no written date`);
  // Parsed here, so a day that does not exist stops the build before a page or the sitemap carries it.
  try {
    isoFromDate(written);
  } catch {
    throw new Error(`${path}: the research note's written date is not a real day (${written})`);
  }
  let items = list.items;
  if (keyed) {
    const sections = [items];
    for (const block of blocks.slice(at + 2)) {
      if (block.kind === "heading") break;
      if (block.kind !== "list" || block.ordered) throw new Error(`${path}: the Sources section needs keyed bullets`);
      sections.push(block.items);
    }
    items = sections.flat();
  }
  return {
    ...(keyed ? makerSources(path, items) : { sources: items.map(markCitedTitles) }),
    credit: credit?.kind === "paragraph" ? credit.content : undefined,
    written,
  };
}

/** Every inline node in the content, depth first. */
export function* inlines(content: readonly Inline[]): Generator<Inline> {
  for (const inline of content) {
    yield inline;
    if ("content" in inline) yield* inlines(inline.content);
  }
}

export function blockInlines(block: Block): Inline[][] {
  switch (block.kind) {
    case "list":
      return block.items;
    case "table":
      return [...block.head, ...(block.groups?.map((group) => group.content) ?? []), ...block.rows.flat()];
    case "figures":
      return [];
    default:
      return [block.content];
  }
}

const articleInlines = (article: Article): Inline[][] => [
  article.lede,
  ...article.glance.map((g) => g.value),
  ...article.blocks.flatMap(blockInlines),
];

/** The `#` names an article's page uses itself: the skip link's target, its bags, its sources and each source. */
const RESERVED_ID = /^(?:main|fabric-bags|sources|src-\d+)$/;

/**
 * An article from its Markdown: `# Title`, a one-line subtitle, the lede, an optional at-a-glance list of
 * `**Term:** value` items, then sections, each a `## Heading {#anchor}`. Every source reference must name one of the
 * note's sources, and anchors must be unique and leave the page's own (`RESERVED_ID`) alone.
 */
export function articleFromMarkdown(sheet: Sheet, source: string, note: ResearchNote): Article {
  const where = `${sheet.path}`;
  const { sourceKeys } = note;
  const parsed = parseMarkdown(source);
  const blocks = sourceKeys ? resolveSourceKeys(parsed, where, sourceKeys) : parsed;
  const [title, subtitle, lede, maybeGlance] = blocks;
  if (title?.kind !== "heading" || title.level !== 1) throw new Error(`${where}: an article starts with # Title`);
  if (subtitle?.kind !== "paragraph" || lede?.kind !== "paragraph") {
    throw new Error(`${where}: an article needs a subtitle and a lede paragraph after its title`);
  }
  const hasGlance = maybeGlance?.kind === "list" && !maybeGlance.ordered;
  const glance = (hasGlance ? maybeGlance.items : []).map((item) => {
    const [term, ...rest] = item;
    const text = term?.kind === "strong" ? inlineText(term.content) : "";
    if (!text.endsWith(":")) throw new Error(`${where}: an at-a-glance item must start with a bold term and colon`);
    const [first, ...others] = rest;
    const value = first?.kind === "text" ? [{ ...first, text: first.text.trimStart() }, ...others] : rest;
    return { term: text.slice(0, -1), value };
  });
  const body = blocks.slice(hasGlance ? 4 : 3);
  if (body[0]?.kind !== "heading" || body[0].level !== 2) throw new Error(`${where}: sections start with a ## heading`);
  const ids = new Set<string>();
  const toc: Article["toc"] = [];
  for (const block of body) {
    if (block.kind !== "heading") continue;
    if (block.level === 1) throw new Error(`${where}: an article has one # heading`);
    if (block.level === 2 && !block.id) throw new Error(`${where}: every ## heading needs an {#anchor}`);
    if (!block.id) continue;
    if (RESERVED_ID.test(block.id)) throw new Error(`${where}: #${block.id} is reserved`);
    if (ids.has(block.id)) throw new Error(`${where}: the anchor #${block.id} is used twice`);
    ids.add(block.id);
    if (block.level === 2) toc.push({ id: block.id, text: inlineText(block.content) });
  }
  const article: Article = {
    sheet,
    title: inlineText(title.content),
    subtitle: inlineText(subtitle.content),
    lede: lede.content,
    glance,
    toc,
    blocks: body,
    sources: note.sources,
    sourcesPath: sheet.path,
    credit: note.credit,
    updated: note.written,
  };
  const cited = citedIn(article);
  if (sourceKeys) {
    const used = new Set(cited);
    for (const number of sourceKeys.values()) {
      if (!used.has(number)) throw new Error(`${where}: unused source key at source ${number}`);
    }
  } else {
    const missing = cited.find((n) => n > note.sources.length);
    if (missing !== undefined)
      throw new Error(`${where}: cites source ${missing}, but the note lists ${note.sources.length}`);
  }
  return article;
}

type Refs = Extract<Inline, { kind: "refs" }>;
type Change = (inline: Inline) => Inline;

/** The inline content with `change` made to every node, a node before what it holds. */
function changed(content: readonly Inline[], change: Change): Inline[] {
  return content.map((inline) => {
    const next = change(inline);
    return "content" in next ? { ...next, content: changed(next.content, change) } : next;
  });
}

function changedBlock(block: Block, change: Change): Block {
  switch (block.kind) {
    case "list":
      return { ...block, items: block.items.map((item) => changed(item, change)) };
    case "table":
      return {
        ...block,
        head: block.head.map((cell) => changed(cell, change)),
        rows: block.rows.map((row) => row.map((cell) => changed(cell, change))),
        ...(block.groups
          ? { groups: block.groups.map((group) => ({ ...group, content: changed(group.content, change) })) }
          : {}),
      };
    case "figures":
      return block;
    default:
      return { ...block, content: changed(block.content, change) };
  }
}

/**
 * The article with its numbered sources listed on another page. The hub cites 107 sources; with them on the page it
 * was 18,092 B at edge compression, over the 18,000 B page limit (N2, ADR-0017), so its list is on the
 * sources page.
 */
function withSourcesOn(article: Article, path: string): Article {
  return { ...withRefs(article, (refs) => ({ ...refs, base: path })), sourcesPath: path };
}

function changedText(article: Article, change: Change): Article {
  return {
    ...article,
    lede: changed(article.lede, change),
    glance: article.glance.map((g) => ({ ...g, value: changed(g.value, change) })),
    blocks: article.blocks.map((block) => changedBlock(block, change)),
  };
}

const withRefs = (article: Article, change: (refs: Refs) => Refs): Article =>
  changedText(article, (inline) => (inline.kind === "refs" ? change(inline) : inline));

/** Resolve maker citations before the same numbering and pagination rules used for numbered sources. */
function resolveSourceKeys(blocks: Block[], path: string, sourceKeys: ReadonlyMap<string, number>): Block[] {
  const resolve = (inline: Inline): Inline => {
    if (inline.kind === "refs") throw new Error(`${path}: numbered citations need source keys`);
    if (inline.kind === "text" && inline.text.includes("[@")) throw new Error(`${path}: invalid source citation`);
    if (inline.kind !== "link" || inline.href !== "#cite") return inline;
    const [label] = inline.content;
    if (inline.content.length !== 1 || label?.kind !== "text") throw new Error(`${path}: invalid source citation`);
    const numbers = label.text.split(" ").map((token) => {
      const key = token.slice(1);
      if (!token.startsWith("@") || !SOURCE_KEY.test(key)) throw new Error(`${path}: invalid source key in citation`);
      const number = sourceKeys.get(key);
      if (number === undefined) throw new Error(`${path}: unknown source key in citation (${key.length} characters)`);
      return number;
    });
    return { kind: "refs", numbers };
  };
  return blocks.map((block) => changedBlock(block, resolve));
}

const KEPT_SOURCE_IDS: ReadonlyMap<string, readonly string[]> = new Map([
  ["nylon", NYLON_SOURCE_IDS],
  ["polyester", POLYESTER_SOURCE_IDS],
]);

/**
 * The articles, with the nylon and polyester articles' sources under the `#src-` ids they had before some moved to
 * "Nylon by maker" and "Polyester by maker", whatever their numbers now. Any other source, or a second one with the same
 * address, takes an id past those, so an old link never opens a different source.
 */
export function keepSourceIds(articles: readonly Article[]): Article[] {
  return articles.map((article) => {
    const kept = KEPT_SOURCE_IDS.get(article.sheet.id);
    if (!kept) return article;
    const sourceIds: number[] = [];
    for (const [i, source] of article.sources.entries()) {
      const link = [...inlines(source)].find((inline) => inline.kind === "link");
      const old = kept.indexOf(link?.href ?? "") + 1;
      sourceIds.push(old === 0 || sourceIds.includes(old) ? kept.length + i + 1 : old);
    }
    const ids = (refs: Refs): Refs => ({ ...refs, ids: refs.numbers.map((n) => sourceIds[n - 1] ?? n) });
    return { ...withRefs(article, ids), sourceIds };
  });
}

/**
 * The most distinct figures the articles may name together, and the most bytes their files may hold together, read
 * across one `loadContent` (35 r15, P2): each file is capped at 1 MB, but without these an article under its own cap
 * could name thousands. 16 figures of under 15 kB each are on file (30 Nov 2026).
 */
export const MAX_FIGURES = 100;
export const MAX_TOTAL_FIGURE_BYTES = 10_000_000;

export interface LoadedContent {
  articles: Article[];
  /** Every file read, so the build can record them in its module graph. */
  files: string[];
  /** The cleaned figure files the articles show, by site path (`fabrics/figures/<name>.svg`), lines shortened, to ship. */
  figures: Map<string, string>;
}

/**
 * The article with each figure resolved to its file in `content/materials/figures/`: where the site serves it, its
 * size, and whether it loads at once (the first figure line or row, when it is in the first `##` section, may be on a
 * large screen's first view; every other figure loads lazily). `figure(name)` reads and cleans the file, or throws.
 */
function withFigures(
  article: Article,
  figure: (name: string, line: number) => { width: number; height: number },
): Article {
  const h2 = (block: Block) => block.kind === "heading" && block.level === 2;
  const second = article.blocks.findIndex((block, index) => index > 0 && h2(block));
  const firstSection = second === -1 ? article.blocks.length : second;
  const eagerBlock = article.blocks.findIndex((block) => block.kind === "figures");
  const blocks = article.blocks.map((block, index): Block => {
    if (block.kind !== "figures") return block;
    const eager = index === eagerBlock && index < firstSection;
    return {
      ...block,
      items: block.items.map((item) => {
        const { width, height } = figure(item.name, item.line);
        return { ...item, image: { src: `/${figureFile(item.name)}`, width, height, eager } };
      }),
    };
  });
  return { ...article, blocks };
}

/**
 * Reads each sheet's research note and article from `dir` (`content/materials`), by name, in sheet order, and each
 * figure an article names from `dir/figures/`, by name. A problem in an article or a figure file stops the build,
 * naming the file (and, for an article, the line). Every file is read through the repository's guarded reader (35
 * r9): `root` is the repository root `dir` sits in (the build passes it; by default `dir` itself), and a link
 * anywhere below it, a file that is not regular or one over the size cap stops the build.
 */
export function loadContent(dir: string, root: string = dir): LoadedContent {
  const folder = relative(root, dir).split(sep).join("/");
  const reader = inputReader(root, folder);
  const files = reader.files;
  const shown = (path: string) => (folder === "" ? path : `${folder}/${path}`);
  const read = (path: string): string => reader.read(path);
  const figures = new Map<string, string>();
  const sizes = new Map<string, { width: number; height: number }>();
  let figureBytes = 0;
  const articles = SHEETS.map((sheet) => {
    const noteFile = shown(`${sheet.id}.md`);
    const noteText = read(`${sheet.id}.md`);
    let note: ResearchNote;
    try {
      const makerNote = sheet.parent !== undefined;
      note = noteFromMarkdown(sheet.path, noteText, !makerNote, makerNote ? "keyed" : "numbered");
    } catch (error) {
      throw new Error(`${noteFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const articleFile = shown(`articles/${sheet.id}.md`);
    const articleText = read(`articles/${sheet.id}.md`);
    let article: Article;
    try {
      article = articleFromMarkdown(sheet, articleText, note);
    } catch (error) {
      throw new Error(`${articleFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const figure = (name: string, line: number) => {
      const known = sizes.get(name);
      if (known) return known;
      if (sizes.size >= MAX_FIGURES) {
        throw new Error(`${articleFile}: line ${line}: the articles name more than ${MAX_FIGURES} figures`);
      }
      const file = shown(`figures/${name}.svg`);
      try {
        // Through the guarded reader: a regular file, no link, read up to the size cap and no further (35 r8, r9).
        const before = reader.bytesRead;
        const svg = readSvgFile(reader, `figures/${name}.svg`, "figure", () => {
          // The name by its length only: an unresolved name is article text, never echoed into a build log.
          const missing = `no figure (a name of ${name.length} characters) in content/materials/figures`;
          throw new Error(`line ${line}: ${missing}`, { cause: "missing" });
        });
        figureBytes += reader.bytesRead - before;
        if (figureBytes > MAX_TOTAL_FIGURE_BYTES) {
          throw new Error(`the figures read add up to more than ${MAX_TOTAL_FIGURE_BYTES.toLocaleString("en")} bytes`);
        }
        const { text, width, height } = cleanFigure(svg);
        figures.set(figureFile(name), shortLines(text));
        sizes.set(name, { width, height });
        return { width, height };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(
          error instanceof Error && error.cause === "missing" ? `${articleFile}: ${message}` : `${file}: ${message}`,
        );
      }
    };
    const resolved = withFigures(article, figure);
    const placed = sheet.id === "index" ? withSourcesOn(resolved, SOURCES_PATH) : resolved;
    const parent = SHEETS.find((s) => s.path === sheet.parent);
    if (parent) return { ...placed, prev: parent };
    const nav = SHEETS.filter((s) => s.parent === undefined);
    const at = nav.indexOf(sheet);
    return { ...placed, prev: nav[at - 1], next: nav[at + 1] };
  });
  return { articles, files: [...files], figures };
}

/**
 * Where a link on `page` leads on this site, with its `#` name decoded; nothing for a link to another site. Resolved
 * against the page's own URL, as the browser resolves it: `ultra#sources` on /fabrics/graflyte is /fabrics/ultra#sources,
 * and an absolute link to the site's own origin is same-site too.
 */
function siteTarget(href: string, page: string) {
  const url = new URL(href, `${SITE_ORIGIN}${page}`);
  if (url.origin !== SITE_ORIGIN) return undefined;
  return { path: url.pathname, search: url.search, id: decodeURIComponent(url.hash.slice(1)) };
}

/**
 * Fails the build on a same-site link with a query, to a page the site does not build, or to an anchor its target
 * lacks, in an article's prose, its sources or its credit, or in a journal post. `built` are the articles as
 * the site shows them, with the sections and pages the build adds. Each link is resolved against the URL
 * of the page it shows on first, so relative and absolute (`https://carryjournal.com/...`) links are checked as the browser follows them.
 * `pages` are the other built paths (the listing and the bag pages), which have no anchors. A message names the
 * article and the link's length, never the link (35 r12, P1).
 */
export function checkLinks(
  articles: readonly Article[],
  pages: readonly string[],
  posts: readonly Post[] = [],
  built: readonly Article[] = articles,
): void {
  const anchors = new Map<string, Set<string | undefined>>();
  for (const path of [...pages, ABOUT_PATH, SOURCES_PATH, MAKERS_PATH]) anchors.set(path, new Set());
  for (const article of built) {
    anchors.set(article.sheet.path, new Set(Object.values(articleAnchors(article)).flat()));
    if (article.sourcesPath === SOURCES_PATH)
      anchors.set(SOURCES_PATH, new Set([HUB_SOURCES_ID, ...sourceAnchors(article)]));
  }
  if (posts.length > 0) anchors.set(JOURNAL_PATH, new Set());
  for (const post of posts) {
    anchors.set(post.path, new Set(post.blocks.flatMap((b) => (b.kind === "heading" && b.id ? [b.id] : []))));
  }
  const parts: [where: string, page: string, contents: Inline[][]][] = posts.map((post) => [
    post.path,
    post.path,
    post.blocks.flatMap(blockInlines),
  ]);
  for (const article of articles) {
    parts.push(
      [article.sheet.path, article.sheet.path, articleInlines(article)],
      [`${article.sheet.path} sources`, article.sourcesPath, article.sources],
      [`${article.sheet.path} credit`, article.sheet.path, article.credit ? [article.credit] : []],
    );
    // The hub's credit also shows on /sources as the thanks, so its links must resolve there as well.
    if (article.sourcesPath === SOURCES_PATH) {
      parts.push([
        `${article.sheet.path} credit on ${SOURCES_PATH}`,
        SOURCES_PATH,
        article.credit ? [article.credit] : [],
      ]);
    }
  }
  for (const [where, page, contents] of parts) {
    for (const content of contents) {
      for (const inline of inlines(content)) {
        if (inline.kind !== "link") continue;
        const to = siteTarget(inline.href, page);
        if (!to) continue;
        const link = `a same-site link of ${inline.href.length} characters`;
        if (to.search !== "" || inline.href.includes("?")) throw new Error(`${where}: ${link} carries a query`);
        const ids = anchors.get(to.path);
        if (!ids || (to.id !== "" && !ids.has(to.id))) {
          throw new Error(`${where}: ${link} points at nothing the site builds`);
        }
      }
    }
  }
}

/** A fabric's name inside a sentence. */
const nameInText = ({ id, label }: Sheet): string => FABRIC_PAGES.find((page) => page.id === id)?.name ?? label;

const text = (value: string): Inline => ({ kind: "text", text: value });

/** A makers' page's written notes, by maker: the `#` name of each and its blocks. */
function writtenNotes(written: Article | undefined) {
  const notes = new Map<string, { id: string | undefined; blocks: Block[] }>();
  for (const block of written?.blocks ?? []) {
    if (block.kind === "heading" && block.level === 2) {
      notes.set(inlineText(block.content), { id: block.id, blocks: [] });
    } else [...notes.values()].at(-1)?.blocks.push(block);
  }
  return notes;
}
type WrittenNotes = ReturnType<typeof writtenNotes>;

/**
 * The `#` name of each maker's section: the one written for it, else its id. An id that the page uses itself or that is
 * written for another maker takes `maker_` before it, which neither an id nor a written name can hold.
 */
function sectionIds(makers: readonly string[], notes: WrittenNotes): Map<string, string> {
  const written = new Set([...notes.values()].map(({ id }) => id));
  return new Map(
    makers.map((maker) => {
      const id = makerId(maker);
      return [maker, notes.get(maker)?.id ?? (RESERVED_ID.test(id) || written.has(id) ? `maker_${id}` : id)];
    }),
  );
}

type MakerSection = MakerBags & { id: string };

/**
 * The blocks of each numbered page of a makers' page: under each maker its written notes, then its list, where a
 * written bullet ("**Baida Nylon:** …") is the note on the bullet for that exact fabric. A maker that runs on to another
 * page has its other notes on the first of its pages. In the `real` catalogue a note for a maker or fabric no bag has stops the build, so a renamed fabric never loses its note.
 */
function makerBlocks(pages: readonly MakerSection[][], notes: WrittenNotes, path: string, real: boolean): Block[][] {
  const listed = pages.map((page) => page.map(({ maker, id, models }) => ({ maker, id, items: fabricItems(models) })));
  const parts = grouped(listed.flat(), ({ maker }) => maker);
  const around = (part: (typeof listed)[number][number]) => {
    const own = parts.get(part.maker)?.[0] === part ? (notes.get(part.maker)?.blocks ?? []) : [];
    const at = own.findIndex(({ kind }) => kind === "list");
    return at < 0 ? { above: own, below: [] } : { above: own.slice(0, at), below: own.slice(at + 1) };
  };
  for (const [maker, lists] of parts) {
    const own = notes.get(maker)?.blocks ?? [];
    if (own.filter(({ kind }) => kind === "list").length > 1)
      throw new Error(`${path}: ${maker} has two lists; its notes on fabrics go in one`);
    for (const note of own.flatMap((part) => (part.kind === "list" ? part.items : []))) {
      const name = inlineText(note.slice(0, 1));
      const isNamed = ([style]: Inline[]) => style !== undefined && inlineText([style]) === name;
      const items = lists.find((list) => list.items.some(isNamed))?.items;
      if (!items && real) throw new Error(`${path}: no ${maker} bag has the fabric "${name.replace(/:$/, "")}"`);
      if (!items) continue;
      const i = items.findIndex(isNamed);
      items[i] = [...note, text(" Used on "), ...(items[i]?.slice(2) ?? [])];
    }
  }
  const left = [...notes.keys()].find((maker) => !parts.has(maker));
  if (real && left !== undefined) throw new Error(`${path}: no bag from ${left}`);
  return listed.map((page) =>
    page.flatMap((part): Block[] => {
      const { above, below } = around(part);
      return [
        { kind: "heading", level: 2, id: part.id, content: [text(part.maker)] },
        ...above,
        { kind: "list", ordered: false, start: 1, items: part.items },
        ...below,
      ];
    }),
  );
}

const citedIn = (article: Article): number[] =>
  articleInlines(article)
    .flatMap((content) => [...inlines(content)])
    .flatMap((inline) => (inline.kind === "refs" ? inline.numbers : []));

/**
 * One of several pages of an article with only the sources it cites, numbered from 1 under the `#src-` ids they have in
 * the whole list, so an old link never opens a different source. `elsewhere` are the numbers the other pages cite: the
 * first page also keeps a source that none of them cites.
 */
function withOwnSources(page: Article, elsewhere: ReadonlySet<number>): Article {
  const own = new Set(citedIn(page));
  const numbers = page.sources.flatMap((_, i) => {
    const kept = own.has(i + 1) || (page.numbered?.number === 1 && !elsewhere.has(i + 1));
    return kept ? [i + 1] : [];
  });
  const idOf = (n: number) => page.sourceIds?.[n - 1] ?? n;
  return {
    ...withRefs(page, (refs) => ({
      ...refs,
      numbers: refs.numbers.map((n) => numbers.indexOf(n) + 1),
      ids: refs.numbers.map(idOf),
    })),
    sources: numbers.flatMap((n) => page.sources.slice(n - 1, n)),
    sourceIds: numbers.map(idOf),
  };
}

/** The makers a page lists, as its first and last: "Able Carry to DSPTCH". */
function span(makers: readonly { maker: string }[]): string {
  const [first, last] = [makers[0]?.maker ?? "", makers.at(-1)?.maker ?? ""];
  return first === last ? first : `${first} to ${last}`;
}

/**
 * A makers' page cut into its numbered pages. The first has the article's opening and names the makers on later pages
 * too, each under its `#` name, so that an address such as `/fabrics/nylon-makers#maker` still leads to it.
 */
function numberedPages(
  page: Article,
  pages: readonly MakerSection[][],
  blocks: readonly Block[][],
  name: string,
): Article[] {
  const base = page.sheet.path;
  const pathOf = (n: number) => numberedPath(base, n);
  const starts = sectionPages(pages, pathOf);
  const later = new Map(
    pages.flat().flatMap(({ maker, id }) => (starts.get(id) === base ? [] : [[id, maker] as const])),
  );
  const cut = pages.map((makers, i): Article => {
    const number = i + 1;
    const path = pathOf(number);
    const others =
      number === 1
        ? [...later].map(([id, maker]) => ({ id, text: maker, href: `${starts.get(id)}#${id}` }))
        : pages.flatMap((other, at) => {
            // One maker can fill several pages, so its name alone would not tell them apart.
            const name = other.length === 1 ? `${span(other)}, page ${at + 1}` : span(other);
            return at === i ? [] : [{ text: name, href: pathOf(at + 1) }];
          });
    return {
      ...page,
      toc: makers.map(({ maker, id }) => ({ id, text: maker })),
      blocks: blocks[i] ?? [],
      sourcesPath: path,
      numbered: { base, number, count: pages.length, others },
      ...(number > 1 && {
        sheet: { ...page.sheet, id: `${page.sheet.id}/${number}`, path },
        title: `${page.title} · Page ${number}`,
        lede: [text(`Bags in ${name} from ${span(makers)}.`)],
        glance: [],
      }),
    };
  });
  const cited = cut.map(citedIn);
  return cut.map((one, i) => withOwnSources(one, new Set(cited.filter((_, at) => at !== i).flat())));
}

/**
 * The articles with the bags in each fabric, by maker, from the catalogue: on the note, or on a page of its own that the
 * note links to, under the heading the note has for it or else last. Nylon's and polyester's pages also have
 * written notes. Past `MAKER_BAGS_PER_PAGE` bags such a page has numbered pages.
 */
export function withBags(articles: readonly Article[], models: readonly PublicModel[], real = true): Article[] {
  return articles.flatMap((article): Article[] => {
    const { id, label, path } = article.sheet;
    // A written page comes with its note, below.
    if (MAKER_PAGES.some((fabric) => id === `${fabric}-makers`)) return [];
    if (!FABRIC_IDS.has(id)) return [article];
    const own = MAKER_PAGES.includes(id);
    const written = articles.find(({ sheet }) => sheet.id === `${id}-makers`);
    const fabric = { id, name: nameInText(article.sheet) };
    if (!own) {
      const bags = makerLists(models, id);
      return bags.length ? [{ ...article, fabric, bags }] : [article];
    }
    const cut = makerPages(models, id);
    if (!cut[0].length) return written ? [article, written] : [article];

    const sheet = written?.sheet ?? {
      id: `${id}-makers`,
      path: fabricPath(`${id}-makers`),
      label: `${label} by maker`,
      parent: path,
    };
    const notes = writtenNotes(written);
    const ids = sectionIds(
      cut.flat().map(({ maker }) => maker),
      notes,
    );
    const pages = cut.map((page) => page.map((bags) => ({ ...bags, id: ids.get(bags.maker) ?? "" })));
    const blocks = makerBlocks(pages, notes, sheet.path, real);
    const starts = sectionPages(pages, (n) => numberedPath(sheet.path, n));
    const link = (href: string, value: string): Inline => ({ kind: "link", href, content: [text(value)] });
    const makers: Block = {
      kind: "paragraph",
      content: [
        text("What each maker uses, and on which bags: "),
        ...inlineAnd([...ids].map(([maker, at]) => [link(`${starts.get(at)}#${at}`, maker)])),
        text("."),
      ],
    };
    const at = article.blocks.findIndex(
      (block) => block.kind === "heading" && inlineText(block.content) === sheet.label,
    );
    const note: Article =
      at < 0
        ? {
            ...article,
            toc: [...article.toc, { id: "makers", text: sheet.label }],
            blocks: [
              ...article.blocks,
              { kind: "heading", level: 2, id: "makers", content: [text(sheet.label)] },
              makers,
            ],
          }
        : { ...article, blocks: article.blocks.toSpliced(at + 1, 0, makers) };
    const whole = {
      toc: [...ids].map(([maker, at]) => ({ id: at, text: maker })),
      blocks: blocks.flat(),
      fabric,
    };
    const page: Article = written
      ? { ...written, ...whole }
      : {
          sheet,
          title: sheet.label,
          subtitle: `Which ${fabric.name} each maker uses, and on which bags`,
          lede: [
            text("Many of these bags also come in other fabrics. The "),
            link(path, `${fabric.name} article`),
            text(" covers how it’s built, its strength and its care."),
          ],
          glance: [],
          ...whole,
          sources: [],
          sourcesPath: sheet.path,
          prev: article.sheet,
        };
    return [{ ...note, fabric }, ...(pages.length > 1 ? numberedPages(page, pages, blocks, fabric.name) : [page])];
  });
}

/**
 * For each bag, by its slug, where its page links each maker's section (`bagFabricPath`): on the page of a makers' page
 * that lists the bag, else where the maker starts.
 */
export function makerSections(
  articles: readonly Article[],
  models: readonly PublicModel[],
): (slug: string) => MakerSections {
  const sections = articles.flatMap(({ sheet, fabric, toc, numbered }) => {
    if (!sheet.parent || !fabric) return [];
    const page = makerPages(models, fabric.id)[(numbered?.number ?? 1) - 1] ?? [];
    return page.map(({ maker, models: listed }, i) => ({
      to: [sectionKey(fabric.id, maker), `${sheet.path}#${toc[i]?.id}`] as const,
      slugs: new Set(listed.map(({ slug }) => slug)),
    }));
  });
  const starts = sections.toReversed();
  // The last address for a maker is the one a map keeps.
  return (slug) => new Map([...starts, ...sections.filter(({ slugs }) => slugs.has(slug))].map(({ to }) => to));
}

/** What a numbered makers' page lists past its first page, by the address each maker and source would have on the first. */
export function movedSections(articles: readonly Article[]): Map<string, string> {
  const moved = new Map<string, string>();
  const first = new Set<string>();
  for (const article of articles) {
    const { sheet, numbered } = article;
    if (!numbered) continue;
    const { headings, sourceList } = articleAnchors(article);
    for (const id of [...headings, ...sourceList]) {
      const from = `${numbered.base}#${id}`;
      if (numbered.number === 1) first.add(from);
      else if (!first.has(from) && !moved.has(from)) moved.set(from, `${sheet.path}#${id}`);
    }
  }
  return moved;
}

/** Each written link to a section that has `moved` now opens it there. `page` is the address the text was written for. */
function follow(page: string, moved: ReadonlyMap<string, string>, elsewhere = false): Change {
  return (inline) => {
    if (inline.kind !== "link") return inline;
    const to = siteTarget(inline.href, page);
    if (!to) return inline;
    const here = `${to.path}${to.search}${to.id && `#${to.id}`}`;
    const href = moved.get(here) ?? (elsewhere ? here : undefined);
    return href === undefined ? inline : { ...inline, href };
  };
}

export const followBlocks = (blocks: readonly Block[], page: string, moved: ReadonlyMap<string, string>): Block[] =>
  blocks.map((block) => changedBlock(block, follow(page, moved)));

export function followMoved(article: Article, moved: ReadonlyMap<string, string>): Article {
  const { numbered, sheet, sources, credit } = article;
  // A relative link was written for the first page's address, so on a later page every one is written out in full.
  const change = follow(numbered?.base ?? sheet.path, moved, (numbered?.number ?? 1) > 1);
  return {
    ...changedText(article, change),
    sources: sources.map((source) => changed(source, change)),
    credit: credit && changed(credit, change),
  };
}

/** The pages for every sheet, then about, sources and the makers list. */
export function contentPages(
  content: LoadedContent,
  catalogue: Pick<PublicCatalogue, "models" | "listing">,
): PageSpec[] {
  const sheets = SHEETS.filter((s) => s.parent === undefined).map((s) => ({ ...s }));
  const hub = content.articles[0];
  if (!hub) throw new Error("no fabric notes hub");
  return [
    ...content.articles.map(
      (article): PageSpec => ({
        file: sheetFile(article.sheet),
        ...(article.numbered && article.numbered.number > 1
          ? { sharing: `${article.numbered.base.slice(1)}.html` }
          : {}),
        title: article.sheet.id === "index" ? `Fabric notes · ${SITE}` : `${article.title} · Fabric notes · ${SITE}`,
        description: `${article.title}: ${article.subtitle}. Fabric notes from Carry Journal${article.sources.length ? ", every figure sourced" : ""}.`,
        page: {
          kind: "content",
          content: {
            kind: "article",
            article,
            sheets,
          },
        },
      }),
    ),
    {
      file: LEARN_FILE,
      title: "Learn · Carry Journal",
      description: "Fabric notes, a fabric comparison and a glossary of bag terms.",
      page: {
        kind: "learn",
        fabrics: content.articles
          .filter((a) => FABRIC_IDS.has(a.sheet.id))
          .map((a) => ({ title: a.title, path: a.sheet.path })),
      },
    },
    {
      file: ABOUT_FILE,
      title: `About · ${SITE}`,
      description: "What Carry Journal is: a catalogue of bags with each version's weight, volume and fabric.",
      // No counts: a count of makers could disagree with the Makers lists (F-8).
      page: { kind: "content", content: { kind: "about" } },
    },
    {
      file: SOURCES_FILE,
      title: `Sources and thanks · ${SITE}`,
      description: "The sources behind the fabric notes on Carry Journal, and thanks.",
      page: {
        kind: "content",
        content: {
          kind: "sources",
          notes: content.articles
            .filter((a) => a.sources.length > 0)
            .map((a) => ({ title: a.title, path: a.sheet.path, sources: a.sources.length })),
          hubTitle: hub.title,
          hubSources: hub.sources,
          thanks: hub.credit ?? [],
        },
      },
    },
    {
      file: MAKERS_FILE,
      title: `Bags by maker · ${SITE}`,
      description: "Every maker on Carry Journal, with links to its bags.",
      page: {
        kind: "content",
        content: {
          kind: "makers",
          makers: byMaker(catalogue.models).map(([brand, models]) => ({
            brand,
            models: models.map(({ name, slug }) => ({ name, slug })),
          })),
        },
      },
    },
  ];
}

/**
 * When `.well-known/security.txt` stops being valid (RFC 9116 section 2.5.5): a fixed date, so the build is the same
 * for a commit whenever it runs. The build (`crawlerFiles`) and a test fail once fewer than 60 days remain; move it
 * forward, under a year ahead.
 */
export const SECURITY_TXT_EXPIRES = "2027-10-31T00:00:00Z";

/** The least time `SECURITY_TXT_EXPIRES` may be ahead of the build's clock: 60 days. */
const SECURITY_TXT_MIN_AHEAD_MS = 60 * 86_400_000;

/** The repository, for the security contact and policy. */
const REPOSITORY = "https://github.com/anishbenji/carry-index";

/**
 * The site's public contact alias (ADR-0033), the one email address the address scans allow (CI's, and the deploy
 * gate's `PUBLIC_CONTACT_ALIAS` in `packages/deploy/src/canary.ts`), and only written exactly so, standing alone.
 */
const CONTACT_ALIAS = "hello@carryjournal.com";

/**
 * `.well-known/security.txt` (RFC 9116): two contacts in order of preference (GitHub's private vulnerability
 * reporting, then the public contact alias by email), the policy, and this file's URL.
 */
const SECURITY_TXT = [
  `Contact: ${REPOSITORY}/security/advisories/new`,
  `Contact: mailto:${CONTACT_ALIAS}`,
  `Expires: ${SECURITY_TXT_EXPIRES}`,
  "Preferred-Languages: en",
  `Canonical: ${SITE_ORIGIN}/.well-known/security.txt`,
  `Policy: ${REPOSITORY}/blob/main/SECURITY.md`,
  "",
].join("\n");

/**
 * The date the data gives each page, by file, as `YYYY-MM-DD`: the section's `updated` for the UHMWPE listing and each
 * research note's written date for its fabric page, the dates those pages show, and a journal post's own. The export
 * carries no date for a bag page (only the day each source was checked), and none is on file for a fabric's list by maker,
 * about or sources, so those have none.
 */
export function pageDates(
  catalogue: PublicCatalogue,
  articles: readonly Article[],
  posts: readonly Post[] = [],
): Map<string, string> {
  const dates = new Map<string, string>();
  // The build-graph tests' stub export has no section (`packages/deploy`): no date, so no `lastmod`.
  const listing = catalogue.section?.updated;
  if (listing !== undefined) dates.set(UHMWPE_FILE, listing);
  for (const { sheet, updated } of articles) if (updated) dates.set(sheetFile(sheet), isoFromDate(updated));
  // The list changes when a post is added, so it has its newest post's date.
  if (posts[0]) dates.set(JOURNAL_FILE, posts[0].date);
  for (const post of posts) dates.set(post.file, post.date);
  return dates;
}

/**
 * The standard preamble from contentsignals.org's generator, verbatim: it defines each signal and states that a "no"
 * is an express reservation of rights under Article 4 of EU Directive 2019/790 (the text-and-data-mining opt-out).
 * Every line is a comment, so crawlers and Lighthouse read only the directives below it (owner, 1 Dec 2026).
 */
export const CONTENT_SIGNALS_PREAMBLE = `${[
  "# As a condition of accessing this website, you agree to",
  "# abide by the following content signals:",
  "",
  "# (a)  If a content-signal = yes, you may collect content",
  "# for the corresponding use.",
  "# (b)  If a content-signal = no, you may not collect content",
  "# for the corresponding use.",
  "# (c)  If the website operator does not include a content",
  "# signal for a corresponding use, the website operator",
  "# neither grants nor restricts permission via content signal",
  "# with respect to the corresponding use.",
  "",
  "# The content signals and their meanings are:",
  "",
  "# search: building a search index and providing search",
  "# results (e.g., returning hyperlinks and short excerpts",
  "# from your website's contents).  Search does not include",
  "# providing AI-generated search summaries.",
  "# ai-input: inputting content into one or more AI models",
  "# (e.g., retrieval augmented generation, grounding, or other",
  "# real-time taking of content for generative AI search",
  "# answers).",
  "# ai-train: training or fine-tuning AI models.",
  "",
  "# ANY RESTRICTIONS EXPRESSED VIA CONTENT SIGNALS ARE EXPRESS",
  "# RESERVATIONS OF RIGHTS UNDER ARTICLE 4 OF THE EUROPEAN",
  "# UNION DIRECTIVE 2019/790 ON COPYRIGHT AND RELATED RIGHTS",
  "# IN THE DIGITAL SINGLE MARKET.",
].join("\n")}\n`;

/**
 * Follows the preamble: its "condition of accessing" wording must not read as narrowing the CC BY 4.0 licence Carry
 * Journal's own catalogue compilation carries (ADR-0044, LICENSE-NOTICE.md), so robots.txt says so (owner, 1 Dec 2026,
 * option A; gate r2 P2).
 */
export const CONTENT_SIGNALS_LICENCE_NOTE =
  "# These signals do not limit any licence this site grants: Carry Journal's own catalogue compilation and contributions are CC BY 4.0 (excluding third-party material, drawings and written content; see LICENSE-NOTICE.md in the source repository and https://creativecommons.org/licenses/by/4.0/).\n";

/**
 * `sitemap.xml` listing every page but the 404 page, `robots.txt` pointing to it, and `.well-known/security.txt`
 * (`SECURITY_TXT`). A page has a `lastmod` only when `dates` (`pageDates`) names it: never the build's or a commit's
 * time. `robots.txt` blocks nothing; after the Content Signals preamble and a note that the signals leave the data
 * licence intact, its signal line (contentsignals.org) says yes to search and AI input, and no to model training.
 * Throws when `SECURITY_TXT_EXPIRES` is fewer than 60 days after `now`, so the daily scheduled rebuild, which runs no
 * unit test, cannot ship a stale security.txt: only whether the build passes depends on the clock, never its bytes.
 */
export function crawlerFiles(
  pageFiles: readonly string[],
  dates: ReadonlyMap<string, string> = new Map(),
  now: Date | number = Date.now(),
): Map<string, string> {
  const nowMs = typeof now === "number" ? now : now.getTime();
  // Written so that an unparsable date or clock (NaN) fails too.
  if (!(Date.parse(SECURITY_TXT_EXPIRES) - nowMs >= SECURITY_TXT_MIN_AHEAD_MS)) {
    throw new Error(
      `.well-known/security.txt: SECURITY_TXT_EXPIRES (${SECURITY_TXT_EXPIRES}) is fewer than 60 days after ${Number.isFinite(nowMs) ? new Date(nowMs).toISOString() : "an invalid clock"}; move it forward in apps/web/build/notes.ts, under a year ahead (RFC 9116 section 2.5.5)`,
    );
  }
  const urls = pageFiles
    .filter((file) => file !== NOT_FOUND_FILE)
    .map((file) => {
      const date = dates.get(file);
      if (date !== undefined && !isIsoDate(date)) throw new Error(`${file}: lastmod is not an ISO date`);
      const lastmod = date === undefined ? "" : `<lastmod>${date}</lastmod>`;
      return `<url><loc>${SITE_ORIGIN}${pagePath(file)}</loc>${lastmod}</url>`;
    });
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
  const robots = `${CONTENT_SIGNALS_PREAMBLE}${CONTENT_SIGNALS_LICENCE_NOTE}\nUser-agent: *\nContent-Signal: search=yes, ai-input=yes, ai-train=no\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
  return new Map([
    ["sitemap.xml", sitemap],
    ["robots.txt", robots],
    [".well-known/security.txt", SECURITY_TXT],
  ]);
}
