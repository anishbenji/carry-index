import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { cardHrefs, largestView } from "../src/Card.tsx";
import { CHART_SIZE } from "../src/chart.ts";
import { filterModels, TYPE_SECTIONS, versionTokens } from "../src/directory.ts";
import type { HomeCount } from "../src/HomePage.tsx";
import { HomePage, LearnPage } from "../src/HomePage.tsx";
import { bagReferences, externalHref } from "../src/listing-view.ts";
import { BagPage, Chart, NotFoundPage, navCurrent, SiteLayout } from "../src/pages.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { SkipTarget } from "../src/SkipTarget.tsx";
import { metricNums } from "../src/scripts/comparison-marks-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { listingRanks } from "../src/view.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";
import { allFamilies, choices, openPanel } from "./pack-panel.ts";

function mount(view: () => JSX.Element): { root: HTMLElement; done: () => void } {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(view, root);
  return {
    root,
    done: () => {
      dispose();
      root.remove();
    },
  };
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();
const specCells = (root: Element, label: string): Element[] =>
  [...root.querySelectorAll(".specs > div")].filter((d) => text(d.querySelector("dt")) === label);
const specValues = (root: Element, label: string) => specCells(root, label).map((d) => text(d.querySelector("dd")));

describe("HomePage drawing approval", () => {
  const model = CATALOGUE.models[0] as PublicModel;
  const fixture = model.builds[0] as PublicBuild;
  const dragonfly = (changes: Partial<PublicBuild> = {}): PublicModel => ({
    ...model,
    slug: "ula-dragonfly-36l",
    category: "backpack",
    builds: [
      {
        ...fixture,
        slug: "36l-ultra-dragonfly",
        capacityLitres: 36,
        dimensionsMm: { height: 508, width: 300, depth: 150 },
        ...changes,
      },
    ],
  });

  it.each([{ slug: "replacement" }, { dimensionsMm: { height: 509, width: 300, depth: 150 } }])(
    "rejects an unsigned build or changed height: %j",
    (changes) => {
      const { root, done } = mount(() => <HomePage models={[dragonfly(changes)]} backpacks={false} />);
      try {
        expect(root.querySelector(".line .up svg")).toBeNull();
      } finally {
        done();
      }
    },
  );

  it.each([undefined, "200X"])("uses the approved build's version name, with short name %s", (shortName) => {
    const build = dragonfly({ name: "Material 200X", shortName });
    const { root, done } = mount(() => <HomePage models={[build]} backpacks={false} />);
    try {
      expect(text(root.querySelector(".line .cap"))).toContain(`${shortName ?? "Material 200X"}, 36 L`);
    } finally {
      done();
    }
  });

  it("links a bag with several versions to the version it shows", () => {
    const bag = dragonfly();
    const other = { ...fixture, slug: "36l-other-dragonfly", name: "Other", weightGrams: fixture.weightGrams + 100 };
    const { root, done } = mount(() => (
      <HomePage models={[{ ...bag, builds: [other, ...bag.builds] }]} backpacks={false} />
    ));
    try {
      expect(root.querySelector('.line a[href^="/bags/"]')?.getAttribute("href")).toBe(
        "/bags/ula-dragonfly-36l#v-36l-ultra-dragonfly",
      );
    } finally {
      done();
    }
  });

  it("shows a bag's approved version alone, and its lighter approved version once that is listed", () => {
    const version = (slug: string, weightGrams: number, height: number, name: string): PublicBuild => ({
      ...fixture,
      slug,
      name,
      shortName: undefined,
      weightGrams,
      capacityLitres: 36,
      dimensionsMm: { height, width: 300, depth: 150 },
    });
    // No bag in the line-up has two approved versions, so the heavier one borrows another bag's approval.
    const heavier = version("superlite-backpack", 1000, 530, "Robic");
    const lighter = version("36l-ultra-dragonfly", 879, 508, "ULTRA");
    const line = (builds: PublicModel["builds"]) => {
      const bag: PublicModel = { ...dragonfly(), name: "Dragonfly 36L", builds };
      const { root, done } = mount(() => <HomePage models={[bag]} backpacks={false} />);
      try {
        return {
          caption: text(root.querySelector(".line .cap")),
          href: root.querySelector(".line li a")?.getAttribute("href"),
          weight: text(root.querySelector(".line .tag [data-i]")),
          drawing: root.querySelector(".line .up svg")?.outerHTML,
        };
      } finally {
        done();
      }
    };
    const before = line([heavier]);
    expect(before.caption).toContain("Dragonfly 36 L");
    expect(before.href).toBe("/bags/ula-dragonfly-36l");
    expect(before.drawing).toBeDefined();

    const after = line([heavier, lighter]);
    expect(after.caption).toContain("Dragonfly ULTRA, 36 L");
    expect(after.href).toBe("/bags/ula-dragonfly-36l#v-36l-ultra-dragonfly");
    expect(after.weight).toMatch(/^879\sg$/);
    expect(after.drawing).toBe(before.drawing);
  });

  it.each([
    ["36L Dragonfly Pack", 36, "Dragonfly Pack ULTRA, 36 L"],
    ["35L Dragonfly Pack", 36, "35L Dragonfly Pack ULTRA, 36 L"],
    ["18.5L Dragonfly Pack", 18.5, "Dragonfly Pack ULTRA, 18.5 L"],
    ["18X5L Dragonfly Pack", 18.5, "18X5L Dragonfly Pack ULTRA, 18.5 L"],
  ])("drops a leading size only when it repeats the volume shown: %s", (name, capacityLitres, caption) => {
    const bag = { ...dragonfly({ name: "ULTRA", shortName: undefined, capacityLitres }), name };
    const { root, done } = mount(() => <HomePage models={[bag]} backpacks={false} />);
    try {
      expect(text(root.querySelector(".line .cap b"))).toBe(caption.replace(/ ULTRA.*$/, ""));
      expect(text(root.querySelector(".line .cap"))).toContain(caption);
    } finally {
      done();
    }
  });
});

describe("HomePage fabric list", () => {
  it("lists Canvas with nylon and polyester under Woven and coated, linking to its fabric note", () => {
    const { root, done } = mount(() => <HomePage models={[]} backpacks={false} />);
    try {
      const group = [...root.querySelectorAll(".band li")].find(
        (li) => text(li.querySelector("h3")) === "Woven and coated",
      );
      expect([...(group?.querySelectorAll("a") ?? [])].map((a) => [text(a), a.getAttribute("href")])).toEqual([
        ["Nylon", "/fabrics/nylon"],
        ["Polyester", "/fabrics/polyester"],
        ["Canvas", "/fabrics/canvas"],
      ]);
    } finally {
      done();
    }
  });
});

describe("HomePage links", () => {
  const counts: HomeCount[] = [
    { name: "Backpacks", path: "/backpacks", total: 36 },
    { name: "Slings", path: "/slings", total: 11 },
    { name: "All bags", path: "/bags", total: 51 },
  ];
  const links = (selector: string, given?: HomeCount[]) => {
    const { root, done } = mount(() => <HomePage models={[]} backpacks={true} {...(given && { counts: given })} />);
    try {
      return [...root.querySelectorAll(selector)].map((a) => [text(a), a.getAttribute("href")]);
    } finally {
      done();
    }
  };

  it("keeps only the backpacks and fabric buttons, and links each count with its name as one link", () => {
    expect(links(".go a", counts)).toEqual([
      ["Backpacks, lightest first", "/backpacks"],
      ["Fabric guide", "/fabrics"],
    ]);
    expect(links(".counts a", counts)).toEqual([
      ["36 Backpacks", "/backpacks"],
      ["11 Slings", "/slings"],
      ["51 All bags", "/bags"],
    ]);
  });

  it("links no bag type from the buttons, even with Slings and Pouches built", () => {
    const hrefs = links(".go a", [...counts, { name: "Pouches", path: "/pouches", total: 2 }]).map(([, href]) => href);
    for (const type of ["/slings", "/pouches", "/bags"]) expect(hrefs).not.toContain(type);
  });

  it("sets the two-by-two layout from the page itself, for four counts only", () => {
    const four = [...counts, { name: "Pouches", path: "/pouches", total: 2 }];
    expect(links(".counts.four a", four)).toHaveLength(4);
    expect(links(".counts.four a", counts)).toEqual([]);
  });

  it("has no Slings link without slings to show", () => {
    const hrefs = (given?: HomeCount[]) => links(".hero a", given).map(([, href]) => href);
    expect(hrefs(counts.filter(({ path }) => path !== "/slings"))).not.toContain("/slings");
    expect(hrefs()).not.toContain("/slings");
    expect(links(".counts")).toEqual([]);
  });
});

describe("LearnPage", () => {
  it("lists each fabric note it is given under Fabric notes, in order", () => {
    const fabrics = [
      { title: "Nylon", path: "/fabrics/nylon" },
      { title: "Canvas and waxed canvas", path: "/fabrics/canvas" },
    ];
    const { root, done } = mount(() => <LearnPage fabrics={fabrics} />);
    try {
      const notes = [...root.querySelectorAll(".learn > ul > li")].find(
        (li) => text(li.querySelector(":scope > a")) === "Fabric notes",
      );
      expect(
        [...(notes?.querySelectorAll(":scope > ul > li > a") ?? [])].map((a) => ({
          title: text(a),
          path: a.getAttribute("href"),
        })),
      ).toEqual(fabrics);
    } finally {
      done();
    }
  });
});

describe("SiteLayout", () => {
  it("marks the current section in the nav", () => {
    const { root, done } = mount(() => (
      <SiteLayout current="/backpacks/uhmwpe">
        <p>content</p>
      </SiteLayout>
    ));
    try {
      const current = [...root.querySelectorAll('nav[aria-label="Site"] a[aria-current="true"]')];
      expect(current.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([["/bags", "Bags"]]);
      expect(text(root.querySelector("nav a"))).toBe("Carry Journal");
    } finally {
      done();
    }
  });

  it("has exactly three links, in order, after the wordmark", () => {
    const { root, done } = mount(() => (
      <SiteLayout>
        <p>content</p>
      </SiteLayout>
    ));
    try {
      const links = [...root.querySelectorAll('nav[aria-label="Site"] a:not(.wordmark)')];
      expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
        ["Bags", "/bags"],
        ["Learn", "/learn"],
        ["About", "/about"],
      ]);
    } finally {
      done();
    }
  });

  it("lists Slings after Bags in the footer only while there are slings to show, and never in the menu", () => {
    const hrefs = (slings: boolean) => {
      const { root, done } = mount(() => (
        <SiteLayout sections={slings ? [TYPE_SECTIONS.sling] : []}>
          <p>content</p>
        </SiteLayout>
      ));
      try {
        return ["Site", "Footer"].map((nav) =>
          [...root.querySelectorAll(`nav[aria-label="${nav}"] a:not(.wordmark)`)].map((a) => a.getAttribute("href")),
        );
      } finally {
        done();
      }
    };
    expect(hrefs(true)).toEqual([
      ["/bags", "/learn", "/about"],
      ["/bags", "/slings", "/learn", "/about", "/sources"],
    ]);
    expect(hrefs(false)).toEqual([
      ["/bags", "/learn", "/about"],
      ["/bags", "/learn", "/about", "/sources"],
    ]);
  });

  it("marks one nav link per page: its own, or its section on a fabric note, the glossary and a bag page", () => {
    const hrefs = ["/", "/bags", "/learn", "/about"];
    const marked = (current: string | undefined) =>
      hrefs.flatMap((href) => {
        const mark = navCurrent(current, href);
        return mark === undefined ? [] : [[href, mark]];
      });
    expect(marked("/")).toEqual([["/", "page"]]);
    expect(marked("/bags")).toEqual([["/bags", "page"]]);
    expect(marked("/learn")).toEqual([["/learn", "page"]]);
    for (const note of [
      "/fabrics",
      "/fabrics/ultra",
      "/fabrics/graflyte",
      "/fabrics/x-pac",
      "/fabrics/compare",
      "/glossary",
    ]) {
      expect(marked(note), note).toEqual([["/learn", "true"]]);
    }
    expect(marked("/about")).toEqual([["/about", "page"]]);
    expect(marked("/sources")).toEqual([["/about", "true"]]);
    for (const bag of ["/backpacks", "/backpacks/uhmwpe", "/totes", "/bags/example-pack-30l"]) {
      expect(marked(bag), bag).toEqual([["/bags", "true"]]);
    }
    expect(marked(undefined)).toEqual([]);
  });

  it("marks Bags on every bag type's page and the pages under it", () => {
    for (const { id } of Object.values(TYPE_SECTIONS)) {
      for (const path of [`/${id}`, `/${id}/page/2`, `/${id}/compare`]) {
        expect(navCurrent(path, "/bags"), path).toBe("true");
      }
    }
  });

  it("starts with a skip link to a focus target at the start of the main landmark", () => {
    const { root, done } = mount(() => (
      <SiteLayout>
        <p>content</p>
      </SiteLayout>
    ));
    try {
      const first = root.querySelector("a[href], button, select, input, [tabindex]");
      expect([first?.getAttribute("class"), first?.getAttribute("href"), first?.textContent]).toEqual([
        "skip",
        "#main",
        "Skip to content",
      ]);
      const target = root.querySelector("main > :first-child");
      expect([target?.id, target?.getAttribute("tabindex")]).toEqual(["main", "-1"]);
      expect(root.querySelector("main")?.hasAttribute("tabindex")).toBe(false);
    } finally {
      done();
    }
  });

  it("leaves the skip target to the page when asked, so it can follow the page's own repeated navigation", () => {
    const { root, done } = mount(() => (
      <SiteLayout skipTarget="page">
        <nav class="sheet-nav">
          <a href="/fabrics/ultra">ULTRA</a>
        </nav>
        <SkipTarget />
        <p>content</p>
      </SiteLayout>
    ));
    try {
      expect(root.querySelectorAll("#main")).toHaveLength(1);
      expect(root.querySelector("main > :first-child")?.id).not.toBe("main");
      expect(root.querySelector(".sheet-nav + #main")?.getAttribute("tabindex")).toBe("-1");
    } finally {
      done();
    }
  });

  it("puts a header linking home before the page's main landmark", () => {
    const { root, done } = mount(() => (
      <SiteLayout>
        <p>content</p>
      </SiteLayout>
    ));
    try {
      expect(root.querySelector("header a")?.getAttribute("href")).toBe("/");
      expect(text(root.querySelector("main"))).toBe("content");
    } finally {
      done();
    }
  });
});

