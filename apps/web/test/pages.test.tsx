import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { cardHrefs, largestView } from "../src/Card.tsx";
import { CHART_SIZE } from "../src/chart.ts";
import { HomePage } from "../src/HomePage.tsx";
import { bagReferences, externalHref } from "../src/listing-view.ts";
import { BagPage, ListingPage, NotFoundPage, navCurrent, SiteLayout } from "../src/pages.tsx";
import { SkipTarget } from "../src/SkipTarget.tsx";
import { listingRanks } from "../src/view.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";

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

/** Text with every run of white space (the narrow no-break space in "1 150 g" included) as one space. */
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();
/** Every version's spec cell of that label on a bag page, in the order the version switch lists them. */
const specCells = (root: Element, label: string): Element[] =>
  [...root.querySelectorAll(".specs > div")].filter((d) => text(d.querySelector("dt")) === label);
const specValues = (root: Element, label: string) => specCells(root, label).map((d) => text(d.querySelector("dd")));

describe("HomePage drawing approval", () => {
  const model = CATALOGUE.models[0] as PublicModel;
  const fixture = model.builds[0] as PublicBuild;
  const ct21 = (changes: Partial<PublicBuild> = {}): PublicModel => ({
    ...model,
    slug: "ctactical-ct21-lite",
    category: "backpack",
    builds: [
      {
        ...fixture,
        slug: "ct21-lite-ultra200x",
        capacityLitres: 27,
        dimensionsMm: { height: 475, width: 300, depth: 150 },
        ...changes,
      },
    ],
  });

  it.each([{ slug: "replacement" }, { dimensionsMm: { height: 476, width: 300, depth: 150 } }])(
    "rejects an unsigned build or changed height: %j",
    (changes) => {
      const { root, done } = mount(() => <HomePage models={[ct21(changes)]} backpacks={false} />);
      try {
        expect(root.querySelector(".line .up svg")).toBeNull();
      } finally {
        done();
      }
    },
  );

  it.each([undefined, "200X"])("uses the approved build's version name, with short name %s", (shortName) => {
    const build = ct21({ name: "Material 200X", shortName });
    const { root, done } = mount(() => <HomePage models={[build]} backpacks={false} />);
    try {
      expect(text(root.querySelector(".line .cap"))).toContain(`${shortName ?? "Material 200X"}, 27 L`);
    } finally {
      done();
    }
  });
});

