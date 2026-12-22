import { readFileSync } from "node:fs";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { buildSwitchCss } from "../src/build-switch.ts";
import { combinedListings } from "../src/directory.ts";
import { fabricNotePath } from "../src/listing-view.ts";
import { BagPage, FAMILIES } from "../src/pages.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { modelSummary } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";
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

function withListing<T>(
  run: (root: HTMLElement) => T,
  drawings = { "example-pack-30l": FULL_SET },
  models = CATALOGUE.models,
): T {
  const { root, done } = mount(() => (
    <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={drawings} />
  ));
  try {
    return run(root);
  } finally {
    done();
  }
}

const card = (root: HTMLElement, slug: string) => root.querySelector<HTMLElement>(`#bag-${slug}`);

describe("the hero", () => {
  it("has a subtitle and jump links to each section and card", () => {
    withListing((root) => {
      const hero = root.querySelector(".hero");
      expect(text(hero?.querySelector(".thin"))?.length).toBeGreaterThan(0);
      expect(hero?.querySelector(".intro")).toBeNull();
      const jumps = [...(hero?.querySelectorAll(".jump a") ?? [])];
      expect(jumps.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
        ["#packs", "Specs and reviews"],
        ["#map", "Chart"],
        ["#fabric", "Fabrics"],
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

describe("the fabric section", () => {
  it("links the fabric notes, restricts the cross-ply to X and TX styles, and says which models use each fabric", () => {
    withListing(
      (root) => {
        const lede = root.querySelector("#fabric .lede");
        expect(text(lede)).toContain("X and TX styles add a cross-ply");
        const links = [...(lede?.querySelectorAll("a") ?? [])];
        expect(links.map((a) => a.getAttribute("href"))).toEqual([
          "/fabrics/uhmwpe#fibre",
          "/fabrics/graflyte",
          "/fabrics/uhmwpe#house",
          "/fabrics",
          "/fabrics/compare",
        ]);
        for (const a of links) expect(text(a)?.length).toBeGreaterThan(0);
        expect(
          [...root.querySelectorAll(".fab-card")].map((c) => [
            text(c.querySelector("h3")),
            text(c.querySelector(".used")),
          ]),
        ).toEqual([
          ["ULTRA X / ULTRA TX", "Used by: Example Maker Example Pack 30L"],
          ["ALUULA Graflyte", 'Used by: Example Maker Example Pack 30L; Second Maker Test Bag <20L> & "Co"'],
          ["ALPAKA Axodyne", 'Used by: Example Maker Example Pack 30L; Second Maker Test Bag <20L> & "Co"'],
        ]);
      },
      undefined,
      allFamilies,
    );
  });

  it("gives each fabric card whole sentences with no claim tag, and carries a pack count", () => {
    withListing(
      (root) => {
        expect(text(root.querySelector("#packs [data-count]"))).toBe("2 backpacks");
        const cards = [...root.querySelectorAll(".fab-card")].map((card) => [
          text(card.querySelector("h3")),
          card.querySelectorAll("em, i").length,
          /^\S.*\.$/.test(text(card.querySelector("p")) ?? ""),
        ]);
        expect(cards).toEqual([
          ["ULTRA X / ULTRA TX", 0, true],
          ["ALUULA Graflyte", 0, true],
          ["ALPAKA Axodyne", 0, true],
        ]);
      },
      undefined,
      allFamilies,
    );
  });

  it("gives every linked fabric grade a bag card names a family card (D-12)", () => {
    const [first, ...rest] = CATALOGUE.models;
    if (!first) throw new Error("fixture has a model");
    const grades = [
      [
        { style: "ULTRA 400X", family: "ULTRA X" },
        { style: "ULTRA 400TX", family: "ULTRA TX" },
        { style: "ULTRA 200TX", family: "ULTRA TX" },
        { style: "ULTRA 200X", family: "ULTRA X" },
      ],
      [
        { style: "ULTRA 400TX", family: "ULTRA TX" },
        { style: "ULTRA 200TX", family: "ULTRA TX" },
      ],
    ];
    const mixed = { ...first, builds: first.builds.map((b, i) => ({ ...b, shellFabrics: grades[i % 2] ?? [] })) };
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[mixed, ...rest]}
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
      expect(new Set([...shown].filter((grade) => fabricNotePath(grade)))).toEqual(
        new Set(["ULTRA 200X", "ULTRA 200TX", "ULTRA 400X", "ULTRA 400TX"]),
      );
      const covered = new Set<string>(FAMILIES.flatMap((f) => f.styles));
      for (const grade of shown) {
        if (fabricNotePath(grade)) expect(covered.has(grade), grade).toBe(true);
      }
      expect(texts(root.querySelectorAll(".fab-card .used"))).toEqual(["Used by: Example Maker Example Pack 30L"]);
    } finally {
      done();
    }
  });
});

describe("the chart", () => {
  it("colours each dot by its build class and names the classes in a legend", () => {
    const models = CATALOGUE.models.map((model) => ({ ...model, category: "pouch" as const }));
    const group = combinedListings(models).find(({ path }) => path === "/pouches");
    if (!group) throw new Error("missing pouch listing");
    const { root, done } = mount(() => <BackpacksPage group={group} models={models} drawings={{}} />);
    try {
      const dots = [...root.querySelectorAll("#map .dot")].map((c) => c.getAttribute("class"));
      expect(dots.sort((a, b) => (a ?? "").localeCompare(b ?? ""))).toEqual([
        "dot c-structured",
        "dot c-ultralight",
        "dot dot-2 c-ultralight",
      ]);
      expect([...root.querySelectorAll("#map .legend .lg")].map((s) => [s.className, s.textContent])).toEqual([
        ["lg c-structured", "Structured"],
        ["lg c-ultralight", "Ultralight"],
      ]);
      expect(text(root.querySelector("#map desc"))).toContain("its shape and colour by kind of pack");
    } finally {
      done();
    }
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
      expect(texts(c?.querySelectorAll(".bsw label") ?? [])).toEqual(["Light", "Heavy"]);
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
        "View on example.com: Example Pack 30L (Light)",
        "View on example.com: Example Pack 30L (Heavy)",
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
        "Lightest UHMWPE backpack listed",
        "Compared with the rest of its versions",
        "422 g lighter than Heavy (812 g against 1 234 g)",
        "About the same weight as the nylon version (812 g, converted from the maker’s pounds)",
      ]);
      expect(texts(light?.querySelectorAll(".gl-o .u-m") ?? [])).toEqual([", converted from the maker’s pounds"]);
      expect(texts(light?.querySelectorAll(".gl-o .u-i") ?? [])).toEqual([]);
      expect(texts(heavy?.querySelectorAll("p") ?? [])).toEqual([
        "30 L · 1 234 g · 41.1 g/L · $249",
        "Compared with the rest of its versions",
        "422 g heavier than Light (1 234 g against 812 g)",
      ]);
    });
  });

  it("follows with For, Against, Notes and Maker says without source links on the listing, and with sources on the bag page", () => {
    withListing((root) => {
      const c = card(root, "example-pack-30l");
      expect(texts(c?.querySelectorAll(".pc h4, .maker-says h4") ?? [])).toEqual([
        "For",
        "Against",
        "Notes",
        "Maker says",
      ]);
      expect(texts(c?.querySelectorAll(".pc.for li") ?? [])).toEqual(["Carries well when full.", "Opens wide."]);
      expect(texts(c?.querySelectorAll(".pc.against li") ?? [])).toEqual(["The side pocket is shallow."]);
      expect(texts(c?.querySelectorAll(".pc.good li") ?? [])).toEqual(["Sold in two colours."]);
      expect(texts(c?.querySelectorAll(".maker-says li") ?? [])).toEqual(["A frame sheet that comes out."]);
      expect(c?.querySelectorAll(".reviews .sup")).toHaveLength(0);
      expect(c?.querySelector(".reviews .more a")?.getAttribute("href")).toBe("/bags/example-pack-30l#reviews");
    });
    const [first] = CATALOGUE.models;
    if (!first) throw new Error("fixture has no model");
    const root = document.createElement("div");
    const dispose = render(() => <BagPage model={first} drawing={undefined} references={CATALOGUE.references} />, root);
    try {
      const c = root.querySelector(".spec-sheet > .card");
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
    } finally {
      dispose();
    }
  });

  it("states the sources on the bag page, never the research: no sourcing sentence, no count and no build note (site audit 0.16)", () => {
    const [first] = CATALOGUE.models;
    if (!first) throw new Error("fixture has no model");
    expect(first).not.toHaveProperty("sourcing");
    withListing((root) => {
      const c = card(root, "example-pack-30l");
      expect(c?.querySelector(".sourcing")).toBeNull();
      expect(c?.textContent).not.toMatch(/Based on two synthetic reviews/);
      expect(c?.textContent).not.toContain("Also from a review of the Heavy build");
      expect(c?.textContent).not.toMatch(/\b(?:one|two|three|four) (?:reviews?|reviewers)\b/);
    });
    const root = document.createElement("div");
    const dispose = render(() => <BagPage model={first} drawing={undefined} references={CATALOGUE.references} />, root);
    try {
      const c = root.querySelector(".spec-sheet > .card");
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
    } finally {
      dispose();
    }
  });

  it("names another version after the source that covered it only, never a blanket '(other versions)' (voice review)", () => {
    withListing((root) => {
      const c = card(root, "example-pack-30l");
      expect(c?.textContent).not.toContain("other versions");
      expect(c?.textContent).not.toContain("– Heavy version");
    });
    const [first] = CATALOGUE.models;
    if (!first) throw new Error("fixture has no model");
    const root = document.createElement("div");
    const dispose = render(() => <BagPage model={first} drawing={undefined} references={CATALOGUE.references} />, root);
    try {
      const c = root.querySelector(".spec-sheet > .card");
      expect(c?.textContent).not.toContain("other versions");
      const line = c?.querySelector(".pc.for li .sup");
      expect(texts(line?.querySelectorAll("a") ?? [])).toEqual(["Example Reviews", "Sample Video (YouTube)"]);
      expect(line?.lastChild?.textContent).toBe(" – Heavy version");
      expect(line?.textContent?.indexOf("Example Reviews –")).toBe(-1);
    } finally {
      dispose();
    }
  });

  it("draws the front and side views side by side with their dimension lines and keeps the fabric links", () => {
    withListing((root) => {
      const draw = card(root, "example-pack-30l")?.querySelector(".draw");
      const images = [...(draw?.querySelectorAll(".v-fs img") ?? [])];
      expect(images.map((image) => [image.getAttribute("src"), image.getAttribute("alt")])).toEqual([
        [FULL_SET.front.src, ""],
        [FULL_SET.side.src, ""],
      ]);
      expect(
        [...(draw?.querySelectorAll(".dh [data-bp]") ?? [])].map((s) => [s.getAttribute("data-bp"), text(s)]),
      ).toEqual([
        ["1", "46 cm"],
        ["2", "50 cm"],
        ["1", "46 cm"],
        ["2", "50 cm"],
      ]);
      expect(texts(draw?.querySelectorAll(".dw") ?? [])).toEqual(["28 cm30 cm", "13 cm deep20 cm deep", "28 cm30 cm"]);
      const model = CATALOGUE.models.find((m) => m.slug === "example-pack-30l");
      if (!model) throw new Error("Missing drawing fixture");
      const sizes = modelSummary(model).versions.map((build) => build.dimensionsMm);
      expect(sizes[0]?.height).toBe(457);
      expect(draw?.querySelector('.dh [data-i$="in"]')?.getAttribute("data-i")).toBe("18\u202fin");
      const height = Number(draw?.querySelector(".dh svg")?.getAttribute("height"));
      const widths = [...(draw?.querySelectorAll(".view-front .dw [data-bp]") ?? [])].map((label, index) => {
        const mm = sizes[index]?.width;
        if (!mm) throw new Error("Missing fixture width");
        return Number(label.querySelector("svg")?.getAttribute("width")) - (mm * height) / 457;
      });
      expect(widths).toHaveLength(2);
      for (const off of widths) expect(Math.abs(off)).toBeLessThanOrEqual(0.05);
      expect(texts(draw?.querySelectorAll(".fig-cap > span") ?? [])).toEqual(["Sketch · to scale"]);
      const fabricTiles = [...(card(root, "example-pack-30l")?.querySelectorAll(".bp") ?? [])].map((pane) =>
        [...pane.querySelectorAll(".specs > div")].find((cell) => text(cell.querySelector("dt")) === "Fabric"),
      );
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
  const withSizes = (light: boolean, heavy: boolean) => ({
    ...multi,
    builds: multi.builds.map((b) =>
      (b.slug.endsWith("-light") ? light : heavy) ? b : { ...b, dimensionsMm: null, dimensionsSource: null },
    ),
  });
  const rules = (model: typeof multi) => {
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[model, single]}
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
      ["height", "2", "50 cm"],
      ["below", "2", "30 cm"],
    ]);
  });

  it("draws only the first build's rules, hidden when the second is chosen, when the second has no size", () => {
    expect(rules(withSizes(true, false))).toEqual([
      ["height", "1", "46 cm"],
      ["below", "1", "28 cm"],
      ["below", "1", "13 cm deep"],
      ["height", "1", "46 cm"],
      ["below", "1", "28 cm"],
    ]);
  });

  it("keeps one rule per dimension on each view, its value following the switch, when every build has a size", () => {
    expect(rules(withSizes(true, true))).toEqual([
      ["height", null, "46 cm50 cm"],
      ["below", null, "28 cm30 cm"],
      ["below", null, "13 cm deep20 cm deep"],
      ["height", null, "46 cm50 cm"],
      ["below", null, "28 cm30 cm"],
    ]);
    expect(rules(withSizes(false, false))).toEqual([]);
  });

  it("shows a chosen build's rules with their own layout, not as inline text", () => {
    const css = buildSwitchCss();
    expect(css).toMatch(
      /\.card:has\(\.bsw input\[value="2"\]:checked\) \[data-bp\]:not\(\[data-bp~="2"\]\)[^{]*\{display:none;\}/,
    );
    const card = readFileSync("src/card.css", "utf8");
    expect(card).toMatch(/\.dh \{[^}]*display: flex;/);
    expect(card).toMatch(/\.dw \{[^}]*display: flex;/);
    expect(css).toContain('.card:has(.bsw input[value="20"]:checked) [data-bp]:not([data-bp~="20"])');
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
        "Fabric",
        "Price checked",
      ]);
      for (const dd of c?.querySelectorAll(".specs dd") ?? []) expect(text(dd)).not.toBe("");
      const fabric = [...(c?.querySelectorAll(".specs > div") ?? [])].find(
        (cell) => text(cell.querySelector("dt")) === "Fabric",
      );
      expect(text(fabric?.querySelector("dd"))).toBe("Example Laminate");
      expect(fabric?.querySelector("a")).toBeNull();
      expect(text(c?.querySelector(".specs div:nth-child(2) dd"))).toBe(
        "950 g unverified converted from the maker’s pounds",
      );
      expect(texts(c?.querySelectorAll(".specs div:nth-child(2) dd .sub.u-m") ?? [])).toEqual([
        "converted from the maker’s pounds",
      ]);
      expect(c?.querySelector(".specs div:nth-child(2) dd .unv")?.closest(".u-m")).toBeNull();
      expect(texts(c?.querySelectorAll(".ataglance p") ?? [])).toEqual([
        "20.5 L · 950 g unverified · 46.3 g/L · $150.50",
        "2nd lightest UHMWPE backpack listed",
      ]);
      expect(c?.querySelector(".sourcing, .pros, .pc, .maker-says")).toBeNull();
      expect(text(c?.querySelector(".fig-cap span"))).toBe("Drawing to follow");
    });
  });
});

