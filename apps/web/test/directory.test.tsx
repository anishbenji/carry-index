import { join } from "node:path";
import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chartReferenceLabelFindings } from "../../../packages/checks/src/chart-labels.ts";
import { allowListRow } from "../../../packages/deploy/src/allow-list.ts";
import { crawlerFiles } from "../build/notes.ts";
import { sharingCards } from "../build/sharing.ts";
import { assembleSite, DIRECTORY_BRIEF_BYTES, edgeBytes, sitePages } from "../build/site.ts";
import { weightAssets } from "../build/weight-chart.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { pagePath } from "../src/content-routes.ts";
import {
  combinedListings,
  directorySections,
  filterModels,
  mainListings,
  shortAddressRules,
  TYPE_SECTIONS,
  versionTokens,
} from "../src/directory.ts";
import { fabricGrade, formatFabric } from "../src/format.ts";
import { HomePage } from "../src/HomePage.tsx";
import { cardKeys, figuresText } from "../src/listing-view.ts";
import { BagPage } from "../src/pages.tsx";
import { BACKPACK_FALLBACK_FILE, backpackFallbacks, TYPE_GROUPS } from "../src/routes.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { openFiltered } from "../src/scripts/filtered-open.ts";
import { parse, SORT } from "../src/scripts/listing-rules.ts";
import { bagValue, selectedValue, selection } from "../src/scripts/version-selection.ts";
import { modelSummary, valuesOf } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";

const [PACK, SMALL] = CATALOGUE.models as [PublicModel, PublicModel];
const [HEAVY, LIGHT] = PACK.builds as [PublicModel["builds"][number], PublicModel["builds"][number]];

const bag = (slug: string, litres: PublicModel["builds"][number]["capacityLitres"], more: Partial<PublicModel> = {}) =>
  ({
    ...SMALL,
    slug,
    name: slug,
    subStyles: ["daypack"],
    builds: [{ ...LIGHT, slug: `${slug}-build`, capacityLitres: litres }],
    ...more,
  }) as PublicModel;

function smallBag(
  model: Pick<PublicModel, "category" | "name" | "subStyles" | "carryModes">,
  capacityLitres: number,
  weightGrams: number,
  pounds: number,
): PublicModel {
  const [build] = SMALL.builds;
  if (!build) throw new Error("missing single-build fixture");
  const slug = model.name.toLowerCase();
  return {
    ...SMALL,
    ...model,
    slug,
    builds: [
      {
        ...build,
        slug,
        name: model.name,
        capacityLitres,
        weightGrams,
        gramsPerLitre: weightGrams / capacityLitres,
        imperialWeight: { pounds, converted: true, asPrinted: null },
        productUrl: `https://example.com/${slug}`,
        priceSource: null,
        listPrice: null,
        dimensionsMm: null,
        dimensionsInches: null,
      },
    ],
  };
}

const smallBags = [
  smallBag({ category: "sling", name: "Arc", subStyles: ["edc-sling"], carryModes: ["shoulder"] }, 3, 300, 0.66),
  smallBag({ category: "pouch", name: "Zip", subStyles: ["tech-pouch"], carryModes: [] }, 0.7, 70, 0.15),
];

describe("the pouches listing", () => {
  it("omits the page, sitemap entry and directory link without a listed pouch", () => {
    const files = sitePages(CATALOGUE).map(({ file }) => file);
    expect(files).not.toContain("pouches.html");
    expect(crawlerFiles(files).get("sitemap.xml")).not.toContain("/pouches");
    expect(markup(CATALOGUE.models)).not.toContain('href="/pouches"');
    expect(combinedListings([{ ...SMALL, category: "pouch", builds: [] }])).toEqual([]);
  });

  it("lists a half-litre pouch with drawings, a chart and a directory link but no airline fit", async () => {
    const pouch = smallBag(
      { category: "pouch", name: "Zip", subStyles: ["travel-pouch"], carryModes: [] },
      0.5,
      200,
      0.44,
    );
    for (const build of pouch.builds) {
      build.dimensionsMm = { height: 110, width: 170, depth: 30 };
      build.dimensionsInches = { height: 4.3, width: 6.7, depth: 1.2, converted: true };
    }
    const front = { src: "/drawings/zip-front.svg", width: 170, height: 110 };
    const side = { src: "/drawings/zip-side.svg", width: 30, height: 110 };
    const pages = sitePages({ ...CATALOGUE, models: [PACK, pouch], listing: [] }, { zip: { front, side } });
    const files = pages.map(({ file }) => file);
    expect(crawlerFiles(files).get("sitemap.xml")).toContain("/pouches</loc>");
    expect(shortAddressRules([pouch], [], files)).toBe("");
    const page = pages.find(({ file }) => file === "pouches.html")?.page;
    if (page?.kind !== "backpacks") throw new Error("missing pouch listing");
    expect(page.group).toMatchObject({ title: "Pouches", path: "/pouches", scale: "slings" });
    const { files: made, frame } = await weightAssets(page.models, page.group?.scale);
    const plot = { ...frame, script: "/assets/weight-chart-12345678.js" };
    const root = document.createElement("div");
    const dispose = render(() => <BackpacksPage {...page} plot={plot} />, root);
    try {
      expect(root.querySelector("h1")?.textContent?.trim()).toBe("Pouches");
      expect(root.querySelectorAll(".cards .card")).toHaveLength(1);
      expect(root.querySelector(".cards .card")?.textContent).toContain("0.5");
      expect(root.querySelector(".listing-draw img")).toBeTruthy();
      const still = made.get(root.querySelector("#vplot img")?.getAttribute("src")?.slice(1) ?? "") ?? "";
      expect(still).toContain('data-m="zip"');
      expect(still).toContain(">Zip</text>");
      expect(chartReferenceLabelFindings(still, page.group?.file)).toEqual([]);
      expect(root.querySelector(".af, [data-fit]")).toBeNull();
      expect(root.innerHTML).not.toMatch(/NaN|Infinity/);
    } finally {
      dispose();
    }
    const doc = new DOMParser().parseFromString(
      markup(
        [PACK, pouch],
        files.map((file) => file.replace(/\.html$/, "")),
      ),
      "text/html",
    );
    expect(doc.querySelector("#pouches-h a")?.getAttribute("href")).toBe("/pouches");
  });
});

