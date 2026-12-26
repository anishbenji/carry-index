import type { PublicModel } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { TYPE_SECTIONS } from "../src/directory.ts";
import {
  bagLayout,
  DRAWING_BANDS,
  DRAWING_ISO_GAP,
  DRAWING_MIN_HEIGHT,
  DRAWING_PAIR_WIDTH,
  drawingBand,
  drawingMinHeight,
  drawingScales,
  drawingViews,
  framedSet,
  isoPresence,
  listingViewHeight,
  stackedViews,
  stackRows,
  stripIsoHeight,
  tiltedLines,
  viewHang,
  viewMiddle,
  viewSize,
  viewWidth,
} from "../src/drawing-scale.ts";
import type { Drawing, DrawingSet } from "../src/drawings.ts";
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

it("measures how far a view's ink hangs under its body, and where its body's middle is, as the view is drawn", () => {
  const view = (body: Partial<Drawing> = {}): Drawing => ({ src: "/v.svg", width: 90, height: 120, ...body });
  // A body 100 units tall drawn 200 px: 2 px a unit.
  const strapped = view({ scale: 1.2, below: 20, middle: 30 });
  expect([viewHang(strapped, 200), viewMiddle(strapped, 200)]).toEqual([40, 60]);
  expect([viewHang(view(), 200), viewMiddle(view(), 200)]).toEqual([0, 75]);
  // An image 100 px tall and 58.3 wide stands in a box 59 px wide, a third of a pixel in.
  const narrow = view({ width: 70, middle: 35 });
  expect(viewSize(narrow, 100).width).toBe(59);
  expect(viewMiddle(narrow, 100)).toBeCloseTo(29.5, 10);
});

describe("stackRows: rows one above the other share one body middle", () => {
  /** Where a row's body middle and its height line stand, the row centred in the room beside its pad. */
  const placed = (rows: { left: number; width: number }[], room: number, alone: boolean) =>
    stackRows(rows, room, alone).map(({ pad, line }, i) => {
      const { left = 0, width = 0 } = rows[i] ?? {};
      const start = (room - Math.min(width, room) - Math.abs(pad)) / 2 + Math.max(0, pad);
      return { middle: start + left, line: start - line, start, end: start + width };
    });

  it("moves two rows half their difference each, and starts both height lines at the wider view's", () => {
    const rows = [
      { left: 60, width: 100 },
      { left: 50, width: 100 },
    ];
    expect(stackRows(rows, 200, false)).toEqual([
      { pad: -10, line: 0 },
      { pad: 10, line: 10 },
    ]);
    expect(placed(rows, 200, false).map(({ middle, line }) => [middle, line])).toEqual([
      [105, 45],
      [105, 45],
    ]);
  });

  it("leaves a row alone in its panel where it is, and puts single views' bodies in the middle", () => {
    expect(stackRows([{ left: 60, width: 100 }], 200, false)).toEqual([{ pad: 0, line: 0 }]);
    expect(stackRows([{ left: 60, width: 100 }], 200, true)).toEqual([{ pad: -20, line: 0 }]);
  });

  it("shares the middle to a pixel and keeps every row in the room, whatever the rows' widths", () => {
    for (let i = 0; i < 400; i++) {
      const room = 278;
      const rows = [31, 53].map((step) => {
        const width = 60 + ((i * step) % 200);
        return { left: 20 + ((i * 17 * step) % (width - 30)), width };
      });
      const [first, second] = placed(rows, room, i % 2 === 1);
      if (!first || !second) throw new Error("no rows");
      for (const { start, end } of [first, second]) {
        expect(start, JSON.stringify(rows)).toBeGreaterThanOrEqual(-1);
        expect(end, JSON.stringify(rows)).toBeLessThanOrEqual(room + 1);
      }
      const can = Math.max(...rows.map(({ left }) => left)) <= Math.min(...rows.map((r) => room - r.width + r.left));
      if (!can) continue;
      expect(Math.abs(first.middle - second.middle), JSON.stringify(rows)).toBeLessThanOrEqual(1);
      expect(Math.abs(first.line - second.line), JSON.stringify(rows)).toBeLessThanOrEqual(1.5);
    }
  });

  it("moves the other row to one too wide to move", () => {
    const rows = [
      { left: 150, width: 280 },
      { left: 50, width: 100 },
    ];
    expect(stackRows(rows, 278, false)).toEqual([
      { pad: 0, line: 0 },
      { pad: 20, line: 99 },
    ]);
  });

  it("counts a row wider than the room from its own middle, where the page centres it", () => {
    const [first, second] = [
      { left: 53, width: 212 },
      { left: 63, width: 299 },
    ];
    const [moved, still] = stackRows([first, second], 278, false);
    expect(still?.pad).toBe(0);
    // The first row can move 33 px of the 33.5 that its body stands right of the second's.
    expect(moved?.pad).toBe(-66);
  });

  it("keeps a height line inside the least room the page can leave", () => {
    const rows = [
      { left: 159, width: 272 },
      { left: 116, width: 200 },
    ];
    const wide = stackRows(rows, 340, true);
    const least = stackRows(rows, 340, true, 284);
    expect(least.map(({ pad }) => pad)).toEqual(wide.map(({ pad }) => pad));
    // In 284 px the second view has 42 px on each side, less the 16 px it moves left.
    expect(wide.map(({ line }) => line)).toEqual([0, 43]);
    expect(least.map(({ line }) => line)).toEqual([0, 26]);
  });
});

