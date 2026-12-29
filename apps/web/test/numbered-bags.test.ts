// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PublicModel } from "@cj/schema";
import { beforeAll, describe, expect, it } from "vitest";
import { allowListRow } from "../../../packages/deploy/src/allow-list.ts";
import { crawlerFiles } from "../build/notes.ts";
import { assembleSite, edgeBytes, sitePages } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import { directoryPages, sectionPages, shortAddressRules } from "../src/directory.ts";
import { BAGS_PER_PAGE, bagsPagePath } from "../src/routes.ts";
import { CATALOGUE } from "./fixtures.ts";
import { catalogue } from "./real-catalogue.ts";

const HEADERS = "/*\n  Content-Security-Policy: default-src 'none'\n";
const [, SMALL] = CATALOGUE.models as [PublicModel, PublicModel];
const app = fileURLToPath(new URL("../", import.meta.url));

/** `count` bags of a type, in the order /bags lists them. */
const many = (category: PublicModel["category"], count: number): PublicModel[] =>
  Array.from({ length: count }, (_, i) => {
    const slug = `${category}-${String(i).padStart(4, "0")}`;
    return { ...SMALL, category, slug, name: slug };
  });
/** Each page as its sections: the type's id and how many of its bags are there. */
const filled = (...models: PublicModel[][]) =>
  directoryPages(models.flat()).map((page) => page.map(({ id, models: { length } }) => `${id} ${length}`));

describe("the pages of /bags", () => {
  it("keep one page up to 200 bags", () => {
    expect(filled([])).toEqual([[]]);
    expect(filled(many("backpack", 150), many("sling", 50))).toEqual([["backpacks 150", "slings 50"]]);
  });

  it("start a type on the next page when it does not fit in what is left of this one", () => {
    expect(filled(many("backpack", 193), many("sling", 40), many("tote", 7))).toEqual([
      ["backpacks 193"],
      ["slings 40", "totes 7"],
    ]);
  });

  it("cut only a type longer than a page, and go on with the types after it", () => {
    expect(filled(many("backpack", 210), many("sling", 40))).toEqual([
      ["backpacks 200"],
      ["backpacks 10", "slings 40"],
    ]);
    expect(filled(many("backpack", 30), many("sling", 450))).toEqual([
      ["backpacks 30"],
      ["slings 200"],
      ["slings 200"],
      ["slings 50"],
    ]);
  });

  it("list every bag once, in the order of the whole list", () => {
    const models = [...many("backpack", 431), ...many("sling", 90), ...many("tote", 120)];
    const listed = directoryPages(models).flatMap((page) => page.flatMap((section) => section.models));
    expect(listed.map(({ slug }) => slug)).toEqual(models.map(({ slug }) => slug));
  });

  it("send a type's short address to the page it starts on", () => {
    const models = [...many("backpack", 210), ...many("briefcase", 3)];
    expect(sectionPages(directoryPages(models))).toEqual(
      new Map([
        ["backpacks", "/bags"],
        ["briefcases", "/bags/page/2"],
      ]),
    );
    expect(shortAddressRules(models, [], [])).toContain("/briefcases /bags/page/2#briefcases 302");
    expect(shortAddressRules(models.slice(-3), [], [])).toContain("/briefcases /bags#briefcases 302");
  });
});

