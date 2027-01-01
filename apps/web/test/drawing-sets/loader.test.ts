// @vitest-environment node

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PublicModel } from "@cj/schema";
import { afterAll, beforeAll, expect, it } from "vitest";
import { loadDrawings } from "../../build/drawings.ts";
import { drawnSize, viewSize } from "../../src/drawing-scale.ts";
import type { Drawing, DrawingSet } from "../../src/drawings.ts";
import { changed } from "../drawing-tables.ts";
import { FLAT_BAG, FRONT_BACK_BAG, LEVELS_BAG, ONE_SET_BAGS, SET_BAGS, STATE_BAG } from "./bags.ts";
import { madeUpTables, writeDrawings } from "./inputs.ts";

const [pack, , pouch] = SET_BAGS as [PublicModel, PublicModel, PublicModel];
const tables = madeUpTables();
let dir = "";
beforeAll(() => {
  dir = `${mkdtempSync(join(tmpdir(), "cj-drawing-sets-loader-"))}/`;
  writeDrawings(dir);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Rows = PublicModel["drawings"];
const load = (model: PublicModel, drawings: (rows: Rows) => Rows = (rows) => rows) =>
  loadDrawings(dir, [{ ...model, drawings: drawings(model.drawings) }], tables);

/** The bag loaded with other choices in some of its sets' `measures.json`. */
const chosen = (model: PublicModel, choices: Record<string, object | undefined>) => {
  const changes = Object.fromEntries(Object.entries(choices).map(([code, choice]) => [code, { chosen: choice }]));
  return loadDrawings(dir, [model], { ...tables, measures: changed(tables.measures, changes) });
};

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
  const wide = (code: string) => () => {
    const measures = changed(tables.measures, { [code]: { front: { top: 200, bottom: 260 } } });
    return loadDrawings(dir, [pack], { ...tables, measures });
  };
  expect(wide("example-roll")).toThrow(/example-roll-sketch-front.*px wide on a list, over the 305 px/);
  expect(wide("example-roll-open")).not.toThrow();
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
  for (const lost of [undefined, { length: undefined, class: 600 }])
    expect(() => chosen(STATE_BAG, { "example-cinch-36l": lost })).toThrow(/example-cinch-36l: .*needs its length/);
  const measures = changed(tables.measures, { "example-cinch": { none: ["front", "side", "back"] } });
  const rows = STATE_BAG.drawings.filter(({ view, state }) => state || view !== "front");
  expect(() => loadDrawings(dir, [{ ...STATE_BAG, drawings: rows }], { ...tables, measures })).toThrow(
    /example-cinch.*only a state/,
  );
});

it("loads a front and a back alone, shares the front, and takes a front alone as a state", () => {
  const { sets, states, pictures } = load(FRONT_BACK_BAG);
  const [own, full] = [sets["example-fold-tote"], states["example-fold-tote#70 L"]];
  expect(own).toEqual({ limit: 600, litres: 45, front: expect.anything(), back: expect.anything() });
  expect(full).toEqual({ limit: 600, lengthMm: 600, front: expect.anything() });
  expect(states["example-fold-tote#Partly rolled"]).toEqual({ limit: 600, lengthMm: 500, iso: expect.anything() });
  expect([...pictures.keys()]).toEqual([
    expect.stringContaining("/example-fold-sketch-front.svg"),
    expect.stringContaining("/example-fold-rolled-sketch-iso.svg"),
    expect.stringContaining("/example-fold-70l-sketch-front.svg"),
  ]);
  expect(() => load(FRONT_BACK_BAG, (rows) => rows.filter(({ view }) => view !== "back"))).toThrow(
    /example-fold-sketch-back\.svg: a bag with several drawing sets needs each of them whole/,
  );
});