const DRAWING = {
  front: { src: "/drawings/expk/sketch/expk-sketch-front.svg", width: 300, height: 400 },
  side: { src: "/drawings/expk/sketch/expk-sketch-side.svg", width: 120, height: 400 },
};

describe("UHMWPE backpacks", () => {
  const listing = (models = CATALOGUE.models) =>
    mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={models}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": DRAWING }}
      />
    ));

  it("opens with v29's hero: the heading, its subtitle and range pills from the listed builds, with no counts", () => {
    const { root, done } = listing();
    try {
      expect(text(root.querySelector("h1"))).toBe("UHMWPE backpacks");
      expect(text(root.querySelector(".thin"))?.length).toBeGreaterThan(0);
      expect(root.querySelector(".hero .lede")).toBeNull();
      expect(text(root.querySelector(".hero"))).not.toMatch(/backpacks from|\d+ (?:packs|builds|brands|makers)\b/);
      expect([...root.querySelectorAll(".chip")].map(text)).toEqual([
        "20.5–30 L",
        "812–1 234 g1.79–2.7 lb",
        "$150.50 – $249",
      ]);
      expect(root.querySelector(".pscope")).toBeNull();
    } finally {
      done();
    }
  });

  it("puts the sections in listing order, headings in order", () => {
    const { root, done } = listing(allFamilies);
    try {
      expect([...root.querySelectorAll("h2")].map(text)).toEqual([
        "Specs and reviews",
        "Weight against volume",
        "Three UHMWPE fabric families",
        "Full comparison table",
        "About and references",
      ]);
      expect(text(root.querySelector("#table .kicker"))).toBe("Every bag");
      expect(text(root.querySelector("#table .range-note"))).toBe(
        "Weights and prices cover UHMWPE versions only. The lightest version is not always the cheapest.",
      );
      const levels = [...root.querySelectorAll("h1, h2, h3, h4")].map((h) => Number(h.tagName.slice(1)));
      for (let i = 1; i < levels.length; i++) expect(levels[i] ?? 0).toBeLessThanOrEqual((levels[i - 1] ?? 0) + 1);
    } finally {
      done();
    }
  });

  it("gives every model one card, lightest model first, linking to its bag page, with the contract's attributes", () => {
    const { root, done } = listing();
    try {
      const list = root.querySelector("ol.cards");
      expect(list?.getAttribute("data-facet-list")).toBe("backpacks");
      const cards = [...root.querySelectorAll("ol.cards > li")];
      expect(cards.map((li) => text(li.querySelector("h3 a")))).toEqual(["Example Pack 30L", 'Test Bag <20L> & "Co"']);
      expect(cards.map((li) => li.querySelector("h3 a")?.getAttribute("href"))).toEqual([
        "/bags/example-pack-30l",
        "/bags/test-bag-20l",
      ]);
      expect(cards.map((li) => li.querySelector(".brand")?.textContent)).toEqual([
        "Example Maker · Ultralight",
        "Second Maker · Structured",
      ]);
      const first = cards[0] as HTMLElement;
      expect({ ...first.dataset }).toEqual({
        model: "example-pack-30l",
        t: "mexample-maker bultralight sdaypack cbackpack_straps chand",
        // Its range ends, fabrics and prices are worked out from these, and its litres from each version's `data-vol`.
        figures: "example-pack-30l-light|812|199|27.1|ULTRA 200X;example-pack-30l-heavy|1234|249|41.1|ULTRA 400X",
      });
      expect([...(first.querySelector(".specs")?.querySelectorAll("dt, dd") ?? [])].map(text)).toEqual([
        "Volume",
        "30 L",
        "Weight",
        "812 g",
        "Grams / litreLitres / pound",
        "27.1 g/L",
        "H × W × D",
        "46 cm × 28 cm × 13 cm converted from the maker’s inches",
        "Fabric",
        "ULTRA 200X",
        "Opening",
        "Clamshell",
        "Laptop",
        "15.5\u2033",
        "Made in",
        "Testland",
        "Price checked",
        "14 Nov 2026",
      ]);
      expect([...first.querySelectorAll("[data-vol]")].map((el) => el.getAttribute("data-t"))).toEqual([
        "fuhmwpe fultra",
        "fuhmwpe fultra",
      ]);
      expect(first.querySelectorAll(".specs")).toHaveLength(2);
      expect(text(first.querySelector(".bsw legend"))).toBe("2 versions of the Example Pack 30L");
      expect(cards[1]?.querySelector(".bsw")).toBeNull();
    } finally {
      done();
    }
  });

  it("sorts fabric by the cell text when the table omits the duplicate key", () => {
    const { root, done } = listing();
    try {
      const doc = new DOMParser().parseFromString(root.innerHTML, "text/html");
      initListing(doc);
      const fabrics = () => [...doc.querySelectorAll("#table tbody td:nth-child(2)")].map(text);
      expect(fabrics()).toEqual(["ULTRA 200X / ULTRA 400X", "Example Laminate"]);
      expect(doc.querySelector("#table tbody td:nth-child(2)[data-sort-value]")).toBeNull();
      doc.querySelector<HTMLButtonElement>('#table [data-sort-key="fabric"] button')?.click();
      expect(fabrics()).toEqual(["Example Laminate", "ULTRA 200X / ULTRA 400X"]);
    } finally {
      done();
    }
  });

  it("keeps the sort keys when a collaborator or a verification note adds to the cell text", () => {
    const models = CATALOGUE.models.map((model) => ({
      ...model,
      collab: "Partner Lab",
      builds: model.builds.map((build) => ({ ...build, opening: "Clamshell", openingSource: null })),
    }));
    const { root, done } = listing(models);
    try {
      const row = root.querySelector("#table tbody tr");
      const maker = row?.querySelector("td:nth-child(7)");
      const opening = row?.querySelector("td:last-child");
      expect(text(maker)).toBe("Example Maker × Partner Lab");
      expect(maker?.getAttribute("data-sort-value")).toBe("Example Maker");
      expect(text(opening)).toBe("Clamshell unverified");
      expect(opening?.getAttribute("data-sort-value")).toBe("Clamshell");
    } finally {
      done();
    }
  });

  it("renders metric weights in grams and volume in litres", () => {
    const { root, done } = listing();
    try {
      const weights = root.querySelectorAll(".card .specs [data-g]");
      expect(weights[0]?.textContent).toBe("812\u202fg");
      expect(weights[1]?.textContent).toBe("1\u202f234\u202fg");
      expect(root.textContent).not.toMatch(/\bkg\b/);
      expect(root.querySelector(".litres[data-i]")).toBeNull();
      expect(root.querySelector(".card .specs .litres")?.textContent).toBe("30\u202fL");
    } finally {
      done();
    }
  });

  it("shows the front and side drawings where a model has them, to one height scale, and marks missing drawings", () => {
    const { root, done } = listing();
    try {
      const [withDrawing, without] = [...root.querySelectorAll("ol.cards > li")];
      const imgs = [...(withDrawing?.querySelectorAll(".draw img") ?? [])];
      expect(
        imgs.map((img) => [img.getAttribute("src"), img.getAttribute("width"), img.getAttribute("height")]),
      ).toEqual([
        [DRAWING.front.src, "219", "292"],
        [DRAWING.side.src, "88", "292"],
      ]);
      expect(imgs.map((img) => img.getAttribute("alt"))).toEqual(["", ""]);
      expect(without?.querySelector(".draw img")).toBeNull();
      expect(text(without?.querySelector(".no-draw"))).toBe("No drawing yet.");
    } finally {
      done();
    }
  });

  it("tables every listed bag lightest first, sortable, with the best and weakest marked in words too", () => {
    const { root, done } = listing();
    try {
      const table = root.querySelector("#table table");
      expect(table?.hasAttribute("data-sortable")).toBe(true);
      expect([...(table?.querySelectorAll("thead th") ?? [])].map((th) => th.getAttribute("data-sort-key"))).toEqual([
        "name",
        "fabric",
        "capacity",
        "weight",
        "gpl",
        "price",
        "maker",
        "class",
        "laptop",
        "opening",
      ]);
      const rows = [...(table?.querySelectorAll("tbody tr") ?? [])];
      expect(rows.map((tr) => [...tr.children].map(text))).toEqual([
        [
          "Example Pack 30L 2 versions",
          "ULTRA 200X / ULTRA 400X",
          "30 L",
          "●812 (best)–○1 234 g (weakest)●1.79 (best)–○2.7 lb (weakest)",
          "●27.1 (best)–41.1 g/L11.0–●16.7 L/lb (best)",
          "$199 – ○$249 (weakest)",
          "Example Maker",
          "Ultralight",
          "15.5″ / 16″",
          "Clamshell",
        ],
        [
          'Test Bag <20L> & "Co"',
          "Example Laminate",
          "20.5 L",
          "950 g* converted unverified",
          "○46.3 g/L (weakest)",
          "●$150.50 (best)",
          "Second Maker",
          "Structured",
          "–",
          "–",
        ],
      ]);
      const sortKey = (cell: Element) =>
        cell.getAttribute("data-sort-value") ??
        (cell.classList.contains("num") ? (metricNums(cell)[0] ?? "") : cell.textContent);
      expect(rows.map((tr) => [...tr.children].map(sortKey))).toEqual([
        [
          "Example Pack 30L",
          "ULTRA 200X / ULTRA 400X",
          "30",
          "812",
          "27.1",
          "199",
          "Example Maker",
          "Ultralight",
          "15.5",
          "Clamshell",
        ],
        [
          'Test Bag <20L> & "Co"',
          "Example Laminate",
          "20.5",
          "950",
          "46.3",
          "150.5",
          "Second Maker",
          "Structured",
          "",
          "",
        ],
      ]);
      for (const cell of root.querySelectorAll("#table tbody [data-sort-value]")) {
        expect(cell.getAttribute("data-sort-value")).not.toBe(cell.textContent);
      }
      expect(
        rows.map((tr) =>
          [...tr.children]
            .map(
              (c) =>
                c.getAttribute("data-sort-max") ??
                (c.classList.contains("num") && metricNums(c).length > 1 ? metricNums(c).at(-1) : null),
            )
            .filter(Boolean),
        ),
      ).toEqual([["1234", "41.1", "249", "16"], []]);
      expect(rows.map((tr) => text(tr.children[7])?.toLowerCase())).toEqual(["ultralight", "structured"]);
      expect(rows[0]?.querySelector("th a")?.getAttribute("href")).toBe("/bags/example-pack-30l");
    } finally {
      done();
    }
  });

  it("draws the chart as inline SVG: one dot per build and one label per model", () => {
    const { root, done } = mount(() => <Chart models={CATALOGUE.models} />);
    try {
      const svg = root.querySelector("svg");
      expect(svg?.getAttribute("role")).toBe("img");
      expect(text(svg?.querySelector("desc"))).toBe(
        "One mark per point, volume across and weight up, its shape and colour by kind of pack as the legend below " +
          "shows (structured a filled dot, ultralight a square, packable a ring), with lines of equal grams per " +
          "litre. Versions of one model share a mark where their volume and weight match. The comparison table " +
          "has one row per bag. Each bag’s page lists its versions.",
      );
      expect(svg?.querySelectorAll(".dot")).toHaveLength(3);
      expect([...(svg?.querySelectorAll("text.lbl") ?? [])].map(text)).toEqual([
        "Example Pack 30L",
        'Test Bag <20L> & "Co"',
      ]);
    } finally {
      done();
    }
  });

  it("draws each density ray in its own classed group, the two axes, a variant bar and the smaller second dot", () => {
    const { root, done } = mount(() => <Chart models={CATALOGUE.models} />);
    try {
      const svg = root.querySelector("svg");
      const groups = [...(svg?.querySelectorAll("g[class^='r']") ?? [])];
      expect(groups.map((g) => g.getAttribute("class"))).toEqual([
        "r65 s0 no-i",
        "r60 s1",
        "r55 s2",
        "r50 s3",
        "r45 s4",
        "r40 s5",
        "r35 s6",
        "r30 s7",
        "r25 s8",
        "r20 s9 no-i",
      ]);
      for (const g of groups) {
        expect(g.querySelectorAll("line.ray")).toHaveLength(1);
        expect(g.querySelector("line.ray")?.parentElement?.getAttribute("clip-path")).toBe("url(#chartPlot)");
        expect(g.querySelectorAll("text.ray-l.u-m")).toHaveLength(1);
        expect(g.querySelectorAll("text.ray-l.u-i")).toHaveLength(g.classList.contains("no-i") ? 0 : 1);
      }
      expect([...(svg?.querySelectorAll("text.ray-l.u-i") ?? [])].map((t) => t.textContent)).toEqual([
        "7\u202fL/lb",
        "8\u202fL/lb",
        "9\u202fL/lb",
        "10\u202fL/lb",
        "11\u202fL/lb",
        "12\u202fL/lb",
        "15\u202fL/lb",
        "20\u202fL/lb",
      ]);
      const clip = svg?.querySelector("clipPath#chartPlot rect");
      expect(clip).not.toBeNull();
      const { width, height, left, right, top, bottom } = CHART_SIZE;
      const box = (name: string) => Number(clip?.getAttribute(name));
      for (const g of groups) {
        const moved = /^translate\(([-\d.]+) ([-\d.]+)\)$/.exec(
          g.querySelector("line.ray")?.parentElement?.getAttribute("transform") ?? "",
        );
        expect(moved).not.toBeNull();
        expect(Number(moved?.[1]) + box("x")).toBeCloseTo(left, 6);
        expect(Number(moved?.[2]) + box("y")).toBeCloseTo(top, 6);
      }
      expect(box("width")).toBe(width - left - right);
      expect(box("height")).toBe(height - top - bottom);
      expect(svg?.querySelector("rect.frame")).toBeNull();
      expect(svg?.querySelectorAll("line.ax")).toHaveLength(2);
      expect(svg?.querySelectorAll("rect.vbar")).toHaveLength(1);
      expect([...(svg?.querySelectorAll(".dot-2") ?? [])].map((c) => [c.tagName, c.getAttribute("width")])).toEqual([
        ["rect", "6.4"],
      ]);
      const order = [...(svg?.children ?? [])].map((el) => el.getAttribute("class") ?? "");
      const bar = order.findIndex((c) => c.split(" ").includes("vbar"));
      expect(bar).toBeGreaterThan(-1);
      expect(bar).toBeLessThan(order.findIndex((c) => c.startsWith("dot")));
      expect(svg?.querySelector("[style]")).toBeNull();
    } finally {
      done();
    }
  });

  it("tags each dot with its model: two models at one point keep a main dot each, one model's twin builds one", () => {
    const template = CATALOGUE.models[1];
    if (!template?.builds[0]) throw new Error("fixture: the second model needs a build");
    const single = template.builds[0];
    const bag = (slug: string) => ({
      ...single,
      slug,
      name: `Synthetic ${slug}`,
      weightGrams: 900,
      capacityLitres: 25,
    });
    const models = [
      { ...template, slug: "same-point-a", name: "Same Point A", brand: "Maker A", builds: [bag("same-point-a")] },
      {
        ...template,
        slug: "same-point-b",
        name: "Same Point B",
        brand: "Maker B",
        builds: [bag("same-point-b"), bag("same-point-b-twin")],
      },
    ];
    const { root, done } = mount(() => <Chart models={models} />);
    try {
      const dots = [...root.querySelectorAll("circle.dot")];
      expect(dots.map((d) => [d.getAttribute("data-m"), d.getAttribute("r")])).toEqual([
        ["same-point-a", "6"],
        ["same-point-b", "6"],
      ]);
      // Moved apart sideways, half each way, until both dots show whole: radius 6 and half the 2-unit stroke each.
      expect(new Set(dots.map((d) => d.getAttribute("cy"))).size).toBe(1);
      const [a, b] = dots.map((d) => Number(d.getAttribute("cx")));
      expect((b ?? 0) - (a ?? 0)).toBe(14);
    } finally {
      done();
    }
  });

  it("names the Almond Oak Travel Backpack V2 with its maker on the chart only", () => {
    const [first, ...rest] = CATALOGUE.models as [PublicModel, ...PublicModel[]];
    const model = { ...first, slug: "almond-oak-25l-v2", name: "Travel Backpack V2 25L" };
    const chart = mount(() => <Chart models={[model, ...rest]} />);
    try {
      expect(text(chart.root.querySelector('text.lbl[data-m="almond-oak-25l-v2"]'))).toBe(
        "Almond Oak Travel Backpack V2",
      );
    } finally {
      chart.done();
    }
    const listing = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[model, ...rest]}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const { root } = listing;
      expect(text(root.querySelector(`#packs #bag-almond-oak-25l-v2`))).toContain("Travel Backpack V2 25L");
      expect(text(root.querySelector('#table th a[href$="/almond-oak-25l-v2"]'))).toBe("Travel Backpack V2 25L");
      const outsideChart = [...root.querySelectorAll("section")].filter((s) => !s.closest("#map"));
      expect(outsideChart.length).toBeGreaterThan(1);
      expect(outsideChart.some((s) => text(s)?.includes("Almond Oak Travel Backpack V2"))).toBe(false);
    } finally {
      listing.done();
    }
    const page = mount(() => <BagPage model={model} drawing={undefined} references={CATALOGUE.references} />);
    try {
      expect(text(page.root.querySelector("h1"))).toBe("Travel Backpack V2 25L");
      expect(text(page.root)).not.toContain("Almond Oak Travel Backpack V2");
    } finally {
      page.done();
    }
  });

  it("leaves out only a maker's page whose every link the bag page's card already renders; every link it drops is on the card", () => {
    const [first] = CATALOGUE.models as [PublicModel, ...PublicModel[]];
    const page = (p: string) => `https://www.example.com/${p}`;
    const copy = (p: string) => `https://web.archive.org/web/2026/${page(p)}`;
    const cite = (url: string, archived?: string) => ({
      name: "Example Maker",
      title: null,
      url,
      version: null,
      ...(archived === undefined ? {} : { archived }),
    });
    const [heavy, light, ...restBuilds] = first.builds as [PublicBuild, PublicBuild, ...PublicBuild[]];
    const model: PublicModel = {
      ...first,
      claims: {
        ...first.claims,
        notes: [
          {
            text: "A note.",
            buildNote: null,
            sources: [
              cite(page("claim"), copy("claim")),
              cite(page("live")),
              cite("https://fabric.example.com/ultra"),
              cite("https://WWW.EXAMPLE.COM/size-guide"),
              cite(page("hidden-opening")),
            ],
          },
        ],
      },
      builds: [
        {
          ...heavy,
          opening: null,
          dimensionsSource: {
            name: "Example Maker",
            url: page("size-guide"),
            archived: copy("size-guide"),
            checked: "2026-11-17",
          },
          openingSource: {
            name: "Example Maker",
            url: page("hidden-opening"),
            archived: copy("hidden-opening"),
            checked: "2026-11-17",
          },
        },
        {
          ...light,
          laptopInches: null,
          laptopSource: { name: "Example Maker", url: page("hidden-laptop"), checked: "2026-11-17" },
        },
        ...restBuilds,
      ],
    };
    const ref = (p: string, archived?: string, name = "Example Maker") => ({
      name,
      title: null,
      url: page(p),
      kind: "maker-page" as const,
      ...(archived === undefined ? {} : { archived }),
    });
    const references = {
      ...CATALOGUE.references,
      reviews: [
        ...CATALOGUE.references.reviews,
        ref("claim", copy("claim")),
        { ...ref("size-guide", copy("size-guide")), url: "https://WWW.EXAMPLE.COM/size-guide" },
        ref("live", copy("live")),
        ref("hidden-opening", copy("hidden-opening")),
        {
          name: "Example Fabrics",
          title: null,
          url: "https://fabric.example.com/ultra",
          archived: copy("ultra"),
          kind: "maker-other" as const,
        },
      ],
    };
    const { root, done } = mount(() => <BagPage model={model} drawing={undefined} references={references} />);
    try {
      const onCard = new Set([...root.querySelectorAll(".spec-sheet .card a.ext")].map((a) => a.getAttribute("href")));
      const inLists = new Set([...root.querySelectorAll(".bag-refs .refs a")].map((a) => a.getAttribute("href")));
      expect(new Set(cardHrefs(model))).toEqual(onCard);
      expect(onCard.has(externalHref(page("hidden-laptop")))).toBe(false);
      expect(onCard.has(externalHref(copy("hidden-opening")))).toBe(false);
      const cited = bagReferences(model, references);
      const dropped = cited.reviews.filter((r) => !inLists.has(externalHref(r.url)));
      expect(dropped.map((r) => r.url)).toEqual([page("claim"), "https://WWW.EXAMPLE.COM/size-guide"]);
      for (const r of dropped) {
        expect(r.kind === "maker-page" || r.kind === "maker-other").toBe(true);
        for (const href of [r.url, ...("archived" in r && r.archived ? [r.archived] : [])]) {
          expect(onCard.has(externalHref(href)), href).toBe(true);
        }
      }
      const other = [...root.querySelectorAll(".bag-refs .refs-g")].find(
        (g) => text(g.querySelector("h3")) === "Other sources",
      );
      expect([...(other?.querySelectorAll("a") ?? [])].map((a) => a.getAttribute("href"))).toEqual([
        page("live"),
        copy("live"),
        page("hidden-opening"),
        copy("hidden-opening"),
        "https://fabric.example.com/ultra",
        copy("ultra"),
      ]);
      expect([...root.querySelectorAll(".bag-refs h3")].map(text)).not.toContain("Makers' own pages");
    } finally {
      done();
    }
  });

  it("lists the makers in the listing references, points to each bag's page for reviews, and gives every list its role (G4)", () => {
    const { root, done } = listing(allFamilies);
    try {
      expect([...root.querySelectorAll("#about h3")].map(text)).toEqual(["Makers"]);
      expect([...root.querySelectorAll("#about .about-p")].map(text).filter(Boolean).length).toBeGreaterThan(0);
      expect([...root.querySelectorAll("#about .refs")].map((ul) => [...ul.querySelectorAll("a")].map(text))).toEqual([
        ["Example Maker", "Second Maker"],
      ]);
      expect([...root.querySelectorAll(".fab-card h3 a")].map((a) => a.getAttribute("href"))).toEqual([
        "/fabrics/ultra#x-tx",
        "/fabrics/graflyte#numbers",
        "/fabrics/uhmwpe#house",
      ]);
      // Safari drops list semantics on "list-style: none" lists unless role="list" is set.
      const lists = [...root.querySelectorAll("ol, ul")];
      expect(lists.length).toBeGreaterThan(1);
      for (const list of lists) expect(list.getAttribute("role"), list.className).toBe("list");
    } finally {
      done();
    }
  });
});