describe("the built pages of /bags", () => {
  let render: Awaited<ReturnType<typeof loadRenderer>>["render"];
  beforeAll(async () => {
    ({ render } = await loadRenderer(app));
  }, 30_000);
  const built = (models: readonly PublicModel[]) =>
    assembleSite({
      testWithoutBagSheet: true,
      pages: sitePages({ ...CATALOGUE, models: [...models], listing: [] }).filter(({ page }) => page.kind === "bags"),
      renderBody: render,
      css: "p{}",
      headers: HEADERS,
      directorySrc: "/assets/bags-abcdefgh.js",
      numberedBagsSrc: "/assets/numbered-bags-abcdefgh.js",
    });
  const models = [...many("backpack", 210), ...many("tote", 5)];

  it("have their own address, title and heading, with links to each other and the full count", () => {
    const { files } = built(models);
    const pages = [...files].filter(([file]) => file.endsWith(".html"));
    expect(pages.map(([file]) => file)).toEqual(["bags.html", "bags/page/2.html"]);
    for (const [i, [file, html]] of pages.entries()) {
      const path = bagsPagePath(i + 1);
      const name = i > 0 ? "Bags · Page 2" : "Bags";
      expect(html, file).toContain(`<link rel="canonical" href="https://carryjournal.com${path}">`);
      expect(html, file).toContain(`<title>${name} · Carry Journal</title>`);
      expect(html, file).toContain(`>${name}</h1>`);
      expect(html, file).toMatch(/data-count>215 bags</);
      expect(html, file).not.toContain("noindex");
      expect(html, file).toContain("/assets/numbered-bags-abcdefgh.js");
      const nav = /<nav[^>]*data-pages[^>]*>([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? "";
      expect(
        [...nav.matchAll(/<a([^>]*)>/g)].map(([, link = ""]) => [
          /href="([^"]*)"/.exec(link)?.[1],
          link.includes("aria-current"),
        ]),
        file,
      ).toEqual([
        ["/bags", i === 0],
        ["/bags/page/2", i === 1],
      ]);
    }
    const ids = pages.map(([, html]) => [...html.matchAll(/ id="([^"]*)"/g)].map(([, id]) => id));
    for (const own of ids) expect(new Set(own).size).toBe(own.length);
  });

  it("name their build alike, and anew when any row on any of them changes", () => {
    const names = (list: readonly PublicModel[]) =>
      [...built(list).files.values()].flatMap((html) => / data-build="([^"]*)"/.exec(html)?.[1] ?? []);
    const before = names(models);
    expect(before).toEqual([before[0], before[0]]);
    const last = models.at(-1) as PublicModel;
    const after = names([...models.slice(0, -1), { ...last, name: "Another name" }]);
    expect(after).toEqual([after[0], after[0]]);
    expect(after[0]).not.toBe(before[0]);
  });

  it("answer a type's address on the first page with a plain link to the page it is on", () => {
    const html = built(models).files.get("bags.html") ?? "";
    expect(html).toMatch(/<li id="totes"><a href="\/bags\/page\/2#totes"/);
    expect(built(models).files.get("bags/page/2.html")).toMatch(/<section id="totes"/);
  });

  it("are all in the site map, may be deployed, and are one page without links up to 200 bags", () => {
    const files = sitePages({ ...CATALOGUE, models, listing: [] }).map(({ file }) => file);
    const map = crawlerFiles(files).get("sitemap.xml");
    expect(map).toContain("/bags</loc>");
    expect(map).toContain("/bags/page/2</loc>");
    expect(allowListRow("bags/page/2.html")).toBeDefined();
    expect(allowListRow("bags/page/1.html")).toBeUndefined();
    const short = built(models.slice(0, BAGS_PER_PAGE)).files;
    expect([...short.keys()].filter((file) => file.endsWith(".html"))).toEqual(["bags.html"]);
    expect(short.get("bags.html")).not.toMatch(/data-pages|data-early|numbered-bags/);
  });

  it("stay within their limit at any number of bags, all as long as the longest today", () => {
    const { routeTypes } = JSON.parse(
      readFileSync(new URL("../../../packages/deploy/route-budgets.json", import.meta.url), "utf8"),
    );
    const limit = Number.parseInt(routeTypes.directory.html, 10);
    const length = (model: PublicModel) =>
      JSON.stringify([model.brand, model.name, model.builds.map((b) => [b.shortName, b.shellFabrics, b.slug])]).length;
    const longest = [...catalogue().models].sort((a, b) => length(b) - length(a)).slice(0, 40);
    const largest = (count: number) => {
      const made = Array.from({ length: count }, (_, i): PublicModel => {
        const from = longest[i % longest.length] as PublicModel;
        // Each bag's words and figures are its own, as a real bag's are, so that they compress no better.
        const own = `${((i + 1) * 48271).toString(36)}`;
        const name = `${from.name} ${own}`;
        return {
          ...from,
          slug: `${from.slug}-${own}`,
          name,
          builds: from.builds.map((build, at) => ({
            ...build,
            slug: `${build.slug}-${own}`,
            weightGrams: build.weightGrams + ((i * 37 + at * 11) % 400),
          })),
        };
      });
      const pages = [...built(made).files].filter(([file]) => file.endsWith(".html"));
      for (const [file, html] of pages)
        expect(html.match(/ data-model="/g)?.length, file).toBeLessThanOrEqual(BAGS_PER_PAGE);
      expect(pages.reduce((sum, [, html]) => sum + (html.match(/ data-model="/g)?.length ?? 0), 0)).toBe(count);
      return Math.max(...pages.map(([, html]) => edgeBytes(html)));
    };
    for (const count of [400, 1000, 5000]) expect(largest(count), `${count} bags`).toBeLessThanOrEqual(limit);
  }, 60_000);
});