describe("SiteLayout", () => {
  it("marks the current section in the nav", () => {
    const { root, done } = mount(() => (
      <SiteLayout current="/uhmwpe-backpacks">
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
    for (const bag of ["/uhmwpe-backpacks", "/backpacks", "/backpacks/uhmwpe", "/totes", "/bags/example-pack-30l"]) {
      expect(marked(bag), bag).toEqual([["/bags", "true"]]);
    }
    expect(marked(undefined)).toEqual([]);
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
      // The landmark itself is not focusable: a click on text inside it must not move the tab position.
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

describe("ListingPage", () => {
  const listing = () =>
    mount(() => (
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": DRAWING }}
      />
    ));

  it("opens with v29's hero: the heading, its subtitle and range pills from the listed builds, with no counts", () => {
    const { root, done } = listing();
    try {
      expect(text(root.querySelector("h1"))).toBe("UHMWPE backpacks");
      expect(text(root.querySelector(".thin"))).toBe(
        "My running list of EDC and travel packs in Challenge ULTRA and ALUULA Graflyte.",
      );
      // No catalogue counts in the hero (owner, 1 Dec 2026): only the volume, weight and price ranges.
      expect(root.querySelector(".hero .lede")).toBeNull();
      expect(text(root.querySelector(".hero"))).not.toMatch(/backpacks from|\d+ (?:packs|builds|brands|makers)\b/);
      // A volume range reads in litres in both systems (units rule 5); the weight range's imperial ends are the builds'
      // own pounds (rule 1: the heavy build's maker prints 2.7 lb).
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

  it("puts the sections in v29's order, headings in order", () => {
    const { root, done } = listing();
    try {
      expect([...root.querySelectorAll("h2")].map(text)).toEqual([
        "Three UHMWPE fabric families",
        "Weight against volume",
        "Specs, drawings and reviews",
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
      expect(list?.getAttribute("data-list")).toBe("builds");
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
        weightMax: "1234",
        weightG: "812",
        capacityL: "30",
        maker: "Example Maker",
        fabric: "UHMWPE",
        fabricSort: "ULTRA 200X / ULTRA 400X",
        price: "199",
        gpl: "27.1",
        class: "ultralight",
      });
      // One spec grid per build, the lightest (shown first) first.
      expect([...(first.querySelector(".specs")?.querySelectorAll("dt, dd") ?? [])].map(text)).toEqual([
        "Volume",
        "30 L",
        "Weight",
        "812 g",
        // Both unit labels are in the markup; CSS shows the one for the current units.
        "Grams / litreLitres / pound",
        "27.1 g/L",
        "H × W × D",
        "46 cm × 28 cm × 13 cm converted from the maker’s inches",
        "Fabric",
        // The build's grade; the maker's wording for it is not shown.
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
      expect(first.querySelectorAll(".specs")).toHaveLength(2);
      expect(text(first.querySelector(".bsw legend"))).toBe("2 versions of the Example Pack 30L");
      // A single-build model has no build switch.
      expect(cards[1]?.querySelector(".bsw")).toBeNull();
    } finally {
      done();
    }
  });

  it("marks every measurement with its unit and canonical value, the text in metric", () => {
    const { root, done } = listing();
    try {
      const weight = root.querySelector('.card .specs [data-unit="g"]');
      expect(weight?.getAttribute("data-v")).toBe("812");
      expect(weight?.textContent).toBe("812\u202fg");
      const kg = root.querySelector('.card .specs [data-unit="g"][data-v="1234"]');
      expect(kg?.textContent).toBe("1\u202f234\u202fg");
      // v29 shows whole grams everywhere, never kilograms.
      expect(root.textContent).not.toMatch(/\bkg\b/);
      // Volume is never converted (units rule 5): litres carry no unit marker for the scripts to switch.
      expect(root.querySelector('[data-unit="l"]')).toBeNull();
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
        // This illustrated bag's widest pair fills 307px at the shared reference scale.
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
          "950 g converted unverified",
          "○46.3 g/L (weakest)",
          "●$150.50 (best)",
          "Second Maker",
          "Structured",
          "–",
          "–",
        ],
      ]);
      expect(rows.map((tr) => [...tr.children].map((c) => c.getAttribute("data-sort-value")))).toEqual([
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
      expect(rows.map((tr) => [...tr.children].map((c) => c.getAttribute("data-sort-max")).filter(Boolean))).toEqual([
        ["1234", "41.1", "249", "16"],
        [],
      ]);
      expect(rows.map((tr) => tr.getAttribute("data-class"))).toEqual(["ultralight", "structured"]);
      expect(rows[0]?.querySelector("th a")?.getAttribute("href")).toBe("/bags/example-pack-30l");
    } finally {
      done();
    }
  });

  it("draws the chart as inline SVG: one dot per build and one label per model", () => {
    const { root, done } = listing();
    try {
      const svg = root.querySelector("#map svg");
      expect(svg?.getAttribute("role")).toBe("img");
      expect(text(svg?.querySelector("desc"))).toBe(
        "One mark per point, volume across and weight up, its shape and colour by kind of pack as the legend below " +
          "shows (structured a filled dot, ultralight a square, packable a ring), with lines of equal grams per " +
          "litre. Versions of one model share a mark where their volume and weight match. The comparison table " +
          "has one row per bag. Each bag’s page lists its versions.",
      );
      // A dot per build: circles, and squares for ultralight builds (shape as well as colour per class).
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
    const { root, done } = listing();
    try {
      const svg = root.querySelector("#map svg");
      const groups = [...(svg?.querySelectorAll("g[class^='r']") ?? [])];
      // The synthetic data's plot (20 to 35 L, 600 to 1400 g) is crossed by every metric line from 60 down to 20 g/L
      // and every imperial line from 7 to 20 L/lb; 30 L/lb (15.1 g/L) stays under it, so slot 8 has no imperial line
      // (`no-i`). Metric's tenth line (15 g/L) stays under the plot too and imperial has only nine lines, so slot 9
      // has a line in neither unit and is left out. Each slot keeps its metric colour.
      expect(groups.map((g) => g.getAttribute("class"))).toEqual([
        "r60 s0",
        "r55 s1",
        "r50 s2",
        "r45 s3",
        "r40 s4",
        "r35 s5",
        "r30 s6",
        "r25 s7",
        "r20 s8 no-i",
      ]);
      for (const g of groups) {
        expect(g.querySelectorAll("line.ray")).toHaveLength(1);
        // One long line from the data origin, clipped to the plot; the stylesheet turns it to its angle.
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
      // The clip box is given relative to the origin each line's group is moved to: with that move it is the plot.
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
      // Example Pack 30L has two builds at 30 L: one bar behind its dots, and its heavier build's dot is the small one.
      expect(svg?.querySelectorAll("rect.vbar")).toHaveLength(1);
      // Example Pack is ultralight, so its small dot is a square of the small dot's size (6.4 = 2 x 3.2).
      expect([...(svg?.querySelectorAll(".dot-2") ?? [])].map((c) => [c.tagName, c.getAttribute("width")])).toEqual([
        ["rect", "6.4"],
      ]);
      const order = [...(svg?.children ?? [])].map((el) => el.getAttribute("class") ?? "");
      // The bar carries its model's class (`vbar c-<class>`), so it is found by its class token.
      const bar = order.findIndex((c) => c.split(" ").includes("vbar"));
      expect(bar).toBeGreaterThan(-1);
      expect(bar).toBeLessThan(order.findIndex((c) => c.startsWith("dot")));
      expect(svg?.querySelector("[style]")).toBeNull();
    } finally {
      done();
    }
  });

  it("tags each dot with its model: two models at one point keep a main dot each, one model's twin builds one", () => {
    // Synthetic models on the public catalogue's shape, from the fixture's single-build model.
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
    const { root, done } = mount(() => (
      <ListingPage models={models} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      const dots = [...root.querySelectorAll("#map svg circle.dot")];
      expect(dots.map((d) => [d.getAttribute("data-m"), d.getAttribute("r")])).toEqual([
        ["same-point-a", "6"],
        ["same-point-b", "6"],
      ]);
      expect(new Set(dots.map((d) => `${d.getAttribute("cx")},${d.getAttribute("cy")}`)).size).toBe(1);
    } finally {
      done();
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
              // Cited here without its archived copy so bagReferences includes the entry; only dimensionsSource
              // (with lowercase host and the copy) makes every link of it appear on the card.
              cite("https://WWW.EXAMPLE.COM/size-guide"),
              cite(page("hidden-opening")),
            ],
          },
        ],
      },
      // A spec citation counts as much as a claim's; a source beside a null field (opening: null or laptopInches: null)
      // is not rendered and must not enter cardHrefs.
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
      // The href set the filter uses is exactly what the bag page's card renders.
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
    const { root, done } = listing();
    try {
      // Only Makers stays on the listing; review and launch lists live on each bag's page.
      expect([...root.querySelectorAll("#about h3")].map(text)).toEqual(["Makers"]);
      // The paragraph thanks the sources once and lets the headings name them; it does not narrate how the cards were
      // put together (voice-sol r1), which sources supplied the "Maker says" lines (73 voice-sol r3), or repeat where
      // to go for more (73 voice-sol r5).
      const about = text(root.querySelector("#about .about-p"));
      expect(about).toBe(
        "Carry Journal is a hobby site. I’m grateful to the makers, reviewers and owners who shared their work.",
      );
      expect([...root.querySelectorAll("#about .about-p")].map(text)).toContain(
        "Reviews, videos and owner posts are linked on each bag’s page.",
      );
      expect(text(root.querySelector("#about"))).not.toMatch(/See the makers|For more on any of these bags/);
      expect(about).not.toMatch(/\bthe cards draw on\b|\blinked from some\b/i);
      expect([...root.querySelectorAll("#about .refs")].map((ul) => [...ul.querySelectorAll("a")].map(text))).toEqual([
        ["Example Maker", "Second Maker"],
      ]);
      // Each fabric family card links to the note that sources its claims.
      expect([...root.querySelectorAll(".fab-card h3 a")].map((a) => a.getAttribute("href"))).toEqual([
        "/fabrics/ultra#x-tx",
        "/fabrics/ultra",
        "/fabrics/graflyte#numbers",
        "/fabrics/uhmwpe#house",
      ]);
      // Lists styled without markers keep their role in Safari only with role="list" (G4).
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
      // Each build's own fabric style, as the listing names it, not only "UHMWPE".
      expect([...root.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map(text))).toEqual([
        ["Light Sold as Example Pack 30L Light", "812 g", "30 L", "ULTRA 200X", "27.1 g/L", "$199"],
        ["Heavy Sold as Example Pack 30L Heavy", "1 234 g", "30 L", "ULTRA 400X", "41.1 g/L", "$249"],
      ]);
      // Each build's spec grid names its own style, in the order the switch lists the builds (the lightest first), as
      // on the listing card.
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
      // Beside each build's own figure, the range across the builds, low to high in each unit system.
      expect(specValues(root, "Grams / litreLitres / pound")).toEqual([
        "27.1 g/L 27.1–41.1 g/L11.0–16.7 L/lb across its versions",
        "41.1 g/L 27.1–41.1 g/L11.0–16.7 L/lb across its versions",
      ]);
      // The table's row headers carry each build's exact name, so the spec sheet does not repeat one.
      expect(specCells(root, "Full name")).toEqual([]);
      expect(root.querySelector("tbody th")?.getAttribute("scope")).toBe("row");
      expect(root.querySelector('a[href="/uhmwpe-backpacks"]')?.textContent).toBe("All backpacks");
    } finally {
      done();
    }
  });

  it("names a build that lists no style by its fabric class, beside the other build's style", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    // The Light build (the card's first) loses its listed style; the Heavy build keeps ULTRA 400X.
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
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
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
      // Product links stay on both surfaces. Spec and claim credits stay on the bag page.
      const specLinks = (card: Element | null | undefined, selector: string) =>
        [...(card?.querySelectorAll(selector) ?? [])].map((a) => [
          a.getAttribute("href"),
          a.getAttribute("aria-label"),
        ]);
      expect(specLinks(onBag, ".bp a.ext").length).toBeGreaterThan(0);
      expect(specLinks(onListing, ".bp a.ext")).toEqual([]);
      expect(specLinks(onBag, ".card-head a.ext")).toEqual(specLinks(onListing, ".card-head a.ext"));
      // For a bag with <= 3 points per side, the claim texts themselves match once inline sources are stripped.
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
      expect(onListing?.querySelector(".more a")?.getAttribute("href")).toBe(`/bags/${model.slug}#reviews`);
      // Every point and maker line is under `#reviews`.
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
    const launched = { ...model, makerSays: [...model.makerSays, { text: "New in 2026.", sources: [launch] }] };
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
      // The retailer page is cited only for where a build is made, so it stays beside that figure.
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
      // Lists styled without markers keep their role in Safari only with role="list" (G4).
      const lists = [...root.querySelectorAll("ol, ul")];
      expect(lists.length).toBeGreaterThan(1);
      for (const list of lists) expect(list.getAttribute("role"), list.className).toBe("list");
    } finally {
      done();
    }
    // A claim citing a retailer's owner reviews renders under "Owner reviews on retailers' pages".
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
    // A bag whose points cite none of them has no such section.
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
    const compared = { ...single, builds: [{ ...build, otherBuilds: [{ ...other, slug: "not-listed" }] }] };
    const { root, done } = mount(() => <BagPage model={compared} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(text(root.querySelector(".hero .lede"))).toBe("950 g · 20.5 L");
      expect(text(root.querySelector(".gl-k"))).toBe("Compared with the rest of its versions");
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
      // One build has no range across builds, no switch, no points and so no sources.
      expect(specValues(root, "Grams / litreLitres / pound")).toEqual(["46.3 g/L"]);
      expect(root.querySelector(".bsw, [data-bp], #reviews, .bag-refs")).toBeNull();
      expect(root.querySelector('a[href="/uhmwpe-backpacks"]')?.textContent).toBe("All backpacks");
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
  // The front view's body is drawn 5 % shorter than the side view's, so it carries a factor of 1.05.
  const SCALED = { ...DRAWING, front: { ...DRAWING.front, scale: 1.05 } };

  it("draws a corrected listing view taller by its factor, the side unchanged, and keeps the height line at the published height", () => {
    const { root, done } = mount(() => (
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": SCALED }}
      />
    ));
    try {
      const card = root.querySelector("ol.cards > li");
      const imgs = [...(card?.querySelectorAll(".draw img") ?? [])];
      expect(imgs.map((img) => [img.getAttribute("width"), img.getAttribute("height")])).toEqual([
        // The pair fills 307px; the front keeps its 1.05 body correction.
        ["222", "296"],
        ["85", "282"],
      ]);
      // The height line's length is set by a hidden strut of the published height, not by the scaled drawing.
      const strut = card?.querySelector(".dh svg");
      expect([strut?.getAttribute("height"), strut?.getAttribute("aria-hidden")]).toEqual(["282", "true"]);
    } finally {
      done();
    }
  });

  it("keeps a build's own height line at the published height too, when only some builds have a size", () => {
    const [multi, ...others] = CATALOGUE.models;
    if (!multi) throw new Error("fixture has no model");
    // The Heavy build loses its size, so the card draws one height line for the Light build alone (`data-bp="1"`).
    const partial = {
      ...multi,
      builds: multi.builds.map((b) =>
        b.slug.endsWith("-light") ? b : { ...b, dimensionsMm: null, dimensionsSource: null },
      ),
    };
    const { root, done } = mount(() => (
      <ListingPage
        models={[partial, ...others]}
        section={CATALOGUE.section}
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
      // The front view is drawn 1.05 times the strut; the strut is the published height, as on a one-rule card.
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
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": DRAWING }}
      />
    ));
    try {
      const card = root.querySelector("ol.cards > li");
      expect(card?.querySelector(".dh svg")?.getAttribute("height")).toBe(
        card?.querySelector(".draw img")?.getAttribute("height"),
      );
    } finally {
      done();
    }
  });

  it("sizes the bag page's sketches to 180 px, a corrected view by its factor, with its own aspect ratio", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    for (const [drawing, front] of [
      [DRAWING, ["135", "180"]],
      [SCALED, ["142", "189"]],
    ] as const) {
      const { root, done } = mount(() => <BagPage model={model} drawing={drawing} {...FROM_CATALOGUE} />);
      try {
        const imgs = [...root.querySelectorAll(".draw img")];
        expect(imgs.map((img) => [img.getAttribute("width"), img.getAttribute("height")])).toEqual([
          front,
          ["54", "180"],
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
      expect(root.querySelector('a[href="/uhmwpe-backpacks"]')).not.toBeNull();
      // The link is named as the page it leads to, as the nav and the listing's own heading name it (73 voice-sol r11).
      expect(text(root.querySelector(".lede"))).toBe("Browse UHMWPE backpacks.");
      expect(text(root.querySelector(".lede a"))).toBe("UHMWPE backpacks");
    } finally {
      done();
    }
  });
});

describe("review round 5", () => {
  it("lazy-loads the listing cards' sketches but not the bag page's, whose largest view on a phone is fetched first (LCP)", () => {
    const listing = mount(() => (
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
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
      // The fixture's front view (3:4) is drawn wider than its side view (3:10) at the same height: it is the LCP.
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

  it("renders every maker and fabric filter option in the static HTML, as the island would list them", () => {
    const { root, done } = mount(() => (
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const values = (sel: string) => [...root.querySelectorAll(`${sel} option`)].map((o) => o.getAttribute("value"));
      expect(values("[data-filter-maker]")).toEqual(["", "Example Maker", "Second Maker"]);
      // One option per card's fabric (each model's lightest build), as data-fabric carries it.
      expect(values("[data-filter-fabric]")).toEqual(["", "UHMWPE", "X-Pac"]);
    } finally {
      done();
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
      // The theme switch is one button that cycles Auto, Light and Dark (v29's header), on every page.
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
        <ListingPage models={models} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
      ));
      try {
        return text(root.querySelector("#map .lede")) ?? "";
      } finally {
        done();
      }
    };
    const [ultralight, structured] = CATALOGUE.models;
    if (!ultralight || !structured) throw new Error("fixture has two models");
    // One packable build: named, with a singular verb, after the other classes.
    expect(lede([ultralight, { ...structured, buildClass: "packable" }])).toBe(
      "Ultralight packs run 27.1 to 41.1 g/L11.0 to 16.7 L/lb. " +
        'The one packable backpack, Second Maker’s Test Bag <20L> & "Co", sits at 46.3 g/L.',
    );
    // One packable build with a named collaborator: credits both makers (gate r3 P3).
    expect(lede([ultralight, { ...structured, buildClass: "packable", collab: "Partner Lab" }])).toContain(
      'The one packable backpack, Second Maker × Partner Lab’s Test Bag <20L> & "Co", sits at 46.3 g/L.',
    );
    // Two packable builds: the class and its range, no name.
    expect(lede([{ ...ultralight, buildClass: "packable" }, structured])).toBe(
      "Structured packs sit at 46.3 g/L. Frames, padding and heavier zips add weight. " +
        "Packable backpacks run 27.1 to 41.1 g/L11.0 to 16.7 L/lb.",
    );
    // No packable build: no packable sentence.
    expect(lede(CATALOGUE.models)).not.toMatch(/packable/i);
  });

  it("orders a grams-per-litre range low to high in each unit system (litres per pound runs the other way)", () => {
    const { root, done } = mount(() => (
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const values = (el: Element | null | undefined) =>
        [...(el?.querySelectorAll('[data-unit="gpl"]') ?? [])].map((s) => s.getAttribute("data-v"));
      const copies = (el: Element | null | undefined, units: "u-m" | "u-i") =>
        [...(el?.querySelectorAll(`.${units}`) ?? [])].map(text);
      // The chart lede gives each build class's range: ultralight 27.1 to 41.1, structured a single value.
      const lede = root.querySelector("#map .lede");
      // The lede opens with the measured ranges, with no signpost sentence before them (73 voice-sol r7), and
      // never claims that construction outweighs fabric (73 voice-sol r6); the ranges carry each unit system's figures.
      expect(copies(lede, "u-m")).toEqual(["27.1 to 41.1 g/L"]);
      expect(copies(lede, "u-i")).toEqual(["11.0 to 16.7 L/lb"]);
      expect(text(lede)).not.toMatch(/more difference|choice of fabric/);
      expect(text(lede)).not.toMatch(/follows build type/);
      expect(text(lede)).not.toMatch(/occupy different ranges/);
      expect(text(lede)).toBe(
        "Ultralight packs run 27.1 to 41.1 g/L11.0 to 16.7 L/lb. " +
          "Structured packs sit at 46.3 g/L. Frames, padding and heavier zips add weight.",
      );
      // A card's spec grid shows one build, so one value, not a range.
      const spec = root.querySelector(".card .specs div:nth-child(3) dd");
      expect(values(spec)).toEqual(["27.1"]);
    } finally {
      done();
    }
  });
});

describe("review round 6, listing", () => {
  it("shows the fabric filter and fabric sort only when the cards have more than one fabric", () => {
    const two = mount(() => (
      <ListingPage
        models={CATALOGUE.models}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      expect(two.root.querySelector("[data-filter-fabric]")).not.toBeNull();
      expect(two.root.querySelector('[data-sort-select] option[value="fabric-asc"]')).not.toBeNull();
    } finally {
      two.done();
    }
    const uhmwpeOnly = CATALOGUE.models.filter((m) => m.builds.every((b) => b.fabric === "uhmwpe"));
    expect(uhmwpeOnly.length).toBeGreaterThan(0);
    const one = mount(() => (
      <ListingPage models={uhmwpeOnly} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      expect(one.root.querySelector("[data-filter-fabric]")).toBeNull();
      expect(one.root.querySelector('[data-sort-select] option[value="fabric-asc"]')).toBeNull();
      expect(one.root.querySelector("[data-filter-maker]")).not.toBeNull();
    } finally {
      one.done();
    }
  });

  it("renders an empty state, with no ranges, chart, cards or table, when the section lists no builds", () => {
    const { root, done } = mount(() => (
      <ListingPage models={[]} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      expect(text(root.querySelector("h1"))).toBe("UHMWPE backpacks");
      expect(text(root.querySelector(".empty"))).toBe("No backpacks are listed in this section yet.");
      expect(root.querySelector("#map, #packs, #table, .chip, [data-controls='listing']")).toBeNull();
    } finally {
      done();
    }
  });
});