describe("BagPage", () => {
  it("links every bag, with or without a list of sources, to an email to the public alias that names it", () => {
    for (const references of [
      FROM_CATALOGUE.references,
      { ...FROM_CATALOGUE.references, reviews: [], launchCoverage: [] },
    ]) {
      for (const model of CATALOGUE.models) {
        const { root, done } = mount(() => <BagPage model={model} drawing={undefined} references={references} />);
        try {
          const links = [...root.querySelectorAll('a[href^="mailto:"]')];
          expect(links.map(text)).toEqual(["Suggest a correction"]);
          const url = new URL(links[0]?.getAttribute("href") as string);
          expect(url.pathname).toBe("hello@carryjournal.com");
          expect([...url.searchParams]).toEqual([["subject", `Correction: ${model.name}`]]);
        } finally {
          done();
        }
      }
    }
  });

  it("names the bag and its maker, shows its spec sheet and tables every build's public facts", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const { root, done } = mount(() => <BagPage model={model} drawing={DRAWING} {...FROM_CATALOGUE} />);
    try {
      expect(text(root.querySelector("h1"))).toBe("Example Pack 30L");
      expect(text(root.querySelector(".maker"))).toBe("Example Maker");
      expect(text(root.querySelector(".hero .lede"))).toBe("2 versions · 812–1 234 g1.79–2.7 lb · 30 L");
      expect([...root.querySelectorAll(".draw img")].map((img) => img.getAttribute("src"))).toEqual([
        DRAWING.front.src,
        DRAWING.side.src,
      ]);
      expect([...root.querySelectorAll("h2")].map(text)).toEqual(["Spec sheet", "Versions", "Reviews and sources"]);
      expect([...root.querySelectorAll("thead th")].map(text)).toEqual([
        "Version",
        "Weight",
        "Volume",
        "Fabric",
        "g/LL/lb",
        "Price",
      ]);
      expect([...root.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map(text))).toEqual([
        ["Light Sold as Example Pack 30L Light", "812 g", "30 L", "ULTRA 200X", "27.1 g/L", "$199"],
        ["Heavy Sold as Example Pack 30L Heavy", "1 234 g", "30 L", "ULTRA 400X", "41.1 g/L", "$249"],
      ]);
      expect(specValues(root, "Fabric")).toEqual(["ULTRA 200X", "ULTRA 400X"]);
      expect(specValues(root, "Weight")).toEqual(["812 g per Example Maker", "1 234 g per Example Maker"]);
      expect(specValues(root, "Made in")).toEqual(["Testland per Example Shop", "Testland per Example Shop"]);
      expect(
        specCells(root, "Made in").map((dd) => {
          const link = dd.querySelector("a");
          return [link?.getAttribute("href"), text(link), link?.getAttribute("aria-label")];
        }),
      ).toEqual([
        [
          "https://shop.example.com/heavy",
          "Example Shop",
          "Example Shop: where the Example Pack 30L (Light) is made, checked 17 Nov 2026",
        ],
        [
          "https://shop.example.com/heavy",
          "Example Shop",
          "Example Shop: where the Example Pack 30L (Heavy) is made, checked 17 Nov 2026",
        ],
      ]);
      expect(specValues(root, "Grams / litreLitres / pound")).toEqual([
        "27.1 g/L 27.1–41.1 g/L11.0–16.7 L/lb across its versions",
        "41.1 g/L 27.1–41.1 g/L11.0–16.7 L/lb across its versions",
      ]);
      expect(specCells(root, "Full name")).toEqual([]);
      expect(root.querySelector("tbody th")?.getAttribute("scope")).toBe("row");
      expect(root.querySelector('a[href="/backpacks"]')?.textContent).toBe("All backpacks");
    } finally {
      done();
    }
  });

  it("names a build that lists no style by its fabric class, beside the other build's style", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const mixed = {
      ...model,
      builds: model.builds.map((b) => (b.slug === "example-pack-30l-light" ? { ...b, shellFabrics: [] } : b)),
    };
    const { root, done } = mount(() => <BagPage model={mixed} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(specValues(root, "Fabric")).toEqual(["UHMWPE", "ULTRA 400X"]);
      expect([...root.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map(text))).toEqual([
        ["Light Sold as Example Pack 30L Light", "812 g", "30 L", "UHMWPE", "27.1 g/L", "$199"],
        ["Heavy Sold as Example Pack 30L Heavy", "1 234 g", "30 L", "ULTRA 400X", "41.1 g/L", "$249"],
      ]);
    } finally {
      done();
    }
  });

  it("names a second listed fabric after the shell grade, linked to its note where one exists, and filters on the shell alone", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const second = [
      { style: "ULTRA 200X", family: "ULTRA X" },
      { style: "Example Ripstop", family: "Nylon" },
    ];
    const withSecond = {
      ...model,
      builds: model.builds.map((b) => (b.slug === "example-pack-30l-heavy" ? { ...b, secondaryFabrics: second } : b)),
    };
    const { root, done } = mount(() => <BagPage model={withSecond} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(specValues(root, "Fabric")).toEqual(["ULTRA 200X", "ULTRA 400X · ULTRA 200X · Example Ripstop"]);
      expect(
        [...(specCells(root, "Fabric")[1]?.querySelectorAll("a") ?? [])].map((a) => [a.getAttribute("href"), text(a)]),
      ).toEqual([
        ["/fabrics/ultra", "ULTRA 400X"],
        ["/fabrics/ultra", "ULTRA 200X"],
      ]);
      expect([...root.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map(text)[3])).toEqual([
        "ULTRA 200X",
        "ULTRA 400X · ULTRA 200X · Example Ripstop",
      ]);
      const heavy = withSecond.builds.find((b) => b.slug === "example-pack-30l-heavy");
      if (!heavy) throw new Error("fixture has no heavy build");
      expect(versionTokens(heavy)).toEqual(versionTokens({ ...heavy, secondaryFabrics: undefined }));
    } finally {
      done();
    }
  });

  it("links each version's fabric to its own note, or to none, on the bag page only", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const fabrics = [
      { style: "Example Microfibre", family: "microfibre" },
      { style: "Example VX21", family: "X-Pac" },
    ];
    const mixed = {
      ...model,
      builds: model.builds.map((b, i) => ({ ...b, shellFabrics: fabrics.slice(i, i + 1) })),
    };
    const bag = mount(() => <BagPage model={mixed} drawing={undefined} {...FROM_CATALOGUE} />);
    const listing = mount(() => <BackpacksPage models={[mixed]} references={CATALOGUE.references} drawings={{}} />);
    const links = (root: HTMLElement) =>
      specCells(root, "Fabric").map((cell) => cell.querySelector("a")?.getAttribute("href"));
    try {
      expect(specValues(bag.root, "Fabric")).toEqual(["Example VX21", "Example Microfibre"]);
      expect(links(bag.root)).toEqual(["/fabrics/x-pac", undefined]);
      expect(specValues(listing.root, "Fabric")).toEqual(["Example VX21", "Example Microfibre"]);
      expect(links(listing.root)).toEqual([undefined, undefined]);
    } finally {
      bag.done();
      listing.done();
    }
  });

  it("names a base fabric last, labelled base and linked to its note, on the bag page only, and filters on the shell alone", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const withBase = {
      ...model,
      builds: model.builds.map((b) =>
        b.slug === "example-pack-30l-heavy"
          ? {
              ...b,
              secondaryFabrics: [{ style: "Example Ripstop", family: "Nylon" }],
              baseFabric: { style: "ULTRA 200X", family: "ULTRA X" },
            }
          : { ...b, baseFabric: b.shellFabrics[0] },
      ),
    };
    const bag = mount(() => <BagPage model={withBase} drawing={undefined} {...FROM_CATALOGUE} />);
    const listing = mount(() => <BackpacksPage models={[withBase]} references={CATALOGUE.references} drawings={{}} />);
    try {
      expect(specValues(bag.root, "Fabric")).toEqual(["ULTRA 200X", "ULTRA 400X · Example Ripstop · ULTRA 200X base"]);
      expect(
        [...(specCells(bag.root, "Fabric")[1]?.querySelectorAll("a") ?? [])].map((a) => [
          a.getAttribute("href"),
          text(a),
        ]),
      ).toEqual([
        ["/fabrics/ultra", "ULTRA 400X"],
        ["/fabrics/ultra", "ULTRA 200X"],
      ]);
      expect([...bag.root.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map(text)[3])).toEqual([
        "ULTRA 200X",
        "ULTRA 400X · Example Ripstop · ULTRA 200X base",
      ]);
      expect(specValues(listing.root, "Fabric")).toEqual(["ULTRA 200X", "ULTRA 400X · Example Ripstop"]);
      const nylonBase = {
        ...model,
        builds: model.builds.map((b) => ({ ...b, baseFabric: { style: "Nylon", family: "nylon" } })),
      };
      const shown = (models: PublicModel[]) => models.flatMap((m) => m.builds.map((b) => b.slug));
      for (const query of ["?fabric=nylon", "?fabric=ultra", "?fabric=uhmwpe"])
        expect(shown(filterModels([nylonBase], query)), query).toEqual(shown(filterModels([model], query)));
      for (const b of nylonBase.builds)
        expect(versionTokens(b)).toEqual(versionTokens({ ...b, baseFabric: undefined }));
    } finally {
      bag.done();
      listing.done();
    }
  });

  it("holds the listing card's contents, without the listing's link to this page, maker and list attributes", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const bag = mount(() => (
      <BagPage
        model={model}
        drawing={DRAWING}
        {...FROM_CATALOGUE}
        rank={listingRanks(CATALOGUE.models).get(model.slug)}
      />
    ));
    const listing = mount(() => (
      <BackpacksPage
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": DRAWING }}
      />
    ));
    try {
      const onBag = bag.root.querySelector(".spec-sheet > .card");
      const onListing = listing.root.querySelector("#bag-example-pack-30l");
      expect(onBag?.getAttributeNames()).toEqual(["class"]);
      expect(text(onBag?.querySelector("h3"))).toBe("Ultralight Example Pack 30L");
      expect(onBag?.querySelector("h3 a")).toBeNull();
      const same = [
        ".buy",
        ".bsw label",
        "[data-bsw-status]",
        ".v-fs .vw:first-child .dim",
        ".fig-cap > span",
        ".ataglance",
        "h4",
      ];
      for (const selector of same) {
        const all = (card: Element | null | undefined) => [...(card?.querySelectorAll(selector) ?? [])].map(text);
        expect(all(onBag).length, selector).toBeGreaterThan(0);
        expect(all(onBag), selector).toEqual(all(onListing));
      }
      const specLinks = (card: Element | null | undefined, selector: string) =>
        [...(card?.querySelectorAll(selector) ?? [])].map((a) => [
          a.getAttribute("href"),
          a.getAttribute("aria-label"),
        ]);
      expect(specLinks(onBag, ".bp a.ext").length).toBeGreaterThan(0);
      expect(specLinks(onListing, ".bp a.ext")).toEqual([]);
      expect(specLinks(onBag, ".card-head a.ext")).toEqual(specLinks(onListing, ".card-head a.ext"));
      const claimTexts = (card: Element | null | undefined) =>
        [...(card?.querySelectorAll(".claims li") ?? [])].map((li) => li.firstChild?.textContent?.trim());
      expect(claimTexts(onBag).length).toBeGreaterThan(0);
      expect(claimTexts(onBag)).toEqual(claimTexts(onListing));
      const accessibleName = (el: Element) => el.getAttribute("aria-label") ?? text(el);
      const reviewLinks = (card: Element | null | undefined) =>
        [...(card?.querySelectorAll(".reviews a.ext") ?? [])].map((a) => [a.getAttribute("href"), accessibleName(a)]);
      expect(reviewLinks(onBag)).toEqual([
        ["https://reviews.example.com/a", "Example Reviews on the Example Pack 30L"],
        ["https://video.example.org/watch?v=1&t=2", "Sample Video (YouTube) on the Example Pack 30L"],
        ["https://forum.example.net/t/1", "Example Forum on the Example Pack 30L"],
        ["https://reviews.example.com/a", "Example Reviews on the Example Pack 30L"],
        ["https://video.example.org/watch?v=1&t=2", "Sample Video (YouTube) on the Example Pack 30L"],
        ["https://www.example.com/products/heavy", "Example Maker on the Example Pack 30L"],
      ]);
      expect(onListing?.querySelectorAll(".reviews a.ext")).toHaveLength(0);
      expect(onListing?.querySelector(".reviews .more a")?.getAttribute("href")).toBe(`/bags/${model.slug}#reviews`);
      expect(onBag?.querySelectorAll("#reviews .claims li")).toHaveLength(
        onBag?.querySelectorAll(".claims li").length ?? 0,
      );
      expect(listing.root.querySelector("#reviews")).toBeNull();
    } finally {
      bag.done();
      listing.done();
    }
  });

  it("marks each version's own size on the drawing's rules, for the switch to show one", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const { root, done } = mount(() => <BagPage model={model} drawing={DRAWING} {...FROM_CATALOGUE} />);
    try {
      const labels = (rule: string) =>
        [...root.querySelectorAll(`.draw ${rule} [data-bp]`)].map((el) => [el.getAttribute("data-bp"), text(el)]);
      expect(labels(".dh")).toEqual([
        ["1", "46 cm"],
        ["2", "50 cm"],
      ]);
      expect(labels(".dw")).toEqual([
        ["1", "28 cm"],
        ["2", "30 cm"],
        ["1", "13 cm deep"],
        ["2", "20 cm deep"],
      ]);
    } finally {
      done();
    }
  });

  it("lists the references its own points cite, by kind, with titles and archived copies, and no others", () => {
    const [model, other] = CATALOGUE.models;
    if (!model || !other) throw new Error("fixture has two models");
    const launch = { name: "Example News", title: "A launch story", url: "https://news.example.com/launch" };
    const archived = "https://web.archive.org/web/20261101000000/https://news.example.com/launch";
    const launched = {
      ...model,
      makerSays: [
        ...model.makerSays,
        { appliesTo: model.builds.map((b) => b.slug), text: "New in 2026.", sources: [launch] },
      ],
    };
    const references = {
      ...CATALOGUE.references,
      launchCoverage: [{ ...launch, archived, kind: "launch-coverage" as const }],
    };
    const { root, done } = mount(() => (
      <BagPage model={launched} drawing={undefined} {...FROM_CATALOGUE} references={references} />
    ));
    try {
      const groups = [...root.querySelectorAll(".bag-refs .refs-g")].map((g) => [
        text(g.querySelector("h3")),
        [...g.querySelectorAll("a")].map((a) => [text(a), a.getAttribute("href"), a.hasAttribute("data-cite")]),
      ]);
      expect(groups).toEqual([
        ["Reviews", [["Example Reviews: Example Pack 30L, a long test", "https://reviews.example.com/a", true]]],
        ["Video reviews", [["Sample Video (YouTube)", "https://video.example.org/watch?v=1&t=2", true]]],
        ["Owner posts", [["Example Forum: Owner thread", "https://forum.example.net/t/1", true]]],
        [
          "Launch coverage behind “Maker says” lines",
          [
            ["Example News: A launch story", launch.url, true],
            ["archived copy", archived, false],
          ],
        ],
      ]);
      // Safari drops list semantics on "list-style: none" lists unless role="list" is set.
      const lists = [...root.querySelectorAll("ol, ul")];
      expect(lists.length).toBeGreaterThan(1);
      for (const list of lists) expect(list.getAttribute("role"), list.className).toBe("list");
    } finally {
      done();
    }
    const retailer = {
      name: "Example Shop",
      title: "Owner reviews",
      url: "https://shop.example.com/heavy",
      version: null,
    };
    const withRetailer = mount(() => (
      <BagPage
        model={{
          ...model,
          claims: {
            ...model.claims,
            notes: [...model.claims.notes, { text: "A note.", buildNote: null, sources: [retailer] }],
          },
        }}
        drawing={undefined}
        {...FROM_CATALOGUE}
      />
    ));
    try {
      expect([...withRetailer.root.querySelectorAll(".bag-refs h3")].map(text)).toEqual([
        "Reviews",
        "Video reviews",
        "Owner posts",
        "Owner reviews on retailers' pages",
      ]);
      expect(
        [...withRetailer.root.querySelectorAll(".bag-refs .refs-g")]
          .find((g) => text(g.querySelector("h3")) === "Owner reviews on retailers' pages")
          ?.querySelector("a")?.textContent,
      ).toBe("Example Shop: Owner reviews");
      const retailerLists = [...withRetailer.root.querySelectorAll("ol, ul")];
      expect(retailerLists.length).toBeGreaterThan(1);
      for (const list of retailerLists) expect(list.getAttribute("role"), list.className).toBe("list");
    } finally {
      withRetailer.done();
    }
    const without = mount(() => <BagPage model={other} drawing={undefined} {...FROM_CATALOGUE} />);
    expect(without.root.querySelector(".bag-refs")).toBeNull();
    without.done();
  });
});