describe("the first sling and pouch", () => {
  it("add Slings and then Pouches to the home page's numbers, each the total its built page shows", () => {
    const rendered = (models: PublicModel[]) => {
      const pages = sitePages({ ...CATALOGUE, models, listing: [] });
      const view = <T,>(file: string, read: (root: HTMLElement) => T): T => {
        const page = pages.find((spec) => spec.file === file)?.page;
        const root = document.createElement("div");
        const dispose = render(
          () =>
            page?.kind === "home" ? (
              <HomePage models={page.models} backpacks={true} counts={page.counts} />
            ) : page?.kind === "bags" ? (
              <BagsPage models={page.models} />
            ) : page?.kind === "backpacks" ? (
              <BackpacksPage {...page} />
            ) : null,
          root,
        );
        try {
          return read(root);
        } finally {
          dispose();
        }
      };
      const links = view("index.html", (root) =>
        [...root.querySelectorAll(".counts a")].map((a) => [a.getAttribute("href") ?? "", a.textContent]),
      );
      return links.map(([href, link]) => {
        const shown = view(`${href?.slice(1)}.html`, (root) => root.querySelector("[data-count]")?.textContent);
        return [href, link, shown?.match(/^\d+/)?.[0]];
      });
    };
    const sameTotals = (rows: (string | null | undefined)[][]) =>
      rows.map(([href, link, total]) => [href, link?.startsWith(`${total} `)]);
    const today = rendered(CATALOGUE.models);
    expect(sameTotals(today)).toEqual([
      ["/backpacks", true],
      ["/bags", true],
    ]);
    const [sling, pouch] = smallBags as [PublicModel, PublicModel];
    expect(sameTotals(rendered([...CATALOGUE.models, sling]))).toEqual([
      ["/backpacks", true],
      ["/slings", true],
      ["/bags", true],
    ]);
    const four = rendered([...CATALOGUE.models, sling, pouch]);
    expect(sameTotals(four)).toEqual([
      ["/backpacks", true],
      ["/slings", true],
      ["/pouches", true],
      ["/bags", true],
    ]);
    expect(four.map(([, link]) => link)).toEqual([
      `${today[0]?.[2]} Backpacks`,
      "1 Slings",
      "1 Pouches",
      `${Number(today[1]?.[2]) + 2} All bags`,
    ]);
  });
  it("redirects both short addresses to the matching sections", () => {
    expect(shortAddressRules(smallBags, [], ["bags.html"])).toBe(
      "/slings /bags#slings 302\n/slings/ /bags#slings 302\n/pouches /bags#pouches 302\n/pouches/ /bags#pouches 302\n",
    );
  });

  it.each([
    ["arc", "Arc", "slings", "3 L", "300 g", "0.66 lb"],
    ["zip", "Zip", "pouches", "0.7 L", "70 g", "0.15 lb"],
  ])("shows %s on its own page and sharing card", (slug, name, type, capacity, weight, pounds) => {
    const iso = { src: "/drawing.svg", width: 100, height: 100 };
    const pages = sitePages(
      { ...CATALOGUE, models: smallBags, listing: [] },
      { [slug]: { front: iso, side: iso, iso } },
    );
    const spec = pages.find(({ file }) => file === `bags/${slug}.html`);
    if (spec?.page.kind !== "bag") throw new Error(`missing bag page for ${slug}`);
    const page = spec.page;
    const root = document.createElement("div");
    const dispose = render(
      () => <BagPage model={page.model} drawing={page.drawing} references={page.references} />,
      root,
    );
    try {
      expect(root.querySelector("h1")?.textContent).toBe(name);
      const lede = root.querySelector(".lede")?.textContent?.replaceAll("\u202f", " ");
      expect(lede).toContain(capacity);
      expect(lede).toContain(weight);
      expect(root.querySelector(".back a")?.getAttribute("href")).toBe(`/${type}`);
      expect(root.querySelector(".back a")?.textContent).toBe(`All ${type}`);
      expect(root.textContent).not.toMatch(/hip belt|load lifters|frame sheet/i);
    } finally {
      dispose();
    }
    const { cards } = sharingCards(
      join(import.meta.dirname, ".."),
      [spec],
      new Map([[iso.src, '<svg><path d="M0 0L1 1"/></svg>']]),
    );
    expect(cards[0]?.alt.replaceAll("\u202f", " ")).toBe(
      `Second Maker · ${name} · ${capacity} · ${weight} · ${pounds}`,
    );
  });
});

describe("the first wash bag", () => {
  const [, pouch] = smallBags as [PublicModel, PublicModel];
  const wash = smallBag({ category: "dopp-kit", name: "Fold", subStyles: [], carryModes: ["hand"] }, 3, 240, 0.53);
  const models = [PACK, pouch, wash];
  const pages = sitePages({ ...CATALOGUE, models, listing: [] });

  it("adds the Wash bags section to /bags and the /wash-bags address that opens it, and no page", () => {
    const doc = new DOMParser().parseFromString(markup(models), "text/html");
    const section = doc.querySelector("section#wash-bags");
    expect(section?.querySelector("h2")?.textContent).toBe("Wash bags");
    expect(section?.querySelectorAll(":scope > ul > li")).toHaveLength(1);
    expect(section?.querySelector('a[href="/bags/fold"]')).toBeTruthy();
    expect(doc.querySelector('.jump a[href="#wash-bags"]')?.textContent).toBe("Wash bags");
    expect(doc.querySelector("[data-count]")?.textContent?.trim()).toBe("3 bags");
    const files = pages.map(({ file }) => file);
    expect(files.filter((file) => file.includes("wash-bags"))).toEqual([]);
    expect(shortAddressRules([wash], [], files)).toBe(
      "/wash-bags /bags#wash-bags 302\n/wash-bags/ /bags#wash-bags 302\n",
    );
  });

  it("has neither the section nor the address without a wash bag", () => {
    const without = [PACK, pouch];
    expect(markup(without)).not.toMatch(/wash.bags/i);
    expect(shortAddressRules(without, [], ["bags.html"])).not.toContain("wash-bags");
  });

  it("stays out of the pouch list and its count", () => {
    expect(combinedListings(models).map(({ path, models: found }) => [path, found.map((m) => m.slug)])).toEqual([
      ["/pouches", ["zip"]],
    ]);
    const home = pages.find(({ file }) => file === "index.html")?.page;
    if (home?.kind !== "home") throw new Error("missing home page");
    expect(home.counts?.find(({ path }) => path === "/pouches")?.total).toBe(1);
  });

  it("links its own page back to All wash bags", () => {
    const page = pages.find(({ file }) => file === "bags/fold.html")?.page;
    if (page?.kind !== "bag") throw new Error("missing bag page");
    const root = document.createElement("div");
    const dispose = render(
      () => <BagPage model={page.model} drawing={page.drawing} references={page.references} />,
      root,
    );
    try {
      expect(root.querySelector(".back a")?.getAttribute("href")).toBe("/wash-bags");
      expect(root.querySelector(".back a")?.textContent).toBe("All wash bags");
      expect(root.innerHTML).not.toMatch(/dopp/i);
    } finally {
      dispose();
    }
  });
});

function markup(models: readonly PublicModel[], typePages?: readonly string[]): string {
  const root = document.createElement("div");
  const dispose = render(() => <BagsPage models={models} typePages={typePages} />, root);
  const html = root.innerHTML;
  dispose();
  return html;
}

describe("the sections", () => {
  it("come in type order, with bags by maker then model, and leave out a type or a bag with nothing to show", () => {
    const models = [
      bag("tote-a", 10, { category: "tote" }),
      bag("b2", 10, { brand: "beta" }),
      bag("z", 10, { brand: "Alpha" }),
      bag("b1", 10, { brand: "Beta" }),
      bag("none", 10, { builds: [] }),
      bag("no-sling", 10, { category: "sling", builds: [] }),
    ];
    expect(directorySections(models).map(({ id, models: found }) => [id, found.map((m) => m.slug)])).toEqual([
      ["backpacks", ["z", "b1", "b2"]],
      ["totes", ["tote-a"]],
    ]);
    expect(directorySections([])).toEqual([]);
  });
});

