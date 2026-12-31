import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { DrawingMeasures } from "@cj/schema";
import { inputReader } from "../../../packages/deploy/src/repo-read.ts";
import type { DrawingTables } from "../build/drawing-tables.ts";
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
function readRecords(): ReadonlyMap<string, readonly DrawingRecord[]> {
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
}

/** What was measured in each folder's drawings, read as the build reads it: no links, a size limit. */
function readMeasures(folders: readonly string[]): Record<string, DrawingMeasures> {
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
  return Object.fromEntries(folders.map((code) => [code, read(code)]));
}

let cached: { recorded: ReadonlyMap<string, readonly DrawingRecord[]>; tables: DrawingTables } | undefined;

/**
 * The real records and the tables made from them, read on the first call only. It reads every bag's record, so a module
 * that many processes load but few use it from calls this, and does not import the constants in drawing-tables.ts.
 */
export function realDrawings() {
  if (cached === undefined) {
    const recorded = readRecords();
    const folders = Object.fromEntries([...recorded].map(([key, [first]]) => [key, first?.file.split("/")[1] ?? ""]));
    cached = { recorded, tables: { folders, measures: readMeasures(Object.values(folders)) } };
  }
  return cached;
}
