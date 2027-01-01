import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { MAKER_BAGS_PER_PAGE, makerPages } from "../build/maker-lists.ts";
import {
  articleFromMarkdown,
  blockInlines,
  contentPages,
  crawlerFiles,
  followBlocks,
  followMoved,
  inlines,
  makerSections,
  movedSections,
  pageDates,
  SHEETS,
  withBags,
} from "../build/notes.ts";
import { sharingCards } from "../build/sharing.ts";
import { assembleSite, sitePages } from "../build/site.ts";
import { shortAddressRules } from "../src/directory.ts";
import { bagFabricPath } from "../src/listing-view.ts";
import type { Inline } from "../src/markdown.ts";
import { inlineText, parseMarkdown } from "../src/markdown.ts";
import type { Article } from "../src/notes.tsx";
import { ContentPageView } from "../src/notes.tsx";
import { CATALOGUE } from "./fixtures.ts";

// The first fabric whose makers have written notes, whichever it is.
const sheet = SHEETS.find(({ parent }) => parent !== undefined);
const parent = SHEETS.find(({ path }) => path === sheet?.parent);
const [, base] = CATALOGUE.models;
const [build] = base?.builds ?? [];
if (!sheet || !parent || !base || !build) throw new Error("no written makers' page, or no bag to copy");
const FABRIC = parent.id as (typeof build)["fabric"];
const BASE = sheet.path;

const version = (style: string, slug = "only") => ({
  ...build,
  slug,
  name: slug,
  shortName: slug,
  fabric: FABRIC,
  shellFabrics: [{ style, family: FABRIC }],
});
let made = 0;
/** As many bags as asked for, all by one maker. */
const bags = (brand: string, count: number, more: Partial<PublicModel> = {}): PublicModel[] =>
  Array.from({ length: count }, () => {
    made++;
    return { ...base, slug: `bag-${made}`, name: `Bag ${made}`, brand, builds: [version("Plain weave")], ...more };
  });

const SOURCES = Array.from({ length: 9 }, (_, i) => parseMarkdown(`[Source ${i + 1}](https://example.com/${i + 1})`));
const note = {
  sources: SOURCES.map(([block]) => (block && "content" in block ? block.content : [])),
  written: "1 Jan 2000",
};
const article = (of: typeof parent, body: string) =>
  articleFromMarkdown(of, `# ${of.label}\n\nA subtitle\n\n${body}`, note);

/** The fabric's note and its makers' pages. `notes` are the written ones, by maker. */
function pagesOf(models: readonly PublicModel[], notes = ""): { note: Article; pages: Article[] } {
  const own = article(parent as typeof sheet & object, "The lede.\n\n## Build {#build}\n\nText.");
  const written = article(sheet as typeof sheet & object, `The opening [^1].\n\n${notes || "## Nobody {#nobody}"}`);
  const [first, ...pages] = withBags(notes ? [own, written] : [own], models);
  if (!first) throw new Error("no note");
  return { note: first, pages };
}

const links = (content: readonly Inline[][]) =>
  content.flatMap((line) => [...inlines(line)].filter((inline) => inline.kind === "link"));
const headings = ({ blocks }: Article) =>
  blocks.flatMap((block) => (block.kind === "heading" && block.id ? [block.id] : []));
const show = (page: Article): HTMLElement => {
  const root = document.createElement("div");
  render(() => <ContentPageView page={{ kind: "article", article: page, sheets: [] }} />, root);
  return root;
};
const sorted = (list: readonly (string | null | undefined)[]) =>
  list.toSorted((a, b) => (a ?? "").localeCompare(b ?? ""));
const makersOn = (models: readonly PublicModel[]) =>
  makerPages(models, FABRIC).map((page) => page.map(({ maker, models: own }) => [maker, own.length]));