it("takes the volume a bag's own set shows only from its published range, and only where a caption says it", () => {
  const full = (code: string, volume: number, bag: PublicModel = FRONT_BACK_BAG) => {
    const measures = { ...tables.measures, [code]: { ...tables.measures[code], volume } };
    return () => loadDrawings(dir, [bag], { ...tables, measures });
  };
  for (const volume of [30, 69.5]) expect(full("example-fold", volume), `${volume} L`).not.toThrow();
  for (const volume of [29, 71])
    expect(full("example-fold", volume), `${volume} L`).toThrow(
      new RegExp(`example-fold-sketch-front\\.svg: "volume" in measures.json, ${volume} L, .* range, 30 to 70 L`),
    );
  const [build] = FRONT_BACK_BAG.builds as [PublicModel["builds"][number]];
  const compressed = { ...build, compressesTo: { litres: 20, source: build.weightSource } } as typeof build;
  expect(full("example-fold", 20, { ...FRONT_BACK_BAG, builds: [compressed] })).not.toThrow();
  const { builds: _, ...unbuilt } = FRONT_BACK_BAG;
  const { sets } = full("example-fold", 45, unbuilt as PublicModel)();
  const shown = Object.values(sets).map(({ litres }) => litres);
  expect(shown, "a catalogue of drawings alone, without a range to check").toEqual([45]);
  const unsized = [{ ...build, capacityLitres: null, expandsTo: undefined }] as unknown as PublicModel["builds"];
  expect(full("example-fold", 45, { ...FRONT_BACK_BAG, builds: unsized })).toThrow(/range, none to none L/);
  expect(full("example-fold", 70)).toThrow(/70 L, is also that of another drawing/);
  const lone = { ...FRONT_BACK_BAG, drawings: FRONT_BACK_BAG.drawings.filter(({ state }) => !state) };
  expect(full("example-fold", 45, lone), "a bag drawn in no other state").toThrow(/45 L, would never be shown/);
  const elsewhere = /is only for the own set of a bag with one version/;
  expect(full("example-fold-70l", 60), "a state").toThrow(elsewhere);
  expect(full("example-roll", 20, pack), "a bag drawn in full at two sizes").toThrow(elsewhere);
  expect(full("example-flat", 45, FLAT_BAG), "a bag with two versions").toThrow(elsewhere);
});

it("loads a side alone for each volume a bag's zips open to, and shares the picture it shared without them", () => {
  const { sets, states, pictures } = load(LEVELS_BAG);
  expect(Object.keys(sets)).toEqual(["example-zip-pack"]);
  expect(states).toEqual({
    "example-zip-pack#38 L": { limit: 600, lengthMm: 500, side: expect.anything() },
    "example-zip-pack#46 L": { limit: 600, lengthMm: 500, side: expect.anything() },
  });
  expect(pictures).toEqual(load(LEVELS_BAG, (rows) => rows.filter(({ state }) => !state)).pictures);
});

it("stops when a bag with an expanded side has no side of its own beside it", () => {
  const measures = changed(tables.measures, { "example-zip": { none: ["side"], side: undefined } });
  const drawings = LEVELS_BAG.drawings.filter(({ view, state }) => state || view !== "side");
  expect(() => loadDrawings(dir, [{ ...LEVELS_BAG, drawings }], { ...tables, measures })).toThrow(
    /example-zip-38l: .*needs the bag's own side/,
  );
});

it("stops when an expanded side is not drawn at the height of the bag's own", () => {
  const length = (mm: number) => ({ length: mm, reason: "Made up." });
  for (const mm of [499, 530])
    expect(() => chosen(LEVELS_BAG, { "example-zip-46l": length(mm) }), String(mm)).toThrow(
      /example-zip-46l: .*must be 500,/,
    );
  // The height the bag is drawn at, not the one its maker publishes.
  const drawnAt = (own: number, side: number) => () =>
    chosen(LEVELS_BAG, {
      "example-zip": length(own),
      "example-zip-38l": length(side),
      "example-zip-46l": length(side),
    });
  expect(drawnAt(470, 500)).toThrow(/must be 470,/);
  expect(drawnAt(470, 470)).not.toThrow();
});

