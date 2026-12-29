import type { PublicBuild } from "@cj/schema";
import type { Shape } from "../src/weight/draw.ts";

/** Every guide line the weight charts can draw, densest first, written out here so a change to the site's own list shows. */
const LINES = {
  backpacks: {
    "g/L": [110, 95, 80, 70, 60, 50, 45, 40, 35, 30, 25, 20, 15],
    "L/lb": [4, 5, 6, 7, 8, 9, 10, 12, 14, 17, 21, 28],
  },
  slings: {
    "g/L": [1000, 800, 560, 400, 280, 200, 140, 100, 70, 50, 35, 25, 20, 15, 10, 7],
    "L/lb": [1, 2, 3, 4, 5, 7, 10, 15, 20, 30, 45, 65],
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

/**
 * The fewest names a chart of `bags` bags may show on a screen or in a drawing `width` px wide. A small chart names most
 * of its bags; on a crowded one the names stop fitting, so a longer list does not ask for more. No bag is named here: one
 * without a name can still be picked and tapped. Each share leaves today's charts at least three names or 15 % to spare,
 * so a few new bags close together do not fail it.
 */
export function fewestNames(bags: number, width: number): number {
  const [share, most] = width < 330 ? [0.65, 18] : width < 500 ? [0.6, 20] : [0.85, 50];
  return Math.floor(Math.min(bags * share, most));
}

/** Every shape, those inside groups too. */
export const all = (shapes: readonly Shape[]): Shape[] =>
  shapes.flatMap((s) => [s, ...(typeof s[2] === "object" ? all(s[2]) : [])]);

/** The guide captions a name's pointer runs across. Throws where the chart has no pointer or no caption to check. */
export function crossedCaptions(shapes: readonly Shape[]): string[] {
  const drawn = all(shapes);
  const pointers = drawn
    .filter(([, { class: name }]) => name === "leader")
    .map(([, { d }]) => String(d).slice(1).split(/[ L]/).map(Number));
  const captions = drawn.flatMap(([, { x, y }, text]) =>
    typeof text === "string" && /(g\/L|L\/lb)$/.test(text) ? [{ x: Number(x), y: Number(y), text }] : [],
  );
  if (!pointers.length || !captions.length)
    throw new Error(`nothing to check: ${pointers.length} pointers and ${captions.length} captions`);
  // Captions are about 36 px wide and end at x, on the baseline y.
  const crosses = (x: number, y: number) =>
    pointers.some(([x1 = 0, y1 = 0, x2 = 0, y2 = 0]) =>
      Array.from({ length: 101 }, (_, i) => [x1 + ((x2 - x1) * i) / 100, y1 + ((y2 - y1) * i) / 100]).some(
        ([px = 0, py = 0]) => px > x - 36 && px < x && py > y - 9 && py < y + 2,
      ),
    );
  return captions.filter(({ x, y }) => crosses(x, y)).map(({ text }) => text);
}