describe("BagPage with one build", () => {
  const single = CATALOGUE.models[1];
  if (!single) throw new Error("fixture has a one-build model");

  it("leaves out the version count when the card compares the bag with a version the page doesn't list", () => {
    const build = single.builds[0] as (typeof single.builds)[number];
    const other = CATALOGUE.models.flatMap((m) => m.builds).flatMap((b) => b.otherBuilds)[0];
    if (!other) throw new Error("fixture has a build compared with another");
    const compared = {
      ...single,
      builds: [{ ...build, otherBuilds: [{ ...other, slug: "not-listed", comparisonOnly: true }] }],
    };
    const { root, done } = mount(() => <BagPage model={compared} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(text(root.querySelector(".hero .lede"))).toBe("950 g · 20.5 L");
      expect(text(root.querySelector(".gl-k"))).toBe("Weight comparison");
    } finally {
      done();
    }
  });

  it("drops the Versions table, keeping the summary line and the spec sheet", () => {
    const { root, done } = mount(() => <BagPage model={single} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(text(root.querySelector(".hero .lede"))).toBe("1 version · 950 g · 20.5 L");
      expect([...root.querySelectorAll("h2")].map(text)).toEqual(["Spec sheet"]);
      expect(root.querySelector("table")).toBeNull();
      expect(root.querySelector(".builds-sec")).toBeNull();
      expect(root.querySelector("#builds")).toBeNull();
      expect(specValues(root, "Fabric")).toEqual(["Example Laminate"]);
      expect(text(root.querySelector(".card h3"))).toBe('Structured Test Bag <20L> & "Co"');
      expect(text(root.querySelector("h1"))).toBe('Test Bag <20L> & "Co"');
      expect([...root.querySelectorAll(".sold-as")].map(text)).toEqual(["Sold as Test Bag 20L"]);
      expect(specValues(root, "Grams / litreLitres / pound")).toEqual(["46.3 g/L"]);
      expect(root.querySelector(".bsw, [data-bp], #reviews, .bag-refs")).toBeNull();
      expect(root.querySelector('a[href="/backpacks"]')?.textContent).toBe("All backpacks");
    } finally {
      done();
    }
  });

  it("falls back to the fabric class where a build lists no style", () => {
    const bare = { ...single, builds: single.builds.map((b) => ({ ...b, shellFabrics: [] })) };
    const { root, done } = mount(() => <BagPage model={bare} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(specValues(root, "Fabric")).toEqual(["X-Pac"]);
    } finally {
      done();
    }
  });
});