it("holds an expanded side with an open view beside it to the same height", () => {
  const file = (view: string) => `drawings/example-zip-52l/sketch/example-zip-52l-sketch-${view}.svg`;
  const drawings: Rows = [
    ...LEVELS_BAG.drawings,
    { view: "side", file: file("side"), state: "52 L" },
    { view: "open", file: file("open"), label: "Inside", state: "52 L" },
  ];
  const model = { ...LEVELS_BAG, drawings };
  expect(load(model).states["example-zip-pack#52 L"]).toEqual({
    limit: 600,
    lengthMm: 500,
    side: expect.anything(),
    open: [expect.objectContaining({ label: "Inside" })],
  });
  expect(() => chosen(model, { "example-zip-52l": { length: 499, reason: "Made up." } })).toThrow(/must be 500,/);
});

it("draws a back that lies down as wide as the front, whatever units it is drawn in", () => {
  const set = load(FLAT_BAG).sets["example-flat-duffel"] as DrawingSet;
  expect(set.back?.upright).toBe("depth");
  const size = { height: 300, width: 600 };
  const { bodyPx } = drawnSize(set, size);
  const [front, back] = [set.front, set.back as Drawing].map((view) => viewSize(view, bodyPx));
  // 600 by 300 mm and 600 by 280 mm, 600 mm being 192 px.
  expect([front, back]).toEqual([
    { width: 192, height: 96 },
    { width: 193, height: 90 },
  ]);
  const standing = { "example-flat": { back: { ...tables.measures["example-flat"]?.back, upright: undefined } } };
  const { sets } = loadDrawings(dir, [FLAT_BAG], { ...tables, measures: changed(tables.measures, standing) });
  const upright = (sets["example-flat-duffel"] as DrawingSet).back;
  expect([upright?.scale, upright?.upright]).toEqual([1, undefined]);
});

it("stops on a back that lies down without a size, the front's edges or edges either side of its middle", () => {
  const { front, back } = tables.measures["example-flat"] ?? {};
  const loaded = (dimensionsMm: object | null, measures: object = {}, second = dimensionsMm) => {
    const builds = FLAT_BAG.builds.map((build, i) => ({ ...build, dimensionsMm: i ? second : dimensionsMm }));
    return () =>
      loadDrawings(dir, [{ ...FLAT_BAG, builds } as PublicModel], {
        ...tables,
        measures: changed(tables.measures, { "example-flat": measures }),
      });
  };
  const size = { height: 300, width: 600, depth: 280 };
  expect(loaded(size)).not.toThrow();
  const unsized = /example-flat-sketch-back\.svg: its upright line is the bag's depth, .*no size/;
  expect(loaded(null)).toThrow(unsized);
  expect(loaded(null, {}, size), "the version its page opens on").toThrow(unsized);
  expect(loaded(size, {}, null), "another version").toThrow(unsized);
  // Only a bag wider than tall needs its front's edges for anything else.
  const tall = { ...size, height: 700 };
  expect(loaded(tall, { front: { ...front, left: undefined, right: undefined } })).toThrow(
    /example-flat-sketch-back\.svg: .*front's left and right edges/,
  );
  expect(loaded(size, { back: { ...back, left: 100 } })).toThrow(/example-flat-sketch-back\.svg: .*measure both again/);
  const middle = back?.middle ?? 0;
  const wide = { left: -50, right: 2 * middle + 50 };
  expect(loaded(size, { back: { ...back, ...wide } })).toThrow(/example-flat-sketch-back\.svg: .*must lie within 0-/);
});

it("stops on a back that lies down whose depth is shorter than its label on the narrowest phone", () => {
  const loaded = (depth: number, { converted = false, second = 280 } = {}) => {
    const builds = FLAT_BAG.builds.map((build, i) => ({
      ...build,
      dimensionsMm: { height: 300, width: 600, depth: i ? second : depth },
      converted: { ...build.converted, dimensions: converted },
    }));
    return () => loadDrawings(dir, [{ ...FLAT_BAG, builds }], tables);
  };
  // 600 mm is 192 px on a list, which a phone 320 px wide draws at 0.8 of its size.
  expect(loaded(240)).not.toThrow();
  const short =
    /example-flat-sketch-back\.svg: a phone draws its 17.cm depth 43 px long, under the 59 px .*leave the back out/;
  expect(loaded(170)).toThrow(short);
  expect(loaded(280, { second: 170 }), "a later version").toThrow(short);
  // A decimal makes the label longer, and a size converted from inches prints none.
  expect(loaded(245)).toThrow(/24\.5.cm depth 62 px long, under the 69 px/);
  expect(loaded(245, { converted: true })).not.toThrow();
});

