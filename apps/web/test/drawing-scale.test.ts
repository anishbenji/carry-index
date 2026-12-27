import { describe, expect, it } from "vitest";
import {
  checkDrawnSizes,
  drawnSize,
  pageScale,
  stackRows,
  tiltedLines,
  viewHang,
  viewMiddle,
  viewRows,
  viewSize,
  viewWidth,
} from "../src/drawing-scale.ts";
import type { Drawing, DrawingSet } from "../src/drawings.ts";

const set: DrawingSet = {
  front: { src: "/front.svg", width: 70, height: 100 },
  side: { src: "/side.svg", width: 50, height: 100 },
  back: { src: "/back.svg", width: 70, height: 100 },
  iso: { src: "/iso.svg", width: 90, height: 100 },
};

describe("a set's drawn size (ADR-0061)", () => {
  const sized: DrawingSet = { ...set, limit: 600 };
  const share = (iso: Drawing | undefined, by: number): Drawing => ({ ...(iso as Drawing), share: by });

  it("draws a tall bag's body at its height on its class's scale, its line and other bodies with it", () => {
    // 192 px for 600 mm: 0.32 px a mm. The scale adds what the frame holds around the body.
    const front = { ...set.front, scale: 1.25 };
    const drawn = drawnSize({ ...sized, front }, { height: 500, width: 300 });
    expect(drawn).toMatchObject({ pxPerMm: 0.32, bodyPx: 160, linePx: 160 });
    expect(viewSize(front, drawn.bodyPx).height).toBe(200);
  });

  it("draws a wide bag's body at its width, and keeps its height line at the published height", () => {
    // 500 mm is 160 px. The body is drawn 2.5 times as wide as tall, so 64 px, where 250 mm is 80 px.
    const wide: DrawingSet = { ...sized, front: { ...set.front, aspect: 2.5 } };
    expect(drawnSize(wide, { height: 250, width: 500 })).toMatchObject({ pxPerMm: 0.32, bodyPx: 64, linePx: 80 });
    // A version of it that is taller than wide goes by its height.
    expect(drawnSize(wide, { height: 500, width: 250 }).bodyPx).toBe(160);
  });

  it("draws the same size larger in a smaller class, and a page's at its share of a list's", () => {
    const size = { height: 250, width: 200 };
    expect(([300, 400, 600, 800] as const).map((limit) => drawnSize({ ...set, limit }, size).bodyPx)).toEqual([
      160, 120, 80, 60,
    ]);
    expect(drawnSize({ ...set, limit: 400 }, size, 1.4)).toMatchObject({ bodyPx: 168, linePx: 168 });
  });

  it("draws a ¾ with its longest side as long as the front's, or its own share of it", () => {
    const size = { height: 500, width: 300 };
    const longest = (drawings: DrawingSet) => {
      const { width, height } = viewSize(drawings.iso as Drawing, drawnSize(drawings, size).isoPx);
      return Math.max(width, height);
    };
    // The front is 160 px tall. A ¾ taller than wide, one wider than tall, and one in a trimmed frame.
    expect(longest(sized)).toBe(160);
    expect(longest({ ...sized, iso: { src: "/iso.svg", width: 200, height: 100 } })).toBe(160);
    expect(longest({ ...sized, iso: { ...(set.iso as Drawing), scale: 0.8 } })).toBe(160);
    expect(longest({ ...sized, iso: share(set.iso, 0.75) })).toBe(120);
  });

  it("holds a ¾ on a phone's row to 1.75 times the tallest other view", () => {
    // A front 200 by 50 px beside a ¾ as tall as the front is wide.
    const flat: DrawingSet = {
      limit: 600,
      front: { src: "/front.svg", width: 400, height: 100 },
      side: { src: "/side.svg", width: 100, height: 100, scale: 1.2 },
      iso: { src: "/iso.svg", width: 50, height: 100 },
    };
    const drawn = drawnSize(flat, { height: 156, width: 100 });
    expect(drawn).toMatchObject({ bodyPx: 50, isoPx: 200, rowIsoPx: 105 });
    const low = drawnSize({ ...flat, iso: share(flat.iso, 0.5) }, { height: 156, width: 100 });
    expect(low.rowIsoPx).toBe(low.isoPx);
  });

  it("draws a ¾ whose body length is known with its body as long as the front's, straps left out", () => {
    // A strap makes the front's frame twice as tall as its body, and the ¾'s body is half of its frame's height.
    const front = { ...set.front, scale: 2 };
    const iso = { src: "/iso.svg", width: 900, height: 1000, scale: 0.8, body: 500 };
    const body = (drawings: DrawingSet, size: { height: number; width: number }, times = 1) => {
      const drawn = drawnSize(drawings, size, times);
      const { height } = viewSize(iso, drawn.isoPx);
      return { front: drawn.bodyPx * (drawings.front.aspect ?? 1), iso: (height * iso.body) / iso.height, height };
    };
    // 500 mm in the 600 class is 160 px; by its longest side the ¾ would be 320 px, as tall as the front's frame.
    expect(body({ ...sized, front, iso }, { height: 500, width: 300 })).toEqual({ front: 160, iso: 160, height: 320 });
    // A bag wider than tall by its width: the body is drawn 2.5 times as wide as tall.
    const wide: DrawingSet = { ...sized, front: { ...front, aspect: 2.5 }, iso };
    expect(body(wide, { height: 200, width: 500 })).toEqual({ front: 160, iso: 160, height: 320 });
    expect(body(wide, { height: 200, width: 500 }, 1.4)).toEqual({ front: 225, iso: 225, height: 450 });
    // On a phone's row the front, 64 px of body in a frame of 128, holds it to 1.75 times that.
    expect(drawnSize(wide, { height: 200, width: 500 }).rowIsoPx * iso.scale).toBeCloseTo(224);
  });

  it("holds a ¾ drawn by its body's length to a phone's width on a list, and to a bag page's panel", () => {
    // Its body is 192 px long on a list, so the ¾ is 192 × width ÷ 1000 wide.
    const strapped = (width: number): DrawingSet => ({
      ...sized,
      iso: { src: "/iso.svg", width, height: 800, body: 1000 },
    });
    const size = { height: 600, width: 300 };
    expect(() => checkDrawnSizes(strapped(1580), [size])).not.toThrow();
    expect(() => checkDrawnSizes(strapped(1600), [size])).toThrow(
      "the iso view is 308 px wide on a list, over the 305",
    );
    const builds = [{ dimensionsMm: size }] as unknown as Parameters<typeof pageScale>[0][number]["builds"];
    const times = pageScale([{ set: strapped(1580), builds }]);
    expect(times).toBeLessThan(1.4);
    const drawn = drawnSize(strapped(1580), size, times);
    expect(viewWidth("iso", strapped(1580).iso as Drawing, drawn)).toBeLessThanOrEqual(343);
  });

  it("draws a set with no published size 160 px on its front's longest side, with no scale", () => {
    const tall = drawnSize({ ...set, front: { ...set.front, scale: 1.25 } }, null);
    expect(tall.pxPerMm).toBeUndefined();
    expect(tall.bodyPx).toBe(128);
    expect(drawnSize({ ...set, front: { src: "/front.svg", width: 200, height: 100 } }, null).bodyPx).toBe(80);
  });

  it("puts two views side by side only where they fit, with a ¾'s and a back line's room", () => {
    const size = { linePx: 100, bodyPx: 100, isoPx: 100, rowIsoPx: 100 };
    const keys = (drawings: DrawingSet, most: number) =>
      viewRows(drawings, size, most).map((row) => row.map(([key]) => key));
    // Front 70 and side 50; back 70, 8 and ¾ 90.
    expect(keys(set, 168)).toEqual([
      ["front", "side"],
      ["back", "iso"],
    ]);
    expect(keys(set, 167)).toEqual([["front", "side"], ["back"], ["iso"]]);
    expect(keys(set, 119)).toEqual([["front"], ["side"], ["back"], ["iso"]]);
    // Front 70, 22 and back 70.
    const { side, ...without } = set;
    expect(keys(without as DrawingSet, 162)).toEqual([["front", "back"], ["iso"]]);
    expect(keys(without as DrawingSet, 161)).toEqual([["front"], ["back"], ["iso"]]);
    expect(viewRows(undefined, size, 300)).toEqual([]);
  });

  it("puts two views side by side only where the last one's line fits too, however far it passes its drawing", () => {
    const size = { pxPerMm: 1, linePx: 100, bodyPx: 100, isoPx: 100, rowIsoPx: 100 };
    const published = (width: number, depth: number) =>
      [{ dimensionsMm: { height: 100, width, depth } }] as Parameters<typeof viewRows>[3];
    const paired = (drawings: object, most: number, builds: Parameters<typeof viewRows>[3]) =>
      viewRows({ ...set, iso: undefined, ...drawings } as DrawingSet, size, most, builds)[0]?.length === 2;
    // Front 70, 22 and back 70: 162. A line of 90 passes the back by 10 on both sides, one of 60 by nothing.
    const back = { side: undefined };
    expect([172, 171].map((most) => paired(back, most, published(90, 0)))).toEqual([true, false]);
    expect([162, 161].map((most) => paired(back, most, published(60, 0)))).toEqual([true, false]);
    // About a body whose middle is 20 px right of the drawing's, it passes by 30, and one 20 px left of it by nothing.
    const off = (middle: number) => ({ ...back, back: { ...set.back, middle } });
    expect([192, 191].map((most) => paired(off(55), most, published(90, 0)))).toEqual([true, false]);
    expect([162, 161].map((most) => paired(off(15), most, published(90, 0)))).toEqual([true, false]);
    // Front 70 and side 50: 120. The side's line is the depth, and the longest of the versions'.
    const deeper = [...(published(60, 10) ?? []), ...(published(60, 64) ?? [])];
    expect([127, 126].map((most) => paired({}, most, deeper))).toEqual([true, false]);
    // The front's own line passes it only on the left, where the row keeps the height line's room, and over the side.
    expect(paired({}, 120, published(90, 10))).toBe(true);
  });

  it("stops the build for a view wider than a phone's row, and for a body over 1.05 times its class's limit", () => {
    const strapped = (width: number): DrawingSet => ({
      limit: 600,
      front: { src: "/front.svg", width, height: 160 },
      back: { src: "/back.svg", width: 100, height: 160 },
      iso: { src: "/iso.svg", width: 100, height: 100, share: 0.5 },
    });
    const size = [{ height: 500, width: 400 }];
    expect(() => checkDrawnSizes(strapped(305), size)).not.toThrow();
    expect(() => checkDrawnSizes(strapped(306), size)).toThrow(
      "the front view is 306 px wide on a list, over the 305 px",
    );
    // Its second version is checked too.
    expect(() => checkDrawnSizes(strapped(305), [...size, { height: 501.6, width: 400 }])).toThrow("307 px wide");
    // 420 mm in the 400 mm class is 201.6 px, exactly 1.05 times 192.
    expect(() => checkDrawnSizes({ ...set, limit: 400 }, [{ height: 420, width: 300 }])).not.toThrow();
    expect(() => checkDrawnSizes({ ...set, limit: 400 }, [{ height: 422, width: 300 }])).toThrow(
      "its body is 203 px long",
    );
    const wide: DrawingSet = { ...set, limit: 400, front: { ...set.front, aspect: 2 } };
    expect(() => checkDrawnSizes(wide, [{ height: 200, width: 426 }])).toThrow("its body is 204 px long");
  });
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

  it("keeps a line that passes its row's last drawing in the room, and moves the other row with it", () => {
    const room = 331;
    // The second row ends 15 px from the room's edge, which a line 20 px past its last drawing would cross.
    const rows = [
      { left: 100, width: 200 },
      { left: 120, width: 300 },
    ];
    const past = rows.map((row, i) => ({ ...row, over: i * 20 }));
    const ends = (all: typeof past) =>
      stackRows(all, room, false).map(({ pad }, i) => (room + (all[i]?.width ?? 0) + pad) / 2);
    expect(ends(rows.map((row) => ({ ...row, over: 0 })))[1]).toBeGreaterThan(room - 20);
    expect(ends(past)[1]).toBeLessThanOrEqual(room - 20 + 1);
    const [first, second] = stackRows(past, room, false).map(
      ({ pad }, i) => (room - (rows[i]?.width ?? 0) + pad) / 2 + (rows[i]?.left ?? 0),
    );
    expect(Math.abs((first ?? 0) - (second ?? 0))).toBeLessThanOrEqual(1);
    // One with room for its line stays where it was.
    expect(stackRows([{ left: 50, width: 100, over: 20 }], room, false)).toEqual([{ pad: 0, line: 0 }]);
  });
});

