import type { PublicModel } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { listingGeometryCss } from "../build/drawings.ts";
import { TYPE_SECTIONS } from "../src/directory.ts";
import {
  BACK_ROW_CLEARANCE,
  bagLayout,
  DRAWING_BANDS,
  DRAWING_ISO_GAP,
  DRAWING_MIN_HEIGHT,
  DRAWING_PAIR_WIDTH,
  drawingBand,
  drawingMinHeight,
  drawingScales,
  drawingViews,
  hangRoom,
  isoPresence,
  listingViewHeight,
  loneBackCut,
  pairLead,
  stackedViews,
  tiltedLines,
  viewSize,
  viewWidth,
} from "../src/drawing-scale.ts";
import type { Drawing, DrawingSet } from "../src/drawings.ts";
import { BODY_BOXES, DRAWINGS, inkShare } from "../src/drawings.ts";
import { TYPE_GROUPS } from "../src/routes.ts";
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

it("gives slings and hip packs a 90px minimum, duffels and weekenders 75px, pouches and wash bags 60px and every other type the backpacks' 122px", () => {
  const own: Readonly<Partial<Record<PublicModel["category"], number>>> = {
    sling: 90,
    "hip-pack": 90,
    duffel: 75,
    weekender: 75,
    pouch: 60,
    "dopp-kit": 60,
  };
  for (const category of Object.keys(TYPE_SECTIONS) as PublicModel["category"][])
    expect(drawingMinHeight(category), category).toBe(own[category] ?? 122);
});

it("fits a 60 mm pouch at the scale of a wide 146 mm one", () => {
  const wide = { ...set, front: { ...set.front, width: 181 } };
  const large = model("large", "pouch", 146, 1);
  const small = model("small", "pouch", 60, 0.5);
  const scales = drawingScales([large, small], { large: wide, small: set }, DRAWING_BANDS, {}, [], "common");
  const scale = scales[drawingBand(small)];
  if (!scale) throw new Error("Missing scale");
  expect(scales[drawingBand(large)]).toBe(scale);
  expect(Math.round(60 * scale.pxPerMm)).toBeGreaterThanOrEqual(60);
  expect(Math.round(60 * scale.pxPerMm)).toBeLessThan(100);
});

it("fits a 150 mm sling at the slings' shared scale, which a 150 mm crossbody is still too short for", () => {
  const wide = { ...set, front: { ...set.front, width: 210 } };
  const tall = model("tall", "sling", 200, 8);
  const short = model("short", "sling", 150, 3);
  const sets = { tall: wide, short: set };
  const scales = drawingScales([tall, short], sets, DRAWING_BANDS, {}, [], "common");
  const scale = scales[drawingBand(short)];
  if (!scale) throw new Error("Missing scale");
  expect(scales[drawingBand(tall)]).toBe(scale);
  const height = Math.round(150 * scale.pxPerMm);
  expect(height).toBeGreaterThanOrEqual(100);
  expect(height).toBeLessThan(122);
  expect(height * scale.minimumZoom).toBeGreaterThanOrEqual(drawingMinHeight("sling"));
  expect(scale.minimumZoom).toBeLessThanOrEqual(1);
  const crossbody = { ...short, category: "crossbody" } as const;
  expect(() => drawingScales([tall, crossbody], sets, DRAWING_BANDS, {}, [], "common")).toThrow(/minimum height/);
});

it("holds a shared phone zoom floor to each category's own minimum", () => {
  const members = [model("sling", "sling", 170, 3), model("flat", "crossbody", 180, 3)];
  const sets = { sling: set, flat: set };
  const scale = drawingScales(members, sets, DRAWING_BANDS, {}, [], "common")["crossbody:0"];
  if (!scale) throw new Error("Missing scale");
  expect(Math.round(180 * scale.pxPerMm) * scale.minimumZoom).toBeGreaterThanOrEqual(122);
  expect(Math.round(170 * scale.pxPerMm) * scale.minimumZoom).toBeLessThan(122);
});