describe("the slings links", () => {
  const [ARC] = smallBags as [PublicModel];

  it("count slings as live only while one has a version to show", () => {
    const live = (models: readonly PublicModel[]) =>
      directorySections(models).some(({ id }) => id === TYPE_SECTIONS.sling.id);
    expect(live([PACK, ARC])).toBe(true);
    expect(live([PACK, { ...ARC, builds: [] }])).toBe(false);
    expect(live([PACK])).toBe(false);
  });

  it("link a section heading to its type's page only for a type the site gives a page", () => {
    const headings = (typePages?: readonly string[]) => {
      const doc = new DOMParser().parseFromString(markup([PACK, ARC], typePages), "text/html");
      return [...doc.querySelectorAll(".dir h2")].map((h2) => [
        h2.textContent,
        h2.querySelector("a")?.getAttribute("href") ?? null,
      ]);
    };
    expect(headings(["backpacks"])).toEqual([
      ["Backpacks", "/backpacks"],
      ["Slings", null],
    ]);
    expect(headings(["backpacks", "slings"])).toEqual([
      ["Backpacks", "/backpacks"],
      ["Slings", "/slings"],
    ]);
    expect(headings()).toEqual([
      ["Backpacks", null],
      ["Slings", null],
    ]);
  });

  it("link Crossbodies to the Slings page with its filter on, only while that page is built", () => {
    const cross = bag("cross", 4, { category: "crossbody" });
    const link = (typePages?: readonly string[]) =>
      new DOMParser()
        .parseFromString(markup([PACK, ARC, cross], typePages), "text/html")
        .querySelector("#crossbodies-h a");
    expect(link(["backpacks", "slings"])?.getAttribute("href")).toBe("/slings#type=crossbody");
    expect(link(["backpacks", "slings"])?.getAttribute("aria-label")).toBe(
      "Crossbodies, on the Slings, crossbodies and hip packs page",
    );
    expect(link(["backpacks"])).toBeNull();
    expect(link()).toBeNull();
  });

  it("list a hip pack on the Slings page, count it there, and link Hip packs to that page's filter", () => {
    const hip = bag("hip", 2, { category: "hip-pack" });
    const [group] = combinedListings([ARC, hip]);
    expect([group?.path, group?.models.map(({ slug }) => slug)]).toEqual(["/slings", ["arc", "hip"]]);
    const heading = (typePages?: readonly string[]) =>
      new DOMParser().parseFromString(markup([PACK, ARC, hip], typePages), "text/html").querySelector("#hip-packs-h a");
    expect(heading(["backpacks", "slings"])?.getAttribute("href")).toBe("/slings#type=hip-pack");
    expect(heading(["backpacks", "slings"])?.getAttribute("aria-label")).toBe(
      "Hip packs, on the Slings, crossbodies and hip packs page",
    );
    expect(heading(["backpacks"])).toBeNull();
    expect(shortAddressRules([ARC, hip], [], ["slings.html"])).toContain("/hip-packs /slings#type=hip-pack 302\n");
  });

  it("list a weekender on the Duffels page, count it there, and link Weekenders to that page's filter", () => {
    const duffel = bag("duffel", 40, { category: "duffel" });
    const weekender = bag("weekender", 25, { category: "weekender" });
    const [group] = combinedListings([duffel, weekender]);
    expect([group?.path, group?.models.map(({ slug }) => slug)]).toEqual(["/duffels", ["duffel", "weekender"]]);
    const heading = (typePages?: readonly string[]) =>
      new DOMParser()
        .parseFromString(markup([PACK, duffel, weekender], typePages), "text/html")
        .querySelector("#weekenders-h a");
    expect(heading(["backpacks", "duffels"])?.getAttribute("href")).toBe("/duffels#type=weekender");
    expect(heading(["backpacks", "duffels"])?.getAttribute("aria-label")).toBe(
      "Weekenders, on the Duffels and weekenders page",
    );
    expect(heading(["backpacks"])).toBeNull();
    expect(shortAddressRules([duffel, weekender], [], ["duffels.html"])).toContain(
      "/weekenders /duffels#type=weekender 302\n",
    );
  });

  it("list a briefcase on the Messengers page, count it there, and link Briefcases to that page's filter", () => {
    const messenger = bag("messenger", 14, { category: "messenger" });
    const briefcase = bag("briefcase", 12, { category: "briefcase" });
    const [group] = combinedListings([messenger, briefcase]);
    expect([group?.path, group?.models.map(({ slug }) => slug)]).toEqual(["/messengers", ["messenger", "briefcase"]]);
    const heading = (type: string, typePages?: readonly string[]) =>
      new DOMParser()
        .parseFromString(markup([PACK, messenger, briefcase], typePages), "text/html")
        .querySelector(`#${type}-h a`);
    const built = ["backpacks", "messengers"];
    expect(heading("messengers", built)?.getAttribute("href")).toBe("/messengers");
    expect(heading("briefcases", built)?.getAttribute("href")).toBe("/messengers#type=briefcase");
    expect(heading("briefcases", built)?.getAttribute("aria-label")).toBe(
      "Briefcases, on the Messengers and briefcases page",
    );
    expect(heading("briefcases", ["backpacks"])).toBeNull();
    const rules = shortAddressRules([messenger, briefcase], ["/messengers", "/briefcases"], ["messengers.html"]);
    expect(rules).toBe("/briefcases /messengers#type=briefcase 302\n/briefcases/ /messengers#type=briefcase 302\n");
  });
});

describe("the short addresses", () => {
  const tote = bag("t", 10, { category: "tote" });

  it("permanently redirects both published UHMWPE addresses to the filter page", () => {
    expect(shortAddressRules([], ["/uhmwpe-backpacks"], ["backpacks/uhmwpe.html"])).toBe(
      "/uhmwpe-backpacks /backpacks/uhmwpe 301\n/uhmwpe-backpacks/ /backpacks/uhmwpe 301\n",
    );
  });

  it("lead to a type's section while it has a bag, with and without a trailing slash", () => {
    expect(shortAddressRules([tote], [], ["bags.html"])).toBe("/totes /bags#totes 302\n/totes/ /bags#totes 302\n");
  });

  it("lead to /bags once a published type has no bag, and exist for no other type", () => {
    expect(shortAddressRules([], ["/totes", "/bags"], [])).toBe("/totes /bags 302\n/totes/ /bags 302\n");
    expect(shortAddressRules([], [], [])).toBe("");
  });

  it("keeps published fallback links working when one list shrinks and then grows again", () => {
    const pages = ["backpacks.html", "backpacks/uhmwpe.html", "backpacks/page/2.html", "backpacks/compare.html"];
    const published = ["/backpacks/page/2", "/backpacks/uhmwpe/page/2", "/backpacks/uhmwpe/compare"];
    expect(shortAddressRules([], published, pages)).toBe(
      "/backpacks/uhmwpe/page/2 /backpacks/uhmwpe 302\n/backpacks/uhmwpe/page/2/ /backpacks/uhmwpe 302\n" +
        "/backpacks/uhmwpe/compare /backpacks/uhmwpe#table 302\n/backpacks/uhmwpe/compare/ /backpacks/uhmwpe#table 302\n",
    );
    expect(
      shortAddressRules([], published, [...pages, "backpacks/uhmwpe/page/2.html", "backpacks/uhmwpe/compare.html"]),
    ).toBe("");
  });

  it.each(["backpacks", "backpacks/uhmwpe"])("retires and restores later pages of %s independently", (base) => {
    const path = `/${base}/page/4`;
    const pages = (count: number) => backpackFallbacks(count).map((part) => `${base}/${part}.html`);
    expect(pages(60).map(pagePath)).toEqual([`/${base}/page/2`, `/${base}/page/3`, `/${base}/compare`]);
    expect(shortAddressRules([], [path], pages(61))).toBe("");
    expect(shortAddressRules([], [path], pages(60))).toBe(`${path} /${base} 302\n${path}/ /${base} 302\n`);
    expect(shortAddressRules([], [path], pages(61))).toBe("");
    expect(pagePath(`${base}/page/10.html`)).toBe(`/${base}/page/10`);
    for (const bad of ["1", "0", "03", "-1", "2a"]) expect(() => pagePath(`${base}/page/${bad}.html`)).toThrow();
  });

  it("give way to a page of the type's own", () => {
    expect(shortAddressRules([tote], ["/totes"], ["totes.html"])).toBe("");
  });
});

