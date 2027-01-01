import type { WeightChart } from "@cj/schema";
import { expect, it } from "vitest";
import { chartScale } from "../build/weight-scale.ts";
import { GRAMS_PER_POUND } from "../src/scripts/units.ts";
import type { Shape } from "../src/weight/draw.ts";
import { draw, measureName, records } from "../src/weight/draw.ts";
import { all, crossedCaptions } from "./density-guides.ts";

/** Forty bags of 15 to 36 L at 20 to 90 g/L, and one of 70 L. */
const models: WeightChart["models"] = [
  ...Array.from({ length: 40 }, (_, i): WeightChart["models"][number] => {
    const litres = 15 + ((i * 8) % 22);
    return [
      `bag-${i}`,
      `Bag ${i}`,
      `Bag ${i}`,
      0,
      [[litres, Math.min(2000, litres * (20 + ((i * 27) % 71))), 0, "1 lb"]],
    ];
  }),
  ["far", "Far bag", "Far bag", 1, [[70, 1300, 0, "2.9 lb"]]],
];

it.each([false, true])("keeps every guide on phones beside a 70 L bag, imperial %s", async (imperial) => {
  const bags = records(models);
  for (let width = 278; width <= 390; width++) {
    const { unplaced, shapes } = await draw(
      bags,
      width,
      1000,
      null,
      imperial,
      false,
      async () => {},
      [],
      chartScale(bags, "backpacks", true),
    );
    expect(unplaced, `${width}px`).toEqual([]);
    const labels = all(shapes).flatMap(([, , text]) =>
      typeof text === "string" && /(g\/L|L\/lb)$/.test(text) ? [Number.parseInt(text, 10)] : [],
    );
    expect(labels).toEqual(
      imperial ? [5, 6, 7, 8, 9, 10, 12, 14, 17, 21, 28] : [95, 80, 70, 60, 50, 45, 40, 35, 30, 25, 20, 15],
    );
  }
});

it("keeps the 7 L/lb guide on phones where two heavy bags of 34 and 40 L take the places nearer it", async () => {
  const marks: [number, number][][] = [
    [[21, 1400]],
    [[30, 1800]],
    [
      [26, 1450],
      [26, 1550],
    ],
    [[12, 800]],
    [[31, 1940]],
    [
      [28, 1450],
      [28, 1750],
    ],
    [[70, 1300]],
    [[16, 1470]],
    [
      [34, 1850],
      [34, 2400],
    ],
    [[16, 280]],
    [[55, 1850]],
    [[40, 2450]],
  ];
  const bags = records(
    marks.map((at, i) => [`bag-${i}`, `Bag ${i}`, `Bag ${i}`, 0, at.map(([l, g]) => [l, g, 0, "1 lb"])]),
  );
  // The rule would give this list a break: the guides are judged on the whole axis.
  const scale = chartScale(bags, "backpacks", false);
  expect(scale.skip).toBe(0);
  for (let width = 278; width <= 390; width++) {
    const { unplaced } = await draw(bags, width, 1000, null, true, false, async () => {}, [], scale);
    expect(unplaced, `${width}px`).toEqual([]);
  }
});

