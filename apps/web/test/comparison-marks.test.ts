import { describe, expect, it } from "vitest";
import type { ComparisonRow } from "../src/comparison-marks.ts";
import { comparisonExtrema, marksFor, weightFigures } from "../src/comparison-marks.ts";

const row = (weight = 600, currency = "USD"): ComparisonRow => [
  [[weight, 1.32, "1.32 lb"]],
  [30, 30],
  [[200, currency]],
];

describe("comparison marks among visible rows", () => {
  it("marks every tied end and leaves a column with one value or no values unmarked", () => {
    const rows = [row(), row(), row(800)];
    const extrema = comparisonExtrema(rows);
    expect(rows.map(([[[value]]]) => marksFor([value], extrema.weight))).toEqual([["best"], ["best"], ["worst"]]);
    expect(marksFor([30], extrema.rate)).toEqual([]);
    expect(marksFor([200], comparisonExtrema([row()]).price)).toEqual([]);
    expect(marksFor([200], comparisonExtrema([]).price)).toEqual([]);
    expect(comparisonExtrema([row(), row(800, "CAD")]).price).toBeUndefined();
  });

  it("explains different pounds when every visible bag has the same weight, without marking a winner", () => {
    const rows: ComparisonRow[] = [row(600), [[[600, 1.33, "1.33 lb"]], [30, 30], []]];
    const extrema = comparisonExtrema(rows);
    for (const [weights] of rows) {
      expect(weightFigures(weights, extrema).imperial).toMatchObject([{ marks: [], decidingGrams: [600] }]);
    }
  });

  it("uses all versions of a remaining row and keeps both marks on a shared imperial figure", () => {
    const rows: [ComparisonRow] = [
      [
        [
          [500, 1.1, "1.10 lb"],
          [700, 1.1, "1.10 lb"],
        ],
        [31, 32],
        [
          [200, "USD"],
          [240, "USD"],
        ],
      ],
    ];
    const extrema = comparisonExtrema(rows);
    expect(weightFigures(rows[0][0], extrema).imperial).toMatchObject([{ marks: ["best", "worst"] }]);
    expect(marksFor([200], extrema.price)).toEqual(["best"]);
    expect(marksFor([240], extrema.price)).toEqual(["worst"]);
  });

  it("marks an interior pound figure and shows deciding grams only when the gram tie is visible", () => {
    const first: ComparisonRow = [
      [
        [500, 1.2, "1.20 lb"],
        [600, 1.1, "1.10 lb"],
        [700, 1.5, "1.50 lb"],
      ],
      [30, 40],
      [],
    ];
    const tied: ComparisonRow = [[[500, 1.15, "1.15 lb"]], [30, 30], []];
    const withTie = weightFigures(first[0], comparisonExtrema([first, tied]));
    expect(withTie.interior).toMatchObject([{ text: "1.20 lb", marks: ["best"], decidingGrams: [500] }]);
    const alone = weightFigures(first[0], comparisonExtrema([first]));
    expect(alone.interior).toMatchObject([{ text: "1.20 lb", marks: ["best"], decidingGrams: [] }]);
  });
});