describe("a listing that shows the same bags as another", () => {
  const all = [PACK, SMALL];

  it("names the first as its main page, whatever order either is in", () => {
    const mains = mainListings([
      { file: "a.html", models: all },
      { file: "b.html", models: [...all].reverse() },
      { file: "c.html", models: all },
    ]);
    expect([...mains]).toEqual([
      ["b.html", "a.html"],
      ["c.html", "a.html"],
    ]);
  });

  it("is its own main page once it has another bag, or another version of one", () => {
    const fewer = [{ ...PACK, builds: [HEAVY] }, SMALL];
    expect(
      mainListings([
        { file: "a.html", models: fewer },
        { file: "b.html", models: all },
      ]).size,
    ).toBe(0);
    expect(
      mainListings([
        { file: "a.html", models: [PACK] },
        { file: "b.html", models: all },
      ]).size,
    ).toBe(0);
  });

  it("is /bags while every bag is on the UHMWPE listing, and its canonical link says so", () => {
    const same = sitePages({ ...CATALOGUE, models: CATALOGUE.models.slice(0, 1) });
    expect(same.find((page) => page.file === "bags.html")?.canonical).toBe("backpacks/uhmwpe.html");
    expect(sitePages(CATALOGUE).find((page) => page.file === "bags.html")?.canonical).toBeUndefined();
  });
});

describe("the built page", () => {
  const build = (filler: string) => {
    const bags = sitePages(CATALOGUE).filter((page) => page.file === "bags.html");
    const site = assembleSite({
      testWithoutBagSheet: true,
      pages: bags,
      renderBody: (page) => `<main>${page.kind === "bags" && page.brief ? "brief" : filler}</main>`,
      css: "p{}",
      headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
      directorySrc: "/assets/bags-abcdefgh.js",
    });
    return site.files.get("bags.html") ?? "";
  };
  const noise = (bytes: number): string => {
    let seed = 7;
    let text = "";
    while (text.length < bytes) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      text += seed.toString(36);
    }
    return text;
  };

  it("drops the weights only when the whole page, not its body alone, would pass 30,000 bytes", () => {
    expect(build("full")).toContain("full");
    expect(build(noise(80_000))).toContain("brief");
    let last = "";
    for (let size = 44_000; !last.includes("brief"); size += 50) {
      const html = build(noise(size));
      if (!html.includes("brief")) expect(edgeBytes(html), `${size}`).toBeLessThanOrEqual(30_000);
      last = html;
    }
  });

  it("is described by what it shows with or without the weights", () => {
    expect(sitePages(CATALOGUE).find((page) => page.file === "bags.html")?.description).not.toMatch(/weight/i);
  });

  it("holds its script inert for the controls to insert, and refuses one that is not a built file", () => {
    expect(build("full")).toContain(
      '<template><script type="module" src="/assets/bags-abcdefgh.js"></script></template>',
    );
    expect(() => build("<TEMPLATE><script src=/x.js></script></TEMPLATE>")).toThrow(/<template>/);
    const other = { pages: [], renderBody: () => "", css: "p{}", headers: "" };
    expect(() =>
      assembleSite({ testWithoutBagSheet: true, ...other, directorySrc: "https://example.com/bags.js" }),
    ).toThrow(/directorySrc/);
  });

  it("shows a version list only where there is more than one, linking each on the bag's page", () => {
    const doc = new DOMParser().parseFromString(markup([PACK, SMALL]), "text/html");
    const rows = [...doc.querySelectorAll("[data-model]")];
    expect(rows.map((row) => row.querySelectorAll("ul a").length)).toEqual([2, 0]);
    const hrefs = [...doc.querySelectorAll(`#bag-${PACK.slug} ul a`)].map((link) => link.getAttribute("href"));
    expect(new Set(hrefs)).toEqual(new Set(PACK.builds.map((build) => `/bags/${PACK.slug}#v-${build.slug}`)));
    expect(doc.querySelector("[data-count]")?.textContent).toBe("2 bags");
    expect(doc.querySelector(".jump")).toBeNull();
  });

  it("give /bags the types whose pages the site writes, in the brief version too", () => {
    const seen: (readonly string[] | undefined)[] = [];
    const typePagesOf = (files: readonly string[], filler = "") => {
      seen.length = 0;
      assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages(CATALOGUE).filter((page) => files.includes(page.file)),
        renderBody: (page) => {
          if (page.kind === "bags") seen.push(page.typePages);
          return `<main>${page.kind === "bags" && !page.brief ? filler : ""}</main>`;
        },
        css: "p{}",
        headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
        directorySrc: "/assets/bags-abcdefgh.js",
      });
      return [...seen];
    };
    expect(typePagesOf(["bags.html", "backpacks.html"])).toEqual([["backpacks"]]);
    expect(typePagesOf(["bags.html"])).toEqual([[]]);
    expect(typePagesOf(["bags.html", "backpacks.html"], noise(DIRECTORY_BRIEF_BYTES * 2))).toEqual([
      ["backpacks"],
      ["backpacks"],
    ]);
  });
});

