import { describe, expect, it } from "vitest";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { makerId, parse } from "../src/scripts/listing-rules.ts";
import { compareSortValues, sortTableRows } from "../src/scripts/sort-filter.ts";
import { facetFixture } from "./facet-fixture.ts";
import { choices } from "./pack-panel.ts";

interface BuildCardData {
  model: string;
  weightGrams: number | null;
  weightMax?: number;
  capacityLitres: number | null;
  capacityMax?: number;
  maker: string;
  fabric: string;
  price?: number | null;
  gramsPerLitre?: number;
  buildClass?: string;
}

function listing(cards: readonly BuildCardData[], query: string) {
  const doc = document.implementation.createHTMLDocument();
  Object.defineProperty(doc, "defaultView", { value: window });
  const previous = location.href;
  history.replaceState(null, "", `/backpacks/uhmwpe?${query}`);
  try {
    doc.body.innerHTML = `${facetFixture([...new Set(cards.map((c) => c.maker))], cards.length)}<ol data-facet-list="backpacks"></ol>`;
    const list = doc.querySelector("ol");
    if (!list) throw Error();
    for (const c of cards) {
      const li = doc.createElement("li");
      li.dataset.model = c.model;
      li.dataset.t = [
        `m${makerId(c.maker)}`,
        c.fabric && `f${c.fabric.toLowerCase()}`,
        c.buildClass && `b${c.buildClass}`,
      ]
        .filter(Boolean)
        .join(" ");
      li.dataset.fabricSort = c.fabric;
      for (const [key, value] of Object.entries({
        weightG: c.weightGrams,
        capacityL: c.capacityLitres,
        price: c.price,
        gpl: c.gramsPerLitre,
      })) {
        if (value != null) li.dataset[key] = String(value);
      }
      if (c.weightMax !== undefined || c.capacityMax !== undefined) {
        // A bag with a range has a version at each end, marked up as its card is.
        const ends = [
          [c.weightGrams, c.capacityLitres],
          [c.weightMax ?? c.weightGrams, c.capacityMax ?? c.capacityLitres],
        ];
        li.dataset.figures = ends.map(([grams], i) => `v${i}|${grams}||${c.gramsPerLitre ?? 1}|${c.fabric}`).join(";");
        li.innerHTML =
          ends.map(([, litres]) => `<label data-t="" data-vol="${litres}"></label>`).join("") +
          ends
            .map((_, i) => `<div class="bp" data-bp="${i + 1}"><p class="more"><a href="#v-v${i}"></a></p></div>`)
            .join("");
        for (const key of ["weightG", "capacityL", "price", "gpl", "fabricSort"]) delete li.dataset[key];
      }
      list.append(li);
    }
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>(parse(query) ? "[data-facets-apply]" : "[data-facets-open]")?.click();
    const ids = (selector: string) => [...list.querySelectorAll(selector)].map((el) => el.getAttribute("data-model"));
    return {
      doc,
      visible: ids("li:not([hidden])"),
      hidden: ids("li[hidden]"),
      status: doc.querySelector("[role=status][data-count]")?.textContent,
    };
  } finally {
    history.replaceState(null, "", previous);
  }
}

const CARDS: readonly BuildCardData[] = [
  { model: "delta-28-xpac", weightGrams: 1100, capacityLitres: 28, maker: "Delta Gear", fabric: "X-Pac" },
  { model: "alpha-22-ultra", weightGrams: 520, capacityLitres: 22, maker: "Alpha Packs", fabric: "UHMWPE" },
  { model: "beta-30-ultra", weightGrams: 812, capacityLitres: 30, maker: "Beta Works", fabric: "UHMWPE" },
  { model: "alpha-35-nylon", weightGrams: 1234, capacityLitres: 35, maker: "Alpha Packs", fabric: "Nylon" },
  { model: "gamma-20-eco", weightGrams: 640, capacityLitres: 20, maker: "Gamma Co", fabric: "ECOPAK" },
];

describe("shared sort keys", () => {
  it("accepts known listing sort keys and defaults unknown values to weight-asc", () => {
    const parseSortKey = (raw: string | null | undefined) =>
      listing(CARDS, `sort=${raw ?? ""}`).doc.querySelector<HTMLSelectElement>("#cj-sort")?.value;
    expect(parseSortKey("weight-asc")).toBe("weight-asc");
    expect(parseSortKey("weight-desc")).toBe("weight-desc");
    expect(parseSortKey("capacity-asc")).toBe("capacity-asc");
    expect(parseSortKey("capacity-desc")).toBe("capacity-desc");
    expect(parseSortKey("maker-asc")).toBe("maker-asc");
    expect(parseSortKey("fabric-asc")).toBe("fabric-asc");
    expect(parseSortKey("price-asc")).toBe("price-asc");
    expect(parseSortKey("gpl-asc")).toBe("gpl-asc");
    for (const bad of [null, undefined, "", "price-desc", "WEIGHT-ASC"]) {
      expect(parseSortKey(bad)).toBe("weight-asc");
    }
  });
});

