// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicModel } from "@cj/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { loadDrawings } from "../../build/drawings.ts";
import { BODY_CENTRES } from "../../src/drawings.ts";
import { ONE_SET_BAGS, SET_BAGS } from "./bags.ts";
import { writeDrawings } from "./inputs.ts";

const [pack, , pouch] = SET_BAGS as [PublicModel, PublicModel, PublicModel];
let dir = "";
beforeAll(() => {
  dir = `${mkdtempSync(join(tmpdir(), "cj-drawing-sets-loader-"))}/`;
  writeDrawings(dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Rows = PublicModel["drawings"];
const load = (model: PublicModel, drawings: (rows: Rows) => Rows = (rows) => rows) =>
  loadDrawings(dir, [{ ...model, drawings: drawings(model.drawings) }], {}, {}, BODY_CENTRES, {}, {}, (text) => text);

it("loads every set of a bag that has several", () => {
  expect(Object.keys(load(pouch).sets)).toEqual([
    "example-edition-pouch",
    "example-edition-pouch#example-edition-pouch-white",
  ]);
  expect(Object.keys(load(pack).sets)).toEqual(["example-roll-pack", "example-roll-pack#expanded"]);
});

it("stops when one of a bag's several sets loses a drawing", () => {
  for (const [model, code, other] of [
    [pouch, "example-pouch-white", "example-pouch"],
    [pouch, "example-pouch", "example-pouch-white"],
    [pack, "example-roll-open", "example-roll"],
    [pack, "example-roll", "example-roll-open"],
  ] as const) {
    for (const view of ["front", "side", "back", "iso", "open"]) {
      const file = (of: string) => `drawings/${of}/sketch/${of}-sketch-${view}.svg`;
      // A row that names another set's file.
      const moved = (rows: Rows) => rows.map((row) => (row.file === file(code) ? { ...row, file: file(other) } : row));
      expect(() => load(model, moved), `${code} ${view}`).toThrow(file(other));
    }
    for (const view of ["front", "side"]) {
      const lost = (rows: Rows) =>
        rows.filter((row) => row.file !== `drawings/${code}/sketch/${code}-sketch-${view}.svg`);
      expect(() => load(model, lost), `${code} ${view}`).toThrow(`${code}-sketch-${view}.svg`);
    }
  }
});

it("still leaves a bag with one set undrawn when a view is not approved", () => {
  const [, , one] = ONE_SET_BAGS as [PublicModel, PublicModel, PublicModel];
  expect(load(one, (rows) => rows.filter(({ view }) => view !== "side")).sets).toEqual({});
});