describe("the filters", () => {
  const BAGS = [
    bag("a18", 18),
    bag("b24", 24.5, { subStyles: ["travel-pack"] }),
    bag("c30", 30),
    bag("two", 0, {
      builds: [
        { ...LIGHT, slug: "two-s", capacityLitres: 18 },
        { ...LIGHT, slug: "two-l", capacityLitres: 30 },
      ],
    }),
  ];
  const open = (query: string, models: PublicModel[] = BAGS): void => {
    history.replaceState(null, "", `/bags${query}`);
    document.body.innerHTML = markup(models);
    initDirectory(document);
  };
  afterEach(() => {
    document.body.innerHTML = "";
    history.replaceState(null, "", "/");
  });
  const get = (selector: string): HTMLElement => {
    const found = document.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`no ${selector}`);
    return found;
  };
  const shown = () =>
    [...document.querySelectorAll<HTMLElement>("[data-model]")]
      .filter((row) => !row.hidden)
      .map((row) => row.dataset.model);
  const pills = () =>
    [...document.querySelectorAll<HTMLElement>(".facets fieldset")]
      .filter((box) => !box.hidden)
      .flatMap((box) => [...box.querySelectorAll<HTMLElement>("button")])
      .filter((pill) => !pill.hidden);
  const pill = (text: string): HTMLElement => {
    const found = pills().find((button) => button.textContent?.startsWith(text));
    if (!found) throw new Error(`no pill ${text} in ${pills().map((button) => button.textContent)}`);
    return found;
  };
  const apply = () => get("[data-facets-apply]");
  const off = (el: HTMLElement) => el.classList.contains("off");

  const input = (name: string) => get(`#volume-${name}`) as HTMLInputElement;
  const enter = (from: string, to: string) => {
    input("from").value = from;
    input("to").value = to;
    input("to").dispatchEvent(new Event("change"));
  };

  it("counts a bag in two fabrics under each, and once when both are chosen", () => {
    const only = (slug: string, fabrics: Partial<PublicModel["builds"][number]>) =>
      bag(slug, 0, { builds: [{ ...LIGHT, slug: `${slug}-v`, shellFabrics: [], ...fabrics }] });
    open("", [
      only("both", { fabric: "polyester", alsoFabrics: ["nylon"] }),
      only("nylon", { fabric: "nylon" }),
      only("canvas", { fabric: "canvas" }),
    ]);
    get("[data-facets-open]").click();
    const counts = () => ["Canvas", "Nylon", "Polyester"].map((name) => pill(name).textContent);
    const all = ["Canvas (1)", "Nylon (2)", "Polyester (1)"];
    expect(counts()).toEqual(all);
    pill("Polyester").click();
    expect([shown(), get("[data-count]").textContent]).toEqual([["both"], "1 of 3 bags"]);
    pill("Nylon").click();
    expect(location.search).toBe("?fabric=nylon,polyester");
    expect([shown(), get("[data-count]").textContent]).toEqual([["both", "nylon"], "2 of 3 bags"]);
    expect(counts()).toEqual(all);
  });

  it("keeps each original fabric URL and both sub-styles, and matches notes per version", () => {
    const families = ["uhmwpe", "ecopak", "x-pac", "nylon", "polyester", "canvas"] as const;
    const versions = families.map((fabric) => ({ ...LIGHT, slug: fabric, fabric, shellFabrics: [] }));
    const shells = ["ULTRA 200TX", "ALUULA Graflyte", "Axodyne", "DCF", "UltraGrid"].map((style, i) => ({
      ...HEAVY,
      slug: `shell-${i}`,
      shellFabrics: [{ style, family: style }],
    }));
    const mixed = bag("mixed", 30, {
      subStyles: ["daypack", "travel-pack"],
      carryModes: ["hand"],
      builds: [...versions, ...shells],
    });
    const matches = (query: string) => filterModels([mixed], query).flatMap((model) => model.builds.map((b) => b.slug));
    for (const family of families) {
      expect(matches(`?fabric=${family}`)).toEqual(
        family === "uhmwpe" ? [family, ...shells.map((b) => b.slug)] : [family],
      );
    }
    expect(matches("?fabric=ultra&style=daypack&carry=hand&volume=30-34")).toEqual(["shell-0"]);
    expect(matches("?fabric=ultra,graflyte&style=travel-pack")).toEqual(["shell-0", "shell-1"]);
    expect(matches("?fabric=axodyne")).toEqual(["shell-2"]);
    expect(matches("?fabric=dcf")).toEqual(["shell-3"]);
    expect(matches("?fabric=ultra&volume=0-19")).toEqual([]);
  });

  it("applies the ULTRA link only to matching versions and keeps the family available", () => {
    const other = { ...HEAVY, shellFabrics: [{ style: "Axodyne", family: "Axodyne" }] };
    open("?fabric=ultra", [bag("mixed", 0, { builds: [LIGHT, other] }), bag("plain", 0, { builds: [other] })]);
    apply().click();
    expect(shown()).toEqual(["mixed"]);
    expect(
      [...document.querySelectorAll("#bag-mixed li[data-vol]:not([hidden]) > a")].map((a) => a.getAttribute("href")),
    ).toEqual([`/bags/mixed#v-${LIGHT.slug}`]);
    get("[data-facets-open]").click();
    expect(pill("ULTRA").getAttribute("aria-pressed")).toBe("true");
    pill("UHMWPE").click();
    expect(shown()).toEqual(["mixed", "plain"]);
  });

  describe("an address with filters, as the page opens", () => {
    const style = document.createElement("style");
    style.textContent = ":root[data-q] .dir { visibility: hidden; }";
    const root = document.documentElement;
    beforeEach(() => {
      root.dataset.q = "1";
      document.head.append(style);
    });
    afterEach(() => {
      delete root.dataset.q;
      style.remove();
    });
    const applied = () => {
      expect(shown()).toEqual(["a18", "two"]);
      expect(get("[data-count]").textContent).toBe("2 of 4 bags · Volume: largest first");
      expect([off(apply()), off(get("[data-facets-open]"))]).toEqual([true, false]);
      expect(get("#facets").hidden).toBe(true);
      expect(get("[data-facets-open]").getAttribute("aria-expanded")).toBe("false");
      expect([input("from").value, input("to").value]).toEqual(["0", "19"]);
      expect(root.dataset.q).toBeUndefined();
    };

    it("applies them before showing the list, whichever script comes first", async () => {
      open("?volume=0-19&sort=capacity-desc");
      openFiltered(document);
      applied();

      root.dataset.q = "1";
      history.replaceState(null, "", "/bags?volume=0-19&sort=capacity-desc");
      document.body.innerHTML = markup(BAGS);
      openFiltered(document);
      expect(shown()).toHaveLength(4);
      expect(root.dataset.q).toBe("1");
      initDirectory(document);
      await Promise.resolve();
      applied();
    });

    it("shows every bag when no value is valid, and leaves the address", () => {
      open("?fabric=ULTRA!&sort=none");
      openFiltered(document);
      expect(shown()).toHaveLength(4);
      expect(off(apply())).toBe(true);
      expect(get("#facets").hidden).toBe(true);
      expect(root.dataset.q).toBeUndefined();
      expect(location.search).toBe("?fabric=ULTRA!&sort=none");
    });

    it("leaves them to the button once the whole list has been shown", () => {
      style.remove();
      open("?volume=0-19");
      openFiltered(document);
      expect(shown()).toHaveLength(4);
      expect(off(apply())).toBe(false);
      expect(root.dataset.q).toBeUndefined();
      apply().click();
      expect(shown()).toEqual(["a18", "two"]);
    });
  });

  it("keeps one empty live message rendered before and after validation", () => {
    open("");
    get("[data-facets-open]").click();
    const message = get("#volume-error");
    expect(message.hidden).toBe(false);
    expect(message.getAttribute("role")).toBe("status");
    expect(message.textContent).toBe("");
    enter("30", "18");
    expect(get("#volume-error")).toBe(message);
    expect(message.textContent).toBe("From must be no greater than To.");
    enter("", "");
    expect(message.hidden).toBe(false);
    expect(message.textContent).toBe("");
  });

  it("keeps pill and multi-range selections when blank or invalid fields are submitted or erased", () => {
    for (const query of ["", "?volume=10-19,30-34"]) {
      open(query);
      if (query) apply().click();
      else {
        get("[data-facets-open]").click();
        pill("20–24").click();
      }
      const before = { shown: shown(), search: location.search };
      input("from").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
      expect({ shown: shown(), search: location.search }).toEqual(before);
      enter("30", "18");
      expect({ shown: shown(), search: location.search }).toEqual(before);
      enter("", "");
      expect({ shown: shown(), search: location.search }).toEqual(before);
      expect(get("#volume-error").textContent).toBe("");
    }
  });

  it("never prunes shared zero-count ranges when sorting or submitting fields", () => {
    open("?volume=900-910,950-960");
    apply().click();
    const sort = get("select") as HTMLSelectElement;
    sort.value = "weight-asc";
    sort.dispatchEvent(new Event("change"));
    expect(location.search).toBe("?volume=900-910,950-960&sort=weight-asc");
    expect(shown()).toEqual([]);
    enter("", "");
    expect(location.search).toBe("?volume=900-910,950-960&sort=weight-asc");
    expect(shown()).toEqual([]);
  });

  it("clears restored fields before exposing a bare directory", () => {
    history.replaceState(null, "", "/bags");
    document.body.innerHTML = markup(BAGS);
    input("from").value = "27";
    input("to").value = "18";
    initDirectory(document);
    expect([input("from").value, input("to").value]).toEqual(["", ""]);
    expect(shown()).toHaveLength(4);
  });

  it("pre-renders only occupied volume bands, counts bags once, and reuses the buttons on open", () => {
    open("");
    const before = [...document.querySelectorAll("[data-volume]")];
    expect(before.map((el) => el.textContent)).toEqual(["10–19 L (2)", "20–24 L (1)", "30–34 L (2)"]);
    get("[data-facets-open]").click();
    expect([...document.querySelectorAll("[data-volume]")]).toEqual(before);
    get("[data-facets-open]").click();
    get("[data-facets-open]").click();
    expect(document.querySelectorAll("[data-volume]")).toHaveLength(3);
  });

  it("applies typed bounds on change or Enter, replaces pills and keeps focus", () => {
    open("");
    get("[data-facets-open]").click();
    pill("30–34").click();
    input("from").focus();
    input("from").value = "18";
    input("from").dispatchEvent(new Event("input"));
    expect(shown()).toEqual(["c30", "two"]);
    input("to").value = "26";
    input("from").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", cancelable: true }));
    expect(shown()).toEqual(["a18", "b24", "two"]);
    expect(location.search).toBe("?volume=18-26");
    expect(document.activeElement).toBe(input("from"));
    expect(pills().some((el) => el.getAttribute("aria-pressed") === "true")).toBe(false);
    pill("10–19").click();
    expect([input("from").value, input("to").value]).toEqual(["", ""]);
    expect(location.search).toBe("?volume=10-19");
  });

  it("allows either bound blank, both blank to clear, and no matches with Show all", () => {
    open("");
    get("[data-facets-open]").click();
    enter("", "19");
    expect(location.search).toBe("?volume=0-19");
    expect(shown()).toEqual(["a18", "two"]);
    enter("30", "");
    expect(location.search).toBe("?volume=30-");
    expect(shown()).toEqual(["c30", "two"]);
    enter("999", "999");
    expect(shown()).toEqual([]);
    expect(get("[data-count]").textContent).toBe("0 of 4 bags");
    expect(
      [...document.querySelectorAll<HTMLAnchorElement>(".dir-count a")].some(
        (a) => !a.hidden && a.textContent === "Show all",
      ),
    ).toBe(true);
    enter("", "");
    expect(location.search).toBe("");
    expect(shown()).toHaveLength(4);
  });

  it("ties invalid bounds to the fields and leaves the last list and address intact", () => {
    open("");
    get("[data-facets-open]").click();
    enter("18", "26");
    for (const [from, to] of [
      ["27", "18"],
      ["-1", "26"],
      ["1.5", "26"],
      ["0", "1000"],
    ]) {
      enter(from as string, to as string);
      expect(shown()).toEqual(["a18", "b24", "two"]);
      expect(location.search).toBe("?volume=18-26");
      expect(input("from").getAttribute("aria-invalid")).toBe("true");
      expect(input("from").getAttribute("aria-describedby")).toBe("volume-error");
      expect(get("#volume-error").hidden).toBe(false);
    }
    enter("18", "26");
    expect(input("from").hasAttribute("aria-invalid")).toBe(false);
    expect(get("#volume-error").hidden).toBe(false);
    expect(get("#volume-error").textContent).toBe("");
  });

  it("fills single shared ranges including old links, and preserves disjoint shared ranges with blank fields", () => {
    for (const value of ["18-26", "18-", "35-39", "50-"]) {
      open(`?volume=${value}`);
      apply().click();
      expect([input("from").value, input("to").value]).toEqual(value.split("-"));
      expect(location.search).toBe(`?volume=${value}`);
    }
    open("?volume=10-19,25-29");
    apply().click();
    expect([input("from").value, input("to").value]).toEqual(["", ""]);
    expect(location.search).toBe("?volume=10-19,25-29");
    expect(shown()).toEqual(["a18", "two"]);
    enter("18", "26");
    expect(location.search).toBe("?volume=18-26");
  });

  it("clears an occupied preset when another filter leaves it no bag", () => {
    open("");
    get("[data-facets-open]").click();
    pill("10–19").click();
    pill("20–24").click();
    pill("Travel pack").click();
    expect(location.search).toBe("?style=travel-pack&volume=20-24");
    expect(shown()).toEqual(["b24"]);
    expect(pill("20–24").getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-volume="10-19"]')?.getAttribute("aria-pressed")).toBe("false");
  });

  it("applies a shared EDC sling filter across types", () => {
    open("?style=edc-sling", [PACK, ...smallBags]);
    expect(get("#slings a").getAttribute("href")).toBe("/bags/arc");
    expect(get("#pouches a").getAttribute("href")).toBe("/bags/zip");
    apply().click();
    expect(shown()).toEqual(["arc"]);
  });

  const mixed = bag("mixed", 0, {
    builds: [
      { ...HEAVY, capacityLitres: 25, fabric: "nylon", shellFabrics: [] },
      { ...LIGHT, capacityLitres: 18 },
      {
        ...LIGHT,
        slug: "standard",
        shortName: "Standard",
        capacityLitres: 24.5,
        imperialWeight: { ...LIGHT.imperialWeight, pounds: 1.78 },
      },
    ],
  });

  it.each(["?volume=20-24", "?fabric=nylon", "?volume=18-18,25-", "?fabric=ultra&volume=25-", "?style=daypack"])(
    "agrees with the filtered summary for links and volume under %s",
    (query) => {
      open(query, [mixed]);
      apply().click();
      const [model] = filterModels([mixed], query);
      expect(shown()).toEqual(model ? ["mixed"] : []);
      if (!model) return;
      const summary = modelSummary(model);
      expect(
        [...document.querySelectorAll("#bag-mixed li:not([hidden]) a")].map((a) => a.getAttribute("href")),
      ).toEqual(summary.versions.map((b) => `/bags/mixed#v-${b.slug}`));
      const [low, high] = valuesOf(summary.capacity) ?? [];
      expect(get("#bag-mixed .litres").textContent).toBe(`${low === high ? low : `${low}–${high}`} L`);
    },
  );

  it.each(["?fabric=nylon", "?fabric=nylon,x-pac", "?style=daypack", "?volume=19-,0-9", "?fabric=ultra"])(
    "picks the same figures as filterModels then modelSummary for %s",
    (query) => {
      const pack = bag("city", 0, {
        builds: [
          { ...LIGHT, slug: "nylon", fabric: "nylon", shellFabrics: [], weightGrams: 1100, listPrice: null },
          {
            ...LIGHT,
            slug: "x-pac",
            fabric: "x-pac",
            shellFabrics: [],
            weightGrams: 1000,
            listPrice: { amount: 100, currency: "USD" },
          },
          { ...LIGHT, slug: "ultra", weightGrams: 960, gramsPerLitre: 32.1 },
        ],
      });
      open(query, [pack]);
      apply().click();
      const el = get("#bag-city");
      const links = [...el.querySelectorAll<HTMLElement>("li[data-vol]")];
      const slugOf = (link: HTMLElement) => link.querySelector("a")?.getAttribute("href")?.split("#v-")[1] ?? "";
      const row = { el, versions: links.map((link) => ({ slug: slugOf(link), vol: link.dataset.vol ?? "" })) };
      const pick = selection(
        row,
        links.map((link) => !link.hidden),
        parse(query),
      )?.[0];
      const [model] = filterModels([pack], query);
      if (!model) throw new Error("expected a matching bag");
      const first = modelSummary(model).versions[0];
      expect(pick?.[0]).toBe(first.slug);
      expect(selectedValue(pick, "weight-desc", "")).toBe(String(first.weightGrams));
      expect(selectedValue(pick, "price-asc", "100")).toBe(String(first.listPrice?.amount ?? ""));
      expect(selectedValue(pick, "gpl-asc", "")).toBe(String(first.gramsPerLitre));
    },
  );

  it("shows independent matching pounds and grams and restores both on clear", () => {
    open("?volume=20-", [mixed]);
    apply().click();
    const facts = () => [".litres", ".u-m", ".u-i"].map((selector) => get(`#bag-mixed ${selector}`).textContent);
    expect(facts()).toEqual(["24.5–25 L", "812–1 234 g", "1.78–2.7 lb"]);
    enter("25", "");
    expect(facts()).toEqual(["25 L", "1 234 g", "2.7 lb"]);
    enter("", "");
    expect(facts()).toEqual(["18–25 L", "812–1 234 g", "1.78–2.7 lb"]);
  });

  it("keeps a figure's decimals whole when it draws them again", () => {
    const fine = bag("fine", 0, { builds: [{ ...LIGHT, capacityLitres: 18.1234 }, HEAVY] });
    open("?style=daypack", [fine]);
    const litres = () => get("#bag-fine .litres").textContent;
    const built = litres();
    expect(built).toContain("18.1234");
    enter("18", "");
    expect(litres()).toBe(built);
  });

  it("sorts by the summary's first matching version even when all pass", () => {
    open("?style=daypack&sort=capacity-desc", [mixed, bag("mid", 24.8), bag("low", 22)]);
    apply().click();
    expect(shown()).toEqual(["mid", "mixed", "low"]);
  });

  it("uses the first published label at a tied upper pound endpoint", () => {
    const tied = bag("tied", 0, {
      builds: [
        LIGHT,
        HEAVY,
        { ...HEAVY, slug: "last", weightGrams: 1240, imperialWeight: { ...HEAVY.imperialWeight, converted: true } },
      ],
    });
    open("?style=daypack", [tied]);
    apply().click();
    expect(get("#bag-tied .u-i").textContent).toBe("1.79–2.7 lb");
  });

  it("checks version identity on the first filter only and reuses its figures", () => {
    open("", [mixed]);
    const el = get("#bag-mixed");
    const versions = modelSummary(mixed).versions.map((b) => ({ slug: b.slug, vol: String(b.capacityLitres) }));
    const row = { el, versions };
    const mask = [true, true, true];
    const state = parse("?maker=second-maker");
    versions.reverse();
    expect(selection(row, mask, parse("?sort=weight-desc"))).toBeUndefined();
    expect(() => selection(row, mask, state)).toThrow("Version order mismatch");
    versions.reverse();
    expect(selection(row, mask, state)?.[0]?.[0]).toBe("standard");
    delete el.dataset.figures;
    expect(selection(row, [false, true, false], state)?.[0]?.[0]).toBe(LIGHT.slug);
  });

  it("sorts a whole bag of several versions by the values a bag of one carries", () => {
    const unpriced = bag("unpriced", 0, {
      builds: [
        { ...HEAVY, listPrice: null },
        { ...LIGHT, listPrice: null },
      ],
    });
    const partly = bag("partly", 0, { builds: [HEAVY, { ...LIGHT, listPrice: null }] });
    const alike = bag("alike", 0, { builds: [LIGHT, { ...LIGHT, slug: "alike-other" }] });
    for (const model of [mixed, PACK, unpriced, partly, alike]) {
      const { versions } = modelSummary(model);
      const keys = cardKeys(model);
      const el = document.createElement("li");
      el.dataset.figures = figuresText(model, (b) => fabricGrade(b) || formatFabric(b.fabric));
      const row = { el, versions: versions.map((b) => ({ slug: b.slug, vol: versionTokens(b).vol })) };
      const { price } = keys;
      expect(Object.fromEntries(Object.keys(SORT).map((sort) => [sort, bagValue(row, sort)])), model.slug).toEqual({
        "weight-asc": String(keys.weight[0]),
        "weight-desc": String(keys.weight[1]),
        "capacity-asc": String(keys.capacity?.[0] ?? ""),
        "capacity-desc": String(keys.capacity?.[1] ?? ""),
        "price-asc": price ? String(price[0]) : "",
        "gpl-asc": String(keys.gramsPerLitre?.[0] ?? ""),
        "maker-asc": undefined,
        "fabric-asc": keys.fabricSort,
      });
    }
    expect(bagValue({ el: document.createElement("li"), versions: [] }, "weight-asc")).toBeUndefined();
  });

  it("refuses text that would be read as another figure or version", () => {
    expect(() => figuresText(mixed, () => "nylon; canvas")).toThrow("a figure's text holds ; or |");
    expect(() => figuresText(mixed, () => "nylon|canvas")).toThrow("a figure's text holds ; or |");
  });

  it("leave the list as built until a shared link is applied", () => {
    open("?volume=16-19&sort=capacity-desc");
    expect(shown()).toEqual(["a18", "b24", "c30", "two"]);
    expect([off(apply()), off(get("[data-facets-open]"))]).toEqual([false, true]);
    apply().click();
    expect(shown()).toEqual(["a18", "two"]);
    expect([off(apply()), off(get("[data-facets-open]"))]).toEqual([true, false]);
    expect(document.activeElement).toBe(get("[data-facets-open]"));
    expect(get("[data-count]").textContent).toBe("2 of 4 bags · Volume: largest first");
    expect(location.search).toBe("?volume=16-19&sort=capacity-desc");
  });

  it("offer no shared state for a query that chooses nothing", () => {
    for (const query of ["", "?utm=x", "?volume=x", "?sort=constructor", "?maker=x", "?sort=fabric-asc"]) {
      open(query);
      expect([off(apply()), off(get("[data-facets-open]"))], query).toEqual([true, false]);
    }
  });

  it("read a value named like a property of every object as one no bag has", () => {
    for (const query of ["?fabric=constructor,x", "?style=constructor", "?carry=__proto__,toString"]) {
      open(query);
      expect(get("[data-facets]").hidden, query).toBe(false);
      apply().click();
      expect(shown(), query).toEqual([]);
      expect(get("[data-facets-open]").getAttribute("aria-expanded"), query).toBe("true");
    }
  });

  it("apply a link as long as one may be, whose unknown values match nothing", () => {
    const values = Array.from({ length: 24 }, (_, i) => String(i).padStart(39, "a"));
    const query = `?style=daypack&fabric=${values.join()}`;
    expect(query).toHaveLength(981);
    open(query);
    apply().click();
    expect(shown()).toEqual([]);
    expect(location.search).not.toBe("");
  });

  it("offer the whole list only while a filter hides some of it", () => {
    const showAll = () =>
      [...document.querySelectorAll<HTMLElement>(".dir-count a")].some(
        (a) => !a.hidden && a.textContent === "Show all",
      );
    for (const [query, offered] of [
      ["?sort=weight-asc", false],
      ["?volume=0-99", false],
      ["?volume=0-20", true],
      ["?style=travel-pack", true],
    ] as const) {
      open(query);
      apply().click();
      expect(showAll(), query).toBe(offered);
    }
    open("?volume=18-18", [BAGS[0] as PublicModel, BAGS[3] as PublicModel]);
    apply().click();
    expect([shown().length, showAll()]).toEqual([2, true]);
  });

  it("hide the jump link to a section they hide, and bring it back", () => {
    open("?style=travel-pack", [...BAGS, bag("tote", 12, { category: "tote", subStyles: [] })]);
    const jumps = () =>
      [...document.querySelectorAll<HTMLElement>(".jump li")].filter((li) => !li.hidden).map((li) => li.textContent);
    expect(jumps()).toEqual(["Backpacks", "Totes"]);
    apply().click();
    expect(jumps()).toEqual(["Backpacks"]);
    pill("Travel pack").click();
    expect(jumps()).toEqual(["Backpacks", "Totes"]);
  });

  it("hide the versions that do not match in a bag that shows", () => {
    open("?volume=28-32");
    apply().click();
    expect(shown()).toEqual(["c30", "two"]);
    const versions = [...document.querySelectorAll<HTMLElement>("#bag-two li")];
    expect(versions.filter((version) => !version.hidden).map((version) => version.dataset.vol)).toEqual(["30"]);
  });

  it("put a whole-litre range's fractions in the band they start in", () => {
    open("?volume=24-24");
    apply().click();
    expect(shown()).toEqual(["b24"]);
  });

  it("count what each choice would show under the other filters, and keep a chosen one that shows nothing", () => {
    open("");
    get("[data-facets-open]").click();
    expect(pills().map((button) => button.textContent)).toEqual(
      expect.arrayContaining(["Daypack (3)", "Travel pack (1)"]),
    );
    pill("Travel pack").click();
    expect(shown()).toEqual(["b24"]);
    expect(location.search).toBe("?style=travel-pack");
    expect(pills().some((button) => button.textContent?.startsWith("16"))).toBe(false);
    pill("Daypack").click();
    expect(shown()).toHaveLength(4);
    pill("Daypack").click();
    pill("Travel pack").click();
    expect([shown().length, location.search]).toEqual([4, ""]);
  });

  it("leave out a filter whose choices narrow nothing, unless a link chose one", () => {
    const one = [bag("a18", 18), bag("b18", 18)];
    open("", one);
    get("[data-facets-open]").click();
    expect(pills()).toEqual([]);
    open("?style=tote&volume=0-5", one);
    apply().click();
    expect(shown()).toEqual([]);
    expect(get("[data-group]").hidden).toBe(true);
    expect(pills().map((button) => button.getAttribute("aria-pressed"))).toEqual(["true"]);
    expect([input("from").value, input("to").value]).toEqual(["0", "5"]);
    expect(location.search).toBe("?style=tote&volume=0-5");
  });

  it("offer a sort a link asks for, and go back to the page's order", () => {
    open("?maker=x&build=unknown&sort=capacity-desc");
    apply().click();
    expect(location.search).toBe("?sort=capacity-desc");
    expect(shown()).toEqual(["c30", "two", "b24", "a18"]);
    expect([...document.querySelectorAll("select option")].map((o) => o.getAttribute("value"))).toEqual([
      "",
      "weight-asc",
      "weight-desc",
      "capacity-asc",
      "capacity-desc",
      "price-asc",
      "gpl-asc",
    ]);
    open("?sort=price-asc");
    apply().click();
    const select = get("select") as HTMLSelectElement;
    expect(select.value).toBe("price-asc");
    select.value = "capacity-desc";
    select.dispatchEvent(new Event("change"));
    expect(shown()).toEqual(["c30", "two", "b24", "a18"]);
    select.value = "";
    select.dispatchEvent(new Event("change"));
    expect(shown()).toEqual(["a18", "b24", "c30", "two"]);
    expect([get("[data-count]").textContent, location.search]).toEqual(["4 bags", ""]);
  });

  it("link the bag an address names while the list leaves it out, and the whole list", () => {
    open("?style=travel-pack#bag-a18");
    apply().click();
    const links = [...document.querySelectorAll<HTMLAnchorElement>(".dir-count a")].filter((link) => !link.hidden);
    expect(links.map((link) => link.getAttribute("href")?.replace(/^https?:\/\/[^/]+/, ""))).toEqual(
      expect.arrayContaining(["/bags", "/bags/a18"]),
    );
    expect(links).toHaveLength(2);
    pill("Travel pack").click();
    expect([...document.querySelectorAll<HTMLElement>(".dir-count a")].every((link) => link.hidden)).toBe(true);
  });
});

