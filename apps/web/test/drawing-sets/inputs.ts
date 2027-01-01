import { mkdirSync, writeFileSync } from "node:fs";
import type { DrawingInputs, DrawingMeasures } from "@cj/schema";
import type { DrawingTables } from "../../build/drawing-tables.ts";
import { viewBoxOf } from "../../build/drawings.ts";
import { digest, measureMark } from "../../build/prepared-drawings.ts";
import { REAL_INPUTS } from "../drawing-tables.ts";
import { prepareFixtures } from "../prepare-fixtures.ts";
import { LENGTHS, SETS, sketch, VIEWS } from "./bags.ts";

/** Writes the made-up bags' drawings under `dir`. */
export function writeDrawings(dir: string): void {
  for (const [key, { code, views = VIEWS }] of Object.entries(SETS)) {
    mkdirSync(`${dir}drawings/${code}/sketch`, { recursive: true });
    for (const view of views.map((view) => (view === "three-quarter" ? "iso" : view)))
      writeFileSync(`${dir}drawings/${code}/sketch/${code}-sketch-${view}.svg`, sketch(key, view));
  }
  prepareFixtures(dir);
}

/** What was measured in one bag's drawings: each body fills its frame (`sketch`). */
function measuresOf(key: string, { code, size, views = VIEWS, lying, volume }: (typeof SETS)[string]): DrawingMeasures {
  const body = (view: "front" | "side" | "back") => {
    if (!views.includes(view)) return undefined;
    const drawn = sketch(key, view);
    const frame = viewBoxOf(drawn);
    return { of: measureMark({ raw: digest(drawn), frame }), top: 0, bottom: frame[3], middle: frame[2] / 2 };
  };
  const [front, side, back] = [body("front"), body("side"), body("back")];
  const none = [
    ...(["front", "side", "back"] as const).filter((view) => !views.includes(view)),
    ...(views.includes("three-quarter") ? [] : (["iso"] as const)),
  ];
  const length = LENGTHS[code];
  return {
    ...(length && { chosen: { length, reason: "Made up." } }),
    ...(none.length && { none }),
    ...(volume && { volume }),
    ...(front && { front: { ...front, ...(size[1] > size[0] && { left: 0, right: size[1] }) } }),
    ...(side && { side }),
    ...(back && { back: { ...back, ...(lying && { upright: "depth" as const, left: 0, right: 2 * back.middle }) } }),
  };
}

/** The tables of every made-up bag, for the loader alone. */
export const madeUpTables = (): DrawingTables => ({
  folders: Object.fromEntries(Object.entries(SETS).map(([key, { code }]) => [key, code])),
  measures: Object.fromEntries(Object.entries(SETS).map(([key, row]) => [row.code, measuresOf(key, row)])),
});

/** What the export would hand the build for `bags`, beside the real ones. */
export function madeUpInputs(bags: DrawingInputs["declared"]): DrawingInputs {
  const { measures } = madeUpTables();
  const named = new Set(bags.flatMap(({ drawings }) => drawings.map(({ file }) => file.split("/")[1])));
  return {
    ...REAL_INPUTS,
    declared: [...REAL_INPUTS.declared, ...bags.map(({ slug, drawings }) => ({ slug, drawings }))],
    measures: {
      ...REAL_INPUTS.measures,
      ...Object.fromEntries(Object.entries(measures).filter(([code]) => named.has(code))),
    },
  };
}
