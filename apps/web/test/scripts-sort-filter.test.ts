import { describe, expect, it } from "vitest";
import type { BuildCardData } from "../src/scripts/sort-filter.ts";
import {
  compareBuildCards,
  compareSortValues,
  distinctOptions,
  filterAndSortBuilds,
  formatListingStatus,
  matchesBuildFilter,
  parseSortKey,
  sortTableRows,
} from "../src/scripts/sort-filter.ts";

const CARDS: readonly BuildCardData[] = [
  { model: "delta-28-xpac", weightGrams: 1100, capacityLitres: 28, maker: "Delta Gear", fabric: "X-Pac" },
  { model: "alpha-22-ultra", weightGrams: 520, capacityLitres: 22, maker: "Alpha Packs", fabric: "UHMWPE" },
  { model: "beta-30-ultra", weightGrams: 812, capacityLitres: 30, maker: "Beta Works", fabric: "UHMWPE" },
  { model: "alpha-35-nylon", weightGrams: 1234, capacityLitres: 35, maker: "Alpha Packs", fabric: "Nylon" },
  { model: "gamma-20-eco", weightGrams: 640, capacityLitres: 20, maker: "Gamma Co", fabric: "EcoPak" },
];

describe("parseSortKey", () => {
  it("accepts known listing sort keys and defaults unknown values to weight-asc", () => {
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

describe("compareBuildCards", () => {
  it("sorts by weight, capacity, maker and fabric with the starting order on ties", () => {
    const order = (key: Parameters<typeof compareBuildCards>[2]) =>
      [...CARDS].sort((a, b) => compareBuildCards(a, b, key)).map((c) => c.model);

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
      expect(compareBuildCards(ranged, narrow, key)).toBeLessThan(0);
      expect(compareBuildCards(narrow, ranged, key)).toBeGreaterThan(0);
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
    expect(compareBuildCards(known, missing, "weight-asc")).toBeLessThan(0);
    expect(compareBuildCards(known, missing, "weight-desc")).toBeLessThan(0);
    expect(compareBuildCards(known, missing, "capacity-asc")).toBeLessThan(0);
    expect(compareBuildCards(known, missing, "capacity-desc")).toBeLessThan(0);
  });
});

describe("filtering and distinctOptions", () => {
  it("extracts sorted distinct non-empty makers and fabrics", () => {
    expect(distinctOptions(CARDS)).toEqual({
      makers: ["Alpha Packs", "Beta Works", "Delta Gear", "Gamma Co"],
      fabrics: ["EcoPak", "Nylon", "UHMWPE", "X-Pac"],
    });
  });

  it("filters by maker, fabric, or both combined", () => {
    expect(CARDS.filter((c) => matchesBuildFilter(c, { maker: "", fabric: "" }))).toHaveLength(5);
    expect(
      CARDS.filter((c) => matchesBuildFilter(c, { maker: "Alpha Packs", fabric: "" })).map((c) => c.model),
    ).toEqual(["alpha-22-ultra", "alpha-35-nylon"]);
    expect(CARDS.filter((c) => matchesBuildFilter(c, { maker: "", fabric: "UHMWPE" })).map((c) => c.model)).toEqual([
      "alpha-22-ultra",
      "beta-30-ultra",
    ]);
    expect(
      CARDS.filter((c) => matchesBuildFilter(c, { maker: "Alpha Packs", fabric: "UHMWPE" })).map((c) => c.model),
    ).toEqual(["alpha-22-ultra"]);
    expect(CARDS.filter((c) => matchesBuildFilter(c, { maker: "Delta Gear", fabric: "UHMWPE" }))).toEqual([]);
  });

  it("returns sorted visible items and hidden items together", () => {
    const result = filterAndSortBuilds(CARDS, { maker: "", fabric: "UHMWPE" }, "weight-desc");
    expect(result.visible.map((c) => c.model)).toEqual(["beta-30-ultra", "alpha-22-ultra"]);
    expect(result.hidden.map((c) => c.model)).toEqual(["delta-28-xpac", "alpha-35-nylon", "gamma-20-eco"]);
  });

  it("formats clear screen-reader status messages", () => {
    expect(formatListingStatus(5, 5, "weight-asc")).toBe("Showing 5 of 5 backpacks, lightest first.");
    expect(formatListingStatus(1, 5, "maker-asc")).toBe("Showing 1 of 5 backpacks, maker A to Z.");
    expect(formatListingStatus(0, 5, "weight-asc")).toBe("No backpacks match the selected filters.");
  });

  it("counts packs when the cards are one per model (data-model)", () => {
    expect(formatListingStatus(12, 12, "weight-asc", "packs")).toBe("Showing 12 of 12 packs, lightest first.");
    expect(formatListingStatus(0, 12, "weight-asc", "packs")).toBe("No packs match the selected filters.");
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
  const order = (key: Parameters<typeof compareBuildCards>[2]) =>
    [...PRICED].sort((a, b) => compareBuildCards(a, b, key)).map((c) => c.model);

  it("sorts by price, lowest first, keeping starting order on ties and an unlisted price last", () => {
    expect(order("price-asc")).toEqual(["b", "d", "a", "c"]);
    const reversed = [...PRICED].reverse().sort((a, b) => compareBuildCards(a, b, "price-asc"));
    expect(reversed.map((card) => card.model)).toEqual(["d", "b", "a", "c"]);
  });

  it("sorts by grams per litre, lowest first", () => {
    expect(order("gpl-asc")).toEqual(["d", "b", "a", "c"]);
  });

  it("filters by any of the chosen build classes, and shows every class when none is chosen", () => {
    const shown = (classes: string[]) =>
      PRICED.filter((c) => matchesBuildFilter(c, { maker: "", fabric: "", classes })).map((c) => c.model);
    expect(shown([])).toEqual(["a", "b", "c", "d"]);
    expect(shown(["ultralight"])).toEqual(["b", "d"]);
    expect(shown(["structured", "packable"])).toEqual(["a", "c"]);
    expect(PRICED.filter((c) => matchesBuildFilter(c, { maker: "N", fabric: "", classes: ["ultralight"] }))).toEqual([
      PRICED[3],
    ]);
  });

  it("names the new sorts in the status line", () => {
    expect(formatListingStatus(4, 4, "price-asc", "packs")).toBe("Showing 4 of 4 packs, lowest price first.");
    expect(formatListingStatus(2, 4, "gpl-asc", "packs")).toBe("Showing 2 of 4 packs, lowest grams per litre first.");
  });
});
