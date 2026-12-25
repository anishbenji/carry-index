import { mkdirSync, writeFileSync } from "node:fs";
import { BODY_CENTRES, DRAWINGS } from "../../src/drawings.ts";
import { SETS, sketch } from "./bags.ts";

/** Writes the made-up bags' drawings under `dir`, and lists their sets in the drawing tables. */
export function writeDrawings(dir: string): void {
  for (const [key, { code }] of Object.entries(SETS)) {
    mkdirSync(`${dir}drawings/${code}/sketch`, { recursive: true });
    const middle = (view: string) => {
      const width = Number((/viewBox="0 0 (\d+)/.exec(sketch(key, view)) ?? [])[1]);
      return [width / 2, width] as const;
    };
    for (const view of ["front", "side", "back", "iso", "open"])
      writeFileSync(`${dir}drawings/${code}/sketch/${code}-sketch-${view}.svg`, sketch(key, view));
    (DRAWINGS as Record<string, string>)[key] = code;
    (BODY_CENTRES as Record<string, object>)[code] = {
      front: middle("front"),
      side: middle("side"),
      back: middle("back"),
    };
  }
}
