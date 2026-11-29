import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { BagPage, byWeight, ListingPage, NotFoundPage, navCurrent, SiteLayout } from "../src/pages.tsx";
import { CATALOGUE } from "./fixtures.ts";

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

describe("SiteLayout", () => {
  it("marks the current section in the nav", () => {
    const { root, done } = mount(() => (
      <SiteLayout current="/uhmwpe-backpacks">
        <p>content</p>
      </SiteLayout>
    ));
    try {
      const current = [...root.querySelectorAll('nav a[aria-current="page"]')];
      expect(current.map((a) => [a.getAttribute("href"), a.textContent])).toEqual([
        ["/uhmwpe-backpacks", "UHMWPE backpacks"],
      ]);
      expect(text(root.querySelector("nav a"))).toBe("Carry Journal");
    } finally {
      done();
    }
  });

  it("marks one nav link per page: its own, or Fabric notes on a fabric note the nav does not list", () => {
    expect(navCurrent("/fabrics/ultra", "/fabrics/ultra")).toBe("page");
    expect(navCurrent("/fabrics/ultra", "/fabrics")).toBeUndefined();
    expect(navCurrent("/fabrics/x-pac", "/fabrics")).toBe("true");
    expect(navCurrent("/fabrics/compare", "/fabrics")).toBeUndefined();
    expect(navCurrent("/fabrics", "/fabrics")).toBe("page");
    expect(navCurrent(undefined, "/uhmwpe-backpacks")).toBeUndefined();
    expect(navCurrent("/bags/example-pack-30l", "/uhmwpe-backpacks")).toBeUndefined();
  });

  it("puts a header linking to the listing before the page's main landmark", () => {
    const { root, done } = mount(() => (
      <SiteLayout>
        <p>content</p>
      </SiteLayout>
    ));
    try {
      expect(root.querySelector("header a")?.getAttribute("href")).toBe("/uhmwpe-backpacks");
      expect(text(root.querySelector("main"))).toBe("content");
    } finally {
      done();
    }
  });
});

describe("byWeight", () => {
  const build = {
    slug: "test-bag-a",
    name: "Test Bag",
    brand: "Example Maker",
    weightGrams: 900,
    capacityLitres: 20,
    fabric: "uhmwpe" as const,
  };

  it("is a total order: 0 on a full tie, and opposite signs either way round (N11)", () => {
    expect(byWeight(build, { ...build })).toBe(0);
    for (const other of [
      { ...build, weightGrams: 901 },
      { ...build, name: "Test Bag B" },
      { ...build, brand: "Second Maker" },
      { ...build, slug: "test-bag-b" },
    ]) {
      expect(byWeight(build, other), JSON.stringify(other)).toBeLessThan(0);
      expect(byWeight(other, build), JSON.stringify(other)).toBeGreaterThan(0);
    }
  });
});

const DRAWING = {
  front: { src: "/drawings/expk/sketch/expk-sketch-front.svg", width: 300, height: 400 },
  side: { src: "/drawings/expk/sketch/expk-sketch-side.svg", width: 120, height: 400 },
};

