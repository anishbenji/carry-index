import { resolve } from "node:path";
import type { PublicModel } from "@cj/schema";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LATER_CSS } from "../build/later-cards.ts";
import { crawlerFiles } from "../build/notes.ts";
import { assembleSite, sitePages } from "../build/site.ts";
import { loadRenderer } from "../build/static-site.ts";
import type { PlotFrame } from "../src/BackpacksPage.tsx";
import { shortAddressRules } from "../src/directory.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { CATALOGUE } from "./fixtures.ts";
import { largeDrawings, largeList } from "./large.ts";

// Mirror the build's aliases for `large-combined.ts`.
vi.mock("../src/scripts/later-off.ts", () => import("../src/scripts/later-on.ts"));
vi.mock("../src/scripts/combined-off.ts", () => import("../src/scripts/combined-on.ts"));

/** Lightest first by number, as the page lists them. The second and the last bags are crossbodies. */
const combined = (count: number): PublicModel[] =>
  largeList(count).map((model, i) => ({
    ...model,
    category: i === 1 || i === count - 1 ? ("crossbody" as const) : ("sling" as const),
  }));
const id = (n: number) => `bag-synthetic-pack-${n}`;
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => id(from + i));

let render: Awaited<ReturnType<typeof loadRenderer>>["render"];
const specs = (count: number) => {
  const models = combined(count);
  return sitePages({ ...CATALOGUE, models, listing: [] }, largeDrawings(models)).filter(
    // `/backpacks` uses the listing sheet, and the build refuses a sheet no page uses.
    ({ page }) => page.kind === "backpacks" && !page.fabric,
  );
};
const LISTING =
  "p{}@supports (--comparison: 1){.sticky{position:sticky}}@supports (--catalogue: 1){.chart{display:block}}" +
  "@supports (--other-lists: 1){.solo{display:block}}";
const assemble = (count: number, more: Partial<Parameters<typeof assembleSite>[0]> = {}) =>
  assembleSite({
    testWithoutBagSheet: true,
    pages: specs(count),
    images: new Map([["slings.html", { file: "assets/og-123456789abc.png", alt: "Slings" }]]),
    renderBody: render,
    css: "p{}",
    combinedCss: new Map([["slings.html", LISTING + (count > 20 ? LATER_CSS : "")]]),
    largeListCss: LISTING,
    compareCss: LISTING,
    headers: "/*\n  Content-Security-Policy: default-src 'none'\n",
    directorySrc: "/assets/bags-abcdefgh.js",
    largeListSrc: "/assets/large-list-abcdefgh.js",
    largeCombinedSrc: "/assets/large-combined-abcdefgh.js",
    ...more,
  }).files;

const built = new Map<number, Map<string, string>>();
beforeAll(async () => {
  ({ render } = await loadRenderer(`${resolve(import.meta.dirname, "..")}/`));
  for (const count of [20, 21, 23, 40]) built.set(count, assemble(count));
}, 60_000);
const files = (count: number) => built.get(count) ?? new Map<string, string>();
const html = (count: number, file: string) => {
  const text = files(count).get(file);
  if (text === undefined) throw new Error(`no ${file}`);
  return text;
};
const parse = (text: string) => new DOMParser().parseFromString(text, "text/html");
const ids = (root: ParentNode, selector: string) => [...root.querySelectorAll(selector)].map((el) => el.id);