it.each([false, true])(
  "puts each guide's label nearest its own line beside a far larger bag, imperial %s",
  async (imperial) => {
    const bags = records(models);
    for (let width = 278; width <= 1100; width += 3) {
      const { shapes } = await draw(
        bags,
        width,
        1000,
        null,
        imperial,
        false,
        async () => {},
        [],
        chartScale(bags, "backpacks", true),
      );
      const drawn = all(shapes);
      const lines = drawn
        .filter(([, { class: name }]) => name === "ray")
        .map(([, { d }]) => String(d).slice(1).split(/[ L]/).map(Number));
      const labels = drawn.filter(([, , text]) => typeof text === "string" && /(g\/L|L\/lb)$/.test(text));
      expect(labels).toHaveLength(lines.length);
      expect(lines.length).toBeGreaterThan(4);
      labels.forEach(([, at, text], own) => {
        const [x, y] = [Number(at.x) - 18, Number(at.y) - 4];
        const away = lines.map(([x1 = 0, y1 = 0, x2 = 0, y2 = 0]) =>
          Math.abs(((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) / Math.hypot(x2 - x1, y2 - y1)),
        );
        expect(away.indexOf(Math.min(...away)), `${text} at ${width}px`).toBe(own);
      });
    }
  },
);

it("keeps every guide two slings show when zoomed to them on a chart 500 px wide", async () => {
  // Litres and grams of the slings in view, and of the ones that set the whole chart's reach.
  const slings: [number, number][] = [
    [4.5, 550],
    [13.5, 590],
    [0.8, 136],
    [12, 816],
    [2, 372],
    [6, 460],
    [9, 500],
  ];
  const bags = records(
    slings.map(([litres, grams], i): WeightChart["models"][number] => [
      `sling-${i}`,
      `Sling ${i}`,
      `Sling ${i}`,
      0,
      [[litres, grams, 0, "1 lb"]],
    ]),
  );
  const { dx, dy, x0, low } = chartScale(bags, "slings");
  const kx = 0.55 / (9 / dx);
  const view = { kx, ky: 8, x: (9 - x0) / dx - 0.5 / kx, y: 1 - (570 - low) / dy - 1 / 16 };
  const { shapes } = await draw(
    bags,
    500,
    1000,
    null,
    true,
    false,
    async () => {},
    [],
    chartScale(bags, "slings"),
    view,
  );
  const labels = all(shapes).flatMap(([, , text]) => (typeof text === "string" && text.endsWith("L/lb") ? [text] : []));
  expect(labels).toEqual(["2 L/lb", "3 L/lb", "4 L/lb", "5 L/lb", "7 L/lb", "10 L/lb", "15 L/lb"]);
});

it.each([false, true])("keeps distinct guides with both a 70 L and a 103 g/L bag, dark %s", async (dark) => {
  const bags = records([...models, ["dense", "Dense bag", "Dense bag", 0, [[18, 1860, 0, "4.1 lb"]]]]);
  for (const imperial of [false, true]) {
    for (const width of [278, 348, 1082]) {
      const { shapes } = await draw(
        bags,
        width,
        width < 500 ? 1000 : 1120,
        null,
        imperial,
        dark,
        async () => {},
        [],
        chartScale(bags, "backpacks", true),
      );
      const drawn = all(shapes);
      const labels = drawn.flatMap(([, , text]) =>
        typeof text === "string" && /(g\/L|L\/lb)$/.test(text) ? [text] : [],
      );
      expect(labels).toHaveLength(imperial ? 12 : 13);
      expect(labels[0]).toBe(imperial ? "4 L/lb" : "110 g/L");
      const colours = drawn.flatMap(([, attrs]) => (attrs.class === "ray" ? [attrs.color] : []));
      expect(new Set(colours).size).toBe(imperial ? 12 : 13);
    }
  }
});

it.each([
  [[15, 30, 40, 70], 41, 69],
  [[15, 30, 40, 42, 70], 43, 69],
  [[15, 30, 40, 42, 65, 70, 80], 43.5, 63.5],
  [[15, 35, 55, 65], 16, 34],
] as const)("skips only the longest empty stretch, the first of two as long, in %j", async (litres, from, to) => {
  const bags = records(litres.map((l, i) => [`bag-${i}`, "Bag", "Bag", 0, [[l, 500 + 20 * l, 0, "2 lb"]]]));
  const render = (active: Set<string> | null) =>
    draw(bags, 1082, 1120, active, false, false, async () => {}, [], chartScale(bags, "backpacks", true));
  const full = await render(null);
  const filtered = await render(new Set(["bag-0"]));
  expect(filtered.screen.map((s) => s.dots)).toEqual(full.screen.map((s) => s.dots));
  expect(full.seen).toContain(`${from}–${to} L omitted`);
  const shapes = all(full.shapes);
  expect(shapes.some((s) => s[2] === `${from}–${to} L omitted`)).toBe(true);
  const ticks = shapes.flatMap(([tag, attrs, text]) =>
    tag === "text" && attrs.y === full.plot.bottom + 18 ? [Number(text)] : [],
  );
  expect(ticks.some((v) => v <= from)).toBe(true);
  expect(ticks.some((v) => v >= to)).toBe(true);
  expect(ticks.every((v) => v <= from || v >= to)).toBe(true);
  const lines = shapes.filter((s) => s[1].class === "ray");
  expect(lines.length).toBeGreaterThan(0);
  for (const [, attrs] of lines) {
    const [x, y, left, yl, right, yr, end, top] = String(attrs.d)
      .slice(1)
      .split(/[ LM]+/)
      .map(Number);
    if (
      x === undefined ||
      y === undefined ||
      left === undefined ||
      yl === undefined ||
      right === undefined ||
      yr === undefined ||
      end === undefined ||
      top === undefined
    )
      throw Error("missing guide segment");
    expect(right).toBeGreaterThan(left);
    expect((yl - y) / from).toBeCloseTo((yr - y) / to, 7);
    expect((yl - y) / (left - x)).toBeCloseTo((top - yr) / (end - right), 7);
  }
});

it.each([false, true])("prints a name over the omitted part only below its caption, imperial %s", async (imperial) => {
  const bags = records([
    ...[30, 33, 36, 39, 42].flatMap((l) =>
      Array.from({ length: 14 }, (_, i): WeightChart["models"][number] => {
        const name = `Crowded bag ${l}-${i}`;
        return [name, name, name, 0, [[l, 700 + 80 * i, 0, "2 lb"]]];
      }),
    ),
    ["small", "Small", "Small", 0, [[15, 500, 0, "1 lb"]]],
    ["far", "Far", "Far", 0, [[70, 1700, 0, "4 lb"]]],
  ]);
  const scale = chartScale(bags, "backpacks", true);
  /** The bags named over the band, once each such name is checked to be clear of the band's caption. */
  const over = async (active: Set<string> | null) => {
    const { shapes, plot } = await draw(bags, 640, 1120, active, imperial, false, async () => {}, undefined, scale);
    const drawn = all(shapes);
    const band = drawn.find(([tag, { opacity }]) => tag === "rect" && opacity === 0.05)?.[1];
    if (!band) throw Error("missing band");
    const left = Number(band.x),
      right = left + Number(band.width);
    return drawn.flatMap(([, attrs, marks]) => {
      if (!("data-point" in attrs) || typeof marks !== "object") return [];
      const names = marks.filter(([tag, at, text]) => {
        if (tag !== "text" || typeof text !== "string") return false;
        const x = Number(at.x),
          w = measureName(text);
        const from = at["text-anchor"] === "start" ? x : at["text-anchor"] === "end" ? x - w : x - w / 2;
        return from < right && from + w > left;
      });
      for (const [, at] of names) expect(Number(at.y) - 12).toBeGreaterThan(plot.top + 124);
      return names.length ? [String(attrs["data-m"])] : [];
    });
  };
  const named = await over(null);
  expect(named.length).toBeGreaterThan(0);
});

/** Each name's place on a chart 1,082 px wide: how many pixels it takes left and right of its dot, and its pointer. */
const besides = async (pts: [name: string, litres: number, ...grams: number[]][]) => {
  const bags = records(pts.map(([name, l, ...gs]) => [name, name, name, 0, gs.map((g) => [l, g, 0, "2 lb"])]));
  const { shapes } = await draw(
    bags,
    1082,
    1120,
    null,
    false,
    false,
    async () => {},
    undefined,
    chartScale(bags, "backpacks", true),
  );
  const drawn = all(shapes);
  const band = drawn.find(([tag, { opacity }]) => tag === "rect" && opacity === 0.05)?.[1];
  if (!band) throw Error("missing band");
  return Object.fromEntries(
    drawn.flatMap(([, attrs, marks]) => {
      if (!("data-point" in attrs) || typeof marks !== "object") return [];
      const texts = marks.filter(([tag]) => tag === "text");
      const x = Number(marks.find(([, a]) => a.class === "build-dot")?.[1].cx);
      const [first] = texts;
      const right = first?.[1]["text-anchor"] === "start";
      const reach = Number(first?.[1].x) + Math.max(...texts.map(([, , t]) => measureName(String(t))));
      return [
        [
          String(attrs["data-m"]),
          {
            side: right ? "right" : "left",
            lines: texts.length,
            pointer: marks.some(([, a]) => a.class === "leader"),
            onGap: right && Number(first?.[1].x) > x && reach > Number(band.x),
          },
        ],
      ];
    }),
  );
};

it("puts a name in the nearest clear place, on the omitted part or off it", async () => {
  const anchors: [string, number, number][] = [
    ["Small", 15, 500],
    ["Far", 70, 1700],
  ];
  // Marks close on the left leave the omitted part as the nearest place.
  const walled = await besides([...anchors, ["Harbour Travel Pack", 42, 1200], ["Pier", 41, 1205], ["Quay", 41, 1190]]);
  expect(walled["Harbour Travel Pack"]).toEqual({ side: "right", lines: 1, pointer: false, onGap: true });
  // Level with the omitted part's caption, the nearest place is on the other side.
  const captioned = await besides([...anchors, ["Harbour Travel Pack", 42, 1650]]);
  expect(captioned["Harbour Travel Pack"]).toEqual({ side: "left", lines: 1, pointer: false, onGap: false });
});

it("puts a name on two lines beside its dot rather than on one line at the end of a pointer", async () => {
  // Two bars leave room between them for the name on two lines. On one line it fits only past their ends.
  const places = await besides([
    ["Small", 15, 500],
    ["Far", 70, 1700],
    ["West", 24, 850, 1200],
    ["East", 32, 850, 1200],
    ["Harbour Travel Pack Forty", 28, 1025],
  ]);
  expect(places["Harbour Travel Pack Forty"]).toMatchObject({ lines: 2, pointer: false });
});

it("leaves a name where it is when the only other clear place has a longer pointer", async () => {
  const places = await besides([
    ["Small", 15, 500],
    ["Far", 70, 1700],
    ["Pier Pack Mini", 29, 940, 1140],
    ["Quay Travel Pack", 29, 1190],
    ["Dock Daypack", 25, 1140, 1340],
    ["Harbour Pack", 27, 1170],
  ]);
  // Above its dot on one line the pointer is 12 px, and beside it on two lines at least 13 px.
  expect(places["Harbour Pack"]).toMatchObject({ lines: 1, pointer: true });
});

it("says a zoomed view that ends in the omitted part ends where the marks do", async () => {
  const bags = records([15, 30, 42, 70].map((l, i) => [`bag-${i}`, "Bag", "Bag", 0, [[l, 500 + 20 * l, 0, "2 lb"]]]));
  const scale = chartScale(bags, "backpacks", true);
  const { from, to, skip, x0, dx } = scale;
  // The middle of the strip that stands for the omitted part, as a share of the chart's width.
  const strip = (from + (to - from - skip) / 2 - x0) / dx;
  const seen = async (x: number) =>
    (await draw(bags, 348, 1000, null, false, false, async () => {}, [], scale, { x, y: 0, kx: 4, ky: 1 })).seen;
  expect(await seen(strip - 0.25)).toMatch(new RegExp(` to ${from} L, ${from}–${to} L omitted, `));
  expect(await seen(strip)).toContain(`, ${to} to `);
});

it("leaves a gap worth just under 18 % at the same scale as the rest of the chart", async () => {
  // At 79 L it is worth 18.8 %, which chart-break.test.ts holds.
  const bags = records(
    [10, 20, 30, 40, 50, 60, 78].map((l, i) => [`bag-${i}`, "Bag", "Bag", 0, [[l, 900, 0, "2 lb"]]]),
  );
  const result = await draw(
    bags,
    1082,
    1120,
    null,
    false,
    false,
    async () => {},
    [],
    chartScale(bags, "backpacks", true),
  );
  const [a = 0, b = 0, c = 0] = result.screen.map((s) => s.x).slice(-3);
  expect((c - b) / (b - a)).toBeCloseTo(1.8, 7);
  expect(result.seen).not.toContain("omitted");
});

it.each([false, true])(
  "shows a zoomed caption only when its guide reaches the visible plot outside the strip, imperial %s",
  async (imperial) => {
    const bags = records([
        ...models,
        ["small", "Small", "Small", 0, [[15, 270, 0, "0.6 lb"]]],
        ["heavy", "Heavy", "Heavy", 0, [[40, 2450, 0, "5.4 lb"]]],
      ]),
      scale = chartScale(bags, "backpacks", true);
    const { from, skip } = scale;
    expect(skip).toBeGreaterThan(0);
    let captions = 0;
    for (const k of [2.25, 4, 8])
      for (let x = 0.32; x <= 1 - 1 / k; x += 0.025)
        for (let y = 0; y <= 1 - 1 / k; y += 0.025) {
          const view = { x, y, kx: k, ky: k };
          const result = await draw(bags, 348, 1000, null, imperial, false, async () => {}, [], scale, view);
          const low = scale.low + (1 - y - 1 / k) * scale.dy;
          const high = low + scale.dy / k;
          const start = scale.x0 + x * scale.dx,
            end = start + scale.dx / k;
          for (const [, , label] of all(result.shapes)) {
            if (typeof label !== "string" || !/(g\/L|L\/lb)$/.test(label)) continue;
            captions++;
            const value = Number.parseInt(label, 10);
            const slope = imperial ? GRAMS_PER_POUND / value : value;
            const left = Math.max(start, low / slope) < Math.min(end, from, high / slope);
            const right = Math.max(start + skip, from + skip + 2, low / slope) < Math.min(end + skip, high / slope);
            expect(left || right, `${label} at ${k}× (${x}, ${y})`).toBe(true);
          }
        }
    expect(captions).toBeGreaterThan(0);
  },
);

it("can leave the volume scale continuous even with a distant bag", () => {
  const bags = records(models);
  const chart = chartScale(bags, "backpacks", false);
  expect([chart.from, chart.skip]).toEqual([0, 0]);
  expect(chart.x0 + chart.dx).toBe(73);
});

it.each([false, true])(
  "draws a structured bag as a dot, an ultralight one as a square and a packable one as a ring, dark %s",
  async (dark) => {
    const bags = records(
      ["structured", "ultralight", "packable"].map((kind, i) => [kind, kind, kind, i, [[1 + i, 200, 0, "0.44 lb"]]]),
    );
    const scale = chartScale(bags, "slings");
    const { shapes } = await draw(bags, 348, 560, null, false, dark, async () => {}, undefined, scale);
    const mark = (kind: string) => {
      const group = all(shapes).find(([, attrs]) => attrs["data-m"] === kind)?.[2] as Shape[];
      const dots = group.filter(([, attrs]) => attrs.class === "build-dot");
      expect(dots, kind).toHaveLength(1);
      return dots[0] as Shape;
    };
    const [colour] = dark ? scale.night : scale.light;
    const [dot, square, ring] = [mark("structured"), mark("ultralight"), mark("packable")];
    expect([dot, square, ring].map(([tag]) => tag)).toEqual(["circle", "rect", "circle"]);
    expect([dot, square].map(([, { fill }]) => fill)).toEqual([colour, colour]);
    expect(square[1].width).toBe(square[1].height);
    // A ring is hollow: its line takes the fabric's colour and its middle the outline of the filled marks.
    expect([ring[1].stroke, ring[1].fill]).toEqual([colour, dot[1].stroke]);
  },
);

/** Each bag of a list with the slings' axes: its marks and its range bar, as drawn at `width`. */
async function drawnBags(points: Record<string, [litres: number, grams: number][]>, width = 348) {
  const bags = records(
    Object.entries(points).map(([slug, at]) => [slug, slug, slug, 0, at.map(([l, g]) => [l, g, 0, "1 lb"])]),
  );
  const scale = chartScale(bags, "slings");
  const { shapes, plot } = await draw(bags, width, 560, null, false, false, async () => {}, undefined, scale);
  const at = (slug: string) => {
    const group = all(shapes).find(([, attrs]) => attrs["data-m"] === slug)?.[2] as Shape[];
    const of = (name: string) =>
      group
        .filter(([, attrs]) => attrs.class === name)
        .map(([, attrs]) => Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, Number(v)])));
    return { dots: of("build-dot"), bars: of("range-bar") };
  };
  return { at, plot, perLitre: plot.width / scale.dx };
}