describe("body corrections on the drawings", () => {
  const SCALED = { ...DRAWING, front: { ...DRAWING.front, scale: 1.05 } };

  it("draws a corrected listing view taller by its factor, the side unchanged, and keeps the height line at the published height", () => {
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": SCALED }}
      />
    ));
    try {
      const card = root.querySelector("ol.cards > li");
      const imgs = [...(card?.querySelectorAll(".draw img") ?? [])];
      expect(imgs.map((img) => [img.getAttribute("width"), img.getAttribute("height")])).toEqual([
        ["222", "296"],
        ["85", "282"],
      ]);
      const strut = card?.querySelector(".dh svg");
      expect([strut?.getAttribute("height"), strut?.getAttribute("aria-hidden")]).toEqual(["282", "true"]);
    } finally {
      done();
    }
  });

  it("keeps a build's own height line at the published height too, when only some builds have a size", () => {
    const [multi, ...others] = CATALOGUE.models;
    if (!multi) throw new Error("fixture has no model");
    const partial = {
      ...multi,
      builds: multi.builds.map((b) =>
        b.slug.endsWith("-light") ? b : { ...b, dimensionsMm: null, dimensionsSource: null },
      ),
    };
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[partial, ...others]}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": SCALED }}
      />
    ));
    try {
      const card = root.querySelector("ol.cards > li");
      const lines = [...(card?.querySelectorAll(".dh") ?? [])];
      const struts = lines.map((line) => line.querySelector("svg"));
      expect(lines.map((line) => line.getAttribute("data-bp"))).toEqual(["1"]);
      expect(struts.map((s) => s?.getAttribute("aria-hidden"))).toEqual(["true"]);
      const front = Number(card?.querySelector(".draw img")?.getAttribute("height"));
      const strut = Number(struts[0]?.getAttribute("height"));
      expect(front).toBe(Math.round(strut * 1.05));
      expect(strut).toBeLessThan(front);
    } finally {
      done();
    }
  });

  it("keeps an uncorrected card's height line at the drawing's height", () => {
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": DRAWING }}
      />
    ));
    try {
      const card = root.querySelector("ol.cards > li");
      if (!card) throw new Error("Missing listing card");
      expect(card.querySelector(".dh svg")?.getAttribute("height")).toBe(
        card.querySelector(".draw img")?.getAttribute("height"),
      );
    } finally {
      done();
    }
  });

  it("sizes the bag page's sketches' bodies to 160 px, a corrected view by its factor, with its own aspect ratio", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    for (const [drawing, front] of [
      [DRAWING, ["120", "160"]],
      [SCALED, ["126", "168"]],
    ] as const) {
      const { root, done } = mount(() => <BagPage model={model} drawing={drawing} {...FROM_CATALOGUE} />);
      try {
        const imgs = [...root.querySelectorAll(".draw img")];
        expect(imgs.map((img) => [img.getAttribute("width"), img.getAttribute("height")])).toEqual([
          front,
          ["48", "160"],
        ]);
      } finally {
        done();
      }
    }
  });
});