describe("outbound links", () => {
  it("are https only, rel=noopener, marked external, and named to make sense out of context", () => {
    withListing((root) => {
      const links = [...root.querySelectorAll<HTMLAnchorElement>("a[href^='http']")];
      expect(links.map((link) => link.getAttribute("href"))).toEqual([
        "https://www.example.com/products/light",
        "https://www.example.com/products/heavy",
        "https://second.example.org/test-bag",
        "https://www.example.com/",
        "https://second.example.org/",
      ]);
      for (const a of links) {
        expect(a.getAttribute("href")).toMatch(/^https:\/\/[^/]+\./);
        expect(a.getAttribute("rel")).toBe("noopener");
        expect(a.classList.contains("ext"), a.outerHTML).toBe(true);
        const name = a.getAttribute("aria-label") ?? text(a) ?? "";
        expect(name.startsWith(text(a) ?? "∅"), a.outerHTML).toBe(true);
        expect(name.length).toBeGreaterThan(3);
      }
      expect(root.querySelectorAll(".card .specs a.ext")).toHaveLength(0);
    });
  });
});

describe("the listing controls", () => {
  it("offer the price and grams-per-litre sorts and one chip per build class present, all hidden until the script runs", () => {
    withListing((root) => {
      const controls = root.querySelector<HTMLElement>("[data-facets]");
      expect(controls?.hidden).toBe(true);
      openPanel(document);
      const sorts = [...root.querySelectorAll("#cj-sort option")].map((o) => o.getAttribute("value"));
      expect(sorts).toEqual(expect.arrayContaining(["weight-asc", "capacity-asc", "price-asc", "gpl-asc"]));
      expect(
        choices(root, "Kind of pack").map((b) => [b.hidden, b.getAttribute("aria-pressed"), b.textContent]),
      ).toEqual([
        [false, "false", "Structured (1)"],
        [false, "false", "Ultralight (1)"],
      ]);
    });
  });

  it("sorts mixed currencies by the displayed dollar figure in both directions", () => {
    const [a, b] = CATALOGUE.models;
    if (!a || !b) throw new Error("fixture has two models");
    const usd = { ...a, builds: a.builds.slice(0, 1) };
    const euro = {
      ...b,
      builds: b.builds.map((x) => ({
        ...x,
        listPrice: {
          amount: 230,
          currency: "EUR",
          rate: { perUsd: 0.9, date: "2026-11-01" },
        },
      })),
    };
    const { root, done } = mount(() => (
      <BackpacksPage fabric={FABRIC_PAGES[0]} models={[usd, euro]} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      openPanel(document);
      expect(root.querySelector('#cj-sort option[value="price-asc"]')).not.toBeNull();
      expect(text(root.querySelector(`tr[data-model="${euro.slug}"] .price-cell`))).toBe("○$260* converted (weakest)");
      expect(text(root.querySelector(`tr[data-model="${usd.slug}"] .price-cell .best`))).toMatch(/^●\$\d+ \(best\)$/);
      expect(root.querySelector("#table td.best:nth-child(6), #table td.worst:nth-child(6)")).toBeNull();
      const numHeads = [...root.querySelectorAll("#table thead th.num")].map((th) =>
        text(th.querySelector(".sort-txt") ?? th),
      );
      expect(numHeads).toEqual(["Volume", "Weight", "g/LL/lb", "Price", "Laptop"]);
      const price = [...root.querySelectorAll("#table thead th")].find(
        (th) => text(th.querySelector(".sort-txt") ?? th) === "Price",
      );
      expect(price).toBeDefined();
      expect(price?.getAttribute("data-sort-key")).toBe("price");
      initListing(document);
      const order = () => [...root.querySelectorAll("#table tbody tr")].map((row) => row.getAttribute("data-model"));
      price?.querySelector("button")?.click();
      expect(order()).toEqual([usd.slug, euro.slug]);
      price?.querySelector("button")?.click();
      expect(order()).toEqual([euro.slug, usd.slug]);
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
  it("mark a converted weight or size in the unit system that shows it (ADR-0052)", () => {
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
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[converted, ...rest]}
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
      expect(text(weight)).toBe("812 g converted from the maker’s pounds");
      expect(text(size)).toBe("46 cm × 28 cm × 13 cm converted from the maker’s inches");
      for (const [dd, unit] of [
        [weight, "pounds"],
        [size, "inches"],
      ] as const) {
        expect(texts(dd?.querySelectorAll(".sub.u-m") ?? [])).toEqual([`converted from the maker’s ${unit}`]);
        expect(dd?.querySelector(".u-i")).toBeNull();
        expect(dd?.querySelector("a.ext")).toBeNull();
      }
      const others = [...(card(root, "example-pack-30l")?.querySelectorAll(".ataglance .gl-o") ?? [])];
      expect(others.length).toBeGreaterThan(0);
      for (const line of others) {
        expect(text(line)).toMatch(/^About /);
        expect(text(line)).toMatch(/, converted from the maker’s pounds\)$/);
        expect(texts(line.querySelectorAll(".u-m")).filter((t) => t?.startsWith(","))).toEqual([
          ", converted from the maker’s pounds",
        ]);
        expect(texts(line.querySelectorAll(".u-i")).filter((t) => t?.includes("converted"))).toEqual([]);
      }
    } finally {
      done();
    }
  });
});