describe("backpack card order", () => {
  it("sorts by weight, capacity, maker and fabric with the starting order on ties", () => {
    const order = (key: string) => listing(CARDS, `sort=${key}`).visible;

    expect(order("weight-asc")).toEqual([
      "alpha-22-ultra",
      "gamma-20-eco",
      "beta-30-ultra",
      "delta-28-xpac",
      "alpha-35-nylon",
    ]);
    expect(order("weight-desc")).toEqual([
      "alpha-35-nylon",
      "delta-28-xpac",
      "beta-30-ultra",
      "gamma-20-eco",
      "alpha-22-ultra",
    ]);
    expect(order("capacity-asc")).toEqual([
      "gamma-20-eco",
      "alpha-22-ultra",
      "delta-28-xpac",
      "beta-30-ultra",
      "alpha-35-nylon",
    ]);
    expect(order("capacity-desc")).toEqual([
      "alpha-35-nylon",
      "beta-30-ultra",
      "delta-28-xpac",
      "alpha-22-ultra",
      "gamma-20-eco",
    ]);
    expect(order("maker-asc")).toEqual([
      "alpha-22-ultra",
      "alpha-35-nylon",
      "beta-30-ultra",
      "delta-28-xpac",
      "gamma-20-eco",
    ]);
    expect(order("fabric-asc")).toEqual([
      "gamma-20-eco",
      "alpha-35-nylon",
      "alpha-22-ultra",
      "beta-30-ultra",
      "delta-28-xpac",
    ]);
  });

  it("uses the highest volume and weight for descending ranges", () => {
    const narrow = { ...CARDS[0], model: "narrow", weightGrams: 950, capacityLitres: 25 } as BuildCardData;
    const ranged = {
      ...narrow,
      model: "ranged",
      weightGrams: 800,
      weightMax: 1100,
      capacityLitres: 20,
      capacityMax: 30,
    };
    for (const key of ["capacity-asc", "capacity-desc", "weight-asc", "weight-desc"] as const) {
      for (const cards of [
        [narrow, ranged],
        [ranged, narrow],
      ])
        expect(listing(cards, `sort=${key}`).visible).toEqual(["ranged", "narrow"]);
    }
  });

  it("places missing numeric values after known values regardless of direction", () => {
    const missing: BuildCardData = {
      model: "missing-spec",
      weightGrams: null,
      capacityLitres: null,
      maker: "Alpha Packs",
      fabric: "UHMWPE",
    };
    const known = CARDS[1];
    if (!known) throw new Error("missing fixture card");
    for (const key of ["weight-asc", "weight-desc", "capacity-asc", "capacity-desc"])
      expect(listing([missing, known], `sort=${key}`).visible).toEqual([known.model, missing.model]);
  });
});

describe("backpack filtering", () => {
  it("extracts sorted distinct non-empty makers and fabrics", () => {
    const { doc } = listing(CARDS, "");
    expect(choices(doc, "Maker").map((b) => b.textContent)).toEqual([
      "Alpha Packs (2)",
      "Beta Works (1)",
      "Delta Gear (1)",
      "Gamma Co (1)",
    ]);
    expect(choices(doc, "Fabric").map((b) => b.textContent)).toEqual([
      "ECOPAK (1)",
      "Nylon (1)",
      "UHMWPE (2)",
      "X-Pac (1)",
    ]);
  });
  it("filters by maker, fabric, or both combined", () => {
    expect(listing(CARDS, "").visible).toHaveLength(5);
    expect(listing(CARDS, "maker=alpha-packs").visible).toEqual(["alpha-22-ultra", "alpha-35-nylon"]);
    expect(listing(CARDS, "fabric=uhmwpe").visible).toEqual(["alpha-22-ultra", "beta-30-ultra"]);
    expect(listing(CARDS, "maker=alpha-packs&fabric=uhmwpe").visible).toEqual(["alpha-22-ultra"]);
    expect(listing(CARDS, "maker=delta-gear&fabric=uhmwpe").visible).toEqual([]);
  });
  it("returns sorted visible items and hidden items together", () => {
    const result = listing(CARDS, "fabric=uhmwpe&sort=weight-desc");
    expect(result.visible).toEqual(["beta-30-ultra", "alpha-22-ultra"]);
    expect(result.hidden).toEqual(["alpha-35-nylon", "delta-28-xpac", "gamma-20-eco"]);
  });
  it("formats clear screen-reader status messages", () => {
    expect(listing(CARDS, "sort=weight-asc").status).toBe("5 backpacks · Weight: lightest first");
    expect(listing(CARDS, "maker=delta-gear&sort=maker-asc").status).toBe("1 of 5 backpacks · Maker: A to Z");
    expect(listing(CARDS, "volume=99-99&sort=weight-asc").status).toBe("0 of 5 backpacks · Weight: lightest first");
  });
  it("counts packs when the cards are one per model (data-model)", () => {
    const cards = Array.from({ length: 12 }, (_, i) => ({ ...(CARDS[0] as BuildCardData), model: `bag-${i}` }));
    expect(listing(cards, "sort=weight-asc").status).toBe("12 backpacks · Weight: lightest first");
    expect(listing(cards, "volume=99-99&sort=weight-asc").status).toBe("0 of 12 backpacks · Weight: lightest first");
  });
});

