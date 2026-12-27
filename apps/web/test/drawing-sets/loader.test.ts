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
  loadDrawings(dir, [{ ...model, drawings: drawings(model.drawings) }], {}, BODY_CENTRES, (text) => text);

it("loads every set of a bag that has several", () => {
  expect(Object.keys(load(pouch).sets)).toEqual([
    "example-edition-pouch",
    "example-edition-pouch#example-edition-pouch-white",
  ]);
  expect(Object.keys(load(pack).sets)).toEqual(["example-roll-pack", "example-roll-pack#expanded"]);
});

/** The pack with other heights: the one its page opens on, and the one it expands to. */
const heights = (opening: number, expanded: number): PublicModel => ({
  ...pack,
  builds: pack.builds.map(({ dimensionsMm: size, expandsTo: to, ...build }) => ({
    ...build,
    dimensionsMm: size && { ...size, height: opening },
    ...(to?.size && {
      expandsTo: { ...to, size: { ...to.size, mm: { ...to.size.mm, height: expanded } } },
    }),
  })) as unknown as PublicModel["builds"],
});

it("puts a bag that expands in the class of the size its page opens on", () => {
  // 700 mm is over the 600 mm class and its 5 %, and 900 mm over the largest: only the bag's own page draws them.
  for (const expanded of [620, 700, 900])
    expect(
      Object.values(load(heights(440, expanded)).sets).map(({ limit }) => limit),
      `${expanded} mm`,
    ).toEqual([600, 600]);
  expect(() => load(heights(810, 900))).toThrow(/example-roll-sketch-front.*810 mm, is over the largest drawing class/);
});

it("stops on a view too wide for a list only at the size a list draws", () => {
  // A body of 60 units in a frame of 440 or 620 makes the front far wider than a phone's row.
  const wide = (code: string, height: number) => () =>
    loadDrawings(dir, [pack], { [code]: { front: [200, 260, [0, 0, 310, height]] } }, BODY_CENTRES, (text) => text);
  expect(wide("example-roll", 440)).toThrow(/example-roll-sketch-front.*px wide on a list, over the 305 px/);
  expect(wide("example-roll-open", 620)).not.toThrow();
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
