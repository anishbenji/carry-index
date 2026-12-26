import type { PublicBuild } from "@cj/schema";

/** Every guide line the weight charts can draw, densest first, written out here so a change to the site's own list shows. */
const LINES = {
  backpacks: {
    "g/L": [110, 95, 80, 70, 60, 50, 45, 40, 35, 30, 25, 20, 15],
    "L/lb": [4, 5, 6, 7, 8, 9, 10, 12, 14, 17, 21, 28],
  },
  slings: {
    "g/L": [1000, 800, 560, 400, 280, 200, 140, 100, 70, 50, 35, 25, 20, 15, 10],
    "L/lb": [1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 45],
  },
};
export type GuideUnit = "g/L" | "L/lb";

/**
 * The lines a chart of `builds` draws: from the one at or just past the densest version to the one past the lightest. No
 * whole number of litres per pound lies past 1, so a version over 454 g/L is past the first line.
 */
export function guidesFor(
  list: keyof typeof LINES,
  unit: GuideUnit,
  builds: readonly Pick<PublicBuild, "weightGrams" | "capacityLitres">[],
): number[] {
  if (!builds.length) throw new Error(`the ${list} chart has no bags`);
  const densities = builds.flatMap((b) => (b.capacityLitres === null ? [] : b.weightGrams / b.capacityLitres));
  const gramsPerLitre = (line: number) => (unit === "g/L" ? line : 453.59237 / line);
  const lines = LINES[list][unit];
  const past = lines.findLastIndex((line) => gramsPerLitre(line) >= Math.max(...densities));
  const from = past < 0 && unit === "L/lb" && lines[0] === 1 ? 0 : past;
  const to = lines.findIndex((line) => gramsPerLitre(line) < Math.min(...densities));
  if (from < 0 || to < 0) throw new Error(`the ${list} chart has no ${unit} line past one end of its bags`);
  return lines.slice(from, to + 1);
}