describe("ListingPage", () => {
  const listing = () =>
    mount(() => <ListingPage models={CATALOGUE.models} drawings={{ "example-pack-30l": DRAWING }} />);

  it("opens with v29's hero: the heading, its subtitle, counts and ranges from the listed builds", () => {
    const { root, done } = listing();
    try {
      expect(text(root.querySelector("h1"))).toBe("UHMWPE backpacks");
      expect(text(root.querySelector(".thin"))).toBe("EDC and travel packs in Challenge ULTRA and ALUULA Graflyte");
      expect(text(root.querySelector(".hero .lede"))).toBe("2 backpacks from 2 brands, 20.5 L – 30 L.");
      expect([...root.querySelectorAll(".chip")].map(text)).toEqual([
        "2 packs",
        "3 builds",
        "2 brands",
        "812 g – 1 234 g",
      ]);
      expect(text(root.querySelector(".pscope h2"))).toBe("What’s on this page");
    } finally {
      done();
    }
  });

  it("puts the sections in v29's order, headings in order", () => {
    const { root, done } = listing();
    try {
      expect([...root.querySelectorAll("h2")].map(text)).toEqual([
        "What’s on this page",
        "Two UHMWPE fabric families",
        "Weight against volume",
        "Spec sheets & drawings",
        "Full comparison table",
        "About and references",
      ]);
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
      expect(cards.map((li) => text(li.querySelector("h3")))).toEqual(["Example Pack 30L", 'Test Bag <20L> & "Co"']);
      expect(cards.map((li) => li.querySelector("h3 a")?.getAttribute("href"))).toEqual([
        "/bags/example-pack-30l",
        "/bags/test-bag-20l",
      ]);
      expect(cards.map((li) => li.querySelector(".brand")?.textContent)).toEqual(["Example Maker", "Second Maker"]);
      const first = cards[0] as HTMLElement;
      expect({ ...first.dataset }).toEqual({
        model: "example-pack-30l",
        build: "example-pack-30l-light",
        weightG: "812",
        capacityL: "30",
        maker: "Example Maker",
        fabric: "UHMWPE",
      });
      expect([...first.querySelectorAll(".specs dt, .specs dd")].map(text)).toEqual([
        "Volume",
        "30 L",
        "Weight",
        "812 g – 1 234 g",
        // Both unit labels are in the markup; CSS shows the one for the current units.
        "Grams / litreLitres / pound",
        // Both orders are in the markup (low to high in each unit system); CSS shows the one for the current units.
        "27.1 g/L – 41.1 g/L41.1 g/L – 27.1 g/L",
        "Fabric",
        "UHMWPE",
      ]);
      expect(text(first.querySelector(".builds h4"))).toBe("2 builds");
      expect([...first.querySelectorAll(".bld .bline")].map(text)).toEqual([
        "1 234 g · 30 L · 41.1 g/L",
        "812 g · 30 L · 27.1 g/L",
      ]);
      // A single-build model has no builds block.
      expect(cards[1]?.querySelector(".builds")).toBeNull();
    } finally {
      done();
    }
  });

  it("marks every measurement with its unit and canonical value, the text in metric", () => {
    const { root, done } = listing();
    try {
      const weight = root.querySelector('.card .specs [data-unit="g"]');
      expect(weight?.getAttribute("data-v")).toBe("812");
      expect(weight?.textContent).toBe("812 g");
      const kg = root.querySelector('.card .specs [data-unit="g"][data-v="1234"]');
      expect(kg?.textContent).toBe("1\u202f234 g");
      // v29 shows whole grams everywhere, never kilograms.
      expect(root.textContent).not.toMatch(/\bkg\b/);
      expect(root.querySelector('.card .specs [data-unit="l"]')?.getAttribute("data-v")).toBe("30");
    } finally {
      done();
    }
  });

  it("shows the front and side drawings where a model has them, sized, and says so where it has none", () => {
    const { root, done } = listing();
    try {
      const [withDrawing, without] = [...root.querySelectorAll("ol.cards > li")];
      const imgs = [...(withDrawing?.querySelectorAll(".draw img") ?? [])];
      expect(
        imgs.map((img) => [img.getAttribute("src"), img.getAttribute("width"), img.getAttribute("height")]),
      ).toEqual([
        [DRAWING.front.src, "300", "400"],
        [DRAWING.side.src, "120", "400"],
      ]);
      expect(imgs.map((img) => img.getAttribute("alt"))).toEqual([
        "Line-art sketch of the Example Pack 30L, front view",
        "Line-art sketch of the Example Pack 30L, side view",
      ]);
      expect(without?.querySelector(".draw img")).toBeNull();
      expect(text(without?.querySelector(".no-draw"))).toBe("No drawing yet.");
    } finally {
      done();
    }
  });

  it("tables every listed build lightest first, sortable, with the best and weakest marked in words too", () => {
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
      ]);
      const rows = [...(table?.querySelectorAll("tbody tr") ?? [])];
      expect(rows.map((tr) => [...tr.children].map(text))).toEqual([
        ["Example Pack 30L LightExample Maker · 2 of 2 builds", "UHMWPE", "30 L", "812 g (best)", "27.1 g/L (best)"],
        ["Test Bag 20LSecond Maker", "X-Pac", "20.5 L", "950 g", "46.3 g/L (weakest)"],
        ["Example Pack 30L HeavyExample Maker · 1 of 2 builds", "UHMWPE", "30 L", "1 234 g (weakest)", "41.1 g/L"],
      ]);
      expect(rows.map((tr) => [...tr.children].map((c) => c.getAttribute("data-sort-value")))).toEqual([
        ["Example Pack 30L Light", "UHMWPE", "30", "812", "27.1"],
        ["Test Bag 20L", "X-Pac", "20.5", "950", "46.3"],
        ["Example Pack 30L Heavy", "UHMWPE", "30", "1234", "41.1"],
      ]);
      expect(rows[0]?.children[3]?.className).toBe("num best");
      expect(rows[2]?.children[3]?.className).toBe("num worst");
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
        "One dot per point, volume across and weight up, with lines of equal grams per litre. Builds of one model " +
          "share a dot where their volume and weight match; the comparison table below lists every build.",
      );
      expect(svg?.querySelectorAll("circle.dot")).toHaveLength(3);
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
      // The synthetic data's plot (20 to 35 L, 600 to 1400 g) is crossed by every line from 60 down to 20 g/L.
      expect(groups.map((g) => g.getAttribute("class"))).toEqual([
        "r60",
        "r55",
        "r50",
        "r45",
        "r40",
        "r35",
        "r30",
        "r25",
        "r20",
      ]);
      for (const g of groups) {
        expect(g.querySelectorAll("line.ray")).toHaveLength(1);
        expect(g.querySelectorAll("text.ray-l.u-m")).toHaveLength(1);
        expect(g.querySelectorAll("text.ray-l.u-i")).toHaveLength(1);
      }
      expect(svg?.querySelector("rect.frame")).toBeNull();
      expect(svg?.querySelectorAll("line.ax")).toHaveLength(2);
      // Example Pack 30L has two builds at 30 L: one bar behind its dots, and its heavier build's dot is the small one.
      expect(svg?.querySelectorAll("rect.vbar")).toHaveLength(1);
      expect([...(svg?.querySelectorAll("circle.dot-2") ?? [])].map((c) => c.getAttribute("r"))).toEqual(["3.2"]);
      const order = [...(svg?.children ?? [])].map((el) => el.getAttribute("class") ?? "");
      expect(order.indexOf("vbar")).toBeLessThan(order.findIndex((c) => c.startsWith("dot")));
      expect(svg?.querySelector("[style]")).toBeNull();
    } finally {
      done();
    }
  });

  it("tags each dot with its model: two models at one point keep a main dot each, one model's twin builds one", () => {
    const bag = (slug: string, brand: string) => ({
      slug,
      name: `Synthetic ${slug}`,
      brand,
      weightGrams: 900,
      capacityLitres: 25,
      fabric: "uhmwpe" as const,
    });
    const models = [
      { slug: "same-point-a", name: "Same Point A", brand: "Maker A", builds: [bag("same-point-a", "Maker A")] },
      {
        slug: "same-point-b",
        name: "Same Point B",
        brand: "Maker B",
        builds: [bag("same-point-b", "Maker B"), bag("same-point-b-twin", "Maker B")],
      },
    ];
    const { root, done } = mount(() => <ListingPage models={models} drawings={{}} />);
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

  it("names the makers in the references and has no list but the cards (G4)", () => {
    const { root, done } = listing();
    try {
      expect(text(root.querySelector("#about .refs"))).toBe("Example Maker · Second Maker");
      // Each fabric family card links to the note that sources its claims.
      expect([...root.querySelectorAll(".fab-card h3 a")].map((a) => a.getAttribute("href"))).toEqual([
        "/fabrics/ultra#numbers",
        "/fabrics/ultra#x-tx",
        "/fabrics/ultra#claims",
        "/fabrics/graflyte",
      ]);
      expect(root.querySelectorAll("ol, ul")).toHaveLength(1);
    } finally {
      done();
    }
  });
});

