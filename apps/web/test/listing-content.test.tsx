import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { buildSwitchCss } from "../src/build-switch.ts";
import { fabricNotePath } from "../src/listing-view.ts";
import { FAMILIES, ListingPage } from "../src/pages.tsx";
import { CATALOGUE } from "./fixtures.ts";

/** The listing content slice: the export's fields on the listing, from the synthetic catalogue. */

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
const texts = (els: Iterable<Element>) => [...els].map(text);

const VIEW = (code: string, view: string) => ({
  src: `/drawings/${code}/sketch/${code}-sketch-${view}.svg`,
  width: 300,
  height: 400,
});
const FULL_SET = {
  front: VIEW("expk", "front"),
  side: VIEW("expk", "side"),
  back: VIEW("expk", "back"),
  iso: VIEW("expk", "iso"),
};

function withListing<T>(run: (root: HTMLElement) => T, drawings = { "example-pack-30l": FULL_SET }): T {
  const { root, done } = mount(() => (
    <ListingPage
      models={CATALOGUE.models}
      section={CATALOGUE.section}
      references={CATALOGUE.references}
      drawings={drawings}
    />
  ));
  try {
    return run(root);
  } finally {
    done();
  }
}

const card = (root: HTMLElement, slug: string) => root.querySelector<HTMLElement>(`#bag-${slug}`);

describe("the hero", () => {
  it("has the updated date, the subtitle in the owner's voice and jump links to each section and card", () => {
    withListing((root) => {
      const hero = root.querySelector(".hero");
      expect(text(hero?.querySelector(".kicker"))).toBe("Updated 18 Nov 2026");
      expect(text(hero?.querySelector(".thin"))).toBe(
        "My running list of EDC and travel packs in Challenge ULTRA and ALUULA Graflyte.",
      );
      // The subtitle carries the intro: no second paragraph repeats the title and subtitle (voice review r4).
      expect(hero?.querySelector(".intro")).toBeNull();
      const jumps = [...(hero?.querySelectorAll(".jump a") ?? [])];
      expect(jumps.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
        ["#map", "Chart"],
        ["#packs", "Spec sheets & drawings"],
        ["#table", "Comparison table"],
        ["#about", "References"],
        ["#bag-example-pack-30l", expect.any(String)],
        ["#bag-test-bag-20l", expect.any(String)],
      ]);
      for (const a of jumps) expect(root.querySelector(a.getAttribute("href") ?? "")).not.toBeNull();
      expect(hero?.querySelector(".jump")?.getAttribute("aria-label")).toBe("Jump to a section or backpack");
    });
  });
});

describe("the hero states what is listed, never how it was chosen (site audit 0.16)", () => {
  it("shows no left-out bags, which the export no longer carries", () => {
    expect(CATALOGUE.section).not.toHaveProperty("leftOut");
    withListing((root) => {
      expect(root.querySelector(".left-out")).toBeNull();
      expect(root.textContent).not.toMatch(/Left out/i);
      expect(root.textContent).not.toContain("Left Out Pack");
    });
  });

  it("has no scope box with the selection tests", () => {
    withListing((root) => {
      expect(root.querySelector(".pscope, #scopeH")).toBeNull();
      expect(root.textContent).not.toContain("What’s on this page");
      expect(root.textContent).not.toMatch(/A fabric is out if/);
    });
  });

  it("shows neither an approach line, which the export no longer carries, nor the method sentences in the hero", () => {
    expect(CATALOGUE.section.intro).not.toHaveProperty("approach");
    withListing((root) => {
      const hero = root.querySelector(".hero")?.textContent ?? "";
      expect(hero).not.toMatch(/checked specs next to what reviewers/i);
      expect(hero).not.toMatch(/As I get to review/);
      expect(hero).not.toMatch(/Specs and prices come from/);
    });
  });
});

