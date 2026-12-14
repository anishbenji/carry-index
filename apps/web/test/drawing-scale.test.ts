import type { PublicModel } from "@cj/schema";
import { expect, it } from "vitest";
import { listingGeometryCss } from "../build/drawings.ts";
import {
  DRAWING_BANDS,
  DRAWING_ISO_GAP,
  DRAWING_MIN_HEIGHT,
  DRAWING_PAIR_WIDTH,
  drawingBand,
  drawingScales,
  drawingViews,
  listingViewHeight,
  pairLead,
  viewSize,
} from "../src/drawing-scale.ts";
import type { DrawingSet } from "../src/drawings.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const baseBuild = base.builds[0];
if (!baseBuild) throw new Error("Missing synthetic build");
const set: DrawingSet = {
  front: { src: "/front.svg", width: 70, height: 100 },
  side: { src: "/side.svg", width: 50, height: 100 },
  back: { src: "/back.svg", width: 70, height: 100 },
  iso: { src: "/iso.svg", width: 90, height: 100 },
};
const model = (slug: string, category: PublicModel["category"], height: number, litres: number): PublicModel => ({
  ...base,
  slug,
  category,
  builds: [
    {
      ...baseBuild,
      slug: `${slug}-standard`,
      weightGrams: 500,
      capacityLitres: litres,
      dimensionsMm: { height, width: 200, depth: 100 },
    },
  ],
});

it("keeps today's backpacks in one band, with one factor across bags", () => {
  const small = model("small", "backpack", 400, 20);
  const large = model("large", "backpack", 500, 40);
  const scales = drawingScales([small, large], { small: set, large: set });
  expect(DRAWING_BANDS.backpack).toEqual([]);
  expect(drawingBand(small)).toBe("backpack:0");
  expect(drawingBand(large)).toBe("backpack:0");
  expect(scales[drawingBand(small)]).toBe(scales[drawingBand(large)]);
  expect(scales["backpack:0"]?.pxPerMm).toBeGreaterThan(0);
});

it("gives two synthetic sling bands their own factors, shared within each band", () => {
  const models = [
    model("pack", "backpack", 500, 30),
    model("small-sling", "sling", 80, 3),
    model("large-small-sling", "sling", 100, 4),
    model("big-sling", "sling", 200, 8),
    model("large-big-sling", "sling", 250, 9),
  ];
  const bands = { backpack: [], sling: [5] };
  const scales = drawingScales(models, Object.fromEntries(models.map((m) => [m.slug, set])), bands);
  const keys = models.map((m) => drawingBand(m, bands));
  expect(keys).toEqual(["backpack:0", "sling:0", "sling:0", "sling:1", "sling:1"]);
  expect(scales["sling:0"]?.pxPerMm).toBeGreaterThan(scales["sling:1"]?.pxPerMm ?? Infinity);
  expect(scales["sling:1"]?.pxPerMm).toBeGreaterThan(scales["backpack:0"]?.pxPerMm ?? Infinity);
  for (const [left, right] of [
    [keys[1], keys[2]],
    [keys[3], keys[4]],
  ]) {
    if (!left || !right) throw new Error("Missing band keys");
    expect(scales[left]).toBe(scales[right]);
  }
});

it("uses the measured 122px minimum without breaking the shared factor", () => {
  const models = [model("small", "backpack", 400, 20), model("large", "backpack", 500, 40)];
  const scale = drawingScales(models, { small: set, large: set })["backpack:0"];
  if (!scale) throw new Error("Missing scale");
  expect(DRAWING_MIN_HEIGHT).toBe(122);
  expect(scale.minimumZoom).toBeGreaterThan(0);
  expect(scale.minimumZoom).toBeLessThanOrEqual(1);
  const minimumNominal = Math.round(400 * scale.pxPerMm);
  expect(minimumNominal * scale.minimumZoom).toBeGreaterThanOrEqual(122);
});