it("makes room below a row only where a view hangs past the clearance its width line already has", () => {
  const view = (drop?: number): Drawing => ({ src: "/v.svg", width: 100, height: 100, ...(drop ? { drop } : {}) });
  expect(hangRoom([view(), view(-0.2)], 100, 10)).toBe(0);
  expect(hangRoom([view(), view(0.14)], 100, 10)).toBe(0);
  expect(hangRoom([view(), view(0.04)], 100, 0)).toBe(0);
  expect(hangRoom([view(), view(0.384)], 100, 10)).toBe(29);
  expect(hangRoom([view(0.384)], 100, 0)).toBe(39);
  expect(hangRoom([undefined, { ...view(0.3), scale: 2 }], 100, 10)).toBe(50);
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

it("gives a listing's front row room only where the front's straps pass the gap above its width line", () => {
  // A slung bag's front has a row of its own, a backpack's shares one with its side. Both are drawn 200 px tall here.
  for (const category of ["backpack", "sling"] as const) {
    const bag = model("strap", category, 400, 5);
    const room = (hangPx: number) => {
      const strap: DrawingSet = { ...set, front: { ...set.front, drop: hangPx / 200 } };
      const scales = { [drawingBand(bag)]: { pxPerMm: 0.5, minimumZoom: 1 } };
      return listingGeometryCss([bag], { strap }, scales).match(/--fh:[^;}]+/)?.[0];
    };
    expect([-20, 0, 4.8].map(room), category).toEqual([undefined, undefined, undefined]);
    expect([4.9, 6.5, 20].map(room), category).toEqual(["--fh:5px", "--fh:7px", "--fh:20px"]);
  }
});

it("fits every view into its box by its height, within half a pixel of the true height, a tall narrow one included", () => {
  // The Dragonfly 30L front's proportions and body correction, at the heights a listing or bag page asks for.
  const tall = { src: "/drawings/x/sketch/x-sketch-front.svg", width: 690, height: 1114, scale: 1.1443 };
  const wide = { src: "/drawings/x/sketch/x-sketch-iso.svg", width: 1200, height: 700, scale: 1 };
  const off: string[] = [];
  for (const drawing of [tall, wide])
    for (let heightPx = 100; heightPx <= 320; heightPx += 0.25) {
      const { width, height } = viewSize(drawing, heightPx);
      // The box as the attributes give it; a box a column narrows is checked in the browser (drawings-scale.spec.ts).
      // object-fit: contain scales the drawing by the smaller of the box's two ratios to it.
      const painted = Math.min(height, (width * drawing.height) / drawing.width);
      const spare = width - (painted * drawing.width) / drawing.height;
      if (Math.abs(painted - heightPx * drawing.scale) > 0.5 || spare >= 1)
        off.push(`${drawing.width}x${drawing.height} at ${heightPx}`);
    }
  expect(off).toEqual([]);
});

it("hangs every listing height line from the side view's painted height, a tall narrow side included", () => {
  const narrow: DrawingSet = {
    front: set.front,
    side: { src: "/side.svg", width: 690, height: 1114, scale: 1.1443 },
  };
  // A tall bag sets the shared factor, so the narrow bag's side is drawn at every height its own size gives.
  const tallest = model("tallest", "backpack", 500, 40);
  const sets = { tallest: set, narrow };
  const off: string[] = [];
  for (let mm = 380; mm <= 500; mm += 1) {
    const bag = model("narrow", "backpack", mm, 20);
    const scales = drawingScales([tallest, bag], sets);
    const heightPx = Math.round(mm * (scales[drawingBand(bag)]?.pxPerMm ?? 0));
    const css = listingGeometryCss([bag], sets, scales);
    const strut = Number(css.match(/--ht:([\d.]+)px/)?.[1]);
    // The strut is the side view's painted height: its box's height, which the drawing fills.
    if (strut !== viewSize(narrow.side, heightPx).height || Math.abs(strut - heightPx * 1.1443) > 0.5)
      off.push(`${mm} mm: ${strut} px`);
  }
  expect(off).toEqual([]);
});

it("gives a listing's back view its own height-line foot only where the front's would set it half a pixel off", () => {
  // A committed code, so the side's body box is real; the views and their corrections are synthetic.
  const bag = model("ula-dragonfly-30l", "backpack", 470, 30);
  const [top, bottom, [, , , boxHeight]] = BODY_BOXES[DRAWINGS["ula-dragonfly-30l"] as string]?.side ?? [
    0,
    1,
    [0, 0, 0, 1],
  ];
  const backFoot = (front: number, back: number) => {
    const drawings = {
      ...set,
      front: { ...set.front, scale: front },
      back: { src: "/back.svg", width: 70, height: 100, scale: back },
    };
    const sets = { "ula-dragonfly-30l": drawings };
    const scales = drawingScales([bag], sets);
    const css = listingGeometryCss([bag], sets, scales);
    const rule = css.match(/\.view-back\{--foot:([\d.]+)%\}/g);
    if (!rule) return undefined;
    expect(rule).toHaveLength(1);
    const heightPx = Math.round(470 * (scales[drawingBand(bag)]?.pxPerMm ?? 0));
    // The line's foot above the back image's, against the side's body base above the side image's foot.
    const line = (Number(/([\d.]+)%/.exec(rule[0] ?? "")?.[1]) / 100) * viewSize(drawings.back, heightPx).height;
    return Math.abs(line - (heightPx * (boxHeight - bottom)) / (bottom - top));
  };
  expect(backFoot(1, 1)).toBeUndefined();
  expect(backFoot(1, 1.01)).toBeUndefined();
  expect(backFoot(1, 1.25)).toBeLessThanOrEqual(0.5);
  expect(backFoot(1.25, 1)).toBeLessThanOrEqual(0.5);
});

it("keeps a bag page's two rows at 160 px while the front and side fit the 278 px the narrowest panel leaves them", () => {
  // At 160 px: the front 1000/800 is 200 px wide, so a side 390 px across (78 px) fills the pair's 278 px exactly.
  const fits: DrawingSet = {
    front: { src: "/front.svg", width: 1000, height: 800 },
    side: { src: "/side.svg", width: 390, height: 800 },
    back: { src: "/back.svg", width: 600, height: 800, drop: 0.1 },
    iso: { src: "/iso.svg", width: 1000, height: 1000 },
  };
  // The ¾: the back's 160 px less its 10 % drop, 144, plus 28 px for its width line and label and the 6 px left under
  // the back for its 16 px hang (`hangRoom`); the bag's 160 px where no size is given.
  expect(bagLayout(fits, true)).toEqual({ wide: false, height: 160, isoHeight: 178 });
  expect(bagLayout(fits, false)).toEqual({ wide: false, height: 160, isoHeight: 160 });
  // A side one pixel wider does not fit.
  expect(bagLayout({ ...fits, side: { src: "/side.svg", width: 395, height: 800 } }, true).wide).toBe(true);
});

it("stands a two-row ¾ as tall as the back's row with the room under a hanging loop", () => {
  const set = (drop: number): DrawingSet => ({
    front: { src: "/front.svg", width: 800, height: 800 },
    side: { src: "/side.svg", width: 300, height: 800 },
    back: { src: "/back.svg", width: 800, height: 800, drop },
    iso: { src: "/iso.svg", width: 900, height: 800 },
  });
  // A 24 px loop below the back's 136 px body: the row keeps 10 px, so the page adds 14 under it.
  expect(hangRoom([set(0.15).back], 160, BACK_ROW_CLEARANCE)).toBe(14);
  expect(bagLayout(set(0.15), true)).toEqual({ wide: false, height: 160, isoHeight: 136 + 28 + 14 });
  // An 8 px strap fits the row's own room, so nothing is added.
  expect(bagLayout(set(0.05), true)).toEqual({ wide: false, height: 160, isoHeight: 152 + 28 });
});

describe("a wide bag's page (D395)", () => {
  // Front and back 2:1, side 1:2, ¾ square. Its front (2h) fits 284 px to h = 142; its side and back (h/2 rounded up,
  // plus 2h) fit 256 px to h = 102 (51 + 204 = 255; at 103, 52 + 206 = 258).
  const wide: DrawingSet = {
    front: { src: "/front.svg", width: 1600, height: 800 },
    side: { src: "/side.svg", width: 400, height: 800 },
    back: { src: "/back.svg", width: 1600, height: 800 },
    iso: { src: "/iso.svg", width: 1000, height: 1000 },
  };
  const frontArea = 204 * 102;

  it("draws every to-scale view at the height its widest row allows, and the ¾ at 1.1 times the front's area", () => {
    // 151² = 22,801 is within 1.1 × 20,808 = 22,888.8; 152² = 23,104 is not.
    expect(bagLayout(wide, true)).toEqual({ wide: true, height: 102, isoHeight: 151 });
    expect(isoPresence(wide, 102, 151)).toBeCloseTo(22801 / frontArea, 6);
  });

  it("sizes the ¾ by the same rule with or without the bag's size", () => {
    expect(bagLayout(wide, false)).toEqual(bagLayout(wide, true));
  });

  it("keeps the ¾ within the 288 px its row leaves", () => {
    // A 5:1 ¾ would come to 67 px high by area; 57 × 5 = 285 px is as wide as it may be.
    expect(bagLayout({ ...wide, iso: { src: "/iso.svg", width: 5000, height: 1000 } }, true).isoHeight).toBe(57);
  });

  it("draws the views smaller until a width line longer than its view ends 4 px inside its row's right padding", () => {
    // Alone in its row the front (2h) could be 142 px high. A line ending 1.21h right of its middle passes 142 + 12 - 4
    // px from h = 124 (150.04).
    const reaching = (view: Drawing): Drawing => ({ ...view, reach: 1.21 });
    const alone: DrawingSet = { front: wide.front, back: wide.front, iso: wide.iso as Drawing };
    expect(bagLayout(alone, true).height).toBe(142);
    expect(bagLayout({ ...alone, front: reaching(wide.front) }, true).height).toBe(123);
    expect(bagLayout({ ...alone, back: reaching(wide.front) }, true).height).toBe(123);
    // The side and back row stops the front at 102 px, where the same line has room.
    expect(bagLayout({ ...wide, front: reaching(wide.front) }, true).height).toBe(102);
  });

  it("uses a set's own presence where it has one", () => {
    // 0.4 × 20,808 = 8,323.2: 91² = 8,281.
    expect(bagLayout({ ...wide, iso: { ...(wide.iso as Drawing), presence: 0.4 } }, true).isoHeight).toBe(91);
  });
});

it("fits each wide sling view separately while keeping the same backpack pair gate", () => {
  const wide = { ...set, front: { ...set.front, width: 210 }, side: { ...set.side, width: 95 } };
  const sling = model("wide", "sling", 150, 4);
  const scales = drawingScales([sling], { wide });
  const factor = scales[drawingBand(sling)]?.pxPerMm ?? 0;
  expect(viewSize(wide.front, 150 * factor).width).toBeLessThanOrEqual(DRAWING_PAIR_WIDTH);
  expect(viewSize(wide.side, 150 * factor).height).toBeGreaterThanOrEqual(DRAWING_MIN_HEIGHT);
  expect(() => drawingScales([{ ...sling, category: "backpack" }], { wide })).toThrow(/minimum height/);
});

it("shares the fitted scale and phone floor across all sling bands and the crossbody", () => {
  const members = [
    model("small", "sling", 140, 2.5),
    model("middle", "sling", 150, 4),
    model("large", "sling", 160, 6),
    model("flat", "crossbody", 170, 3),
  ];
  const sets = Object.fromEntries(members.map((m) => [m.slug, set]));
  const scales = drawingScales(members, sets, DRAWING_BANDS, {}, [], "common");
  const values = members.map((m) => scales[drawingBand(m)]);
  expect(values[0]?.pxPerMm).toBeGreaterThan(0);
  expect(new Set(values).size).toBe(1);
  expect(() => drawingScales(members, sets, DRAWING_BANDS, { flat: 1 }, [], "common")).toThrow(/override/);
});

it("stacks views for a second common-scale group only while it shares a scale", () => {
  const garment = model("canvas", "garment-bag", 240, 15);
  const second = {
    types: ["garment-bag", "roller"],
    title: "Travel",
    drawingScale: "common",
    scale: "slings",
  } as const;
  expect(stackedViews(garment, [...TYPE_GROUPS, second])).toBe(true);
  expect(stackedViews(garment, [...TYPE_GROUPS, { ...second, drawingScale: "bands" }])).toBe(false);
});

describe("the lines of a bag drawn at an angle (tiltedLines)", () => {
  // A bag 90 units high, its lower edge 45 units below the middle of a 300-unit frame, 200 units long at the drawing's scale.
  const view = (angle: number, span = 2): Drawing => ({
    src: "/drawings/x/sketch/x-sketch-front.svg",
    width: 300,
    height: 300,
    scale: 300 / 90,
    tilt: { angle, base: 0.15, middle: 0, span },
  });
  const lines = (angle: number) => {
    const found = tiltedLines(view(angle), 90);
    if (!found) throw new Error("no lines");
    return found;
  };

  it("has none for a level view, whose width is its image's", () => {
    expect(tiltedLines(set.front, 90)).toBeUndefined();
    expect(viewWidth(set.front, 90)).toBe(viewSize(set.front, 90).width);
  });

  it("runs the width line along the bag and the height line square to it past the lower end", () => {
    const { width, height } = lines(30);
    expect([width.turn, height.turn]).toEqual([30, -60]);
    // 54 px below the middle and 118 px along, in the bag's own axes: turned 30 degrees about the image's middle.
    expect(width.x).toBeCloseTo(150 - 54 * Math.sin(Math.PI / 6), 6);
    expect(width.y).toBeCloseTo(150 + 54 * Math.cos(Math.PI / 6), 6);
    expect(height.x).toBeCloseTo(150 + 108 * Math.cos(Math.PI / 6), 6);
    expect(height.y).toBeCloseTo(150 + 108 * Math.sin(Math.PI / 6), 6);
  });

  it("mirrors a bag that leans the other way, its labels still upright", () => {
    const [right, left] = [lines(30), lines(-30)];
    expect([left.width.turn, left.height.turn]).toEqual([-30, 60]);
    for (const line of ["width", "height"] as const) {
      expect(left[line].x).toBeCloseTo(300 - right[line].x, 6);
      expect(left[line].y).toBeCloseTo(right[line].y, 6);
    }
    expect(left.room).toEqual({ left: right.room.right, right: right.room.left, bottom: right.room.bottom });
  });

  it("counts the lines' room in the width a list and a bag page fit", () => {
    // Four times as wide as high, so its lines pass the image.
    const tilted = view(50, 4);
    const room = tiltedLines(tilted, 90)?.room ?? { left: 0, right: 0 };
    expect(room.left).toBeGreaterThan(0);
    expect(viewWidth(tilted, 90)).toBe(300 + room.left + room.right);
    const views: DrawingSet = { front: tilted, back: view(-50, 4), iso: set.front };
    const { wide, height } = bagLayout(views, true);
    expect(wide).toBe(true);
    expect(viewWidth(tilted, height)).toBeLessThanOrEqual(284);
    expect(viewWidth(tilted, height + 1)).toBeGreaterThan(284);
  });
});

it("cuts a lone back 5 px below its ink, and draws one without a recorded ink whole", () => {
  const back: Drawing = { src: "/back.svg", width: 200, height: 200 };
  expect(loneBackCut(back, 200)).toBeUndefined();
  expect(loneBackCut({ ...back, ink: 0.75 }, 200)).toBe(155);
});

it("refuses a back's ink measured on another drawing or outside its frame", () => {
  expect(inkShare([150, 200], 200)).toBe(0.75);
  expect(() => inkShare([150, 200], 210)).toThrow(/remeasure/);
  expect(() => inkShare([200, 200], 200)).toThrow(/within 0-200/);
});
