import { resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { CARDS_IN_HTML, isBackpack, LATER_CSS, laterFiles, laterPath, readMarkup } from "../build/later-cards.ts";
import { assembleSite, sitePages } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import { backpackFallbacks } from "../src/routes.ts";
import { bootScript, footerBootScript } from "../src/scripts/boot.ts";
import { buildCards } from "../src/scripts/card-tree.ts";
import { numberedPages } from "../src/scripts/numbered.ts";
import { CATALOGUE } from "./fixtures.ts";
import { largeDrawings, largeList } from "./large.ts";

let render: Awaited<ReturnType<typeof loadRenderer>>["render"];
beforeAll(async () => {
  ({ render } = await loadRenderer(`${resolve(import.meta.dirname, "..")}/`));
}, 30_000);

const page = (count: number) => {
  const models = largeList(count);
  return {
    kind: "backpacks" as const,
    models,
    drawings: largeDrawings(models),
    references: CATALOGUE.references,
  };
};
const parsed = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};
const cardsOf = (html: string) => [...parsed(html).querySelectorAll(".cards > .card")];

const plain = (node: Node): unknown =>
  node instanceof Element
    ? [
        node.namespaceURI,
        node.localName,
        Object.fromEntries([...node.attributes].map(({ name, value }) => [name, value])),
        [...node.childNodes].map(plain),
      ]
    : node.textContent;

describe("cards as data", () => {
  it("builds the last cards exactly as the page renders them", () => {
    const count = 30;
    const html = render(page(count));
    const { build, files } = laterFiles(html);
    const { cards, build: named } = JSON.parse(files.get(laterPath("data", build)) ?? "") as {
      build: string;
      cards: unknown[];
    };
    expect(named).toBe(build);
    const made = buildCards(document, cards);
    const whole = cardsOf(html).slice(CARDS_IN_HTML);
    expect(made).toHaveLength(count - CARDS_IN_HTML);
    made.forEach((card, i) => {
      expect(plain(card)).toEqual(plain(whole[i] as Element));
    });
  });

  it("stops the build when a card does not begin as the browser expects", () => {
    const html = render(page(30));
    const other = html.replace(/<li class="card" id="([^"]*)"/g, '<li id="$1" class="card"');
    expect(other).not.toBe(html);
    expect(() => laterFiles(other)).toThrow("a card does not begin with");
  });

  it("gives the filters the same tokens and volumes as the cards", () => {
    const html = render(page(30));
    const { build, files } = laterFiles(html);
    const { rows } = JSON.parse(files.get(laterPath("index", build)) ?? "") as {
      rows: [string, string, [string, string, string][]][];
    };
    cardsOf(html)
      .slice(CARDS_IN_HTML)
      .forEach((card, i) => {
        const inner = [...card.querySelectorAll("[data-vol]")];
        const own = inner.length > 0 ? inner : [card];
        expect(rows[i]?.[0]).toBe(card.getAttribute("data-model"));
        expect(rows[i]?.[1]).toBe(card.getAttribute("data-t"));
        expect(rows[i]?.[1]).toMatch(/mexample-maker-[a-z] b(structured|packable|ultralight)/);
        const versions = card.getAttribute("data-figures")?.split(";");
        // The fabric sort reads a bag's fabric, or each version's.
        expect(versions?.map((version) => version.split("|")[4]) ?? [card.getAttribute("data-fabric-sort")]).toEqual(
          own.map(() => expect.stringMatching(/./)),
        );
        expect(rows[i]?.[2]).toEqual(
          own.map((el, n) => [
            card
              .querySelector(el === card ? ".bp > .more a" : `.bp[data-bp="${n + 1}"] > .more a`)
              ?.getAttribute("href")
              ?.split("#v-")[1],
            el === card ? "" : el.getAttribute("data-t"),
            el.getAttribute("data-vol"),
          ]),
        );
      });
  });

  it("builds a later card with the size its bag expands to, and gives the filters the smaller one", () => {
    const list = page(21);
    const last = list.models.at(-1);
    const build = last?.builds[0];
    if (!last || !build) throw new Error("No later bag");
    const source = { name: "Example Maker", url: "https://www.example.com/products/light", checked: "2026-12-24" };
    list.models.splice(-1, 1, { ...last, builds: [{ ...build, expandsTo: { litres: 65, source } }] });
    const { build: name, files } = laterFiles(render(list));
    const read = (kind: "index" | "data") => JSON.parse(files.get(laterPath(kind, name)) ?? "");
    const [card] = buildCards(document, read("data").cards);
    expect(card?.querySelector(".specs dd")?.textContent?.replace(/\s+/g, " ")).toBe("40 L expands to 65 L");
    expect(read("index").rows[0][2].map((version: string[]) => version[2])).toEqual(["40"]);
  });

  it("names the files by what they hold, so a changed card has a new name", () => {
    const html = render(page(21));
    expect(laterFiles(html).build).toBe(laterFiles(html).build);
    expect(laterFiles(html.replaceAll("Synthetic Pack 21", "Synthetic Pack X")).build).not.toBe(laterFiles(html).build);
  });

  it.each([
    ["a script", "<li><script>1</script></li>", /may not hold <script>/],
    ["an event handler", '<li onclick="x()"></li>', /may not hold the attribute onclick/],
    ["inline style", '<li style="top:0"></li>', /may not hold the attribute style/],
    ["a script address", '<li><a href="javascript:x()"></a></li>', /may not hold href=/],
    ["another host without a scheme", '<li><a href="//example.com"></a></li>', /may not hold href=/],
    ["an unknown character reference", "<li>&nbsp;</li>", /unknown character reference/],
    ["a tag left open", "<li><div></div>", /not closed/],
    ["tags crossed", "<li><div></li></div>", /closes <div>/],
    ["a comment", "<li><!--x--></li>", /unreadable/],
    ["text outside a card", "x", /may not hold/],
  ])("refuses %s in a card", (_, html, message) => {
    expect(() => readMarkup(html)).toThrow(message);
  });

  it("makes nothing from a tree outside the list of what a card may hold", () => {
    const [good] = readMarkup('<li id="bag-a"><a href="/bags/a">A</a></li>');
    expect(buildCards(document, [good])).toHaveLength(1);
    const button = ["li", { id: "bag-b" }, ["button", { title: "x" }, "B"]];
    expect(() => buildCards(document, [good, button])).toThrow(/may not hold <button>/);
  });
});