it("draws a bar from the lightest to the heaviest version of one volume, and one dot for versions at one point", async () => {
  const { at } = await drawnBags({
    range: [
      [1, 160],
      [1, 240],
      [1, 100],
      [1, 240],
    ],
    volumes: [
      [2, 100],
      [3, 240],
    ],
    twins: [
      [4, 200],
      [4, 200],
    ],
  });
  const { dots, bars } = at("range");
  expect(dots).toHaveLength(3);
  const heights = dots.map(({ cy = 0 }) => cy);
  expect(bars).toHaveLength(1);
  expect(bars[0]?.y).toBeCloseTo(Math.min(...heights), 6);
  expect((bars[0]?.y ?? 0) + (bars[0]?.height ?? 0)).toBeCloseTo(Math.max(...heights), 6);
  // The first version, the lightest on sale, has the largest mark. It is drawn last, over the others.
  const sizes = dots.map(({ r = 0 }) => r);
  expect(sizes.slice(0, -1).every((r) => r < (sizes.at(-1) ?? 0))).toBe(true);
  expect([at("volumes").dots.length, at("volumes").bars]).toEqual([2, []]);
  expect([at("twins").dots.length, at("twins").bars]).toEqual([1, []]);
});

it.each([348, 1082])("moves two bags at one point apart sideways, never off their weight, at %i px", async (width) => {
  const alone = await drawnBags({ a: [[1, 200]], c: [[3, 300]] }, width);
  const { at, perLitre } = await drawnBags({ a: [[1, 200]], b: [[1, 200]], c: [[3, 300]] }, width);
  const [a, b, own] = [at("a").dots[0], at("b").dots[0], alone.at("a").dots[0]];
  if (!a || !b || !own) throw new Error("missing mark");
  expect([a.cy, b.cy]).toEqual([own.cy, own.cy]);
  const apart = Math.abs((a.cx ?? 0) - (b.cx ?? 0));
  expect(apart).toBeGreaterThan((a.r ?? 0) + (b.r ?? 0));
  for (const { cx = 0 } of [a, b]) expect(Math.abs(cx - (own.cx ?? 0))).toBeLessThanOrEqual(0.4 * perLitre);
});