describe("BagPage", () => {
  it("names the bag and its maker, shows its spec sheet and tables every build's public facts", () => {
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const { root, done } = mount(() => <BagPage model={model} drawing={DRAWING} />);
    try {
      expect(text(root.querySelector("h1"))).toBe("Example Pack 30L");
      expect(text(root.querySelector(".maker"))).toBe("Example Maker");
      expect(text(root.querySelector(".hero .lede"))).toBe("2 builds · 812 g – 1 234 g · 30 L");
      expect([...root.querySelectorAll(".draw img")].map((img) => img.getAttribute("src"))).toEqual([
        DRAWING.front.src,
        DRAWING.side.src,
      ]);
      expect([...root.querySelectorAll("h2")].map(text)).toEqual(["Spec sheet", "Builds"]);
      expect([...root.querySelectorAll("thead th")].map(text)).toEqual(["Build", "Weight", "Capacity", "Fabric"]);
      expect([...root.querySelectorAll("tbody tr")].map((tr) => [...tr.children].map(text))).toEqual([
        ["Example Pack 30L Heavy", "1 234 g", "30 L", "UHMWPE"],
        ["Example Pack 30L Light", "812 g", "30 L", "UHMWPE"],
      ]);
      expect(root.querySelector("tbody th")?.getAttribute("scope")).toBe("row");
      expect(root.querySelector('a[href="/uhmwpe-backpacks"]')?.textContent).toBe("All backpacks");
    } finally {
      done();
    }
  });
});

describe("NotFoundPage", () => {
  it("says the page was not found and links to the listing", () => {
    const { root, done } = mount(() => <NotFoundPage />);
    try {
      expect(text(root.querySelector("h1"))).toBe("Page not found");
      expect(root.querySelector('a[href="/uhmwpe-backpacks"]')).not.toBeNull();
    } finally {
      done();
    }
  });
});

