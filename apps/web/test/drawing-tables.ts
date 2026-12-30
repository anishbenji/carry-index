import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { DrawingInputs, DrawingMeasures } from "@cj/schema";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import type { DrawingTables } from "../build/drawing-tables.ts";
import type { PreparedRows } from "../build/prepared-drawings.ts";
import { measureMark, PREPARED_ROWS, readRows } from "../build/prepared-drawings.ts";
import { setKey } from "../src/drawing-sets.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

export interface DrawingRecord {
  file: string;
  view: string;
  version?: string;
  expanded?: true;
  state?: string;
}

/**
 * The drawings every bag's record names, by their set's key. Read from the records themselves, not through the export,
 * so that a test holds the export and the build to them.
 */
export const RECORDED: ReadonlyMap<string, readonly DrawingRecord[]> = (() => {
  const { parse } = createRequire(join(REPO, "packages/pipeline/package.json"))("yaml") as {
    parse(text: string): { model: { id: string; drawings?: DrawingRecord[] } };
  };
  const rows = new Map<string, DrawingRecord[]>();
  for (const path of readdirSync(join(REPO, "data/bags"), { recursive: true, encoding: "utf8" }).sort()) {
    if (!path.endsWith(".yaml")) continue;
    // The bag comes before its versions, which are most of the file and hold no drawing.
    const [bag = ""] = readFileSync(join(REPO, "data/bags", path), "utf8").split(/^variants:/m);
    const { model } = parse(bag);
    for (const row of model.drawings ?? []) {
      const key = setKey(model.id, row);
      rows.set(key, [...(rows.get(key) ?? []), row]);
    }
  }
  return rows;
})();

/** Each set's folder under `drawings/`, by its key. */
export const DRAWINGS: Readonly<Record<string, string>> = Object.fromEntries(
  [...RECORDED].map(([key, [first]]) => [key, first?.file.split("/")[1] ?? ""]),
);

/** What was measured in each folder's drawings, read as the build reads it: no links, a size limit. */
export const MEASURES: Readonly<Record<string, DrawingMeasures>> = (() => {
  const drawings = inputReader(REPO, "drawings");
  const read = (code: string): DrawingMeasures => {
    const path = `${code}/sketch/measures.json`;
    const text = drawings.read(path);
    try {
      return JSON.parse(text);
    } catch {
      // The parser's own message repeats some of the file's text.
      throw new Error(`drawings/${path}: is not valid JSON`);
    }
  };
  return Object.fromEntries(Object.values(DRAWINGS).map((code) => [code, read(code)]));
})();

export const REAL: DrawingTables = { folders: DRAWINGS, measures: MEASURES };

/** The same as the export hands them to the build. A made-up exporter adds its own bags' to these. */
export const REAL_INPUTS: DrawingInputs = {
  declared: [...RECORDED].map(([key, drawings]) => ({ slug: key.replace(/#.*/, ""), drawings })),
  measures: MEASURES,
  files: [],
};

type Change = Partial<Record<"none" | "front" | "side" | "back" | "iso", object | undefined>>;

/**
 * `measures` with other values in some sets: each view given takes the fields given and keeps its others, and one given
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

/** Tables for made-up drawings under `repo`, in the real sets' folders: each body fills its drawing's raw frame. */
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
    measures[code] = { front: body("front"), side: body("side"), back: body("back") };
  }
  return { folders: DRAWINGS, measures: changed(measures, changes) };
}
