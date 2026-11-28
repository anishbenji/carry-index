import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CatalogueExport } from "@cj/schema";
import {
  ABOUT_FILE,
  COMPARE_FABRICS_FILE,
  COMPARE_FABRICS_PATH,
  FABRICS_FILE,
  FABRICS_PATH,
  fabricFile,
  fabricPath,
  GLOSSARY_FILE,
  GLOSSARY_PATH,
  pagePath,
  SITE_ORIGIN,
  SOURCES_FILE,
} from "../src/content-routes.ts";
import type { Block } from "../src/markdown.ts";
import { inlineText, parseMarkdown } from "../src/markdown.ts";
import type { Maker, Note } from "../src/notes.tsx";
import { NOT_FOUND_FILE } from "../src/routes.ts";
import type { PageSpec } from "./site.ts";

/** The fabric notes, in the order the index lists them (architecture doc, `/fabrics/[id]`). */
export const FABRIC_IDS = ["ultra", "graflyte", "uhmwpe", "dcf", "x-pac", "ecopak", "nylon", "polyester"] as const;

const SITE = "Carry Journal";
const PREFIX = "Research notes: ";

const headingText = (block: Block): string | undefined =>
  block.kind === "heading" ? inlineText(block.content) : undefined;

/**
 * One note from its Markdown. Two parts point at files the site never publishes and are left out: the line naming
 * the local mock page it was written for (`Page: \`design/...\``) and the "Research files" section, which lists the
 * working notes in `research/`. Throws unless the note starts with its only `#` heading and has a numbered
 * "Sources" list.
 */
export function noteFromMarkdown(path: string, source: string): Note {
  const parsed = parseMarkdown(source);
  const [first] = parsed;
  if (
    first?.kind !== "heading" ||
    first.level !== 1 ||
    parsed.filter((b: Block) => b.kind === "heading" && b.level === 1).length !== 1
  ) {
    throw new Error(`${path}: a note must start with its one # heading`);
  }
  const blocks: Block[] = [];
  let skipping = false;
  for (const block of parsed) {
    if (block.kind === "heading" && block.level <= 2) skipping = headingText(block) === "Research files";
    if (skipping) continue;
    const [lead, code] = block.kind === "paragraph" ? block.content : [];
    if (lead?.kind === "text" && lead.text === "Page: " && code?.kind === "code" && code.text.startsWith("design/")) {
      continue;
    }
    blocks.push(block);
  }
  const at = blocks.findIndex((b) => headingText(b)?.startsWith("Sources") === true);
  const list = blocks[at + 1];
  if (at === -1 || list?.kind !== "list" || !list.ordered) throw new Error(`${path}: no numbered Sources list`);
  const title = inlineText(first.content);
  return {
    path,
    title: title.startsWith(PREFIX) ? title.slice(PREFIX.length) : title,
    blocks,
    sources: list.items.length,
  };
}

export interface LoadedNotes {
  hub: Note;
  fabrics: Note[];
  compare: Note;
  glossary: Note;
  /** Every file read, so the build can record them in its module graph. */
  files: string[];
}

/**
 * Reads the notes from `dir` (`content/materials`) by name: `index.md`, the eight fabric notes, `compare.md` and
 * `glossary.md`. Nothing else there is read, so `factcheck/` and `research/` never reach the site.
 */
export function loadNotes(dir: string): LoadedNotes {
  const files: string[] = [];
  const read = (name: string, path: string): Note => {
    const file = join(dir, `${name}.md`);
    files.push(file);
    return noteFromMarkdown(path, readFileSync(file, "utf8"));
  };
  const hub = read("index", FABRICS_PATH);
  const fabrics = FABRIC_IDS.map((id) => read(id, fabricPath(id)));
  const compare = read("compare", COMPARE_FABRICS_PATH);
  const glossary = read("glossary", GLOSSARY_PATH);
  return { hub, fabrics, compare, glossary, files };
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Each maker once, by name, with its models by name: all from the export's public fields. */
function makers(catalogue: CatalogueExport): Maker[] {
  const by = new Map<string, Maker>();
  for (const model of catalogue.models) {
    const maker = by.get(model.brand) ?? { brand: model.brand, models: [] };
    maker.models.push({ name: model.name, slug: model.slug });
    by.set(model.brand, maker);
  }
  const sorted = [...by.values()].sort((a, b) => byCodeUnit(a.brand, b.brand));
  for (const maker of sorted) maker.models.sort((a, b) => byCodeUnit(a.name, b.name));
  return sorted;
}

/** The hub's credit for the series that guided its topics: the paragraph that starts "Topic outline started from". */
function thanks(hub: Note) {
  const block = hub.blocks.find((b) => b.kind === "paragraph" && inlineText(b.content).startsWith("Topic outline"));
  if (block?.kind !== "paragraph") throw new Error("the fabric notes hub has no series credit to thank");
  return block.content;
}

/** The fabric notes index, each note, the comparison and glossary, and the about and sources pages. */
export function contentPages(notes: LoadedNotes, catalogue: CatalogueExport): PageSpec[] {
  const all = [...notes.fabrics, notes.compare, notes.glossary];
  const note = (file: string, n: Note, description: string): PageSpec => ({
    file,
    title: `${n.title} · Fabric notes · ${SITE}`,
    description,
    page: { kind: "content", content: { kind: "note", note: n } },
  });
  const makerList = makers(catalogue);
  return [
    {
      file: FABRICS_FILE,
      title: `Fabric notes · ${SITE}`,
      description:
        "Research notes on backpack fabrics, from UHMWPE laminates to nylon and polyester, with their sources.",
      page: { kind: "content", content: { kind: "fabrics", hub: notes.hub, notes: all } },
    },
    ...notes.fabrics.map((n, i) =>
      note(
        fabricFile(FABRIC_IDS[i] ?? ""),
        n,
        `Research notes on ${n.title}: decisions, open questions and ${n.sources} sources.`,
      ),
    ),
    note(
      COMPARE_FABRICS_FILE,
      notes.compare,
      `Research notes comparing backpack fabrics, with ${notes.compare.sources} sources.`,
    ),
    {
      ...note(
        GLOSSARY_FILE,
        notes.glossary,
        `Research notes behind the fabric glossary, with ${notes.glossary.sources} sources.`,
      ),
      title: `${notes.glossary.title} · ${SITE}`,
    },
    {
      file: ABOUT_FILE,
      title: `About · ${SITE}`,
      description: "What Carry Journal is: a catalogue of backpacks with each build's weight, capacity and fabric.",
      page: { kind: "content", content: { kind: "about", models: catalogue.models.length, makers: makerList.length } },
    },
    {
      file: SOURCES_FILE,
      title: `Sources and thanks · ${SITE}`,
      description: "The makers in the Carry Journal catalogue and the sources behind its fabric notes.",
      page: { kind: "content", content: { kind: "sources", makers: makerList, notes: all, thanks: thanks(notes.hub) } },
    },
  ];
}

/** `sitemap.xml` listing every page but the 404 page, and `robots.txt` pointing to it. */
export function crawlerFiles(pageFiles: readonly string[]): Map<string, string> {
  const urls = pageFiles
    .filter((file) => file !== NOT_FOUND_FILE)
    .map((file) => `<url><loc>${SITE_ORIGIN}${pagePath(file)}</loc></url>`);
  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
  const robots = `User-agent: *\nAllow: /\n\nSitemap: ${SITE_ORIGIN}/sitemap.xml\n`;
  return new Map([
    ["sitemap.xml", sitemap],
    ["robots.txt", robots],
  ]);
}
