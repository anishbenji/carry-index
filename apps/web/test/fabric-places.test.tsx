import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { Fabric, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { FABRIC_PAGES } from "../../../packages/deploy/src/fabric-pages.ts";
import { blockInlines, contentPages, inlines, loadContent, withBags } from "../build/notes.ts";
import { articleAnchors } from "../src/anchors.ts";
import { BagsPage } from "../src/BagsPage.tsx";
import { fabricPath } from "../src/content-routes.ts";
import { HomePage } from "../src/HomePage.tsx";
import type { Block } from "../src/markdown.ts";
import { ContentPageView } from "../src/notes.tsx";
import { BagPage } from "../src/pages.tsx";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { catalogue } from "./real-catalogue.ts";

const repo = join(import.meta.dirname, "../../..");
const NOT_FABRICS = ["index", "compare", "glossary", "nylon-makers", "polyester-makers"];

/** A grade with a note of its own is listed as UHMWPE. This is how a bag names it, for the made-up bag that tests it. */
const GRADES: Readonly<Record<string, string>> = {
  ultra: "ULTRA 200X",
  graflyte: "ALUULA Graflyte",
  dcf: "5.0 oz Dyneema Composite Fabric",
};

/** Missing today with no decision behind it. Adding the fabric there needs no change here. */
const UNDECIDED = ["uhmwpe: comparison"];

/** Where a fabric is left out on purpose, and why. Remove a line once the fabric is there. */
const LEFT_OUT: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  home: { uhmwpe: "its fabrics, ULTRA, DCF and Graflyte, are listed instead (D411)" },
  "bag page link": { uhmwpe: "no fabric is just UHMWPE; ULTRA, DCF, Graflyte and Axodyne each link to their own part" },
  "backpack page": {
    ultra: "no page for now (D675); its bags are on the UHMWPE page",
    graflyte: "no page for now (D675); its bags are on the UHMWPE page",
    dcf: "not one of the approved pages (D675); its bags are on the UHMWPE page",
  },
};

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

/** A bag in one fabric, named as the catalogue names it. */
function madeUp(
  base: PublicModel,
  id: string,
  shell: PublicModel["builds"][number]["shellFabrics"][number],
): PublicModel {
  const [first] = base.builds;
  if (!first) throw new Error("the catalogue's first bag has no version");
  const { alsoFabrics: _, secondaryFabrics: _second, baseFabric: _base, ...build } = first;
  const fabric = (id in GRADES ? "uhmwpe" : id) as Fabric;
  return { ...base, slug: id, builds: [{ ...build, slug: id, fabric, shellFabrics: [shell] }] };
}

/** The names on the visible buttons of the Fabric filter on `/bags`. A button shows only while it finds a bag. */
function filterNames(models: readonly PublicModel[]): Set<string> {
  document.body.replaceChildren(show(() => <BagsPage models={models} />));
  initDirectory(document);
  document.querySelector<HTMLElement>("[data-facets-open]")?.click();
  const group = [...document.querySelectorAll<HTMLElement>(".facets fieldset:not([hidden])")].find(
    (box) => box.querySelector("legend")?.textContent === "Fabric",
  );
  const buttons = [...(group?.querySelectorAll("button:not([hidden])") ?? [])];
  document.body.replaceChildren();
  return new Set(buttons.map((button) => button.textContent.replace(/\s*\(\d+\)$/, "")));
}