it("fits sizes to the committed frames, so a trimmed drawing is drawn at the size it had", () => {
  const trim = (drawing: Drawing, share: number): Drawing => ({
    ...drawing,
    width: drawing.width * share,
    height: drawing.height * share,
    scale: share,
    framed: drawing,
  });
  const trimmed: DrawingSet = {
    front: trim(set.front, 0.8),
    side: trim(set.side as Drawing, 0.7),
    back: trim(set.back as Drawing, 0.9),
    iso: trim(set.iso as Drawing, 0.75),
  };
  expect(framedSet(trimmed)).toEqual(set);
  const models = [model("small", "backpack", 400, 20), model("large", "backpack", 500, 40)];
  const scales = drawingScales(models, { small: set, large: set });
  expect(drawingScales(models, { small: trimmed, large: trimmed })).toEqual(scales);
  for (const dims of [true, false]) expect(bagLayout(trimmed, dims)).toEqual(bagLayout(set, dims));
  for (const [key, view] of drawingViews(trimmed)) {
    const whole = view.framed as Drawing;
    const height = (drawings: DrawingSet, drawing: Drawing) =>
      viewSize(drawing, listingViewHeight(drawings, key, 200)).height / drawing.height;
    expect(height(trimmed, view), key).toBeCloseTo(height(set, whole), 1);
  }
  expect(stripIsoHeight(trimmed, 200)).toBe(stripIsoHeight(set, 200));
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

it("stands every view's body on its row's line to a pixel, a tall narrow view and one with hanging straps included", () => {
  const views: Drawing[] = [
    { src: "/side.svg", width: 690, height: 1114, scale: 1.1443, below: 90 },
    { src: "/back.svg", width: 640, height: 900, scale: 1.25, below: 170 },
    { src: "/front.svg", width: 700, height: 800, scale: 1.01, below: 0 },
  ];
  const off: string[] = [];
  for (let heightPx = 100; heightPx <= 320; heightPx += 1)
    for (const { scale = 1, below = 0, ...view } of views) {
      const drawing = { ...view, scale, below };
      // The image's foot is `viewHang` under the line, and the body's base that far above the foot.
      const base = viewHang(drawing, heightPx) - (below * viewSize(drawing, heightPx).height) / view.height;
      if (Math.abs(base) > 0.5) off.push(`${view.src} at ${heightPx}: ${base} px`);
    }
  expect(off).toEqual([]);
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
  // the back for its 16 px hang; the bag's 160 px where no size is given.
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
  // A 24 px loop below the back's 136 px body: 14 px more than the 10 px over a width line.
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
