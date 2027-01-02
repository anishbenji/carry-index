import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DrawingInputs, DrawingMeasures } from "@cj/schema";
import type { DrawingTables } from "../build/drawing-tables.ts";
import type { PreparedRows } from "../build/prepared-drawings.ts";
import { measureMark, PREPARED_ROWS, readRows } from "../build/prepared-drawings.ts";
import { realDrawings } from "./real-drawings.ts";

const { recorded, tables } = realDrawings();

/** The drawings every bag's record names, by their set's key. */
export const RECORDED = recorded;

export const REAL: DrawingTables = tables;

/** Each set's folder under `drawings/`, by its key. */
export const DRAWINGS = REAL.folders;

/** What was measured in each folder's drawings. */
export const MEASURES = REAL.measures;

/** How tall a view's body is drawn, in heights of its front's: 1, but for a back that lies down, as wide as the front. */
export function bodyShare(code: string, view: string): number {
  const { front, back } = MEASURES[code] ?? {};
  if (view !== "back" || !back?.upright) return 1;
  const aspect = ({ left = NaN, right = NaN, top = NaN, bottom = NaN }: Partial<typeof back>) =>
    (right - left) / (bottom - top);
  return aspect(front ?? {}) / aspect(back);
}

/** The same as the export hands them to the build. A made-up exporter adds its own bags' to these. */
export const REAL_INPUTS: DrawingInputs = {
  declared: [...RECORDED].map(([key, drawings]) => ({ slug: key.replace(/#.*/, ""), drawings })),
  measures: MEASURES,
  files: [],
};

type Change = Partial<Record<"none" | "chosen" | "front" | "side" | "back" | "iso", object | undefined>>;

/**
 * `measures` with other values in some sets: each view given, and `chosen`, takes the fields given and keeps its others, and one given
 * as undefined goes, as does each view `none` lists.
 */
export function changed(
  measures: Readonly<Record<string, DrawingMeasures>>,
  changes: Readonly<Record<string, Change>>,
): Record<string, DrawingMeasures> {
  const out = { ...measures };
  for (const [code, { none, ...views }] of Object.entries(changes)) {
    const result: Record<string, unknown> = { ...out[code], ...(none && { none }) };
    for (const [view, fields] of Object.entries(views))
      result[view] = fields && { ...(result[view] as object | undefined), ...fields };
    for (const view of (none ?? []) as string[]) delete result[view];
    out[code] = result as DrawingMeasures;
  }
  return out;
}

/**
 * Tables for made-up drawings under `repo`, in the real sets' folders: each body fills its drawing's raw frame. What was
 * chosen for a set stays, since a state needs its length.
 */
export function filled(repo: string, changes: Readonly<Record<string, Change>> = {}): DrawingTables {
  const measures: Record<string, DrawingMeasures> = {};
  for (const code of Object.values(DRAWINGS)) {
    const file = join(repo, "drawings", code, "sketch", PREPARED_ROWS);
    const rows: PreparedRows = existsSync(file) ? readRows(code, readFileSync(file, "utf8")) : {};
    const body = (view: string) => {
      const row = rows[`${code}-sketch-${view}.svg`];
      const [, , width, height] = row?.frame ?? [0, 0, 10, 20];
      return { of: row ? measureMark(row) : "00000000", top: 0, bottom: height, middle: width / 2 };
    };
    const chosen = MEASURES[code]?.chosen;
    measures[code] = { ...(chosen && { chosen }), front: body("front"), side: body("side"), back: body("back") };
  }
  return { folders: DRAWINGS, measures: changed(measures, changes) };
}