describe("a bag page's scale over a list's (pageScale)", () => {
  // 600 mm in the 600 class: a body 192 px tall on a list, 268.8 at 1.4.
  const builds = [{ dimensionsMm: { height: 600, width: 300 } }] as unknown as Parameters<
    typeof pageScale
  >[0][number]["builds"];
  const strapped = (width: number): DrawingSet => ({ ...set, limit: 600, front: { ...set.front, width } });
  const widest = (drawings: DrawingSet, times: number) =>
    viewSize(drawings.front, drawnSize(drawings, { height: 600, width: 300 }, times).bodyPx).width;

  it("is 1.4 where every view fits its panel, and for a set with no drawing yet", () => {
    expect(pageScale([{ set: strapped(70), builds }])).toBe(1.4);
    expect(pageScale([{ set: undefined, builds }])).toBe(1.4);
    expect(pageScale([])).toBe(1.4);
  });

  it("is less for a view too wide at that, and as much as leaves it in the panel", () => {
    const drawings = strapped(150);
    const times = pageScale([{ set: drawings, builds }]);
    expect(times).toBeLessThan(1.4);
    expect(widest(drawings, times)).toBeLessThanOrEqual(343);
    expect(widest(drawings, times + 0.01)).toBeGreaterThan(343);
  });

  it("is one for all of a bag's sets, so its versions and sizes compare", () => {
    const [wide, narrow] = [
      { set: strapped(150), builds },
      { set: strapped(70), builds },
    ];
    expect(pageScale([narrow, wide])).toBe(pageScale([wide]));
  });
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

describe("the lines of a bag drawn at an angle (tiltedLines)", () => {
  // A bag 90 units high, its lower edge 45 units below the middle of a 300-unit frame, 200 units long at the drawing's scale.
  const view = (angle: number, span = 2): Drawing => ({
    src: "/drawings/x/sketch/x-sketch-front.svg",
    width: 300,
    height: 300,
    scale: 300 / 90,
    tilt: { angle, base: 0.15, middle: 0, span },
  });
  const drawn = { bodyPx: 90, linePx: 90, isoPx: 90, rowIsoPx: 90 };
  const lines = (angle: number, linePx = 90) => {
    const found = tiltedLines(view(angle), { bodyPx: 90, linePx });
    if (!found) throw new Error("no lines");
    return found;
  };

  it("has none for a level view, whose width is its image's", () => {
    expect(tiltedLines(set.front, drawn)).toBeUndefined();
    expect(viewWidth("front", set.front, drawn)).toBe(viewSize(set.front, 90).width);
  });

  it("keeps the room of the published size where the bag is drawn squatter than it", () => {
    // 90 px of published height at two times as wide is 180 px of line; 150 px of it is 300, as wide as the image.
    expect(lines(30).room.left).toBe(0);
    const { width, room } = lines(30, 150);
    // And a pixel for the line's own thickness.
    expect(room.left).toBe(Math.ceil(150 * Math.cos(Math.PI / 6) - width.x + 1));
    expect(room.left).toBeGreaterThan(0);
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
    const room = tiltedLines(tilted, drawn)?.room ?? { left: 0, right: 0 };
    expect(room.left).toBeGreaterThan(0);
    expect(viewWidth("front", tilted, drawn)).toBe(300 + room.left + room.right);
    const views: DrawingSet = { limit: 300, front: tilted, back: view(-50, 4), iso: set.front };
    const size = { height: 140, width: 100 };
    const builds = [{ dimensionsMm: size }] as unknown as Parameters<typeof pageScale>[0][number]["builds"];
    const wide = (times: number) => viewWidth("front", tilted, drawnSize(views, size, times));
    const times = pageScale([{ set: views, builds }]);
    expect(wide(times)).toBeLessThanOrEqual(343);
    expect(wide(times + 0.01)).toBeGreaterThan(343);
    expect(() => checkDrawnSizes(views, [size], wide(1) - 1)).toThrow("the front view is");
  });
});
