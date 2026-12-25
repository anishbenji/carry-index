import type { PublicBuild, PublicModel } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { comparisonRow } from "../src/ComparisonFigures.tsx";
import { comparisonExtrema } from "../src/comparison-marks.ts";
import { formatGramsPerLitre, listingStats, modelSummary, modelsByLightest, rangeMark, valuesOf } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";

const example = CATALOGUE.models[0] as PublicModel;
const build = (over: Partial<PublicBuild>): PublicBuild => ({
  ...(example.builds[0] as PublicBuild),
  weightGrams: 900,
  capacityLitres: 20,
  gramsPerLitre: 45,
  ...over,
});
const model = (slug: string, builds: PublicBuild[]): PublicModel => ({ ...example, slug, name: slug, builds });

describe("gramsPerLitre", () => {
  it("formats with one decimal and the unit", () => {
    expect(formatGramsPerLitre(36.9)).toBe("36.9\u202fg/L");
    expect(formatGramsPerLitre(40)).toBe("40.0\u202fg/L");
  });
});

describe("listingStats", () => {
  it("gives the weight, capacity, rate and price ranges of the listed bags, and no counts", () => {
    expect(listingStats(CATALOGUE.listing)).toEqual({
      weight: [950, 1234],
      pounds: ["2.09\u202flb", "2.7\u202flb"],
      capacity: [20.5, 30],
      gramsPerLitre: [41.1, 46.3],
      price: [150.5, 249],
    });
  });
});

describe("modelSummary", () => {
  it("gives the ranges of a model's builds and its fabrics once each", () => {
    const summary = modelSummary(example);
    expect(valuesOf(summary.weight)).toEqual([812, 1234]);
    expect(valuesOf(summary.capacity)).toEqual([30, 30]);
    expect(valuesOf(summary.gramsPerLitre)).toEqual([27.1, 41.1]);
    expect(summary.fabrics.map((f) => f.value)).toEqual(["ULTRA 200X", "ULTRA 400X"]);
  });
});

describe("modelsByLightest", () => {
  it("orders bags by their lightest version, then by name and slug", () => {
    const models = [
      model("empty", []),
      model("heavy", [build({ slug: "h", weightGrams: 1200 })]),
      model("light", [build({ slug: "l1", weightGrams: 1500 }), build({ slug: "l2", weightGrams: 600 })]),
      { ...model("tie-b", [build({ slug: "t2", weightGrams: 900 })]), name: "Tie" },
      { ...model("tie-a", [build({ slug: "t1", weightGrams: 900 })]), name: "Tie" },
    ];
    expect(modelsByLightest(models).map((m) => m.slug)).toEqual(["light", "tie-a", "tie-b", "heavy"]);
  });
});

describe("comparison table marks", () => {
  it.each(["listing statistics", "comparison extrema"] as const)(
    "%s marks every bag tied for best or weakest at the shown decimal and nothing when all agree",
    (source) => {
      const models = [
        model("a", [build({ slug: "a", weightGrams: 500, capacityLitres: 20, gramsPerLitre: 25 })]),
        model("b", [build({ slug: "b", weightGrams: 500, capacityLitres: 20.01, gramsPerLitre: 25 })]),
        model("c", [build({ slug: "c", weightGrams: 700, capacityLitres: 20, gramsPerLitre: 35 })]),
      ];
      const marks = (listed: PublicModel[]) => {
        const stats =
          source === "listing statistics"
            ? listingStats(listed)
            : comparisonExtrema(listed.map((entry) => comparisonRow(modelSummary(entry))));
        const rate = "rate" in stats ? stats.rate : stats.gramsPerLitre;
        return listed.map((m) => {
          const { weight, gramsPerLitre } = modelSummary(m);
          return [rangeMark(weight[0].value, stats.weight), gramsPerLitre && rangeMark(gramsPerLitre[0].value, rate)];
        });
      };
      expect(marks(models)).toEqual([
        ["best", "best"],
        ["best", "best"],
        ["worst", "worst"],
      ]);
      expect(marks(models.slice(0, 2))).toEqual([
        ["", ""],
        ["", ""],
      ]);
    },
  );
});
