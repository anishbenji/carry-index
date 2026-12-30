import { mkdirSync, writeFileSync } from "node:fs";
import { BODY_FINGERPRINTS } from "../../build/drawing-fingerprints.ts";
import { cleanDrawing, fingerprint } from "../../build/drawings.ts";
import { BODY_BOXES, BODY_CENTRES, BODY_EDGES, DRAWINGS, STATE_LENGTHS } from "../../src/drawings.ts";
import { prepareFixtures } from "../prepare-fixtures.ts";
import { LENGTHS, SETS, sketch, VIEWS } from "./bags.ts";

/** Writes the made-up bags' drawings under `dir`, and lists their sets in the drawing tables. */
export function writeDrawings(dir: string): void {
  Object.assign(STATE_LENGTHS, LENGTHS);
  for (const [key, { code, size, views = VIEWS }] of Object.entries(SETS)) {
    mkdirSync(`${dir}drawings/${code}/sketch`, { recursive: true });
    for (const view of views.map((view) => (view === "three-quarter" ? "iso" : view)))
      writeFileSync(`${dir}drawings/${code}/sketch/${code}-sketch-${view}.svg`, sketch(key, view));
    (DRAWINGS as Record<string, string>)[key] = code;
    // Each body fills its frame (`sketch`).
    const measured = (["front", "side", "back"] as const)
      .filter((view) => views.includes(view))
      .map((view) => {
        const drawn = sketch(key, view);
        const [, width, height] = (/viewBox="0 0 (\d+) (\d+)"/.exec(drawn) ?? []).map(Number) as [0, number, number];
        return { view, width, height, print: fingerprint(cleanDrawing(drawn)) };
      });
    const byView = <T>(row: (body: (typeof measured)[number]) => T) =>
      Object.fromEntries(measured.map((body) => [body.view, row(body)]));
    (BODY_BOXES as Record<string, object>)[code] = byView(({ width, height }) => [0, height, [0, 0, width, height]]);
    (BODY_FINGERPRINTS as Record<string, object>)[code] = byView(({ print }) => print);
    (BODY_CENTRES as Record<string, object>)[code] = {
      ...{ front: null, side: null, back: null },
      ...byView(({ width }) => [width / 2, width]),
      ...(!views.includes("three-quarter") && { iso: null }),
    };
    if (size[1] > size[0] && views.includes("front")) (BODY_EDGES as Record<string, object>)[code] = [0, size[1]];
  }
  prepareFixtures(dir);
}
