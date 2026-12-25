import type { WeightChart } from "@cj/schema";
import { expect, it } from "vitest";
import { chartScale } from "../build/weight-scale.ts";
import { GRAMS_PER_POUND } from "../src/scripts/units.ts";
import type { Shape } from "../src/weight/draw.ts";
import { draw, measureName, records } from "../src/weight/draw.ts";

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

const all = (shapes: readonly Shape[]): Shape[] =>
  shapes.flatMap((s) => [s, ...(typeof s[2] === "object" ? all(s[2]) : [])]);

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
  [[15, 30, 40, 70], 42, 65],
  [[15, 30, 40, 42, 70], 44, 65],
  [[15, 30, 40, 42, 65, 70, 80], 44, 60],
  [[15, 35, 55, 65], 37, 50],
] as const)("skips only the last empty stretch in %j", async (litres, from, to) => {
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

it.each([false, true])(
  "prints a name over the omitted part, below its caption, only where no other place is clear, imperial %s",
  async (imperial) => {
    // Full columns of 30 to 42 L leave some of their names no clear place beside the band.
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
    /** The bags named over the band, once each such name is checked to be clear of the band's caption and its own dot. */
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
    // With the crowd filtered out, the same bag's name has room beside the band and leaves it clear.
    for (const slug of named) expect(await over(new Set([slug]))).toEqual([]);
  },
);

it("says a zoomed view that ends in the omitted part ends where the marks do", async () => {
  const bags = records([15, 30, 42, 70].map((l, i) => [`bag-${i}`, "Bag", "Bag", 0, [[l, 500 + 20 * l, 0, "2 lb"]]]));
  const scale = chartScale(bags, "backpacks", true);
  const { from, skip, x0, dx } = scale;
  // The middle of the strip that stands for the omitted part, as a share of the chart's width.
  const strip = (from + 1 - x0) / dx;
  const seen = async (x: number) =>
    (await draw(bags, 348, 1000, null, false, false, async () => {}, [], scale, { x, y: 0, kx: 4, ky: 1 })).seen;
  expect(await seen(strip - 0.25)).toMatch(new RegExp(` to ${from} L, ${from}–${from + skip + 2} L omitted, `));
  expect(await seen(strip)).toContain(`, ${from + skip + 2} to `);
});

it("leaves a gap just under 20 L at the same scale as the rest of the chart", async () => {
  const bags = records([10, 20, 39.9].map((l, i) => [`bag-${i}`, "Bag", "Bag", 0, [[l, 900, 0, "2 lb"]]]));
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
  const [a = 0, b = 0, c = 0] = result.screen.map((s) => s.x);
  expect((c - b) / (b - a)).toBeCloseTo(1.99, 7);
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
