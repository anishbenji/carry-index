import { createHash } from "node:crypto";
import { byCodeUnit } from "../../../packages/deploy/src/walk.ts";
import type { ViewBox } from "../src/drawings.ts";

/** What a prepared drawing no longer shows, and which files belong together. */
export interface PreparedRow {
  /** SHA-256 of the cleaned raw drawing it was made from. */
  raw: string;
  /** The raw drawing's viewBox, which a view's body is measured in. */
  frame: ViewBox;
  /** How many units of the prepared file one raw unit is. */
  grid: 1 | 3;
  /** SHA-256 of the prepared file. */
  file: string;
}

export type PreparedRows = Readonly<Record<string, PreparedRow>>;

/** Beside a set's drawings: one row per file, by its name. */
export const PREPARED_ROWS = "prepared.json";

export const digest = (text: string): string => createHash("sha256").update(text).digest("hex");

/**
 * What a view's `of` in `measures.json` must be: which raw drawing was measured, and in which frame. A redraw changes it,
 * one inside the same frame too, and so does a change of any of the frame's four numbers.
 */
export const measureMark = ({ raw, frame }: Pick<PreparedRow, "raw" | "frame">): string =>
  digest(`${raw} ${frame.join(" ")}`).slice(0, 8);

/** The one way a set's rows are written, so a file that reads the same but differs was not written by the tool. */
export function writeRows(rows: PreparedRows): string {
  const lines = Object.keys(rows)
    .sort(byCodeUnit)
    .map((name) => {
      const { raw, frame, grid, file } = rows[name] as PreparedRow;
      const fields = [`"raw": "${raw}"`, `"frame": [${frame.join(", ")}]`, `"grid": ${grid}`, `"file": "${file}"`];
      return `  "${name}": {\n    ${fields.join(",\n    ")}\n  }`;
    });
  return `{\n${lines.join(",\n")}\n}\n`;
}

const isRow = (value: unknown): value is PreparedRow => {
  const { raw, frame, grid, file } = (value ?? {}) as Partial<PreparedRow>;
  const isDigest = (text: unknown) => typeof text === "string" && /^[0-9a-f]{64}$/.test(text);
  return (
    isDigest(raw) &&
    isDigest(file) &&
    (grid === 1 || grid === 3) &&
    Array.isArray(frame) &&
    frame.length === 4 &&
    frame.every(Number.isSafeInteger) &&
    (frame[2] as number) > 0 &&
    (frame[3] as number) > 0
  );
};

/** Reads a set's rows. Throws, naming the set, on anything the tool did not write: an extra field or a second key too. */
export function readRows(set: string, text: string): PreparedRows {
  const refuse = (found: string): never => {
    throw new Error(`drawings/${set}/sketch/${PREPARED_ROWS}: ${found}`);
  };
  let rows: unknown;
  try {
    rows = JSON.parse(text);
  } catch {
    return refuse("not JSON");
  }
  if (typeof rows !== "object" || rows === null || Array.isArray(rows)) return refuse("not an object of rows");
  for (const [name, row] of Object.entries(rows)) {
    if (!name.startsWith(`${set}-sketch-`) || !/^[a-z0-9-]+\.svg$/.test(name))
      refuse(`${name} is not a drawing of this set`);
    if (!isRow(row)) refuse(`the row for ${name} is not one the import tool writes`);
  }
  if (Object.keys(rows).length === 0) refuse("it lists no drawings");
  if (writeRows(rows as PreparedRows) !== text) refuse("not as the import tool writes it");
  return rows as PreparedRows;
}