it.each([348, 1082])(
  "cuts no mark at the plot's edge when a bag sits on a round volume and weight, at %i px",
  async (width) => {
    const { at, plot } = await drawnBags({ small: [[0.5, 100]], mid: [[2, 300]], large: [[5, 400]] }, width);
    for (const slug of ["small", "mid", "large"]) {
      const { cx = 0, cy = 0, r = 0 } = at(slug).dots[0] ?? {};
      expect(r, slug).toBeGreaterThan(0);
      expect([cx - r > plot.left, cx + r < plot.right, cy - r > plot.top, cy + r < plot.bottom], slug).toEqual([
        true,
        true,
        true,
        true,
      ]);
    }
  },
);

/**
 * Eighty bags of all three kinds in 3 to 9 L, some with several versions at one volume, some at the plot's edges: too many
 * to name them all.
 */
const crowd: WeightChart["models"] = Array.from({ length: 80 }, (_, i): WeightChart["models"][number] => {
  const litres = 3 + ((i * 7) % 13) / 2;
  const grams = 180 + ((i * 53) % 640);
  const name = ["Sling", "Crossbody Pouch", "Everyday Tech Pouch", "Kit"][i % 4];
  return [
    `bag-${i}`,
    `${name} ${i}`,
    `${name} ${i}`,
    i % 3,
    (i % 4 ? [0] : [0, 60, 140]).map((more) => [litres, grams + more, i % 6, "1 lb"]),
  ];
});

