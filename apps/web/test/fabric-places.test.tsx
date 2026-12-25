import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicCatalogue } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { FABRIC_PAGES } from "../../../packages/deploy/src/fabric-pages.ts";
import { blockInlines, contentPages, inlines, loadContent } from "../build/notes.ts";
import { BagsPage } from "../src/BagsPage.tsx";
import { fabricPath } from "../src/content-routes.ts";
import { HomePage } from "../src/HomePage.tsx";
import type { Block } from "../src/markdown.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";

const repo = join(import.meta.dirname, "../../..");
const NOT_FABRICS = ["index", "compare", "glossary"];

/** Where a fabric is left out on purpose, and why. Remove a line once the fabric is there. */
const LEFT_OUT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  home: { uhmwpe: "its fabrics, ULTRA, DCF and Graflyte, are listed instead (D411)" },
  comparison: { uhmwpe: "ULTRA, DCF and Graflyte each have an entry instead" },
  "note's bags": { polyester: "the list links to a backpack page, and polyester has none (D675)" },
  "backpack page": {
    polyester: "no page for now (D675)",
    ultra: "no page for now (D675); its bags are on the UHMWPE page",
    graflyte: "no page for now (D675); its bags are on the UHMWPE page",
    dcf: "not one of the approved pages (D675); its bags are on the UHMWPE page",
  },
};

function catalogue(): PublicCatalogue {
  const dir = mkdtempSync(join(tmpdir(), "fabric-places-"));
  try {
    const file = join(dir, "catalogue.json");
    execFileSync("bun", [join(repo, "packages/pipeline/src/cli/export.ts"), file], { cwd: repo });
    return JSON.parse(readFileSync(file, "utf8")) as PublicCatalogue;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function show(view: () => JSX.Element): HTMLElement {
  const root = document.createElement("div");
  const dispose = render(view, root);
  const copy = root.cloneNode(true) as HTMLElement;
  dispose();
  return copy;
}

/** The blocks under the `##` heading with this anchor. */
function section(blocks: readonly Block[], id: string): Block[] {
  const start = blocks.findIndex((block) => block.kind === "heading" && block.id === id);
  const rest = start < 0 ? [] : blocks.slice(start + 1);
  const end = rest.findIndex((block) => block.kind === "heading" && block.level === 2);
  return end < 0 ? rest : rest.slice(0, end);
}

/** The pages the blocks link to, without anchors. */
const linked = (blocks: readonly Block[]): Set<string> =>
  new Set(
    blocks
      .flatMap(blockInlines)
      .flatMap((content) => [...inlines(content)])
      .flatMap((inline) => (inline.kind === "link" ? [inline.href.replace(/#.*/, "")] : [])),
  );

/** The names on the fabric buttons of `/bags`, without their counts. */
function filterNames(models: PublicCatalogue["models"]): Set<string> {
  document.body.replaceChildren(show(() => <BagsPage models={models} />));
  initDirectory(document);
  document.querySelector<HTMLElement>("[data-facets-open]")?.click();
  const buttons = [...document.querySelectorAll(".facets fieldset button")];
  document.body.replaceChildren();
  return new Set(buttons.map((button) => button.textContent.replace(/\s*\(\d+\)$/, "")));
}

it("has every fabric in the data in each place it should be", () => {
  const { models, listing } = catalogue();
  const builds = models.flatMap((model) => model.builds);
  const listed = new Set<string>(builds.flatMap((b) => [b.fabric, ...(b.alsoFabrics ?? [])]));
  const grades = builds.flatMap((b) => b.shellFabrics.flatMap(({ style, family }) => [style, family]));
  const noted = readdirSync(join(repo, "content/materials/articles")).map((file) => file.replace(/\.md$/, ""));
  const fabrics = [...new Set<string>([...listed, ...noted])].filter((id) => !NOT_FABRICS.includes(id));
  expect(fabrics.length).toBeGreaterThan(0);

  const content = loadContent(join(repo, "content/materials"), repo);
  const articles = new Map(
    contentPages(content, { models, listing }).flatMap(({ page }) =>
      page.kind === "content" && page.content.kind === "article"
        ? [[page.content.article.sheet.id, page.content.article] as const]
        : [],
    ),
  );
  const label = (id: string) => articles.get(id)?.sheet.label ?? id;
  const blocks = (id: string) => articles.get(id)?.blocks ?? [];
  // A grade with a note, such as ULTRA, is listed as UHMWPE, so its bags are found by the grade's name. DCF's grades
  // spell the name out; static-site.test.ts checks its note's bags.
  const hasBags = (id: string) =>
    listed.has(id) ||
    grades.some((grade) =>
      grade
        .toLowerCase()
        .split(/[^a-z0-9-]+/)
        .includes(label(id).toLowerCase()),
    );
  const home = new Set(
    [...show(() => <HomePage models={[]} backpacks={false} />).querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    ),
  );
  const hub = linked(section(blocks("index"), "map"));
  const comparison = linked(section(blocks("compare"), "tradeoffs"));
  const glossary = linked(blocks("glossary"));
  const filters = filterNames(models);
  const pages = new Set<string>(FABRIC_PAGES.map(({ id }) => id));

  const places: Record<string, (id: string) => boolean> = {
    note: (id) => articles.has(id),
    home: (id) => home.has(fabricPath(id)),
    hub: (id) => hub.has(fabricPath(id)),
    comparison: (id) => comparison.has(fabricPath(id)),
    glossary: (id) => glossary.has(fabricPath(id)),
    "bag filter": (id) => filters.has(label(id)),
    "note's bags": (id) => {
      const article = articles.get(id);
      return pages.has(id) || article?.bags !== undefined || article?.makerNames !== undefined;
    },
    "backpack page": (id) => pages.has(id),
  };
  const needBags = ["bag filter", "note's bags"];
  const missing = Object.entries(places).flatMap(([place, has]) =>
    fabrics
      .filter((id) => !has(id) && !LEFT_OUT[place]?.[id] && (hasBags(id) || !needBags.includes(place)))
      .map((id) => `${id}: ${place}`),
  );
  const outdated = Object.entries(LEFT_OUT).flatMap(([place, ids]) =>
    Object.keys(ids)
      .filter((id) => places[place]?.(id) !== false)
      .map((id) => `${id}: ${place}`),
  );
  expect(missing, "fabrics missing from a place; docs/adding-a-fabric.md says what to do in each").toEqual([]);
  expect(outdated, "LEFT_OUT lines to remove: the fabric is there now, or the place is not one checked").toEqual([]);
}, 30_000);
