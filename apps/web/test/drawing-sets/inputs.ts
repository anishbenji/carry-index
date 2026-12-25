import { mkdirSync, writeFileSync } from "node:fs";
import { BODY_CENTRES, DRAWINGS } from "../../src/drawings.ts";
import { SETS, sketch, VIEWS } from "./bags.ts";

/** Writes the made-up bags' drawings under `dir`, and lists their sets in the drawing tables. */
export function writeDrawings(dir: string): void {
  for (const [key, { code, views = VIEWS }] of Object.entries(SETS)) {
    mkdirSync(`${dir}drawings/${code}/sketch`, { recursive: true });
    const middle = (view: string) => {
      const width = Number((/viewBox="0 0 (\d+)/.exec(sketch(key, view)) ?? [])[1]);
      return [width / 2, width] as const;
    };
    for (const view of views.map((view) => (view === "three-quarter" ? "iso" : view)))
      writeFileSync(`${dir}drawings/${code}/sketch/${code}-sketch-${view}.svg`, sketch(key, view));
    (DRAWINGS as Record<string, string>)[key] = code;
    (BODY_CENTRES as Record<string, object>)[code] = {
      ...Object.fromEntries(
        (["front", "side", "back"] as const).map((view) => [view, views.includes(view) ? middle(view) : null]),
      ),
      ...(!views.includes("three-quarter") && { iso: null }),
    };
  }
}