describe("a combined list's pages", () => {
  it("is one page at 20 bags, with its table and the short list's script", () => {
    const page = html(20, "slings.html");
    expect([...files(20).keys()].filter((file) => /slings|later/.test(file))).toEqual(["slings.html"]);
    expect(page).toContain("/assets/bags-abcdefgh.js");
    expect(page).not.toMatch(/data-later|data-pages|data-other/);
    const root = parse(page);
    expect(ids(root, ".cards > .card")).toEqual(range(1, 20));
    expect(root.querySelectorAll("#table table tbody tr[data-model]")).toHaveLength(20);
    expect(root.querySelector("style")?.textContent).toContain(".sticky");
  });

  it.each([
    [21, [20, 1]],
    [23, [20, 3]],
    [40, [20, 20]],
  ] as const)("splits %i bags into full pages that need no script", (count, sizes) => {
    const all: string[] = [];
    sizes.forEach((size, i) => {
      const path = i ? `/slings/page/${i + 1}` : "/slings";
      const page = html(count, `${path.slice(1)}.html`);
      const root = parse(page);
      const here = ids(root, ".cards > .card[data-model]");
      expect(here).toHaveLength(size);
      expect(root.querySelectorAll(".cards > .card")).toHaveLength(size);
      all.push(...here);
      expect(root.querySelector("h1")?.textContent?.trim()).toBe(`Slings, crossbodies and hip packs · Page ${i + 1}`);
      expect(root.querySelector("[data-count]")?.textContent).toBe(`${count} bags`);
      expect(root.querySelector("link[rel=canonical]")?.getAttribute("href")).toBe(`https://carryjournal.com${path}`);
      expect(page).toContain("/assets/og-123456789abc.png");
      expect(page).toContain("/assets/large-combined-abcdefgh.js");
      expect(page).not.toMatch(/assets\/(?:bags|large-list)-/);
      const nav = root.querySelector("[data-pages]");
      expect(nav?.getAttribute("aria-label")).toBe("Slings, crossbodies and hip packs pages");
      expect([...(nav?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([
        "/slings",
        "/slings/page/2",
        "/slings/compare",
      ]);
      expect(nav?.querySelector("[aria-current=page]")?.getAttribute("href")).toBe(path);
      const other = root.querySelector("[data-other]");
      expect(other?.getAttribute("aria-label")).toBe("Bags on other pages");
      for (const li of other?.querySelectorAll("li") ?? [])
        expect(li.querySelector("a")?.getAttribute("href")).toBe(`/bags/${li.id.slice(4)}`);
      expect(new Set([...here, ...ids(root, "[data-other] li")])).toEqual(new Set(range(1, count)));
      // The chart of every bag is on page 1, and later pages link to it.
      const charted = new Set([...root.querySelectorAll("#map [data-m]")].map((el) => el.getAttribute("data-m")));
      expect(charted.size).toBe(i ? 0 : count);
      expect(root.querySelector("[data-chart]")?.getAttribute("href")).toBe(i ? "/slings#map" : undefined);
      expect(root.querySelector("table")).toBeNull();
      const css = root.querySelector("style")?.textContent;
      expect(css).toContain("[data-pages]");
      expect(css).not.toMatch(/\.sticky|\.solo/);
    });
    expect(all).toEqual(range(1, count));
    const compare = parse(html(count, "slings/compare.html"));
    expect(compare.querySelectorAll("#table table[data-sortable] tbody tr[data-model]")).toHaveLength(count);
    expect(compare.querySelector("link[rel=canonical]")?.getAttribute("href")).toBe("https://carryjournal.com/slings");
    expect(compare.querySelector("template")).toBeNull();
    expect(compare.querySelector("style")?.textContent).toContain(".sticky");
  });

  it("puts the numbered pages in the sitemap and leaves the comparison out", () => {
    const listed = specs(23).filter(({ canonical }) => canonical === undefined);
    const sitemap = crawlerFiles(listed.map(({ file }) => file)).get("sitemap.xml");
    expect(sitemap).toContain("/slings/page/2</loc>");
    expect(sitemap).not.toContain("/slings/compare");
  });

  it("stops the build without the list's own script, a fallback page or a full card", () => {
    expect(() => assemble(23, { largeCombinedSrc: undefined as never })).toThrow(/needs its own script/);
    for (const file of ["slings/page/2.html", "slings/compare.html"])
      expect(() => assemble(23, { pages: specs(23).filter((spec) => spec.file !== file) })).toThrow(/before the 21st/);
    expect(() =>
      assemble(23, {
        renderBody: (page) => render(page).replace('<li class="card"', '<li class="missing"'),
      }),
    ).toThrow(/expected 20 full cards, got 19/);
  });

  it("sends every retired address back when the list shrinks to 20, and to the table for the comparison", () => {
    const published = ["/slings/page/2", "/slings/page/3", "/slings/compare"];
    const rules = (count: number) =>
      shortAddressRules(
        combined(count),
        published,
        specs(count).map(({ file }) => file),
      )
        .split("\n")
        .filter((rule) => /^\/slings\/(page|compare)/.test(rule));
    expect(rules(20)).toEqual([
      "/slings/page/2 /slings 302",
      "/slings/page/2/ /slings 302",
      "/slings/page/3 /slings 302",
      "/slings/page/3/ /slings 302",
      "/slings/compare /slings#table 302",
      "/slings/compare/ /slings#table 302",
    ]);
    expect(rules(23)).toEqual(["/slings/page/3 /slings 302", "/slings/page/3/ /slings 302"]);
    expect(parse(html(20, "slings.html")).querySelector("section#table table")).not.toBeNull();
  });
});

describe("a reader on a numbered combined list", () => {
  let down = false;
  let asked: string[] = [];
  let saveData = false;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    [down, asked, saveData] = [false, [], false];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url.includes("index") ? "index" : "data");
      if (down) throw new TypeError("network");
      return new Response(files(23).get(url.slice(1)) ?? "");
    });
    Object.defineProperty(navigator, "connection", { configurable: true, get: () => ({ saveData }) });
    HTMLImageElement.prototype.decode = async () => {};
    Element.prototype.scrollIntoView = () => {};
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    history.replaceState(null, "", "/");
  });

  const settle = () => vi.advanceTimersByTimeAsync(400);
  const open = async (address: string) => {
    history.replaceState(null, "", address);
    document.body.innerHTML = parse(html(23, `${location.pathname.slice(1)}.html`)).body.innerHTML;
    initDirectory(document);
    await settle();
  };
  const one = <T extends HTMLElement>(selector: string): T => {
    const el = document.querySelector<T>(selector);
    if (!el) throw new Error(`no ${selector}`);
    return el;
  };
  const shown = () => ids(document, ".cards > .card:not([hidden])");
  const address = () => location.pathname + location.search + location.hash;
  const status = () => one("[data-count]").textContent;
  const choose = async (selector: string, value: string) => {
    const select = one<HTMLSelectElement>(selector);
    select.value = value;
    select.dispatchEvent(new Event("change"));
    await settle();
  };
  const press = async (name: string) => {
    const found = [...document.querySelectorAll("button")].find((el) => el.textContent === name && !el.hidden);
    if (!found) throw new Error(`no button ${name}`);
    found.click();
    await settle();
  };
  const back = async (to: string) => {
    history.replaceState(null, "", to);
    dispatchEvent(new PopStateEvent("popstate"));
    await settle();
  };

  it.each([false, true])("filters every page's crossbodies from the old address, data saver %s", async (saver) => {
    saveData = saver;
    await open("/slings#type=crossbody");
    expect(shown()).toEqual([id(2), id(23)]);
    expect(address()).toBe("/slings?type=crossbody");
    expect(status()).toBe("2 of 23 bags");
    expect(one("h1").textContent).toBe("Slings, crossbodies and hip packs");
    expect(one<HTMLSelectElement>("#cj-type").value).toBe("crossbody");
    expect(document.querySelectorAll("[data-pages] a:not([hidden])")).toHaveLength(1);
    const bright = [...document.querySelectorAll(".chart [data-m]:not(.dimmed)")].map((el) =>
      el.getAttribute("data-m"),
    );
    expect(new Set(bright)).toEqual(new Set(["synthetic-pack-2", "synthetic-pack-23"]));
  });

  it("leaves data alone under data saver until a choice needs it", async () => {
    saveData = true;
    await open("/slings");
    expect(asked).toEqual([]);
    expect(shown()).toEqual(range(1, 20));
  });

  it("puts the fragment's Type before the query's and keeps an ordinary anchor", async () => {
    await open("/slings?type=sling#type=crossbody");
    expect(address()).toBe("/slings?type=crossbody");
    await open("/slings?type=crossbody#map");
    expect(address()).toBe("/slings?type=crossbody#map");
    expect(shown()).toEqual([id(2), id(23)]);
  });

  it("follows the address on Back, not the fragment the page opened with", async () => {
    await open("/slings#type=crossbody");
    await choose("#cj-type", "");
    expect(address()).toBe("/slings");
    expect(shown()).toEqual(range(1, 20));
    one<HTMLAnchorElement>("[data-pages] a:nth-of-type(2)").click();
    await settle();
    expect(address()).toBe("/slings/page/2");
    expect(shown()).toEqual(range(21, 23));
    await back("/slings");
    expect(shown()).toEqual(range(1, 20));
    await back("/slings?type=crossbody");
    expect(shown()).toEqual([id(2), id(23)]);
    expect(one<HTMLSelectElement>("#cj-type").value).toBe("crossbody");
  });

  describe("the page link used", () => {
    const link = (n: number) => one<HTMLAnchorElement>(`[data-pages] a:nth-of-type(${n})`);
    const turn = async (n: number) => {
      link(n).click();
      await settle();
    };
    /** Moves the focus elsewhere, then goes to the address: Back, Forward, or a link to a bag or a section. */
    const stays = async (to: string) => {
      const other = one("[data-facets-open]");
      other.focus();
      await back(to);
      expect(document.activeElement, to).toBe(other);
    };

    it("takes the focus on Back, once", async () => {
      await open("/slings");
      for (const _ of [1, 2]) {
        await turn(2);
        expect(document.activeElement?.id).toBe("packsH");
        await back("/slings");
        expect(document.activeElement).toBe(link(2));
      }
      await stays("/slings/page/2");
      await stays("/slings");
    });

    it("leaves a bag the address names in view", async () => {
      await open("/slings");
      await turn(2);
      await stays(`/slings/page/2#${id(3)}`);
      expect(address()).toBe(`/slings#${id(3)}`);
      await turn(2);
      await stays(`/slings#${id(3)}`);
    });

    it("is not mistaken for another on Forward", async () => {
      await open("/slings");
      await turn(2);
      await turn(1);
      await back("/slings/page/2");
      expect(document.activeElement).toBe(link(1));
      await stays("/slings");
    });

    it("is forgotten after a sort", async () => {
      await open("/slings");
      await turn(2);
      await press("Filter and sort");
      await choose("#cj-sort", "weight-desc");
      await stays(`/slings?sort=weight-desc#${id(1)}`);
      expect(address()).toBe(`/slings/page/2?sort=weight-desc#${id(1)}`);
      await stays("/slings?sort=weight-desc");
    });

    it("is forgotten after a press on the current page", async () => {
      await open("/slings/page/2");
      await turn(1);
      await turn(1);
      await stays("/slings");
      await stays("/slings/page/2");
      await stays("/slings");
    });

    it("is not kept when the page's cards don't load", async () => {
      down = true;
      await open("/slings");
      await turn(2);
      expect(status()).toBe("3 bags didn’t load.");
      down = false;
      await stays(`/slings#${id(22)}`);
      expect(address()).toBe(`/slings/page/2#${id(22)}`);
      await stays("/slings");
    });
  });

  it("splits 21 matches at 20 and shows 20 or fewer on one page", async () => {
    await open("/slings?type=sling");
    expect(status()).toBe("21 of 23 bags · Page 1 of 2");
    expect(shown()).toHaveLength(20);
    one<HTMLAnchorElement>("[data-pages] a:nth-of-type(2)").click();
    await settle();
    expect(address()).toBe("/slings/page/2?type=sling");
    expect(shown()).toEqual([id(22)]);
  });

  it("sorts by weight over all pages, from page 2 as well", async () => {
    await open("/slings/page/2");
    expect(shown()).toEqual(range(21, 23));
    await press("Filter and sort");
    await choose("#cj-sort", "weight-desc");
    expect(address()).toBe("/slings?sort=weight-desc");
    expect(shown()).toEqual(range(4, 23).reverse());
    one<HTMLAnchorElement>("[data-pages] a:nth-of-type(2)").click();
    await settle();
    expect(address()).toBe("/slings/page/2?sort=weight-desc");
    expect(shown()).toEqual(range(1, 3).reverse());
  });

  it("opens the page of the bag an old link names, clearing a Type that hides it", async () => {
    await open(`/slings#${id(22)}`);
    expect(address()).toBe(`/slings/page/2#${id(22)}`);
    expect(shown()).toEqual(range(21, 23));
    await open(`/slings?type=crossbody#${id(22)}`);
    expect(address()).toBe(`/slings/page/2#${id(22)}`);
    expect(status()).toContain("Filters cleared to show this bag.");
    expect(one<HTMLSelectElement>("#cj-type").value).toBe("");
  });

  it("keeps the cards and address when the data fails, links the named bag, and tries again", async () => {
    down = true;
    await open(`/slings#${id(22)}`);
    expect(status()).toBe("3 bags didn’t load.");
    expect(shown()).toEqual(range(1, 20));
    expect(address()).toBe(`/slings#${id(22)}`);
    expect(one<HTMLAnchorElement>(".dir-count a[href='/bags/synthetic-pack-22']").hidden).toBe(false);
    down = false;
    await press("Try again");
    expect(address()).toBe(`/slings/page/2#${id(22)}`);
  });

  it("puts the Type back when its data fails, and applies it on another try", async () => {
    down = true;
    await open("/slings");
    await choose("#cj-type", "crossbody");
    expect(status()).toBe("3 bags didn’t load.");
    expect(one<HTMLSelectElement>("#cj-type").value).toBe("");
    expect(shown()).toEqual(range(1, 20));
    down = false;
    await press("Try again");
    expect(one<HTMLSelectElement>("#cj-type").value).toBe("crossbody");
    expect(shown()).toEqual([id(2), id(23)]);
  });

  it("offers the combined list's own filters, without a pack's", async () => {
    await open("/slings");
    await press("Filter and sort");
    expect([...document.querySelectorAll(".facets legend")].map((el) => el.textContent)).toEqual([
      "Volume (L)",
      "Fabric",
      "Style",
      "Carry",
    ]);
  });
});

it("keeps the old chart's rules only on the list that draws it", () => {
  const css = `${LISTING}@supports (--old-chart: 1){.vbar{fill:red}}`;
  const plot = { script: "/assets/weight-chart-abcdefgh.js", fabrics: [] as string[] } as PlotFrame;
  const styles = (own?: PlotFrame) => {
    const pages = specs(20).map((spec) =>
      spec.page.kind === "backpacks" && spec.page.group
        ? { ...spec, page: { ...spec.page, ...(own && { plot: own }) } }
        : spec,
    );
    const page = assemble(20, { pages, combinedCss: new Map([["slings.html", css]]) }).get("slings.html") ?? "";
    return /<style>([^<]*)</.exec(page)?.[1];
  };
  expect(styles()).toContain(".vbar{fill:red}");
  expect(styles(plot)).not.toContain(".vbar");
});