describe("how a makers' page is cut", () => {
  it("is one page of a full number of bags, and two with one more", () => {
    const full = [...bags("Alder", 100), ...bags("Birch", MAKER_BAGS_PER_PAGE - 100)];
    expect(makersOn(full)).toEqual([
      [
        ["Alder", 100],
        ["Birch", MAKER_BAGS_PER_PAGE - 100],
      ],
    ]);
    const [only, ...others] = pagesOf(full).pages;
    expect(others).toEqual([]);
    expect(only?.numbered).toBeUndefined();
    expect(only?.sheet.path).toBe(BASE);

    const over = [...full, ...bags("Birch", 1)];
    expect(makersOn(over)).toEqual([[["Alder", 100]], [["Birch", MAKER_BAGS_PER_PAGE - 99]]]);
    expect(pagesOf(over).pages.map((page) => page.sheet.path)).toEqual([BASE, `${BASE}/page/2`]);
  });

  it("counts a bag once under each of its makers, however many versions it has", () => {
    const builds = [version("Plain weave", "one"), version("Twill", "two"), version("Ripstop", "three")];
    const many = bags("Alder", MAKER_BAGS_PER_PAGE, { builds });
    expect(makersOn(many)).toEqual([[["Alder", MAKER_BAGS_PER_PAGE]]]);
    const [first, ...rest] = many;
    if (!first) throw new Error("no bags");
    expect(makersOn([{ ...first, collab: "Birch" }, ...rest])).toEqual([
      [["Alder", MAKER_BAGS_PER_PAGE]],
      [["Birch", 1]],
    ]);
  });

  it("runs a maker on to another page only when it fills more than one, with its notes around its lists", () => {
    const models = [...bags("Alder", 1), ...bags("Birch", MAKER_BAGS_PER_PAGE + 1), ...bags("Cedar", 1)];
    expect(makersOn(models)).toEqual([
      [["Alder", 1]],
      [["Birch", MAKER_BAGS_PER_PAGE]],
      [
        ["Birch", 1],
        ["Cedar", 1],
      ],
    ]);
    const notes = "## Birch {#birch}\n\nAbove.\n\n- **Plain weave:** a note [^2].\n\nBelow.\n";
    const { note: own, pages } = pagesOf(models, notes);
    const shown = pages.map(({ blocks }) =>
      blocks.flatMap((block) => (block.kind === "paragraph" ? [inlineText(block.content)] : [])),
    );
    expect(shown).toEqual([[], ["Above.", "Below."], []]);
    expect(pages.map(headings)).toEqual([["alder"], ["birch"], ["birch", "cedar"]]);
    // The bullet's note is said once, and every bag is listed once.
    const said = pages.flatMap(({ blocks }) => blocks.flatMap(blockInlines)).map(inlineText);
    expect(said.filter((line) => line.includes("a note"))).toHaveLength(1);
    const listed = links(pages.flatMap(({ blocks }) => blocks.flatMap(blockInlines))).map(({ href }) => href);
    expect(sorted(listed)).toEqual(sorted(models.map(({ slug }) => `/bags/${slug}`)));
    // The maker is named once in the index and opens where it starts.
    expect(pages[0]?.numbered?.others).toEqual([
      { id: "birch", text: "Birch", href: `${BASE}/page/2#birch` },
      { id: "cedar", text: "Cedar", href: `${BASE}/page/3#cedar` },
    ]);
    expect(links(own.blocks.flatMap(blockInlines)).map(({ href }) => href)).toEqual([
      `${BASE}#alder`,
      `${BASE}/page/2#birch`,
      `${BASE}/page/3#cedar`,
    ]);
  });

  it("names a maker longer than the first page under what is on this page, not under later pages", () => {
    const { pages } = pagesOf([...bags("Alder", MAKER_BAGS_PER_PAGE + 1), ...bags("Birch", 1)]);
    expect(pages[0]?.toc.map(({ text }) => text)).toEqual(["Alder"]);
    expect(pages[0]?.numbered?.others.map(({ text }) => text)).toEqual(["Birch"]);
  });

  it("leaves the list of later makers out when no maker starts on a later page", () => {
    const { pages } = pagesOf(bags("Alder", MAKER_BAGS_PER_PAGE + 1));
    const navs = pages.map((page) =>
      [...show(page).querySelectorAll("nav.toc")].map((nav) => nav.getAttribute("aria-label")),
    );
    expect(navs).toEqual([["On this page"], ["On this page", "On other pages"]]);
  });

  it("names each other page differently when one maker fills several", () => {
    const { pages } = pagesOf([...bags("Alder", 2 * MAKER_BAGS_PER_PAGE + 1), ...bags("Birch", 1)]);
    expect(pages).toHaveLength(3);
    for (const { numbered } of pages) {
      const names = numbered?.others.map(({ text }) => text) ?? [];
      expect(new Set(names).size).toBe(names.length);
    }
  });

  it("links each bag to the page that lists it, when its maker runs on to another", () => {
    const own = version("House weave");
    const builds = [{ ...own, shellFabrics: [{ style: "House weave", family: FABRIC, maker: "Alder" }] }];
    const models = [...bags("Alder", MAKER_BAGS_PER_PAGE + 1, { builds }), ...bags("Birch", 1)];
    const { pages } = pagesOf(models);
    const specs = sitePages({ ...CATALOGUE, models }, {}, {}, makerSections(pages, models));
    const opened = models.slice(0, -1).map(({ slug }) => {
      const spec = specs.find(({ file }) => file === `bags/${slug}.html`);
      if (spec?.page.kind !== "bag" || !builds[0]) throw new Error(slug);
      const [path, id] = bagFabricPath("House weave", builds[0], spec.page.makerSections)?.split("#") ?? [];
      const blocks = pages.find((page) => page.sheet.path === path)?.blocks ?? [];
      const at = blocks.findIndex((block) => block.kind === "heading" && block.id === id);
      const listed = links(blocks.slice(at, at + 2).flatMap(blockInlines)).map(({ href }) => href);
      expect(listed, slug).toContain(`/bags/${slug}`);
      return path;
    });
    expect(new Set(opened)).toEqual(new Set([BASE, `${BASE}/page/2`]));
  });
});