describe("review round 5", () => {
  it("lazy-loads the listing cards' sketches but not the bag page's, whose front view is fetched first (LCP)", () => {
    const listing = mount(() => <ListingPage models={CATALOGUE.models} drawings={{ "example-pack-30l": DRAWING }} />);
    try {
      const imgs = [...listing.root.querySelectorAll(".draw img")];
      expect(imgs.map((img) => [img.getAttribute("loading"), img.getAttribute("fetchpriority")])).toEqual([
        ["lazy", null],
        ["lazy", null],
      ]);
    } finally {
      listing.done();
    }
    const model = CATALOGUE.models[0];
    if (!model) throw new Error("fixture has no model");
    const bag = mount(() => <BagPage model={model} drawing={DRAWING} />);
    try {
      const imgs = [...bag.root.querySelectorAll(".draw img")];
      expect(imgs.map((img) => [img.getAttribute("loading"), img.getAttribute("fetchpriority")])).toEqual([
        [null, "high"],
        [null, null],
      ]);
    } finally {
      bag.done();
    }
  });

  it("renders every maker and fabric filter option in the static HTML, as the island would list them", () => {
    const { root, done } = mount(() => <ListingPage models={CATALOGUE.models} drawings={{}} />);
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
      expect(without.root.querySelectorAll("[data-theme-set]")).toHaveLength(3);
    } finally {
      withUnits.done();
      without.done();
    }
  });

  it("gives the title block's units line and the chart's axis label both unit systems", () => {
    const { root, done } = mount(() => <ListingPage models={CATALOGUE.models} drawings={{}} />);
    try {
      const pair = (el: Element | null) => [...(el?.querySelectorAll(".u-m, .u-i") ?? [])].map((s) => s.textContent);
      expect(pair(root.querySelector(".titleblock div:last-child"))).toEqual([
        "litres · grams",
        "cubic inches · pounds",
      ]);
      expect(
        [...root.querySelectorAll("#map svg text.axis")].map((t) => [t.getAttribute("class"), t.textContent]),
      ).toEqual([
        ["axis u-m", "Volume (litres)"],
        ["axis u-i", "Volume (litres) · weight in pounds"],
      ]);
    } finally {
      done();
    }
  });

  it("orders a grams-per-litre range low to high in each unit system (litres per pound runs the other way)", () => {
    const { root, done } = mount(() => <ListingPage models={CATALOGUE.models} drawings={{}} />);
    try {
      const values = (el: Element | null | undefined) =>
        [...(el?.querySelectorAll('[data-unit="gpl"]') ?? [])].map((s) => s.getAttribute("data-v"));
      const lede = root.querySelector("#map .lede");
      expect(values(lede?.querySelector(".u-m"))).toEqual(["27.1", "46.3"]);
      expect(values(lede?.querySelector(".u-i"))).toEqual(["46.3", "27.1"]);
      const spec = root.querySelector(".card .specs div:nth-child(3) dd");
      expect(values(spec?.querySelector(".u-m"))).toEqual(["27.1", "41.1"]);
      expect(values(spec?.querySelector(".u-i"))).toEqual(["41.1", "27.1"]);
    } finally {
      done();
    }
  });
});

describe("review round 6, listing", () => {
  it("shows the fabric filter and fabric sort only when the cards have more than one fabric", () => {
    const two = mount(() => <ListingPage models={CATALOGUE.models} drawings={{}} />);
    try {
      expect(two.root.querySelector("[data-filter-fabric]")).not.toBeNull();
      expect(two.root.querySelector('[data-sort-select] option[value="fabric-asc"]')).not.toBeNull();
    } finally {
      two.done();
    }
    const uhmwpeOnly = CATALOGUE.models.filter((m) => m.builds.every((b) => b.fabric === "uhmwpe"));
    expect(uhmwpeOnly.length).toBeGreaterThan(0);
    const one = mount(() => <ListingPage models={uhmwpeOnly} drawings={{}} />);
    try {
      expect(one.root.querySelector("[data-filter-fabric]")).toBeNull();
      expect(one.root.querySelector('[data-sort-select] option[value="fabric-asc"]')).toBeNull();
      expect(one.root.querySelector("[data-filter-maker]")).not.toBeNull();
    } finally {
      one.done();
    }
  });

  it("renders an empty state, with no ranges, chart, cards or table, when the section lists no builds", () => {
    const { root, done } = mount(() => <ListingPage models={[]} drawings={{}} />);
    try {
      expect(text(root.querySelector("h1"))).toBe("UHMWPE backpacks");
      expect(text(root.querySelector(".empty"))).toBe("No backpacks are listed in this section yet.");
      expect(root.querySelector("#map, #packs, #table, .chip, [data-controls='listing']")).toBeNull();
    } finally {
      done();
    }
  });
});
