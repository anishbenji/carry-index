// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicModel } from "@cj/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { loadDrawings } from "../../build/drawings.ts";
import { BODY_CENTRES, STATE_LENGTHS } from "../../src/drawings.ts";
import { ONE_SET_BAGS, SET_BAGS, STATE_BAG } from "./bags.ts";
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

it("loads a set for each of a bag's states, at the bag's own scale, and one may be a ¾ alone", () => {
  const { sets, states } = load(STATE_BAG);
  expect(Object.keys(sets)).toEqual(["example-cinch-duffel"]);
  expect(Object.keys(states)).toEqual(["example-cinch-duffel#36 L", "example-cinch-duffel#Backpack"]);
  expect([...Object.values(sets), ...Object.values(states)].map(({ limit, lengthMm }) => [limit, lengthMm])).toEqual([
    [600, undefined],
    [600, 700],
    [600, 560],
  ]);
  expect(states["example-cinch-duffel#36 L"]).toEqual({ limit: 600, lengthMm: 700, iso: expect.anything() });
});

it("stops when a state loses a drawing or its length, and when another set is a ¾ alone", () => {
  const front = "drawings/example-cinch-backpack/sketch/example-cinch-backpack-sketch-front.svg";
  expect(() => load(STATE_BAG, (rows) => rows.filter(({ file }) => file !== front))).toThrow(
    /needs each of them whole/,
  );
  const lengths = STATE_LENGTHS as Record<string, number>;
  const { "example-cinch-36l": length = 0 } = lengths;
  delete lengths["example-cinch-36l"];
  expect(() => load(STATE_BAG)).toThrow(/example-cinch-36l.*STATE_LENGTHS/);
  for (const wrong of [0, -700, 700.5, Number.POSITIVE_INFINITY]) {
    lengths["example-cinch-36l"] = wrong;
    expect(() => load(STATE_BAG), String(wrong)).toThrow(/example-cinch-36l.*STATE_LENGTHS/);
  }
  lengths["example-cinch-36l"] = length;
  for (const extra of [400, 0, -400]) {
    lengths["example-cinch"] = extra;
    expect(() => load(STATE_BAG), String(extra)).toThrow(/example-cinch:.*STATE_LENGTHS/);
  }
  delete lengths["example-cinch"];
  const centres = { ...BODY_CENTRES, "example-cinch": { front: null, side: null, back: null } } as typeof BODY_CENTRES;
  const rows = STATE_BAG.drawings.filter(({ view, state }) => state || view !== "front");
  expect(() => loadDrawings(dir, [{ ...STATE_BAG, drawings: rows }], {}, centres, (text) => text)).toThrow(
    /example-cinch.*only a state/,
  );
});