describe("three pages of makers", () => {
  const makers = ["Alder", "Birch", "Cedar", "Main", "Sources", "Src 1", "Fabric Bags", "Willow"];
  const notes = ["Alder", "Cedar", "Willow"]
    .map(
      (maker, i) => `## ${maker} {#${maker === "Willow" ? "birch" : maker.toLowerCase()}}\n\nNote [^${i + 1}][^5].\n`,
    )
    .join("\n");
  const models = makers.flatMap((maker) => bags(maker, MAKER_BAGS_PER_PAGE / 3));
  const { note: own, pages } = pagesOf(models, notes);
  const [first, ...later] = pages;
  if (!first) throw new Error("no pages");
  const byPath = new Map(pages.map((page) => [page.sheet.path, show(page)]));

  it("names every maker on the first page once, and each link reaches its section", () => {
    expect(pages).toHaveLength(3);
    const navs = [...(byPath.get(BASE)?.querySelectorAll("nav.toc") ?? [])];
    expect(navs.map((nav) => nav.getAttribute("aria-label"))).toEqual(["On this page", "On later pages"]);
    const named = navs
      .flatMap((nav) => [...nav.querySelectorAll("a")])
      .filter((a) => makers.includes(a.textContent ?? "") && a.getAttribute("href") !== "#sources");
    expect(sorted(named.map((a) => a.textContent))).toEqual(sorted(makers));
    const onNote = links(own.blocks.flatMap(blockInlines)).map(({ href, content }) => [inlineText(content), href]);
    expect(sorted(onNote.map(([maker]) => maker))).toEqual(sorted(makers));
    for (const [maker, href = ""] of [
      ...onNote,
      ...named.map((a) => [a.textContent ?? "", a.getAttribute("href") ?? ""]),
    ]) {
      const [path, id] = (href.startsWith("#") ? `${BASE}${href}` : href).split("#");
      const target = byPath.get(path ?? "")?.querySelector(`[id="${id}"]`);
      expect([target?.tagName, target?.textContent], `${maker} ${href}`).toEqual(["H2", maker]);
    }
  });

  it("uses no # name twice on a page, whatever a maker is called, and keeps the page's own", () => {
    for (const page of pages) {
      const { path } = page.sheet;
      const root = show(page);
      const ids = [...root.querySelectorAll("[id]")].map(({ id }) => id);
      expect(new Set(ids).size, path).toBe(ids.length);
      expect(root.querySelector("#main")?.className, path).toBe("skip-target");
      // A page that cites nothing has no list of sources.
      const title = page.sources.length === 0 ? undefined : "Where the numbers come from";
      expect(root.querySelector("#sources")?.textContent, path).toBe(title);
      expect(root.querySelector("#fabric-bags")?.textContent, path).toMatch(/^Bags in /);
      for (const source of root.querySelectorAll('[id^="src-"]')) expect(source.tagName, path).toBe("LI");
    }
    // A written name stays, and the maker it would have belonged to takes another.
    const sections = makerSections(pages, models)("no-such-bag");
    expect(sections.get(`${FABRIC}/Willow`)).toMatch(/#birch$/);
    expect(sections.get(`${FABRIC}/Birch`)).toMatch(/#maker_birch$/);
    expect(sections.get(`${FABRIC}/Sources`)).toMatch(/#maker_sources$/);
  });

  it("refuses a written section with one of the page's own names", () => {
    for (const id of ["main", "sources", "src-3", "fabric-bags"])
      expect(() => pagesOf(models, `## Alder {#${id}}\n\nNote.\n`), id).toThrow("is reserved");
  });

  it("says on a later page which makers it has, and links the other pages by theirs", () => {
    expect(later.map(({ title }) => title)).toEqual([`${sheet.label} · Page 2`, `${sheet.label} · Page 3`]);
    for (const page of later) {
      const names = page.toc.map(({ text }) => text);
      expect(inlineText(page.lede)).toMatch(new RegExp(` from ${names[0]} to ${names.at(-1)}\\.$`));
      const nav = byPath.get(page.sheet.path)?.querySelectorAll("nav.toc")[1];
      expect(nav?.getAttribute("aria-label")).toBe("On other pages");
      const others = pages.filter((other) => other !== page);
      expect([...(nav?.querySelectorAll("a") ?? [])].map((a) => [a.textContent, a.getAttribute("href")])).toEqual(
        others.map(({ toc, sheet: { path } }) => [`${toc[0]?.text} to ${toc.at(-1)?.text}`, path]),
      );
    }
  });

  it("links every page from every page, marks the one shown, and keeps the links between articles", () => {
    for (const [path, root] of byPath) {
      const nav = [...root.querySelectorAll("[data-pages] a")];
      expect(nav.map((a) => [a.textContent, a.getAttribute("href")])).toEqual(
        pages.map(({ sheet: { path: to } }, i) => [`Page ${i + 1}`, to]),
      );
      expect(nav.filter((a) => a.getAttribute("aria-current") === "page").map((a) => a.getAttribute("href"))).toEqual([
        path,
      ]);
    }
  });

  it("gives each page only the sources it cites, numbered from 1, and an old source link never opens another one", () => {
    const old = new Map(note.sources.map((source, i) => [`src-${i + 1}`, inlineText(source)]));
    // The first page also keeps the sources no page cites.
    const cited = pages.map(({ sources }) => sources.map(inlineText));
    expect(new Set(cited.flat())).toEqual(new Set(old.values()));
    for (const page of later) expect(page.sources.length).toBeLessThan(note.sources.length);
    for (const [path, root] of byPath) {
      for (const item of root.querySelectorAll(".srclist li")) expect(item.textContent, path).toBe(old.get(item.id));
      for (const a of root.querySelectorAll("sup a")) {
        const item = root.querySelector(`.srclist ${a.getAttribute("href")}`);
        const place = [...(item?.parentElement?.children ?? [])].indexOf(item as Element) + 1;
        expect(a.textContent, path).toBe(String(place));
      }
    }
    const cites = (page: Article | undefined) => page?.sources.map(inlineText).includes("Source 5");
    expect(pages.filter(cites).length).toBeGreaterThan(1);
  });

  it("follows a written link to a section or a source that is on a later page", () => {
    const moved = movedSections(pages);
    const last = later.at(-1);
    const id = last && headings(last).at(-1);
    const text = `[a](${BASE}#${id}) [b](https://example.com${BASE}) [c](${BASE}#alder) [d](${BASE}#sources) [f](${BASE}#src-3)`;
    const followed = links(followBlocks(parseMarkdown(text), "/journal/example", moved).flatMap(blockInlines));
    const at = (source: string) => pages.find(({ sources }) => sources.map(inlineText).includes(source))?.sheet.path;
    expect(followed.map(({ href }) => href)).toEqual([
      `${last?.sheet.path}#${id}`,
      `https://example.com${BASE}`,
      `${BASE}#alder`,
      `${BASE}#sources`,
      `${at("Source 3")}#src-3`,
    ]);
  });

  it("writes out a relative link of a note that is now on a later page", () => {
    const willow = notes.replace(
      "## Willow {#birch}\n",
      "## Willow {#birch}\n\nSee [x](#alder), [y](#cedar) and [z](compare#a).\n",
    );
    const { pages: cut } = pagesOf(models, willow);
    const moved = movedSections(cut);
    const last = cut.at(-1);
    if (!last) throw new Error("no pages");
    const cedar = cut.find((page) => headings(page).includes("cedar"))?.sheet.path;
    const hrefs = links(followMoved(last, moved).blocks.flatMap(blockInlines)).map(({ href }) => href);
    expect(hrefs.filter((href) => !href.startsWith("/bags/"))).toEqual([
      `${BASE}#alder`,
      `${cedar}#cedar`,
      "/fabrics/compare#a",
    ]);
  });

  it("opens a maker's own fabric on a bag's page at the maker's section", () => {
    const own = (maker: string) => ({ shellFabrics: [{ style: "House weave", family: FABRIC, maker }] });
    const sections = makerSections(pages, models)("no-such-bag");
    for (const maker of makers) {
      const path = bagFabricPath("House weave", own(maker), sections);
      const [page = "", id] = path?.split("#") ?? [];
      expect(byPath.get(page)?.querySelector(`[id="${id}"]`)?.textContent, maker).toBe(maker);
    }
    expect(bagFabricPath("House weave", own("No Bags"), sections)).toBe(`${BASE}#no-bags`);
  });

  it("gives each page its own title, address and date, and the first page's sharing image", () => {
    const hub = { ...own, sheet: { ...own.sheet, id: "index" } };
    const specs = contentPages({ articles: [hub, ...pages], files: [], figures: new Map() }, CATALOGUE).filter(
      ({ file }) => file.startsWith(BASE.slice(1)),
    );
    const files = specs.map(({ file }) => file);
    expect(files).toEqual([`${BASE}.html`, `${BASE}/page/2.html`, `${BASE}/page/3.html`].map((file) => file.slice(1)));
    for (const key of ["title", "description"] as const) expect(new Set(specs.map((spec) => spec[key])).size).toBe(3);
    expect(sharingCards(`${import.meta.dirname}/..`, specs, new Map()).cards.map(({ page }) => page)).toEqual(
      files.slice(0, 1),
    );
    const { files: written } = assembleSite({
      pages: specs,
      images: new Map([[files[0] ?? "", { file: "assets/og-0123456789ab.png", alt: "Shared" }]]),
      renderBody: () => "<main></main>",
      css: "p{}",
      headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
    });
    const dates = pageDates(CATALOGUE, pages);
    const sitemap = crawlerFiles(files, dates).get("sitemap.xml");
    for (const file of files) {
      const address = `https://carryjournal.com/${file.slice(0, -".html".length)}`;
      expect(written.get(file), file).toContain("/assets/og-0123456789ab.png");
      expect(written.get(file), file).toContain(`<link rel="canonical" href="${address}">`);
      expect(sitemap).toContain(`<loc>${address}</loc><lastmod>2000-01-01</lastmod>`);
    }
  });
});

it("sends a page that no longer exists to the first one, and leaves one that does alone", () => {
  const published = [BASE, `${BASE}/page/2`, `${BASE}/page/3`];
  const files = published.slice(0, 2).map((path) => `${path.slice(1)}.html`);
  expect(shortAddressRules([], published, files)).toBe(`${BASE}/page/3 ${BASE} 302\n${BASE}/page/3/ ${BASE} 302\n`);
});