it("keeps combined addresses disjoint and numbers a list from its 21st bag", () => {
  const sling = bag("small", 3, { category: "sling" });
  const tote = bag("canvas", 8, { category: "tote" });
  const groups = [
    { types: ["sling", "crossbody"], title: "Small", scale: "slings" },
    { types: ["tote", "duffel"], title: "Large", scale: "slings" },
  ] as const;
  expect(combinedListings([sling, tote], groups).map((g) => g.path)).toEqual(["/slings", "/totes"]);
  expect(() => combinedListings([], [...groups, groups[0]])).toThrow(/claim sling/);
  expect(combinedListings([bag("cross", 4, { category: "crossbody" })])).toEqual([]);
  const twenty = Array.from({ length: 20 }, (_, i) => ({ ...sling, slug: `sling-${i}` }));
  expect(combinedListings(twenty)[0]?.models).toHaveLength(20);
  const files = (models: PublicModel[]) =>
    sitePages({ ...CATALOGUE, models })
      .map(({ file }) => file)
      .filter((file) => file.startsWith("slings"));
  expect(files(twenty)).toEqual(["slings.html"]);
  expect(files([...twenty, sling])).toEqual(["slings.html", "slings/page/2.html", "slings/compare.html"]);
  // Both the build and the deploy's allow-list name the lists outright, so a new group fails here first.
  for (const { path } of combinedListings(TYPE_GROUPS.map(({ types }) => bag(types[0], 3, { category: types[0] }))))
    for (const page of ["page/2", "compare"]) {
      expect(`${path.slice(1)}/${page}.html`).toMatch(BACKPACK_FALLBACK_FILE);
      expect(allowListRow(`${path.slice(1)}/${page}.html`)).toBeDefined();
    }
  expect(shortAddressRules([sling], [], ["slings.html"])).toBe(
    "/crossbodies /slings#type=crossbody 302\n/crossbodies/ /slings#type=crossbody 302\n" +
      "/hip-packs /slings#type=hip-pack 302\n/hip-packs/ /slings#type=hip-pack 302\n",
  );
});