interface Rect {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
const crosses = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

it.each([
  [348, false],
  [348, true],
  [1082, false],
  [1082, true],
])(
  "draws no name or pointer over another bag's mark, name or pointer in a crowd, at %i px, imperial %s",
  async (width, imperial) => {
    const bags = records(crowd);
    const scale = chartScale(bags, "slings");
    const { shapes, plot } = await draw(
      bags,
      width,
      width < 500 ? 1000 : 1120,
      null,
      imperial,
      false,
      async () => {},
      undefined,
      scale,
    );
    const drawn = all(shapes)
      .filter(([, attrs]) => attrs["data-m"])
      .map(([, attrs, inside]) => {
        const n = (shape: Shape, key: string) => Number(shape[1][key] ?? 0);
        const parts = inside as Shape[];
        // Each mark's painted outline, its stroke included.
        const marks = parts
          .filter(([tag]) => tag === "circle" || tag === "rect")
          .map((s): Rect => {
            const edge = (n(s, "stroke-width") || 1) / 2;
            const [x, y, w, h] =
              s[0] === "circle"
                ? [n(s, "cx") - n(s, "r"), n(s, "cy") - n(s, "r"), 2 * n(s, "r"), 2 * n(s, "r")]
                : [n(s, "x"), n(s, "y"), n(s, "width"), n(s, "height")];
            return { left: x - edge, right: x + w + edge, top: y - edge, bottom: y + h + edge };
          });
        // Letters 12 px tall reach about 9 px over their baseline and 3 px under it.
        const names = parts
          .filter(([tag]) => tag === "text")
          .map((s): Rect => {
            const wide = measureName(String(s[2]));
            const left = n(s, "x") - { start: 0, middle: wide / 2, end: wide }[s[1]["text-anchor"] as "start"];
            return { left, right: left + wide, top: n(s, "y") - 9, bottom: n(s, "y") + 3 };
          });
        const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = String(parts.find(([, a]) => a.class === "leader")?.[1].d ?? "")
          .slice(1)
          .split(/[ L]/)
          .map(Number);
        const steps = Math.ceil(2 * Math.hypot(x2 - x1, y2 - y1));
        const pointer = Array.from({ length: steps }, (_, i): Rect => {
          const [x, y] = [x1 + ((x2 - x1) * i) / steps, y1 + ((y2 - y1) * i) / steps];
          return { left: x - 0.5, right: x + 0.5, top: y - 0.5, bottom: y + 0.5 };
        });
        return { slug: String(attrs["data-m"]), marks, names, pointer };
      });
    expect(drawn).toHaveLength(crowd.length);
    const named = drawn.filter(({ names }) => names.length);
    expect(named.length).toBeGreaterThan(5);
    // Where the plot is full the chart leaves a name out rather than cross something.
    expect(named.length).toBeLessThan(crowd.length);
    expect(named.some(({ pointer }) => pointer.length)).toBe(true);
    const problems: string[] = [];
    for (const bag of named) {
      for (const { left, right, top, bottom } of bag.names)
        if (left < plot.left || right > plot.right || top < plot.top || bottom > plot.bottom)
          problems.push(`${bag.slug} runs off the plot`);
      if (bag.names.some((name) => bag.marks.some((mark) => crosses(name, mark))))
        problems.push(`${bag.slug} covers its own mark`);
      for (const other of drawn) {
        if (other === bag) continue;
        const taken = [...other.marks, ...other.names];
        if (bag.names.some((name) => taken.some((box) => crosses(name, box))))
          problems.push(`${bag.slug}'s name crosses ${other.slug}`);
        if (bag.pointer.some((point) => [...taken, ...other.pointer].some((box) => crosses(point, box))))
          problems.push(`${bag.slug}'s pointer crosses ${other.slug}`);
      }
    }
    expect(problems).toEqual([]);
  },
);

/** Eight pouches close together in one corner of the plot, by their volumes and weights. */
const corner: WeightChart["models"] = (
  [
    ["Metro Tech Organiser Max", 2.8, 428],
    ["Metro Tech Organiser Mini", 1.5, 250],
    ["Metro Pouch", 0.3, 180],
    ["Metro Pouch Pro", 0.7, 210, 220, 230],
    ["Thin Pouch 2", 1.5, 150, 163, 168],
    ["Harbour Field Pouch 0.5L", 0.5, 83, 108, 89],
    ["Harbour Field Pouch 1L", 1, 147, 166, 194],
    ["Harbour Field Pouch 2L", 2, 218, 241, 300],
  ] as const
).map(([name, litres, ...weights]): WeightChart["models"][number] => [
  name.toLowerCase().replaceAll(/[ .]/g, "-"),
  name,
  name,
  0,
  weights.map((grams) => [litres, grams, 0, "1 lb"]),
]);
const namesOf = async (models: WeightChart["models"], width: number, imperial: boolean, broken = true) => {
  const bags = records(models);
  const { packed } = await draw(
    bags,
    width,
    560,
    null,
    imperial,
    false,
    async () => {},
    undefined,
    chartScale(bags, "slings", broken),
  );
  return packed;
};

it.each([false, true])("names every one of eight close pouches on a phone, imperial %s", async (imperial) => {
  expect(new Set((await namesOf(corner, 348, imperial)).map(([idx]) => corner[idx]?.[2]))).toEqual(
    new Set(corner.map(([, , name]) => name)),
  );
});

it("moves names aside for the bags left without one", async () => {
  // On a first pass three of these find every place near them taken.
  const cluster: [name: string, litres: number, grams: number][] = [
    ["Harbour Pack 24L", 24, 1390],
    ["Quay Travel Pack 26L", 27, 1370],
    ["Pier Pack Mini", 30, 1450],
    ["Dock Daypack", 29, 1540],
    ["Mole Backpack 30L", 29, 1410],
    ["Jetty Travel Pack 28L", 26, 1380],
    ["Slip Pack", 25, 1400],
    ["Small", 13, 500],
    ["Far", 35, 2100],
  ];
  const bags = records(cluster.map(([name, l, g]) => [name, name, name, 0, [[l, g, 0, "2 lb"]]]));
  const scale = chartScale(bags, "backpacks");
  const { packed } = await draw(bags, 348, 1000, null, false, false, async () => {}, undefined, scale);
  expect(new Set(packed.map(([idx]) => cluster[idx]?.[0]))).toEqual(new Set(cluster.map(([name]) => name)));
});

it("keeps a pointer off a guide's caption where the name has another place", async () => {
  // The first free place for the second name has its pointer across "95 g/L".
  const trio: [name: string, litres: number, grams: number][] = [
    ["Harbour Pack 24L", 40, 1400],
    ["Quay Travel Pack 26L", 14, 1400],
    ["Pier", 20, 900],
  ];
  const bags = records(trio.map(([name, l, g]) => [name, name, name, 0, [[l, g, 0, "2 lb"]]]));
  // Without the break, whose strip would leave the name another place first.
  const scale = chartScale(bags, "backpacks", false);
  const { packed, shapes } = await draw(bags, 348, 560, null, false, false, async () => {}, undefined, scale);
  expect(packed).toHaveLength(3);
  expect(crossedCaptions(shapes)).toEqual([]);
});

it("keeps every name of a fully named chart in the nearest place its turn leaves", async () => {
  expect(await namesOf(corner.slice(0, 7), 348, false, false)).toMatchInlineSnapshot(`
    [
      [
        0,
        -129,
        40,
        "right",
        false,
        null,
      ],
      [
        5,
        129,
        40,
        "left",
        false,
        null,
      ],
      [
        1,
        176,
        75,
        "left",
        false,
        [
          0,
          0,
          126,
          35,
        ],
      ],
      [
        4,
        129,
        40,
        "left",
        false,
        null,
      ],
      [
        2,
        664,
        -322,
        "left",
        false,
        [
          0,
          0,
          614,
          -362,
        ],
      ],
      [
        6,
        114,
        -365,
        "left",
        false,
        null,
      ],
      [
        3,
        0,
        -458,
        "center",
        true,
        [
          0,
          -173,
          0,
          -238,
        ],
      ],
    ]
  `);
});

it.each([
  [false, [70, 50, 35, 25, 20, 15, 10, 7]],
  [true, [7, 10, 15, 20, 30, 45, 65]],
])("draws and names a line lighter than a 7.6 g/L duffel, imperial %s", async (imperial, rates) => {
  const duffels = records([
    ["dense", "Dense duffel", "Dense duffel", 0, [[40, 2400, 0, "5.3 lb"]]],
    ["light", "Light duffel", "Light duffel", 0, [[30, 227, 0, "0.5 lb"]]],
  ]);
  // The build gives these two the axis without a break, which would cost lines their captions: chart-break.test.ts.
  const scale = chartScale(duffels, "slings", false);
  for (const width of [278, 348, 1082]) {
    const { unplaced, shapes } = await draw(duffels, width, 560, null, imperial, false, async () => {}, [], scale);
    expect(unplaced, `${width}px`).toEqual([]);
    const labels = all(shapes).flatMap(([, , text]) =>
      typeof text === "string" && /(g\/L|L\/lb)$/.test(text) ? [Number.parseInt(text, 10)] : [],
    );
    expect(labels).toEqual(rates);
  }
});