it("counts the scale a page shares between an expanding bag's sets, and no list for the expanded one", () => {
  const loaded = (code: string, depth: number, expanded: { height: number; depth: number }) => {
    const builds = pack.builds.map((build) => ({
      ...build,
      dimensionsMm: { height: 440, width: 310, depth },
      expandsTo: { ...build.expandsTo, size: { ...build.expandsTo?.size, mm: { width: 310, ...expanded } } },
    }));
    const { front, back } = tables.measures[code] ?? {};
    const edges = { left: 0, right: 310 };
    const measures = changed(tables.measures, {
      [code]: { front: { ...front, ...edges }, back: { ...back, ...edges, upright: "depth" } },
    });
    return () => loadDrawings(dir, [{ ...pack, builds } as PublicModel], { ...tables, measures });
  };
  const usual = { height: 620, depth: 210 };
  expect(loaded("example-roll", 240, usual)).not.toThrow();
  expect(loaded("example-roll", 240, { ...usual, height: 2400 }), "a page drawn smaller than a list").toThrow(
    /example-roll-sketch-back\.svg: a phone draws its 24.cm depth/,
  );
  // 210 mm is too short for a list, where the same bag closed would be stopped.
  expect(loaded("example-roll-open", 130, usual)).not.toThrow();
  expect(loaded("example-roll", 210, usual)).toThrow(/example-roll-sketch-back\.svg: a phone draws its 21.cm depth/);
});

it("draws the expanded side of a bag wider than tall as tall as the bag's own, to a fraction of a millimetre", () => {
  const [build] = LEVELS_BAG.builds;
  const wide = { ...LEVELS_BAG, builds: [{ ...build, dimensionsMm: { height: 290, width: 325, depth: 180 } }] };
  // Its front is drawn 330 across and 300 tall, so at 325 mm across its body is 295.45 mm tall.
  const front = { ...tables.measures["example-zip"]?.front, top: 200, left: 0, right: 330 };
  const levels = { chosen: { length: 295, reason: "Made up." } };
  const measures = changed(tables.measures, {
    "example-zip": { front },
    "example-zip-38l": levels,
    "example-zip-46l": levels,
  });
  const load = () => loadDrawings(dir, [wide as PublicModel], { ...tables, measures }).states;
  expect(load()).toMatchObject({ "example-zip-pack#38 L": { lengthMm: expect.closeTo((325 * 300) / 330, 6) } });
});

it("takes the height or the class chosen in the bag's own set for every set of it but a state's", () => {
  const length = { length: 320, reason: "Drawn rolled." };
  const drawn = (model: PublicModel, choice: object) => {
    const { sets, states } = chosen(model, { [tables.folders[model.slug] ?? ""]: choice });
    return [...Object.values(sets), ...Object.values(states)].map(({ limit, drawnMm, lengthMm }) => [
      limit,
      drawnMm ?? lengthMm,
    ]);
  };
  expect(drawn(pack, length)).toEqual([
    [400, 320],
    [400, 320],
  ]);
  // Its page opens on the version with a set of its own.
  expect(
    drawn({ ...pouch, builds: pouch.builds.toReversed() }, { class: 600, reason: "Beside its larger size." }),
  ).toEqual([
    [600, undefined],
    [600, undefined],
  ]);
  expect(drawn(STATE_BAG, { class: 800, reason: "Beside its larger size." })).toEqual([
    [800, undefined],
    [800, 700],
    [800, 560],
  ]);
});

it("stops on a choice in the set of a version or of the size a bag expands to", () => {
  for (const choice of [
    { class: 400, reason: "x" },
    { length: 400, reason: "x" },
  ])
    for (const [model, code] of [
      [pouch, "example-pouch-white"],
      [pack, "example-roll-open"],
    ] as const)
      expect(() => chosen(model, { [code]: choice }), code).toThrow(`${code}: "chosen" in measures.json belongs in`);
});