it("has every fabric in the data in each place it should be", () => {
  const { models, listing, references } = catalogue();
  const builds = models.flatMap((model) => model.builds);
  const listed = new Set<string>(builds.flatMap((b) => [b.fabric, ...(b.alsoFabrics ?? [])]));
  const noted = readdirSync(join(repo, "content/materials/articles")).map((file) => file.replace(/\.md$/, ""));
  const fabrics = [...new Set([...listed, ...noted])].filter((id) => !NOT_FABRICS.includes(id));
  const [base] = models;
  if (!base) throw new Error("the catalogue has no bag");
  // A listed fabric's family has its id for a name, whatever other fabrics its bags are in. One that is neither listed
  // nor in GRADES gets no bag, so each place that needs one is reported missing.
  const bags = fabrics.flatMap((id) => {
    const grade = GRADES[id];
    const shell = grade
      ? { style: grade, family: grade }
      : builds.flatMap((b) => b.shellFabrics).find((f) => f.family.toLowerCase() === id && !f.maker);
    return shell ? [madeUp(base, id, shell)] : [];
  });

  const loaded = loadContent(join(repo, "content/materials"), repo);
  // The real bags too: nylon's written notes are about them.
  const content = { ...loaded, articles: withBags(loaded.articles, [...models, ...bags]) };
  const articles = new Map(
    contentPages(content, { models: bags, listing }).flatMap(({ page }) =>
      page.kind === "content" && page.content.kind === "article"
        ? [[page.content.article.sheet.id, page.content.article] as const]
        : [],
    ),
  );
  // The build checks links against these names, so they must be the ones each page has.
  for (const article of articles.values()) {
    const page = show(() => <ContentPageView page={{ kind: "article", article, sheets: [] }} />);
    // Not the skip link's, nor those that only name a table for a screen reader.
    const ids = [...page.querySelectorAll("[id]:not(#main, caption)")].map(({ id }) => id);
    const names = Object.values(articleAnchors(article)).flatMap((anchors) => anchors ?? []);
    expect(new Set(names), article.sheet.path).toEqual(new Set(ids));
  }
  const parts = [...articles.values()].filter(({ sheet }) => sheet.parent !== undefined);
  // A page that is cut into numbered pages counts once. The note may link to its first page alone, where a maker that runs
  // on to the next one starts, and the links at the end of that page lead to the rest.
  const first = parts.filter(({ numbered }) => numbered === undefined || numbered.number === 1);
  expect(first.length, "pages that belong to a fabric note").toBe(4);
  const reached = first.flatMap((article) => {
    const { path, parent } = article.sheet;
    const note = [...articles.values()].find((other) => other.sheet.path === parent);
    expect(linked(note?.blocks ?? []).has(path), "the article a page belongs to links to it").toBe(true);
    const page = show(() => <ContentPageView page={{ kind: "article", article, sheets: [] }} />);
    return [path, ...[...page.querySelectorAll("[data-pages] a")].map((a) => a.getAttribute("href"))];
  });
  expect(new Set(reached), "the pages that belong to a fabric note").toEqual(
    new Set(parts.map(({ sheet }) => sheet.path)),
  );
  const label = (id: string) => articles.get(id)?.sheet.label ?? id;
  const blocks = (id: string) => articles.get(id)?.blocks ?? [];
  const home = new Set(
    [...show(() => <HomePage models={[]} backpacks={false} />).querySelectorAll("a")].map((a) =>
      a.getAttribute("href"),
    ),
  );
  const hub = linked(section(blocks("index"), "map"));
  const comparison = linked(section(blocks("compare"), "tradeoffs"));
  const glossary = linked(blocks("glossary"));
  const filters = filterNames(bags);
  const pages = new Set<string>(FABRIC_PAGES.map(({ id }) => id));

  const places: Record<string, (id: string) => boolean> = {
    note: (id) => articles.has(id),
    home: (id) => home.has(fabricPath(id)),
    hub: (id) => hub.has(fabricPath(id)),
    comparison: (id) => comparison.has(fabricPath(id)),
    glossary: (id) => glossary.has(fabricPath(id)),
    "bag filter": (id) => filters.has(label(id)),
    "bag page link": (id) => {
      const bag = bags.find(({ slug }) => slug === id);
      if (!bag) return false;
      const page = show(() => <BagPage model={bag} drawing={undefined} references={references} />);
      const style = bag.builds[0]?.shellFabrics[0]?.style;
      return [...page.querySelectorAll(`a[href="${fabricPath(id)}"]`)].some((link) => link.textContent === style);
    },
    "note's bags": (id) => articles.get(id)?.fabric !== undefined,
    "backpack page": (id) => pages.has(id),
  };
  const missing = Object.entries(places).flatMap(([place, has]) =>
    fabrics.filter((id) => !has(id) && !LEFT_OUT[place]?.[id]).map((id) => `${id}: ${place}`),
  );
  const outdated = Object.entries(LEFT_OUT).flatMap(([place, ids]) =>
    Object.keys(ids)
      .filter((id) => places[place]?.(id) !== false)
      .map((id) => `${id}: ${place}`),
  );
  expect(
    missing.filter((gap) => !UNDECIDED.includes(gap)),
    "fabrics missing from a place; docs/adding-a-fabric.md says what to do in each",
  ).toEqual([]);
  expect(outdated, "LEFT_OUT lines to remove: the fabric is there now, or the place is not one checked").toEqual([]);
}, 30_000);