describe("the fabric section", () => {
  it("links the fabric notes, counts nothing and says which models use each fabric", () => {
    withListing((root) => {
      const lede = root.querySelector("#fabric .lede");
      expect(text(lede)).toContain("for the same weight. ALUULA Graflyte is the newcomer");
      expect(text(lede)).not.toMatch(/builds? appears? here/);
      expect(lede?.querySelector("a")?.getAttribute("href")).toBe("/fabrics");
      expect(text(lede?.querySelector("a"))).toBe("fabric notes");
      expect(
        [...root.querySelectorAll(".fab-card")].map((c) => [
          text(c.querySelector("h3")),
          text(c.querySelector(".used")),
        ]),
      ).toEqual([
        ["ULTRA 200X", "Used by: Example Maker Example Pack 30L"],
        ["ULTRA 200TX / 400TX", undefined],
        ["ULTRA 400X", "Used by: Example Maker Example Pack 30L"],
        ["ULTRA 800 / 800TX", undefined],
        ["ALUULA Graflyte", undefined],
      ]);
    });
  });

  it("puts the cross-ply in ULTRA X and TX only, and says first-generation ULTRA 800 has none (Sol gate r2, voice-sol)", () => {
    withListing((root) => {
      const lede = text(root.querySelector("#fabric .lede"));
      expect(lede).toContain(
        "Challenge ULTRA has a woven face of UHMWPE and high-tenacity polyester over a waterproof PET film. X and TX " +
          "styles add a cross-ply. As of 23 Oct 2026, UHMWPE makers claimed up to 15 times the strength of steel for " +
          "the same weight.",
      );
      const card = (name: string) =>
        text(
          [...root.querySelectorAll(".fab-card")]
            .find((c) => text(c.querySelector("h3")) === name)
            ?.querySelector("p:not(.used)"),
        );
      expect(card("ULTRA 800 / 800TX")).toBe(
        "First-generation ULTRA 800 has a woven face over 0.5 mil film with no cross-ply. ULTRA 800TX adds a cross-ply " +
          "and a polyester ripstop backer. On 23 Oct 2026, Challenge listed ULTRA 800TX at 415 g/m² and described it as " +
          "ULTRA 800X with a 70d backer.",
      );
      expect(card("ALUULA Graflyte")).toMatch(/ ALUULA’s May 2024 abrasion and tear figures give no test method\.$/);
    });
  });

  it("gives every ULTRA or Graflyte grade a card names a family card, ULTRA 800 and 800TX included (D-12)", () => {
    const [first, ...rest] = CATALOGUE.models;
    if (!first) throw new Error("fixture has a model");
    // A Dragonfly-like model: one build in four grades, one in two.
    const grades = [
      [
        { style: "ULTRA 400X", family: "ULTRA X" },
        { style: "ULTRA 400TX", family: "ULTRA TX" },
        { style: "ULTRA 800TX", family: "ULTRA TX" },
        { style: "ULTRA 800", family: "ULTRA" },
      ],
      [
        { style: "ULTRA 400TX", family: "ULTRA TX" },
        { style: "ULTRA 800TX", family: "ULTRA TX" },
      ],
    ];
    const mixed = { ...first, builds: first.builds.map((b, i) => ({ ...b, shellFabrics: grades[i % 2] ?? [] })) };
    const { root, done } = mount(() => (
      <ListingPage
        models={[mixed, ...rest]}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const shown = new Set(
        [...root.querySelectorAll(".specs > div")]
          .filter((cell) => text(cell.querySelector("dt")) === "Fabric")
          .flatMap((cell) => (text(cell.querySelector("dd")) ?? "").split(" · ")),
      );
      expect([...shown].filter((g) => g.startsWith("ULTRA 8")).sort((a, b) => a.localeCompare(b))).toEqual([
        "ULTRA 800",
        "ULTRA 800TX",
      ]);
      const covered = new Set<string>(FAMILIES.flatMap((f) => f.styles));
      for (const grade of shown) {
        if (fabricNotePath(grade)) expect(covered.has(grade), grade).toBe(true);
      }
      const eight = [...root.querySelectorAll(".fab-card")].find(
        (c) => text(c.querySelector("h3")) === "ULTRA 800 / 800TX",
      );
      expect(text(eight?.querySelector(".used"))).toBe(
        "Used by: Example Maker Example Pack 30L (ULTRA 800, ULTRA 800TX)",
      );
    } finally {
      done();
    }
  });
});

describe("the chart", () => {
  it("colours each dot by its build class and names the classes in a legend", () => {
    withListing((root) => {
      const dots = [...root.querySelectorAll("#map .dot")].map((c) => c.getAttribute("class"));
      expect(dots.sort((a, b) => (a ?? "").localeCompare(b ?? ""))).toEqual([
        "dot c-structured",
        "dot c-ultralight",
        // The heavier Example Pack build is main's smaller second dot (#17), in its model's class colour.
        "dot dot-2 c-ultralight",
      ]);
      expect([...root.querySelectorAll("#map .legend .lg")].map((s) => [s.className, s.textContent])).toEqual([
        ["lg c-structured", "Structured"],
        ["lg c-ultralight", "Ultralight"],
      ]);
      expect(text(root.querySelector("#map desc"))).toContain("its shape and colour by build class");
    });
  });
});

describe("a multi-build card", () => {
  it("has a build switch whose first, checked build is the lightest, and one price, link and pane per build", () => {
    withListing((root) => {
      const c = card(root, "example-pack-30l");
      const radios = [...(c?.querySelectorAll<HTMLInputElement>(".bsw input") ?? [])];
      expect(radios.map((r) => [r.type, r.name, r.value, r.checked])).toEqual([
        ["radio", "b-example-pack-30l", "1", true],
        ["radio", "b-example-pack-30l", "2", false],
      ]);
      expect(texts(c?.querySelectorAll(".bsw label") ?? [])).toEqual([
        "Example Pack 30L Light",
        "Example Pack 30L Heavy",
      ]);
      expect(
        [...(c?.querySelectorAll(".buy") ?? [])].map((b) => [
          b.getAttribute("data-bp"),
          text(b.querySelector(".price")),
        ]),
      ).toEqual([
        ["1", "$199"],
        ["2", "$249"],
      ]);
      expect([...(c?.querySelectorAll(".buy a") ?? [])].map((a) => a.getAttribute("aria-label"))).toEqual([
        "View on example.com: Example Pack 30L Light",
        "View on example.com: Example Pack 30L Heavy",
      ]);
      expect([...(c?.querySelectorAll(".bp") ?? [])].map((p) => p.getAttribute("data-bp"))).toEqual(["1", "2"]);
    });
  });

  it("puts 'At a glance' in each pane: the figures and price, the rank, and the model's other builds", () => {
    withListing((root) => {
      const [light, heavy] = [...(card(root, "example-pack-30l")?.querySelectorAll(".ataglance") ?? [])];
      expect(texts(light?.querySelectorAll("h4, p") ?? [])).toEqual([
        "At a glance",
        "30 L · 812 g · 27.1 g/L · $199",
        "Against its other builds",
        "422 g lighter than Example Pack 30L Heavy (812 g against 1 234 g)",
        "About the same weight as Example Pack 30L Old (812 g, converted from the maker's pounds, compared in grams)",
      ]);
      // Each unit system names what is derived: metric shows the other build's grams converted from the maker's
      // pounds; imperial shows the maker's own pounds, so only the comparison, made in grams, is derived.
      expect(texts(light?.querySelectorAll(".gl-o .u-m") ?? [])).toEqual([", converted from the maker's pounds"]);
      expect(texts(light?.querySelectorAll(".gl-o .u-i") ?? [])).toEqual([", compared in grams"]);
      expect(texts(heavy?.querySelectorAll("p") ?? [])).toEqual([
        "30 L · 1 234 g · 41.1 g/L · $249",
        "Heaviest of the 2 builds listed",
        "Against its other builds",
        "422 g heavier than Example Pack 30L Light (1 234 g against 812 g)",
      ]);
    });
  });

  it("follows with For, Against and good-to-know lines with their sources, and Maker says", () => {
    withListing((root) => {
      const c = card(root, "example-pack-30l");
      expect(texts(c?.querySelectorAll(".pc h4, .maker-says h4") ?? [])).toEqual([
        "For",
        "Against",
        "Good to know",
        "Maker says",
      ]);
      expect(texts(c?.querySelectorAll(".pc.for li") ?? [])).toEqual([
        "Carries well when full.Example Reviews, Sample Video (YouTube) – Heavy version",
        "Opens wide.Example Forum",
      ]);
      expect(texts(c?.querySelectorAll(".pc.against li") ?? [])).toEqual([
        "The side pocket is shallow.Example Reviews",
      ]);
      expect(texts(c?.querySelectorAll(".pc.good li") ?? [])).toEqual(["Sold in two colours.Sample Video (YouTube)"]);
      expect(texts(c?.querySelectorAll(".maker-says li") ?? [])).toEqual([
        "A frame sheet that comes out.Example Maker",
      ]);
      expect([...(c?.querySelectorAll(".pc.for .sup a") ?? [])].map((a) => a.getAttribute("aria-label"))).toEqual([
        "Example Reviews on the Example Pack 30L",
        "Sample Video (YouTube) on the Example Pack 30L",
        "Example Forum on the Example Pack 30L",
      ]);
    });
  });

  it("states the sources, never the research: no sourcing sentence, no count and no build note (site audit 0.16)", () => {
    const [first] = CATALOGUE.models;
    expect(first).not.toHaveProperty("sourcing");
    withListing((root) => {
      const c = card(root, "example-pack-30l");
      expect(c?.querySelector(".sourcing")).toBeNull();
      expect(c?.textContent).not.toMatch(/Based on two synthetic reviews/);
      expect(c?.textContent).not.toContain("Also from a review of the Heavy build");
      expect(texts(c?.querySelectorAll(".pc .sup") ?? [])).toEqual([
        "Example Reviews, Sample Video (YouTube) – Heavy version",
        "Example Forum",
        "Example Reviews",
        "Sample Video (YouTube)",
      ]);
      expect(c?.textContent).not.toMatch(/\b(?:one|two|three|four) (?:reviews?|reviewers)\b/);
    });
  });

  it("names another version after the source that covered it only, never a blanket '(other versions)' (voice review)", () => {
    withListing((root) => {
      const c = card(root, "example-pack-30l");
      expect(c?.textContent).not.toContain("other versions");
      const line = c?.querySelector(".pc.for li .sup");
      // The version follows its own source's link, outside it; the other source has none.
      expect(texts(line?.querySelectorAll("a") ?? [])).toEqual(["Example Reviews", "Sample Video (YouTube)"]);
      expect(line?.lastChild?.textContent).toBe(" – Heavy version");
      expect(line?.textContent?.indexOf("Example Reviews –")).toBe(-1);
    });
  });

  it("draws the front and side views with their dimension lines, and the back and ¾ views behind a checkbox switch", () => {
    withListing((root) => {
      const draw = card(root, "example-pack-30l")?.querySelector(".draw");
      expect([...(draw?.querySelectorAll(".v-fs img") ?? [])].map((i) => i.getAttribute("alt"))).toEqual([
        "Line-art sketch of the Example Pack 30L, front view",
        "Line-art sketch of the Example Pack 30L, side view",
      ]);
      expect([...(draw?.querySelectorAll(".v-bi img") ?? [])].map((i) => i.getAttribute("alt"))).toEqual([
        "Line-art sketch of the Example Pack 30L, back view",
        "Line-art sketch of the Example Pack 30L, three-quarter view",
      ]);
      // The two builds differ in size, so each dimension has one label per build, following the build switch.
      expect(
        [...(draw?.querySelectorAll(".dh [data-bp]") ?? [])].map((s) => [s.getAttribute("data-bp"), text(s)]),
      ).toEqual([
        ["1", "46 cm"],
        ["2", "50 cm"],
      ]);
      expect(texts(draw?.querySelectorAll(".dw") ?? [])).toEqual(["28 cm30 cm", "13 cm20 cm deep"]);
      expect(draw?.querySelector('.dh [data-unit="mm"]')?.getAttribute("data-v")).toBe("457");
      const toggle = draw?.querySelector<HTMLInputElement>(".vsw input");
      expect(toggle?.type).toBe("checkbox");
      expect(text(draw?.querySelector(".vsw"))).toBe("Back & ¾ views of the Example Pack 30L");
      // The caption says what the drawing is; the fabric is named once, in each build's Fabric tile.
      expect(texts(draw?.querySelectorAll(".fig-cap > span") ?? [])).toEqual(["Sketch · to scale"]);
      const fabricTiles = [...(card(root, "example-pack-30l")?.querySelectorAll(".bp") ?? [])].map((pane) =>
        [...pane.querySelectorAll(".specs > div")].find((cell) => text(cell.querySelector("dt")) === "Fabric"),
      );
      // Each build's own grade, linked to its fabric note; the maker's wording is not shown.
      expect(fabricTiles.map((tile) => text(tile?.querySelector("dd")))).toEqual(["ULTRA 200X", "ULTRA 400X"]);
      expect(fabricTiles.map((tile) => tile?.querySelector("dd a")?.getAttribute("href"))).toEqual([
        "/fabrics/ultra",
        "/fabrics/ultra",
      ]);
      expect(text(card(root, "example-pack-30l"))).not.toContain("Example ULTRA 200X shell");
    });
  });
});

describe("the drawing's dimension rules follow the chosen build (r19, P3)", () => {
  const [multi, single] = CATALOGUE.models;
  if (!multi || !single) throw new Error("fixture has two models");
  // The card lists the lightest build (Light) first and the Heavy build second.
  const withSizes = (light: boolean, heavy: boolean) => ({
    ...multi,
    builds: multi.builds.map((b) =>
      (b.slug.endsWith("-light") ? light : heavy) ? b : { ...b, dimensionsMm: null, dimensionsSource: null },
    ),
  });
  const rules = (model: typeof multi) => {
    const { root, done } = mount(() => (
      <ListingPage
        models={[model, single]}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{ "example-pack-30l": FULL_SET }}
      />
    ));
    try {
      return [...(card(root, "example-pack-30l")?.querySelectorAll(".draw .dim") ?? [])].map((d) => [
        d.classList.contains("dh") ? "height" : "below",
        d.getAttribute("data-bp"),
        text(d),
      ]);
    } finally {
      done();
    }
  };

  it("draws only the second build's rules, shown when it is chosen, when the first build has no size", () => {
    expect(rules(withSizes(false, true))).toEqual([
      ["height", "2", "50 cm"],
      ["below", "2", "30 cm"],
      ["below", "2", "20 cm deep"],
    ]);
  });

  it("draws only the first build's rules, hidden when the second is chosen, when the second has no size", () => {
    expect(rules(withSizes(true, false))).toEqual([
      ["height", "1", "46 cm"],
      ["below", "1", "28 cm"],
      ["below", "1", "13 cm deep"],
    ]);
  });

  it("keeps one rule per dimension, its value following the switch, when every build has a size", () => {
    expect(rules(withSizes(true, true))).toEqual([
      ["height", null, "46 cm50 cm"],
      ["below", null, "28 cm30 cm"],
      ["below", null, "13 cm20 cm deep"],
    ]);
    expect(rules(withSizes(false, false))).toEqual([]);
  });

  it("shows a chosen build's height rule with its own layout, not as inline text", () => {
    const css = buildSwitchCss();
    expect(css).toMatch(/\.card:has\(\.bsw input\[value="2"\]:checked\) \.dh\[data-bp="2"\][^{]*\{\s*display: flex;/);
    expect(css).toContain('.card:has(.bsw input[value="20"]:checked) .dh[data-bp="20"]');
  });
});

describe("a single-build card with missing fields", () => {
  it("has no build switch and no pane marks, and leaves out every row and block it has no value for", () => {
    withListing((root) => {
      const c = card(root, "test-bag-20l");
      expect(c?.querySelector(".bsw")).toBeNull();
      expect(c?.querySelector("[data-bp]")).toBeNull();
      expect(text(c?.querySelector(".price"))).toBe("$150.50");
      expect(texts(c?.querySelectorAll(".specs dt") ?? [])).toEqual([
        "Volume",
        "Weight",
        "Grams / litreLitres / pound",
        "H × W × D",
        // The grade from the listed shell fabric.
        "Fabric",
        "Source",
      ]);
      for (const dd of c?.querySelectorAll(".specs dd") ?? []) expect(text(dd)).not.toBe("");
      const fabric = [...(c?.querySelectorAll(".specs > div") ?? [])].find(
        (cell) => text(cell.querySelector("dt")) === "Fabric",
      );
      // A grade with no fabric note of its own is plain text.
      expect(text(fabric?.querySelector("dd"))).toBe("Example Laminate");
      expect(fabric?.querySelector("a")).toBeNull();
      expect(text(c?.querySelector(".specs div:nth-child(2) dd"))).toBe(
        "950 g converted from the maker's pounds unverified",
      );
      // With no source, the metric-only conversion note hides in imperial mode; "unverified" does not.
      expect(texts(c?.querySelectorAll(".specs div:nth-child(2) dd .sub.u-m") ?? [])).toEqual([
        "converted from the maker's pounds",
      ]);
      expect(c?.querySelector(".specs div:nth-child(2) dd .unv")?.closest(".u-m")).toBeNull();
      expect(texts(c?.querySelectorAll(".ataglance p") ?? [])).toEqual([
        "20.5 L · 950 g unverified · 46.3 g/L · $150.50",
        "Lightest of the 2 builds listed",
      ]);
      expect(c?.querySelector(".sourcing, .pros, .pc, .maker-says")).toBeNull();
      // No drawing: no views switch.
      expect(c?.querySelector(".vsw")).toBeNull();
      expect(text(c?.querySelector(".fig-cap span"))).toBe("Drawing to follow");
    });
  });
});

describe("outbound links", () => {
  it("are https only, rel=noopener, marked external, and named to make sense out of context", () => {
    withListing((root) => {
      const links = [...root.querySelectorAll<HTMLAnchorElement>("a[href^='http']")];
      expect(links.length).toBeGreaterThan(10);
      for (const a of links) {
        expect(a.getAttribute("href")).toMatch(/^https:\/\/[^/]+\./);
        expect(a.getAttribute("rel")).toBe("noopener");
        expect(a.classList.contains("ext"), a.outerHTML).toBe(true);
        const name = a.getAttribute("aria-label") ?? text(a) ?? "";
        // The visible text is part of the name (WCAG 2.5.3), and no name is a bare arrow.
        expect(name.startsWith(text(a) ?? "∅"), a.outerHTML).toBe(true);
        expect(name.length).toBeGreaterThan(3);
      }
      const spec = card(root, "test-bag-20l")?.querySelector(".specs .wide a");
      expect([spec?.getAttribute("aria-label"), text(spec)]).toEqual([
        "second.example.org: price source for the Test Bag 20L",
        "second.example.org",
      ]);
      // The Maker cell's checked date is in the source link's accessible name, and hidden from linear reading visually.
      const madeSource = root.querySelector('#table tbody td[data-sort-value="Example Maker"] a');
      expect(madeSource?.getAttribute("aria-label")).toBe(
        "Example Shop: where the Example Pack 30L Light is made, checked 17 Nov 2026",
      );
      expect(madeSource?.nextElementSibling?.getAttribute("aria-hidden")).toBe("true");
      expect(text(madeSource?.nextElementSibling)).toBe(", 17 Nov 2026");
    });
  });
});

describe("the listing controls", () => {
  it("offer the price and grams-per-litre sorts and one chip per build class present, all hidden until the script runs", () => {
    withListing((root) => {
      const controls = root.querySelector<HTMLElement>('[data-controls="listing"]');
      expect(controls?.hidden).toBe(true);
      const sorts = [...root.querySelectorAll("[data-sort-select] option")].map((o) => o.getAttribute("value"));
      expect(sorts).toEqual(expect.arrayContaining(["weight-asc", "capacity-asc", "price-asc", "gpl-asc"]));
      expect(
        [...root.querySelectorAll("[data-filter-class]")].map((b) => [
          b.getAttribute("data-filter-class"),
          b.getAttribute("aria-pressed"),
          b.textContent,
        ]),
      ).toEqual([
        ["structured", "false", "Structured"],
        ["ultralight", "false", "Ultralight"],
      ]);
    });
  });

  it("keeps the table's Price column sortable when every listed price is in one currency", () => {
    withListing((root) => {
      const price = [...root.querySelectorAll("#table thead th")].find(
        (th) => text(th.querySelector(".sort-txt") ?? th) === "Price",
      );
      expect(price?.getAttribute("data-sort-key")).toBe("price");
    });
  });

  it("leaves out the price sort when the listed prices are in more than one currency", () => {
    const [a, b] = CATALOGUE.models;
    if (!a || !b) throw new Error("fixture has two models");
    const euro = { ...b, builds: b.builds.map((x) => ({ ...x, listPrice: { amount: 99, currency: "EUR" } })) };
    const { root, done } = mount(() => (
      <ListingPage models={[a, euro]} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      expect(root.querySelector('[data-sort-select] option[value="price-asc"]')).toBeNull();
      // The table still shows each price (column 6) but marks none best or weakest across currencies.
      expect(root.querySelector("#table td.best:nth-child(6), #table td.worst:nth-child(6)")).toBeNull();
      // Numeric column headings carry `num` so alignment follows the column, not its table position.
      const numHeads = [...root.querySelectorAll("#table thead th.num")].map((th) =>
        text(th.querySelector(".sort-txt") ?? th),
      );
      expect(numHeads).toEqual(["Volume", "Weight", "g/LL/lb", "Price", "Laptop"]);
      // Nor can the table be sorted by Price: raw amounts in different currencies do not compare.
      const price = [...root.querySelectorAll("#table thead th")].find(
        (th) => text(th.querySelector(".sort-txt") ?? th) === "Price",
      );
      expect(price).toBeDefined();
      expect(price?.hasAttribute("data-sort-key")).toBe(false);
    } finally {
      done();
    }
  });

  it("hides duplicate per-build height lines in browsers without :has() so rotated labels never overlap (r19 Claude, P3)", () => {
    const css = buildSwitchCss(3);
    expect(css).toMatch(
      /@supports not selector\(:has\(\*\)\)\s*\{\s*\.dh\[data-bp\] ~ \.dh\[data-bp\]\s*\{\s*display:\s*none;\s*\}\s*\}/,
    );
  });
});

describe("converted figures", () => {
  it("name the source first and the conversion after it, on one line, so neither reads as a rate", () => {
    const [first, ...rest] = CATALOGUE.models;
    if (!first) throw new Error("fixture has a model");
    const converted = {
      ...first,
      builds: first.builds.map((b) => ({
        ...b,
        converted: { weight: true, dimensions: true },
        otherBuilds: b.otherBuilds.map((o) => ({ ...o, converted: true })),
      })),
    };
    const { root, done } = mount(() => (
      <ListingPage
        models={[converted, ...rest]}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const spec = (term: string) =>
        [...(card(root, "example-pack-30l")?.querySelectorAll(".specs > div") ?? [])].find(
          (cell) => text(cell.querySelector("dt")) === term,
        );
      const weight = spec("Weight")?.querySelector("dd");
      const size = spec("H × W × D")?.querySelector("dd");
      expect(text(weight)).toBe("812 g per Example Maker, converted from the maker's pounds");
      expect(text(size)).toBe("46 cm × 28 cm × 13 cm per Example Size Guide, converted from the maker's inches");
      // The source and the conversion share one line (`.sub` is a block).
      expect(weight?.querySelectorAll(".sub")).toHaveLength(1);
      expect(size?.querySelectorAll(".sub")).toHaveLength(1);
      // The conversion note is metric-only (imperial mode shows the maker's own figure); the source stays visible.
      for (const [dd, unit] of [
        [weight, "pounds"],
        [size, "inches"],
      ] as const) {
        expect(texts(dd?.querySelectorAll(".sub .u-m") ?? [])).toEqual([`, converted from the maker's ${unit}`]);
        expect(dd?.querySelector(".sub a")?.closest(".u-m")).toBeNull();
        expect(text(dd?.querySelector(".sub a"))).not.toBe("");
      }
      expect(root.textContent).not.toMatch(/(inches|pounds) per /);
      // At a glance, every comparison line against a converted build carries both notes: metric says the other
      // build's grams were converted from the maker's pounds; imperial says the comparison was made in grams, on the
      // equal-weight line ("compared in grams") and on a line that states a difference ("difference calculated in grams").
      const others = [...(card(root, "example-pack-30l")?.querySelectorAll(".ataglance .gl-o") ?? [])];
      const equal = others.filter((line) => text(line)?.startsWith("About the same weight as"));
      const differ = others.filter((line) => /^About \d.* (lighter|heavier) than /.test(text(line) ?? ""));
      expect(equal.length).toBeGreaterThan(0);
      expect(differ.length).toBeGreaterThan(0);
      expect(equal.length + differ.length).toBe(others.length);
      for (const line of others) {
        expect(texts(line.querySelectorAll(".u-m"))).toEqual([", converted from the maker's pounds"]);
      }
      for (const line of equal) expect(texts(line.querySelectorAll(".u-i"))).toEqual([", compared in grams"]);
      for (const line of differ)
        expect(texts(line.querySelectorAll(".u-i"))).toEqual([", difference calculated in grams"]);
    } finally {
      done();
    }
  });
});