describe("the page of a large list", () => {
  const styles = "p{}";
  const pagesOf = (count: number) => {
    const { models, drawings } = page(count);
    return sitePages({ ...CATALOGUE, models }, drawings).filter(
      ({ page }) => page.kind === "backpacks" && !page.fabric,
    );
  };
  const site = (
    count: number,
    options: { directorySrc?: string; largeListSrc?: string; pages?: ReturnType<typeof pagesOf> } = {},
  ) =>
    assembleSite({
      testWithoutBagSheet: true,
      pages: pagesOf(count),
      renderBody: render,
      css: styles,
      headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
      directorySrc: "/assets/bags-abcdefgh.js",
      largeListSrc: "/assets/large-list-abcdefgh.js",
      ...options,
    } as Parameters<typeof assembleSite>[0]).files;

  it("is whole, with no data files and the short list's script, at 20 bags", () => {
    const files = site(20);
    const html = files.get("backpacks.html") ?? "";
    expect([...files.keys()].filter((file) => file.endsWith(".json"))).toEqual([]);
    expect(html).toContain("/assets/bags-abcdefgh.js");
    expect(html).not.toContain("data-later");
    expect(cardsOf(html)).toHaveLength(20);
    expect(cardsOf(html).every((card) => card.hasAttribute("data-model"))).toBe(true);
  });

  it("holds 20 full cards and a link to each later bag, with the table on its own page", () => {
    const count = 30;
    const files = site(count);
    const html = files.get("backpacks.html") ?? "";
    const root = parsed(html);
    const slugs = largeList(count).map(({ slug }) => slug);
    expect(cardsOf(html).map((card) => card.getAttribute("data-model"))).toEqual(slugs.slice(0, 20));
    expect([...root.querySelectorAll("[data-other] a")].map((link) => link.getAttribute("href"))).toEqual(
      slugs.slice(20).map((slug) => `/bags/${slug}`),
    );
    const build = root.querySelector("[data-later]")?.getAttribute("data-later") ?? "";
    expect(build).toMatch(/^[0-9a-f]{8}$/);
    for (const kind of ["index", "data"] as const)
      expect(JSON.parse(files.get(laterPath(kind, build)) ?? "").build).toBe(build);
    expect(html).toContain("/assets/large-list-abcdefgh.js");
    expect(html).not.toContain("/assets/bags-abcdefgh.js");
    expect(root.querySelector("table")).toBeNull();
    const compare = parsed(files.get("backpacks/compare.html") ?? "");
    expect(compare.querySelectorAll(".table-scroll tbody tr[data-model]")).toHaveLength(count);
  });

  it("publishes a second page only for the list that needs it, with all versions compared", () => {
    const { models, drawings } = page(21);
    // Keep /bags distinct so the backpack list is its own canonical page.
    const [original] = CATALOGUE.models;
    if (!original) throw new Error("no fixture");
    const weekender = { ...original, slug: "example-weekender", category: "weekender" as const };
    const pages = sitePages({ ...CATALOGUE, models: [...models, weekender] }, drawings).filter(
      ({ page }) => page.kind === "backpacks",
    );
    const build = (specs: typeof pages) =>
      assembleSite({
        testWithoutBagSheet: true,
        pages: specs,
        images: new Map([["backpacks.html", { file: "assets/og-123456789abc.png", alt: "Backpacks" }]]),
        renderBody: render,
        css: styles,
        headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
      }).files;
    const files = build(pages);
    expect(files.get("_headers")).toContain("script-src 'none'");
    expect([...files.keys()].filter((f) => f.endsWith(".html")).sort((a, b) => a.localeCompare(b))).toEqual([
      "backpacks.html",
      "backpacks/compare.html",
      "backpacks/nylon.html",
      "backpacks/page/2.html",
      "backpacks/uhmwpe.html",
    ]);
    const second = files.get("backpacks/page/2.html") ?? "";
    expect(cardsOf(second).map(plain)).toEqual(
      cardsOf(render(page(21)))
        .slice(20)
        .map(plain),
    );
    const first = files.get("backpacks.html") ?? "";
    const compare = files.get("backpacks/compare.html") ?? "";
    const names = [...parsed(compare).querySelectorAll("tbody tr[data-model] th")].map((name) => name.textContent);
    expect(names).toEqual(
      models.map(({ name, builds }) => `${name}${builds.length > 1 ? ` ${builds.length} versions` : ""}`),
    );
    for (const file of ["backpacks/page/2.html", "backpacks/compare.html"]) {
      expect(first).toContain(`href="/${file.slice(0, -5)}"`);
      const fallback = files.get(file);
      const path = file.endsWith("compare.html") ? "/backpacks" : "/backpacks/page/2";
      expect(fallback).toContain(`<link rel="canonical" href="https://carryjournal.com${path}">`);
      expect(fallback).toContain(
        '<meta property="og:image" content="https://carryjournal.com/assets/og-123456789abc.png">',
      );
      expect(() => build(pages.filter((spec) => spec.file !== file))).toThrow(/before the 21st/);
    }
  });

  it.each([false, true])(
    "puts a one-card second page on the same listing scripts as page 1, never bag-controls (all UHMWPE: %s)",
    (allUltra) => {
      const { models, drawings } = page(21);
      if (allUltra) for (const model of models) for (const build of model.builds) build.fabric = "uhmwpe";
      const bagSrc = "/assets/bag-controls-AbCdEf12.js";
      const listingSrc = "/assets/listing-controls-AbCdEf12.js";
      const homeSrc = "/assets/home-controls-AbCdEf12.js";
      const themeSrc = "/assets/controls-AbCdEf12.js";
      const largeListSrc = "/assets/large-list-AbCdEf12.js";
      const directorySrc = "/assets/bags-AbCdEf12.js";
      const files = assembleSite({
        testWithoutBagSheet: true,
        pages: sitePages({ ...CATALOGUE, models }, drawings),
        renderBody: render,
        css: styles,
        headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
        inlineScript: bootScript(bagSrc),
        homeScript: bootScript(homeSrc),
        listingScript: bootScript(listingSrc),
        themeScript: footerBootScript(themeSrc),
        scriptSrc: bagSrc,
        homeScriptSrc: homeSrc,
        listingScriptSrc: listingSrc,
        themeScriptSrc: themeSrc,
        directorySrc,
        largeListSrc,
      }).files;
      const first = files.get("backpacks.html") ?? "";
      const second = files.get("backpacks/page/2.html") ?? "";
      expect(cardsOf(second)).toHaveLength(1);
      expect(second).toContain(listingSrc);
      expect(second).toContain(largeListSrc);
      expect(second).not.toContain(bagSrc);
      expect(first).toContain(listingSrc);
      expect(first).toContain(largeListSrc);
      if (!allUltra) return;
      const filtered = files.get("backpacks/uhmwpe/page/2.html") ?? "";
      expect(cardsOf(filtered)).toHaveLength(1);
      expect(filtered).toContain(listingSrc);
      expect(filtered).toContain(largeListSrc);
      expect(filtered).not.toContain(bagSrc);
    },
  );

  // Placing the chart's names and compressing each page take most of a build, so the build is not in the test's time.
  const partition = (count: number) => {
    const fixture = page(count);
    const { models, drawings } = fixture;
    const pages = sitePages({ ...CATALOGUE, models }, drawings).filter(
      ({ page }) => page.kind === "backpacks" && !page.fabric,
    );
    const listing =
      "p{}@supports (--comparison: 1){.sticky{position:sticky}}@supports (--catalogue: 1){.chart{display:block}}";
    const files = assembleSite({
      testWithoutBagSheet: true,
      pages,
      largeListCss: listing + LATER_CSS,
      compareCss: listing,
      headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
      renderBody: render,
      css: styles,
    }).files;
    return { models, files, whole: render(fixture) };
  };
  const partitions = new Map<number, ReturnType<typeof partition>>();
  beforeAll(() => {
    for (const count of [21, 30, 61]) partitions.set(count, partition(count));
  }, 30_000);

  it.each([
    [21, [20, 1]],
    [30, [20, 10]],
    [61, [20, 20, 20, 1]],
  ] as const)("partitions %i backpacks between HTML and later data", (count, sizes) => {
    const built = partitions.get(count);
    if (!built) throw new Error(`no build of ${count} backpacks`);
    const { models, files, whole } = built;
    const compare = files.get("backpacks/compare.html") ?? "";
    expect(compare).toContain("<style>p{}.sticky{position:sticky}</style>");
    expect(
      [...parsed(compare).querySelectorAll('main a[href^="/backpacks"]')]
        .filter((el) => el.textContent?.startsWith("Page "))
        .map((el) => [el.textContent, el.getAttribute("href")]),
    ).toEqual(sizes.map((_, i) => [`Page ${i + 1}`, i === 0 ? "/backpacks" : `/backpacks/page/${i + 1}`]));
    const first = parsed(whole).querySelector("#map");
    const ids = models.map((model) => model.slug);
    expect(backpackFallbacks(count)).toEqual([...sizes.slice(1).map((_, i) => `page/${i + 2}`), "compare"]);
    sizes.forEach((size, i) => {
      const start = i * 20;
      const path = i === 0 ? "backpacks" : `backpacks/page/${i + 1}`;
      const html = files.get(`${path}.html`) ?? "";
      const root = parsed(html);
      const css = root.querySelector("style")?.textContent;
      expect(css).toContain(".chart{display:block}");
      expect(css).not.toContain(".sticky");
      expect(css).toContain("[data-later-load]");
      expect([...root.querySelectorAll(".cards > .card")].map((el) => el.getAttribute("data-model"))).toEqual(
        ids.slice(start, start + size),
      );
      const away = ids.filter((_, j) => j < start || j >= start + size);
      const later = laterFiles(whole, start);
      const index = laterPath("index", later.build);
      expect(files.get(index)).toEqual(later.files.get(index));
      expect(JSON.parse(files.get(index) ?? "").rows.map(([slug]: string[]) => slug)).toEqual(away);
      expect(
        JSON.parse(files.get(laterPath("data", later.build)) ?? "").cards.map(
          ([, attrs]: [string, Record<string, string>]) => attrs["data-model"],
        ),
      ).toEqual(away);
      if (i > 0) expect(html).toContain(`<link rel="canonical" href="https://carryjournal.com/${path}">`);
      expect(root.querySelector("[data-other]")?.getAttribute("aria-label")).toBe("Backpacks on other pages");
      expect([...root.querySelectorAll("[data-pages] a:not(#table)")].map((el) => el.textContent?.trim())).toEqual(
        sizes.map((_, n) => `Page ${n + 1}`),
      );
      expect(root.querySelector("[data-pages] [aria-current=page]")?.textContent?.trim()).toBe(`Page ${i + 1}`);
      expect(root.querySelector("[data-other] a")?.textContent).toContain(models[i === 0 ? 20 : 0]?.brand);
      const section = root.querySelector("#map");
      expect(section?.querySelector("h2")?.outerHTML).toBe(first?.querySelector("h2")?.outerHTML);
      expect(root.querySelector('.jump-sections a[href="#map"]')?.textContent).toBe("Chart");
      if (i === 0) expect(section?.outerHTML).toBe(first?.outerHTML);
      else {
        expect(section?.querySelector("svg, .legend")).toBeNull();
        expect(
          [...(section?.querySelectorAll("a") ?? [])].map((el) => [el.textContent, el.getAttribute("href")]),
        ).toEqual([["Chart on page 1", "/backpacks#map"]]);
      }
    });
  });

  it("keeps the UHMWPE chart on page 1, with a link to it from later pages", () => {
    const { models, drawings } = page(31);
    for (const model of models) for (const build of model.builds) build.fabric = "uhmwpe";
    const links = sitePages({ ...CATALOGUE, models }, drawings).flatMap(({ page }) =>
      page.kind === "backpacks" && page.fabric && page.fallback !== "compare"
        ? [parsed(render(page)).querySelector("#map [data-chart]")?.getAttribute("href")]
        : [],
    );
    expect(links).toEqual([undefined, "/backpacks/uhmwpe#map"]);
  });

  it("rejects a final page missing its only full card", () => {
    const { models, drawings } = page(61);
    const pages = sitePages({ ...CATALOGUE, models }, drawings)
      .filter(({ page }) => page.kind === "backpacks" && !page.fabric)
      // The final page first, so the build stops there instead of after it has built every other page.
      .sort((a, b) => Number(b.file.endsWith("page/4.html")) - Number(a.file.endsWith("page/4.html")));
    expect(() =>
      assembleSite({
        testWithoutBagSheet: true,
        pages,
        headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
        css: styles,
        renderBody(spec) {
          const html = render(spec);
          return spec.kind === "backpacks" && spec.fallback === "page/4" && spec.later
            ? html.replace('<li class="card"', '<li class="missing"')
            : html;
        },
      }),
    ).toThrow(/page\/4.html: expected 1 full cards, got 0/);
  });

  it("hides off-page links immediately, clamps pages and locates bag fragments in match order", () => {
    document.body.innerHTML =
      '<ol></ol><nav data-pages><a href="/backpacks">Page 1</a></nav><ul data-other><li id="bag-away"></li></ul>';
    const list = document.querySelector("ol");
    if (!list) throw new Error("missing list");
    const pager = numberedPages(document, list);
    if (!pager) throw new Error("missing pager");
    try {
      expect(document.querySelector<HTMLElement>("[data-other]")?.hidden).toBe(true);
      const rows = Array.from({ length: 61 }, (_, i) => {
        const el = document.createElement("li");
        el.id = `bag-${i + 1}`;
        return { el };
      });
      const draw = (count: number, id = "") => {
        pager.wanted = { ...pager.wanted, n: 4, id };
        pager.draw(
          rows,
          (el) => ({ el }),
          rows
            .slice(0, count)
            .map((_, i) => i)
            .reverse(),
          "",
        );
        return [...list.children].map((el) => el.id);
      };
      expect(draw(20)).toHaveLength(20);
      expect(location.pathname).toBe("/backpacks");
      expect(draw(21)).toEqual(["bag-1"]);
      expect(location.pathname).toBe("/backpacks/page/2");
      expect(draw(30)).toEqual(Array.from({ length: 10 }, (_, i) => `bag-${10 - i}`));
      expect(location.pathname).toBe("/backpacks/page/2");
      expect(draw(61, "bag-42").at(-1)).toBe("bag-42");
      expect(location.pathname).toBe("/backpacks");
      expect(draw(61, "bag-41")[0]).toBe("bag-41");
      expect(location.pathname).toBe("/backpacks/page/2");
      expect(draw(61, "bag-1")).toEqual(["bag-1"]);
      expect(location.pathname).toBe("/backpacks/page/4");
    } finally {
      document.body.replaceChildren();
      history.replaceState(null, "", "/");
    }
  });

  it("stops the build when a large list has no script for its later cards", () => {
    expect(() => site(21, { largeListSrc: undefined as never })).toThrow(/needs its own script/);
  });

  it("stops a build that holds 21 backpacks on one page", () => {
    const [spec] = pagesOf(20);
    if (!spec) throw new Error("no /backpacks page");
    expect(() => site(21, { pages: [{ ...spec, page: page(21) }] })).toThrow(/before the 21st/);
  });
});

it("counts only the backpacks `/backpacks` lists", () => {
  const [pack] = largeList(1);
  if (!pack) throw new Error("no fixture");
  expect(isBackpack(pack)).toBe(true);
  expect(isBackpack({ ...pack, builds: [] })).toBe(false);
  expect(isBackpack({ ...pack, category: "tote" })).toBe(false);
});