describe("NotFoundPage", () => {
  it("says the page was not found and links to the listing", () => {
    const { root, done } = mount(() => <NotFoundPage />);
    try {
      expect(text(root.querySelector("h1"))).toBe("Page not found");
      expect(root.querySelector('a[href="/backpacks"]')).not.toBeNull();
      expect(text(root.querySelector(".lede"))).toBe("Browse backpacks.");
      expect(text(root.querySelector(".lede a"))).toBe("backpacks");
    } finally {
      done();
    }
  });
});

describe("review round 5", () => {
  it("lazy-loads the listing cards' sketches but not the bag page's, whose largest view on a phone is fetched first (LCP)", () => {
    const listing = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": DRAWING }}
      />
    ));
    try {
      const imgs = [...listing.root.querySelectorAll(".draw img")];
      expect(
        imgs.map((img) => [
          img.getAttribute("loading"),
          img.getAttribute("fetchpriority"),
          img.getAttribute("decoding"),
        ]),
      ).toEqual([
        ["lazy", null, "async"],
        ["lazy", null, "async"],
      ]);
    } finally {
      listing.done();
    }
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const bag = mount(() => <BagPage model={model} drawing={DRAWING} {...FROM_CATALOGUE} />);
    try {
      const imgs = [...bag.root.querySelectorAll(".draw img")];
      expect(
        imgs.map((img) => [
          img.getAttribute("loading"),
          img.getAttribute("fetchpriority"),
          img.getAttribute("decoding"),
        ]),
      ).toEqual([
        [null, "high", null],
        [null, null, "async"],
      ]);
    } finally {
      bag.done();
    }
  });

  it("shows front and back without a side slot and keeps the ¾ switch and depth figure", () => {
    const base = CATALOGUE.models[0];
    if (!base) throw new Error("fixture has no model");
    const model: PublicModel = {
      ...base,
      category: "pouch",
      slug: "zip",
      name: "Zip",
      photos: [],
      drawings: [{ view: "open", file: "drawings/zip/sketch/zip-sketch-open.svg", label: "Inside" }],
    };
    const drawing = {
      open: [{ ...DRAWING.front, src: "/open.svg", label: "Inside" }],
      front: DRAWING.front,
      back: { ...DRAWING.front, src: "/back.svg" },
      iso: { ...DRAWING.front, src: "/iso.svg" },
    };
    const bag = mount(() => <BagPage model={model} drawing={drawing} {...FROM_CATALOGUE} />);
    try {
      expect([...bag.root.querySelectorAll(".draw .vw img")].map((img) => img.getAttribute("src"))).toEqual([
        DRAWING.front.src,
        "/back.svg",
        "/iso.svg",
        "/open.svg",
      ]);
      expect(bag.root.querySelector(".draw figure:last-child figcaption")?.textContent).toBe("Inside");
      expect(bag.root.querySelector(".v-fs img")?.getAttribute("fetchpriority")).toBe("high");
      expect(bag.root.querySelector(".vsw")?.textContent).toContain("¾ view");
      expect(bag.root.querySelector(".card-info")?.textContent).toContain("46 cm × 28 cm × 13 cm");
    } finally {
      bag.done();
    }
  });

  it("leaves the bag page's back and ¾ views to load when their switch shows them", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const drawing = { ...DRAWING, back: DRAWING.front, iso: DRAWING.side };
    const bag = mount(() => <BagPage model={model} drawing={drawing} {...FROM_CATALOGUE} />);
    try {
      const loading = (pair: string) =>
        [...bag.root.querySelectorAll(`${pair} img`)].map((img) => [
          img.getAttribute("loading"),
          img.getAttribute("fetchpriority"),
        ]);
      expect(loading(".v-fs")).toEqual([
        [null, "high"],
        [null, null],
      ]);
      expect(loading(".v-bi")).toEqual([
        ["lazy", null],
        ["lazy", null],
      ]);
      expect(bag.root.querySelectorAll(".vsw input[type=checkbox]")).toHaveLength(1);
    } finally {
      bag.done();
    }
  });

  it("gives the bag page's side view the high priority when it is drawn larger on a phone (P-9)", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const drawing = {
      front: { src: "/drawings/expk/sketch/expk-sketch-front.svg", width: 628, height: 988 },
      side: { src: "/drawings/expk/sketch/expk-sketch-side.svg", width: 627, height: 976 },
    };
    const bag = mount(() => <BagPage model={model} drawing={drawing} {...FROM_CATALOGUE} />);
    try {
      const imgs = [...bag.root.querySelectorAll(".draw img")];
      expect(
        imgs.map((img) => [
          img.getAttribute("loading"),
          img.getAttribute("fetchpriority"),
          img.getAttribute("decoding"),
        ]),
      ).toEqual([
        [null, null, "async"],
        [null, "high", null],
      ]);
    } finally {
      bag.done();
    }
  });
});

