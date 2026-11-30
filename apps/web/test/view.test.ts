import type { Bag, CatalogueModel } from "@cj/schema";
import { describe, expect, it } from "vitest";
import {
  formatGramsPerLitre,
  gramsPerLitre,
  listingStats,
  modelSummary,
  modelsByLightest,
  tableRows,
} from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";

const build = (over: Partial<Bag>): Bag => ({
  slug: "test-bag",
  name: "Test Bag",
  brand: "Example Maker",
  weightGrams: 900,
  capacityLitres: 20,
  fabric: "uhmwpe",
  ...over,
});
const model = (slug: string, brand: string, builds: Bag[]): CatalogueModel => ({ slug, name: slug, brand, builds });

describe("gramsPerLitre", () => {
  it("divides weight by capacity and rounds to one decimal, as the page shows it", () => {
    expect(gramsPerLitre(build({ weightGrams: 812, capacityLitres: 22 }))).toBe(36.9);
    expect(gramsPerLitre(build({ weightGrams: 1000, capacityLitres: 20.5 }))).toBe(48.8);
  });

  it("formats with one decimal and the unit", () => {
    expect(formatGramsPerLitre(36.9)).toBe("36.9\u202fg/L");
    expect(formatGramsPerLitre(40)).toBe("40.0\u202fg/L");
  });
});

describe("listingStats", () => {
  it("counts models, builds and makers and gives the weight and capacity ranges of the listed builds", () => {
    expect(listingStats(CATALOGUE.listing)).toEqual({
      models: 2,
      builds: 2,
      makers: 2,
      weight: [950, 1234],
      capacity: [20.5, 30],
    });
  });

  it("counts a maker once however many models it has", () => {
    const models = [model("a", "Maker", [build({})]), model("b", "Maker", [build({ slug: "b" })])];
    expect(listingStats(models).makers).toBe(1);
  });
});

describe("modelSummary", () => {
  it("gives the ranges of a model's builds and its fabrics once each", () => {
    const m = CATALOGUE.models[0];
    if (!m) throw new Error("fixture has no model");
    expect(modelSummary(m)).toEqual({
      weight: [812, 1234],
      capacity: [30, 30],
      gramsPerLitre: [27.1, 41.1],
      fabrics: ["uhmwpe"],
    });
  });
});

describe("modelsByLightest", () => {
  it("orders models by their lightest build, then by name and slug, and leaves models with no builds out", () => {
    const models = [
      model("heavy", "M", [build({ slug: "h", weightGrams: 1200 })]),
      model("empty", "M", []),
      model("light", "M", [build({ slug: "l1", weightGrams: 1500 }), build({ slug: "l2", weightGrams: 600 })]),
      model("tie-b", "M", [build({ slug: "t2", weightGrams: 900 })]),
      model("tie-a", "M", [build({ slug: "t1", weightGrams: 900 })]),
    ];
    expect(modelsByLightest(models).map((m) => m.slug)).toEqual(["light", "tie-a", "tie-b", "heavy"]);
  });
});

describe("tableRows", () => {
  it("gives one row per listed build, lightest first, with its model", () => {
    const rows = tableRows(CATALOGUE.models);
    expect(rows.map((r) => [r.model.slug, r.build.slug, r.gramsPerLitre])).toEqual([
      ["example-pack-30l", "example-pack-30l-light", 27.1],
      ["test-bag-20l", "test-bag-20l", 46.3],
      ["example-pack-30l", "example-pack-30l-heavy", 41.1],
    ]);
  });

  it("marks the best and weakest weight and grams per litre across every row", () => {
    const rows = tableRows(CATALOGUE.models);
    expect(rows.map((r) => [r.marks.weight, r.marks.gramsPerLitre])).toEqual([
      ["best", "best"],
      ["", "worst"],
      ["worst", ""],
    ]);
  });

  it("marks every row that ties for best or weakest, compared at the shown decimal", () => {
    const models = [
      model("a", "M", [build({ slug: "a", weightGrams: 500, capacityLitres: 20 })]),
      model("b", "M", [build({ slug: "b", weightGrams: 500, capacityLitres: 20.01 })]),
      model("c", "M", [build({ slug: "c", weightGrams: 700, capacityLitres: 20 })]),
    ];
    expect(tableRows(models).map((r) => [r.marks.weight, r.marks.gramsPerLitre])).toEqual([
      ["best", "best"],
      ["best", "best"],
      ["worst", "worst"],
    ]);
  });

  it("marks nothing when every row has the same value", () => {
    const models = [model("a", "M", [build({ slug: "a" })]), model("b", "M", [build({ slug: "b" })])];
    expect(tableRows(models).map((r) => [r.marks.weight, r.marks.gramsPerLitre])).toEqual([
      ["", ""],
      ["", ""],
    ]);
  });
});
