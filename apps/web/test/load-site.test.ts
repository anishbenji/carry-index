// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { loadSite } from "../build/load-site.ts";
import { MAKER_BAGS_PER_PAGE } from "../build/maker-lists.ts";
import { blockInlines, inlines, SHEETS } from "../build/notes.ts";
import type { Block } from "../src/markdown.ts";
import { CATALOGUE } from "./fixtures.ts";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const sheet = SHEETS.find(({ parent }) => parent !== undefined);
const fabric = SHEETS.find(({ path }) => path === sheet?.parent)?.id;
const MAKERS = `/fabrics/${fabric}-makers`;

/** The site made from two made-up makers, the second on page 2, with `link` in an article and in a journal post. */
function siteWith(link: string) {
  const repo = mkdtempSync(join(tmpdir(), "cj-load-site-"));
  dirs.push(repo);
  const notes = join(repo, "content/materials");
  for (const dir of [join(notes, "articles"), join(repo, "drawings")]) mkdirSync(dir, { recursive: true });
  for (const { id, parent } of SHEETS) {
    const text = id === "index" ? `See [a maker](${link}).` : "Text.";
    const source = parent ? "- `source-one` [One](https://example.com/1)" : "1. [One](https://example.com/1)";
    writeFileSync(
      join(notes, `${id}.md`),
      `# Research notes\n\nPage: \`example.html\` · written 1 Jan 2000 · sources opened 1 Jan 2000.\n\nThanks to u/strandedvariable for the r/ManyBaggers series ([One](https://example.com/one)).\n\n## Sources\n\n${source}\n`,
    );
    const body = parent ? "## Alder {#alder}\n\nText." : `## Build {#build}\n\n${text}`;
    const lede = parent ? "The lede [@source-one](#cite)." : "The lede.";
    writeFileSync(join(notes, "articles", `${id}.md`), `# Made up ${id}\n\nA subtitle\n\n${lede}\n\n${body}\n`);
  }
  const [, base] = CATALOGUE.models;
  const [build] = base?.builds ?? [];
  const models = Array.from({ length: MAKER_BAGS_PER_PAGE + 1 }, (_, i) => ({
    ...base,
    slug: `bag-${i}`,
    name: `Bag ${i}`,
    brand: i < MAKER_BAGS_PER_PAGE ? "Alder" : "Birch",
    builds: [{ ...build, fabric, shellFabrics: [{ style: "Plain weave", family: fabric }] }],
  }));
  const post = { slug: "a-post", title: "A post", date: "2000-01-01", description: "Words.", body: `[a](${link})` };
  const script = (name: string, code: string) => {
    writeFileSync(join(repo, name), code);
    return join(repo, name);
  };
  const exported = [{ ...CATALOGUE, models }, [], { declared: [], measures: {}, files: [] }].map((part) =>
    JSON.stringify(part),
  );
  return loadSite(
    {
      repo,
      notes,
      exporter: script(
        "export.js",
        `const fs = require("node:fs");\n${JSON.stringify(exported)}.forEach((part, i) => fs.writeFileSync(process.argv[i + 2], part));\n`,
      ),
      journal: script("journal.js", `console.log(${JSON.stringify(JSON.stringify({ posts: [post], files: [] }))});\n`),
    },
    join(repo, "export.json"),
  );
}
const hrefs = (blocks: readonly Block[] = []) =>
  blocks
    .flatMap(blockInlines)
    .flatMap((line) => [...inlines(line)])
    .flatMap((inline) => (inline.kind === "link" ? [inline.href] : []));

it("takes a link to a maker no one wrote about, on either address, and opens the page the maker is on", () => {
  for (const link of [`${MAKERS}#birch`, `${MAKERS}/page/2#birch`]) {
    const { notes, journal } = siteWith(link);
    const hub = notes?.articles.find(({ sheet }) => sheet.id === "index");
    expect(hrefs(hub?.blocks), link).toEqual([`${MAKERS}/page/2#birch`]);
    expect(hrefs(journal.posts[0]?.blocks), link).toEqual([`${MAKERS}/page/2#birch`]);
  }
}, 30_000);

it("reads an encoded maker's name as the plain one, and opens the page the maker is on", () => {
  const { notes, journal } = siteWith(`${MAKERS}#%62irch`);
  const hub = notes?.articles.find(({ sheet }) => sheet.id === "index");
  expect(hrefs(hub?.blocks)).toEqual([`${MAKERS}/page/2#birch`]);
  expect(hrefs(journal.posts[0]?.blocks)).toEqual([`${MAKERS}/page/2#birch`]);
}, 30_000);

it("takes a link to the heading over the bags of a numbered page", () => {
  expect(() => siteWith(`${MAKERS}/page/2#fabric-bags`)).not.toThrow();
}, 30_000);

it("takes a link to a page's list of sources only where there is one", () => {
  // Page 2 has the bags of a maker no one wrote about, so it cites nothing.
  const { notes } = siteWith(`${MAKERS}#sources`);
  expect(notes?.articles.find(({ sheet }) => sheet.path === `${MAKERS}/page/2`)?.sources).toEqual([]);
  expect(() => siteWith(`${MAKERS}/page/2#sources`)).toThrow("points at nothing the site builds");
}, 30_000);

it("still refuses a link to a maker or a page that is not there", () => {
  for (const link of [`${MAKERS}#cedar`, `${MAKERS}/page/2#alder`, `${MAKERS}/page/3`])
    expect(() => siteWith(link), link).toThrow("points at nothing the site builds");
}, 30_000);