describe("table sorting", () => {
  it("compares numeric values numerically and text values case-insensitively, putting blanks last", () => {
    expect(compareSortValues("950", "1200", "asc")).toBeLessThan(0);
    expect(compareSortValues("950", "1200", "desc")).toBeGreaterThan(0);
    expect(compareSortValues("20.5", "30", "asc")).toBeLessThan(0);
    expect(compareSortValues("alpha", "Beta", "asc")).toBeLessThan(0);
    expect(compareSortValues("Beta", "alpha", "desc")).toBeLessThan(0);
    expect(compareSortValues("520", "", "asc")).toBeLessThan(0);
    expect(compareSortValues("520", null, "desc")).toBeLessThan(0);
  });

  it("sorts rows stably using original index as tie-breaker", () => {
    const rows = [
      { id: "r1", value: "30" },
      { id: "r2", value: "20" },
      { id: "r3", value: "30" },
    ];
    expect(sortTableRows(rows, (r) => r.value, "asc").map((r) => r.id)).toEqual(["r2", "r1", "r3"]);
    expect(sortTableRows(rows, (r) => r.value, "desc").map((r) => r.id)).toEqual(["r1", "r3", "r2"]);
  });
});

describe("price, grams per litre and build class (listing content slice)", () => {
  const PRICED: readonly BuildCardData[] = [
    {
      model: "a",
      weightGrams: 900,
      capacityLitres: 30,
      maker: "M",
      fabric: "",
      price: 300,
      gramsPerLitre: 30,
      buildClass: "structured",
    },
    {
      model: "b",
      weightGrams: 500,
      capacityLitres: 22,
      maker: "M",
      fabric: "",
      price: 199.99,
      gramsPerLitre: 22.7,
      buildClass: "ultralight",
    },
    {
      model: "c",
      weightGrams: 700,
      capacityLitres: 20,
      maker: "N",
      fabric: "",
      price: null,
      gramsPerLitre: 35,
      buildClass: "packable",
    },
    {
      model: "d",
      weightGrams: 600,
      capacityLitres: 30,
      maker: "N",
      fabric: "",
      price: 199.99,
      gramsPerLitre: 20,
      buildClass: "ultralight",
    },
  ];
  const order = (key: string) => listing(PRICED, `sort=${key}`).visible;

  it("sorts by price, lowest first, keeping starting order on ties and an unlisted price last", () => {
    expect(order("price-asc")).toEqual(["b", "d", "a", "c"]);
    expect(listing([...PRICED].reverse(), "sort=price-asc").visible).toEqual(["d", "b", "a", "c"]);
  });

  it("sorts by grams per litre, lowest first", () => {
    expect(order("gpl-asc")).toEqual(["d", "b", "a", "c"]);
  });

  it("filters by any of the chosen build classes, and shows every class when none is chosen", () => {
    const shown = (classes: string[]) => listing(PRICED, `build=${classes.join(",")}`).visible;
    expect(shown([])).toEqual(["a", "b", "c", "d"]);
    expect(shown(["ultralight"])).toEqual(["b", "d"]);
    expect(shown(["structured", "packable"])).toEqual(["c", "a"]);
    expect(listing(PRICED, "maker=n&build=ultralight").visible).toEqual(["d"]);
  });

  it("names the new sorts in the status line", () => {
    expect(listing(PRICED, "sort=price-asc").status).toBe("4 backpacks · Price: lowest first");
    expect(listing(PRICED, "build=ultralight&sort=gpl-asc").status).toBe(
      "2 of 4 backpacks · Weight for volume: lightest first",
    );
  });
});