describe("largestView", () => {
  const view = (width: number, height: number) => ({ src: "/x.svg", width, height });

  it("picks the view drawn wider at the shared height, the front on a tie", () => {
    expect(largestView({ front: view(628, 988), side: view(627, 976) })).toBe("side");
    expect(largestView({ front: view(630, 901), side: view(546, 887) })).toBe("front");
    expect(largestView({ front: view(600, 900), side: view(400, 600) })).toBe("front");
  });

  it("counts a view's body correction, which draws it larger or smaller than the shared height", () => {
    const front = view(600, 900);
    const side = view(630, 900);
    expect(largestView({ front, side })).toBe("side");
    expect(largestView({ front: { ...front, scale: 1.1 }, side })).toBe("front");
    expect(largestView({ front, side: { ...side, scale: 0.9 } })).toBe("front");
  });

  it("offers every maker and fabric with its pack count when the UHMWPE filter panel opens", () => {
    const previous = location.href;
    history.replaceState(null, "", "/backpacks/uhmwpe");
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      openPanel(document);
      expect(root.querySelector<HTMLDivElement>("#facets")?.hidden).toBe(false);
      const options = (label: string) => {
        return choices(root, label).map((button) => [text(button), button.hidden]);
      };
      expect(options("Maker")).toEqual([
        ["Example Maker (1)", false],
        ["Second Maker (1)", false],
      ]);
      expect(options("Fabric")).toEqual([
        ["UHMWPE (1)", false],
        ["ULTRA (1)", false],
        ["X-Pac (1)", false],
      ]);
    } finally {
      done();
      history.replaceState(null, "", previous);
    }
  });

  it("shows the units switch only where there are measurements; the theme switch everywhere", () => {
    const withUnits = mount(() => (
      <SiteLayout units>
        <p>content</p>
      </SiteLayout>
    ));
    const without = mount(() => (
      <SiteLayout>
        <p>content</p>
      </SiteLayout>
    ));
    try {
      expect(withUnits.root.querySelectorAll("[data-units-set]")).toHaveLength(2);
      expect(without.root.querySelectorAll("[data-units-set]")).toHaveLength(0);
      for (const page of [withUnits, without]) {
        expect(page.root.querySelectorAll("button[data-theme-cycle]")).toHaveLength(1);
        expect(page.root.querySelector("[data-theme-cycle]")?.textContent).toBe("Theme: Auto");
        expect(page.root.querySelector("[data-theme-status]")?.getAttribute("role")).toBe("status");
      }
    } finally {
      withUnits.done();
      without.done();
    }
  });

  it("gives the footer’s units line both unit systems", () => {
    const { root, done } = mount(() => (
      <SiteLayout>
        <p>content</p>
      </SiteLayout>
    ));
    try {
      const pair = [...root.querySelectorAll(".site-footer .foot-m, .site-footer .foot-i")].map((s) => s.textContent);
      expect(pair).toEqual(["litres, grams", "litres, pounds"]);
    } finally {
      done();
    }
  });

  it("names the one packable build in the chart lede, and gives a range when there are several", () => {
    const lede = (models: typeof CATALOGUE.models): string => {
      const { root, done } = mount(() => (
        <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={{}} />
      ));
      try {
        return text(root.querySelector("#map .lede")) ?? "";
      } finally {
        done();
      }
    };
    const [ultralight, structured] = CATALOGUE.models;
    if (!ultralight || !structured) throw new Error("fixture has two models");
    expect(lede([ultralight, { ...structured, buildClass: "packable" }])).toBe(
      "Ultralight packs run 27.1 to 41.1 g/L11.0 to 16.7 L/lb. " +
        'The one packable backpack, Second Maker’s Test Bag <20L> & "Co", sits at 46.3 g/L.',
    );
    expect(lede([ultralight, { ...structured, buildClass: "packable", collab: "Partner Lab" }])).toContain(
      'The one packable backpack, Second Maker × Partner Lab’s Test Bag <20L> & "Co", sits at 46.3 g/L.',
    );
    expect(lede([{ ...ultralight, buildClass: "packable" }, structured])).toBe(
      "Structured packs sit at 46.3 g/L. Frames, padding and heavier zips add weight. " +
        "Packable backpacks run 27.1 to 41.1 g/L11.0 to 16.7 L/lb.",
    );
    expect(lede(CATALOGUE.models)).not.toMatch(/packable/i);
  });

  it("orders a grams-per-litre range low to high in each unit system (litres per pound runs the other way)", () => {
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const values = (el: Element | null | undefined) =>
        [...(el?.querySelectorAll('[data-i$="L/lb"]') ?? [])].map(text);
      const copies = (el: Element | null | undefined, units: "u-m" | "u-i") =>
        [...(el?.querySelectorAll(`.${units}`) ?? [])].map(text);
      const lede = root.querySelector("#map .lede");
      expect(copies(lede, "u-m")).toEqual(["27.1 to 41.1 g/L"]);
      expect(copies(lede, "u-i")).toEqual(["11.0 to 16.7 L/lb"]);
      expect(text(lede)).toContain("46.3 g/L");
      const spec = root.querySelector(".card .specs div:nth-child(3) dd");
      expect(values(spec)).toEqual(["27.1 g/L"]);
    } finally {
      done();
    }
  });
});