it("uses the owner's sling bands and accepts a named-band or explicit-factor override", () => {
  expect(DRAWING_BANDS.sling).toEqual([3, 6, 12]);
  const small = model("unusual", "sling", 100, 3);
  const ordinary = model("ordinary", "sling", 100, 3);
  expect(drawingBand(small, DRAWING_BANDS, { unusual: "narrow" })).toBe("sling:narrow");
  const named = drawingScales([small, ordinary], { unusual: set, ordinary: set }, DRAWING_BANDS, { unusual: "narrow" });
  expect(named["sling:narrow"]?.pxPerMm).toBeGreaterThan(0);
  expect(named[drawingBand(ordinary)]?.pxPerMm).toBeGreaterThan(0);
  const overridden = drawingScales([small, ordinary], { unusual: set, ordinary: set }, DRAWING_BANDS, { unusual: 1.5 });
  expect(overridden[drawingBand(small, DRAWING_BANDS, { unusual: 1.5 })]?.pxPerMm).toBe(1.5);
  expect(overridden[drawingBand(ordinary)]?.pxPerMm).not.toBe(1.5);
});

it("includes the lower edge and excludes the upper edge of each sling band", () => {
  expect([2.9, 3, 11.9, 12].map((litres) => drawingBand(model(`sling-${litres}`, "sling", 100, litres)))).toEqual([
    "sling:0",
    "sling:1",
    "sling:2",
    "sling:3",
  ]);
});

it("refuses an explicit factor below the floor instead of falling back to an unscaled drawing", () => {
  const bag = model("tiny-factor", "backpack", 500, 30);
  expect(() => drawingScales([bag], { "tiny-factor": set }, DRAWING_BANDS, { "tiny-factor": 0.0001 })).toThrow(
    /minimum height/,
  );
});

it("fits every pair and chooses the largest factor that still fits", () => {
  const models = [model("small", "backpack", 400, 20), model("large", "backpack", 500, 40)];
  const factor = drawingScales(models, { small: set, large: set })["backpack:0"]?.pxPerMm;
  if (!factor) throw new Error("Missing factor");
  const widthsAt = (factor: number) =>
    models.flatMap((model) => {
      const height = Math.round((model.builds[0]?.dimensionsMm?.height ?? 0) * factor);
      const views = drawingViews(set);
      return [views.slice(0, 2), views.slice(2)].map(
        (pair) =>
          pair.reduce((sum, [key, view]) => sum + viewSize(view, listingViewHeight(set, key, height)).width, 0) +
          (pair.length === 2 && pair.some(([key]) => key === "iso") ? DRAWING_ISO_GAP : 0),
      );
    });
  expect(Math.max(...widthsAt(factor))).toBeLessThanOrEqual(DRAWING_PAIR_WIDTH);
  expect(Math.max(...widthsAt(factor + 0.000001))).toBeGreaterThan(DRAWING_PAIR_WIDTH);
});

it("emits geometry only for the card's first build", () => {
  const small = model("versions", "backpack", 400, 20);
  const large = model("versions", "backpack", 500, 40);
  const multi = { ...small, builds: [...small.builds, ...large.builds] };
  const sets = { versions: set };
  const css = listingGeometryCss([multi], sets, drawingScales([multi], sets));
  expect(css).not.toContain(".drawing-h-");
  expect(css.match(/--ht:/g)).toHaveLength(1);
});

it("moves a card's pairs only when its height line lacks room, and by no more than the line needs", () => {
  const pair: DrawingSet = { front: set.front, side: set.side };
  // 288, 290 and 307 px wide: a line needs 18.5 px of the 307 spare, as half of it falls on its side.
  expect([240, 241, 255].map((height) => pairLead(pair, height))).toEqual([0, 0.1, 0.6]);
  const models = [model("narrow", "backpack", 400, 20), model("wide", "backpack", 500, 40)];
  const sets = { narrow: pair, wide: pair };
  const css = listingGeometryCss(models, sets, drawingScales(models, sets));
  expect(css.match(/[^}]*--lead:[^;}]*/g)).toEqual([expect.stringMatching(/^\[data-model="wide"\].*--lead:0\.6rem$/s)]);
});