it("draws the sizes of one product at the largest one's scale, and stops on a product that is not one", () => {
  const load = (
    products: Record<string, string>,
    bags = [pouch, FLAT_BAG, pack],
    choices: Record<string, object> = {},
  ) => {
    const measures = Object.entries(changed(tables.measures, choices)).map(([code, set]) => {
      const product = products[code];
      return [code, product ? { ...set, product } : set] as const;
    });
    return () => loadDrawings(dir, bags, { ...tables, measures: Object.fromEntries(measures) });
  };
  const limits = (loaded: ReturnType<typeof load>) =>
    Object.entries(loaded().sets).map(([key, { limit }]) => [key, limit]);
  const two = { "example-pouch": "Example Duffel", "example-flat": "Example Duffel" };
  const alone = Object.fromEntries(limits(load({})));
  expect([alone[pouch.slug], alone[FLAT_BAG.slug], alone[pack.slug]]).toEqual([300, 600, 600]);
  // The pouch's second set follows it. The pack is no size of theirs.
  expect(limits(load(two)).map(([, limit]) => limit)).toEqual([600, 600, 600, 600, 600]);
  const larger = FLAT_BAG.builds.map((build) => ({ ...build, dimensionsMm: { height: 300, width: 610, depth: 320 } }));
  const grown = Object.fromEntries(limits(load(two, [pouch, { ...FLAT_BAG, builds: larger }, pack])));
  expect([grown[pouch.slug], grown[FLAT_BAG.slug], grown[pack.slug]]).toEqual([800, 800, 600]);

  // Sizes are told by the product alone, whatever their names.
  const named = [pouch, FLAT_BAG, pack].map((bag, i) => ({
    ...bag,
    name: `Field Messenger ${["Compact", "Full", "16-inch"][i]}`,
  }));
  const three = { ...two, "example-roll": "Example Duffel" };
  expect(new Set(limits(load(three, named)).map(([, limit]) => limit))).toEqual(new Set([600]));

  const lone = /example-flat\/sketch\/measures\.json: the "product" "Exmaple Duffel" is on no other bag of its maker/;
  expect(load({ "example-flat": "Exmaple Duffel" })).toThrow(lone);
  expect(load({ ...two, "example-roll": "Example Duffel", "example-flat": "Exmaple Duffel" })).toThrow(lone);
  const another = [pouch, { ...FLAT_BAG, brand: "Another Maker" }, pack];
  expect(load(two, another), "one name on two makers' bags").toThrow(
    /"Example Duffel" is on no other bag of its maker/,
  );
  // The maker and the product read the same one after the other.
  const alike = [
    { ...pouch, brand: "Example Gear" },
    { ...FLAT_BAG, brand: "Example" },
    { ...pack, brand: "Example Gear" },
  ];
  const split = { "example-pouch": "Day Pack", "example-roll": "Day Pack", "example-flat": "Gear Day Pack" };
  expect(load(split, alike)).toThrow(/"Gear Day Pack" is on no other bag of its maker/);
  expect(load({ ...two, "example-pouch-white": "Example Duffel" })).toThrow(/belongs in the bag's own set/);
  const choice = { "example-flat": { chosen: { class: 800, reason: "x" } } };
  expect(load(two, undefined, choice)).toThrow(/example-flat\/.*"product" "Example Duffel" .* and "chosen" another/);
});

it("stops on a choice for a bag that publishes no size, which it could not change", () => {
  for (const choice of [
    { class: 400, reason: "x" },
    { length: 400, reason: "x" },
  ])
    for (const model of [pouch, pack]) {
      const code = tables.folders[model.slug] ?? "";
      const builds = model.builds.map((build) => ({ ...build, dimensionsMm: null }));
      const unsized = { ...model, builds: builds as unknown as PublicModel["builds"] };
      expect(() => chosen(unsized, { [code]: undefined }), code).not.toThrow();
      expect(() => chosen(unsized, { [code]: choice }), code).toThrow(
        `${code}: "chosen" in measures.json has no effect`,
      );
    }
});