describe("review round 6, listing", () => {
  it("shows the fabric filter and fabric sort only when the cards have more than one fabric", () => {
    const two = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      openPanel(document);
      expect(choices(two.root, "Fabric").filter((b) => !b.hidden)).toHaveLength(3);
      expect(two.root.querySelector('#cj-sort option[value="fabric-asc"]')).not.toBeNull();
    } finally {
      two.done();
    }
    const uhmwpeOnly = CATALOGUE.models.filter((m) => m.builds.every((b) => b.fabric === "uhmwpe"));
    expect(uhmwpeOnly.length).toBeGreaterThan(0);
    const one = mount(() => (
      <BackpacksPage fabric={FABRIC_PAGES[0]} models={uhmwpeOnly} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      openPanel(document);
      expect(choices(one.root, "Fabric").filter((b) => !b.hidden)).toHaveLength(0);
      expect(one.root.querySelector('#cj-sort option[value="fabric-asc"]')).toBeNull();
      expect(choices(one.root, "Maker").map(text)).toEqual(["Example Maker (1)"]);
    } finally {
      one.done();
    }
  });

  it("renders an empty state, with no ranges, chart, cards or table, when the section lists no builds", () => {
    const { root, done } = mount(() => (
      <BackpacksPage fabric={FABRIC_PAGES[0]} models={[]} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      expect(text(root.querySelector("h1"))).toBe("UHMWPE backpacks");
      expect(text(root.querySelector("#packs [role=status]"))).toBe("0 backpacks");
      expect(root.querySelector("#map, #packs .card, #table, .chip, [data-facets]")).toBeNull();
    } finally {
      done();
    }
  });
});

it("switches a claim's exclusive reference, group and section together", () => {
  const model = CATALOGUE.models[0];
  const source = CATALOGUE.references.reviews[0];
  if (!model || !source) throw new Error("missing fixture");
  const scoped = {
    ...model,
    makerSays: [],
    claims: {
      for: [],
      notes: [],
      against: [
        {
          text: "Heavy only.",
          buildNote: null,
          appliesTo: ["example-pack-30l-heavy"],
          sources: [{ ...source, version: null }],
        },
      ],
    },
  };
  const { root, done } = mount(() => (
    <BagPage model={scoped} drawing={undefined} {...FROM_CATALOGUE} references={CATALOGUE.references} />
  ));
  try {
    for (const selector of [".reviews", ".pros", ".bag-refs", ".refs-g", ".refs li"])
      expect(root.querySelector(selector)?.getAttribute("data-bp")).toBe("2");
  } finally {
    done();
  }
});
