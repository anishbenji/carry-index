import type { PublicBuild, PublicModel, WeightChart } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { weightAssets } from "../build/weight-chart.ts";
import { chartScale } from "../build/weight-scale.ts";
import { draw, measureName, records } from "../src/weight/draw.ts";
import { all } from "./density-guides.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const source = { name: "Example Size Page", url: "https://example.org/volumes", checked: "2026-12-24" };
/** A made-up bag: its litres and grams, and the litres it expands to. */
type Bag = [litres: number, grams: number, expanded?: number];

/** The chart a page would publish for these bags, drawn at each size it is checked at. */
async function published(bags: Bag[]) {
  const models = bags.map(([capacityLitres, weightGrams, litres], i): PublicModel => {
    const expands = litres ? { expandsTo: { litres, source } } : {};
    const build = { ...(base.builds[0] as PublicBuild), slug: "only", capacityLitres, weightGrams, ...expands };
    return { ...base, slug: `bag-${i}`, builds: [build] };
  });
  const { files, frame } = await weightAssets(models);
  const data = JSON.parse(files.get(frame.url.slice(1)) ?? "") as WeightChart;
  const drawn = (scale: WeightChart["scale"]) =>
    Promise.all(
      [278, 348, 1082].flatMap((width) =>
        [false, true].map(async (imperial) => {
          const { shapes, seen } = await draw(
            records(data.models),
            width,
            560,
            null,
            imperial,
            false,
            async () => {},
            [],
            scale,
          );
          return { at: `${width} px, ${imperial ? "lb" : "g"}`, shapes: all(shapes), seen };
        }),
      ),
    );
  return { data, frame, drawn };
}

type Drawing = Awaited<ReturnType<Awaited<ReturnType<typeof published>>["drawn"]>>[number];
const captions = ({ shapes }: Drawing) =>
  shapes.flatMap(([, , text]) => (typeof text === "string" && /^\d+ (g\/L|L\/lb)$/.test(text) ? [text] : []));
/** How far down the chart each pair of slashes in a bar sits: the axis's own pair is under the plot. */
const slashes = ({ shapes }: Drawing) =>
  shapes
    .flatMap(([, { d }]) => /^M[\d.]+ ([\d.]+)l5 -12m0 12l5 -12$/.exec(String(d))?.[1] ?? [])
    .map((y) => Number(y) - 6)
    .sort((a, b) => a - b)
    .slice(0, -1);
const omission = ({ shapes }: Drawing) =>
  shapes.find(([, , text]) => typeof text === "string" && / omitted$/.test(text));

/** The scale the rule gives made-up bags of these litres, or litres and grams, or expanding ones. */
const scaleOf = (bags: (number | Bag)[], showBreak = true) =>
  chartScale(
    records(
      bags.map((of, i): WeightChart["models"][number] => {
        const [litres, grams, expanded] = typeof of === "number" ? [of, 900] : of;
        const name = `bag-${i}`;
        return [
          name,
          name,
          name,
          0,
          [[litres, grams, 0, "2 lb"]],
          ...(expanded ? (["", grams, expanded] as const) : []),
        ];
      }),
    ),
    "backpacks",
    showBreak,
  );
const tens = [10, 20, 30, 40, 50, 60];

describe("the rule for a break", () => {
  it.each([
    [78, false],
    [79, true],
  ])("needs every other litre to come out at least 18 % wider: a last bag of %i L", (last, broken) => {
    const { from, to, skip, dx, beside } = scaleOf([...tens, last]);
    expect(skip > 0).toBe(broken);
    if (!broken) return expect({ from, beside }).toEqual({ from: 0, beside: [] });
    expect(beside).toEqual([60, last]);
    expect(scaleOf([...tens, last], false).dx / dx).toBeGreaterThanOrEqual(1.18);
    // Clear of the bag on each side, and worth it after rounding, not only before.
    expect(from).toBeGreaterThan(60);
    expect(to).toBeLessThan(last);
  });

  it.each([
    ["the longest stretch, not the last", [10, 15, 50, 55, 80], [15, 50]],
    ["the first of two as long", [10, 15, 45, 50, 80], [15, 45]],
    ["the next longest once a bag stands in the longest", [10, 15, 33, 50, 55, 80], [55, 80]],
    ["a stretch before the volume a bag expands to", [10, 15, [20, 900, 60]], [20, 60]],
  ] as [string, (number | Bag)[], number[]][])("takes one stretch alone: %s", (_, bags, beside) => {
    const scale = scaleOf(bags);
    expect(scale.beside).toEqual(beside);
    // What is left out is that stretch's: every other litre is still on the axis.
    const whole = scaleOf(bags, false);
    expect(scale.dx + scale.skip).toBeCloseTo(whole.dx, 6);
    expect(scale.skip).toBeLessThan((beside[1] ?? 0) - (beside[0] ?? 0));
  });

  it("starts and ends at a whole or half litre, however short the axis and wherever the bags on each side stand", () => {
    const { from, to, skip, beside } = scaleOf([1.5, 2.3, 3.7, 12.6]);
    expect(skip).toBeGreaterThan(0);
    expect(beside).toEqual([3.7, 12.6]);
    expect(
      [from, to].every((v) => Number.isInteger(2 * v)),
      `${from}–${to}`,
    ).toBe(true);
    // Rounded into the stretch, never out of it: 22.5 L here, not 23.
    expect(scaleOf([2, 4, 6, 8, 10, 12, 13.5, 23], true)).toMatchObject({ from: 14, to: 22.5 });
    expect(scaleOf([1, 1.2, 2.9], true).skip).toBe(0);
  });

  it.each([true, false])("runs the axis past the largest volume any bag expands to, break %s", (showBreak) => {
    const before = scaleOf(tens, showBreak);
    const { x0, dx, skip } = scaleOf([...tens, [30, 900, 90]], showBreak);
    expect(before.x0 + before.dx).toBeLessThan(90);
    expect(x0 + dx + skip).toBeGreaterThan(90);
  });

  it("has a line past the lightest end of a bar, in both units, and none for a bag that doesn't expand", () => {
    const fifties = tens.slice(0, 5);
    // The lightest version is 900 g over 50 L: 18 g/L, or 25 L/lb.
    const plain = scaleOf([...fifties, [30, 900]]);
    expect([plain.metric, plain.imperial].map(({ rates }) => rates.at(-1))).toEqual([15, 28]);
    // Over 80 L it is 11 g/L, or 40 L/lb.
    const grown = scaleOf([...fifties, [30, 900, 80]]);
    expect([grown.metric, grown.imperial].map(({ rates }) => rates.at(-1))).toEqual([10, 45]);
    expect(grown.metric.rates.slice(0, plain.metric.rates.length)).toEqual(plain.metric.rates);
  });

  it.each([
    ["backpacks", [45, 640, 75]],
    ["backpacks", [50, 500, 90]],
    ["slings", [45, 500, 90]],
  ] as const)(
    "has a line on both sides of a light bag that grows a lot, among %s: %j",
    (name, [litres, grams, grown]) => {
      const data: WeightChart["models"] = [["a", "a", "a", 0, [[litres, grams, 0, "1 lb"]], "", grams, grown]];
      const { metric, imperial } = chartScale(records(data), name);
      expect(Math.min(...metric.rates)).toBeLessThan(grams / grown);
      expect(Math.max(...metric.rates)).toBeGreaterThanOrEqual(grams / litres);
      expect(Math.max(...imperial.rates)).toBeGreaterThan(grown / (grams / 453.59237));
      expect(Math.min(...imperial.rates)).toBeLessThanOrEqual(litres / (grams / 453.59237));
    },
  );
});

describe("a break in the litre axis", () => {
  it("never costs a density line its caption, even where another line gains one", async () => {
    const { data, drawn } = await published([
      [14, 1310],
      [26, 1540],
      [35, 610],
      [42, 1360],
      [82, 1790],
    ]);
    const bags = records(data.models);
    expect(chartScale(bags).skip, "the list is one the rule would break").toBeGreaterThan(0);
    const whole = await drawn(chartScale(bags, "backpacks", false));
    const lost = (await drawn(data.scale)).map((chart, i) => {
      const kept = captions(chart);
      return [chart.at, captions(whole[i] as Drawing).filter((caption) => !kept.includes(caption))];
    });
    expect(lost).toEqual(whole.map(({ at }) => [at, []]));
  });

  it("breaks each bar that crosses it, and keeps a mark at both its volumes", async () => {
    const { data, drawn } = await published([
      ...tens.map((litres): Bag => [litres, 1500]),
      [30, 900, 110],
      [40, 700, 120],
      [20, 500, 50],
    ]);
    const { from, to } = data.scale;
    expect([from, to].map((v) => v > 60 && v < 110)).toEqual([true, true]);
    for (const chart of await drawn(data.scale)) {
      const band = chart.shapes.find(([tag, { opacity }]) => tag === "rect" && opacity === 0.05)?.[1];
      const [start, end] = [Number(band?.x), Number(band?.x) + Number(band?.width)];
      const bars = chart.shapes.flatMap(([, a]) =>
        a.class === "range-bar" ? [[Number(a.x), Number(a.x) + Number(a.width)] as const] : [],
      );
      // Two bars in two parts each, and one that stops before the break.
      expect(bars, chart.at).toHaveLength(5);
      expect(bars.filter(([a, b]) => a < end - 0.01 && b > start + 0.01)).toEqual([]);
      expect(bars.filter(([a]) => Math.abs(a - end) < 0.01)).toHaveLength(2);
      expect(bars.filter(([, b]) => Math.abs(b - start) < 0.01)).toHaveLength(2);
      expect(slashes(chart)).toHaveLength(2);
      const dots = chart.shapes.flatMap(([, a]) => (a.class === "build-dot" ? [Number(a.cx)] : []));
      expect(dots).toHaveLength(12);
      expect(dots.filter((x) => x > start && x < end)).toEqual([]);
    }
  });

  it("keeps the figures under the axis apart where they are drawn, with no round one right beside a bag's own", async () => {
    for (const volumes of [
      [10, 15, 20, 24, 28, 32, 36, 52],
      [12, 18, 24, 31, 52, 54],
      [5, 9, 13.5, 23],
    ]) {
      const data = records(volumes.map((l, i) => [`b${i}`, `b${i}`, `b${i}`, 0, [[l, 900, 0, "2 lb"]]]));
      const scale = chartScale(data);
      expect(scale.skip).toBeGreaterThan(0);
      for (let width = 278; width <= 1100; width += 3) {
        const { shapes } = await draw(data, width, 560, null, false, false, async () => {}, [], scale);
        const figures = all(shapes)
          .flatMap(([tag, { x, y }, text]) =>
            tag === "text" && y === 560 - 35 + 18 ? [{ x: Number(x), litres: Number(text) }] : [],
          )
          .sort((a, b) => a.x - b.x);
        const at = `${volumes} at ${width} px: ${figures.map(({ litres }) => litres)}`;
        expect(figures.map(({ litres }) => litres)).toEqual(expect.arrayContaining(scale.beside));
        const round = figures.filter(({ litres }) => !scale.beside.includes(litres)).map(({ litres }) => litres);
        const step = Math.min(...round.slice(1).map((l, i) => l - (round[i] ?? 0)));
        for (const [i, { x, litres }] of figures.slice(1).entries()) {
          const before = figures[i] ?? { x: 0, litres: 0 };
          if (before.litres === scale.beside[0]) continue;
          expect(x - before.x, at).toBeGreaterThanOrEqual(23.9);
          expect(litres - before.litres, at).toBeGreaterThan(step / 2);
        }
      }
    }
  });

  it("keeps a name from another view off the words in the strip", async () => {
    const bags: Bag[] = [
      [20, 700],
      [24, 2100],
      [28, 900],
      [30, 1500],
      [60, 1200],
      [66, 1900],
    ];
    const data = records(bags.map(([l, g], i) => [`b${i}`, `b${i}`, `Long Name Pack ${i}`, 0, [[l, g, 0, "2 lb"]]]));
    const scale = chartScale(data);
    const { packed } = await draw(data, 1082, 560, null, false, false, async () => {}, undefined, scale);
    let shown = 0;
    for (const k of [1.25, 1.6, 2])
      for (let step = 0; step < 121; step++) {
        const [x, y] = [step % 11, Math.floor(step / 11)].map((n) => (n / 10) * (1 - 1 / k)) as [number, number];
        const view = { x, y, kx: k, ky: k };
        const { shapes } = await draw(
          data,
          1082,
          560,
          null,
          false,
          false,
          async () => {},
          packed,
          scale,
          view,
          undefined,
          false,
          true,
        );
        const texts = all(shapes).flatMap(([tag, at, text]) =>
          tag === "text" && typeof text === "string"
            ? [{ text, x: Number(at.x), y: Number(at.y), anchor: at["text-anchor"] }]
            : [],
        );
        const words = texts.find(({ text }) => text.endsWith(" omitted"));
        if (!words) continue;
        // Turned on its side, in type of 10 px.
        const half = (measureName(words.text) * 10) / 12 / 2;
        for (const name of texts.filter(({ text }) => /^(Long|Name|Pack)/.test(text))) {
          shown++;
          const width = measureName(name.text);
          const left = name.x - (name.anchor === "end" ? width : name.anchor === "middle" ? width / 2 : 0);
          const over = left < words.x + 5 && left + width > words.x - 5;
          const level = name.y - 9 < words.y + half && name.y > words.y - half;
          expect(over && level, `${name.text} at ${JSON.stringify(view)}`).toBe(false);
        }
      }
    expect(shown).toBeGreaterThan(0);
  });

  const fixed: Bag[] = [
    [20, 1300],
    [25, 1040],
  ];
  it.each<[string, Bag[], boolean]>([
    [
      "keeps its caption clear of the slashes in the bars that cross it",
      [
        [40, 1280, 90],
        [42, 1090, 87],
        [43, 890, 82],
        [44, 720, 85],
      ],
      true,
    ],
    [
      "has no caption where bars cross it all the way down, and still says what it omits",
      [1600, 1520, 1440, 1360, 1280, 1200, 1120, 1040].map((grams, i): Bag => [40 + (i % 3), grams, 70 - (i % 4)]),
      false,
    ],
  ])("%s", async (_, expanding, fits) => {
    const { data, frame, drawn } = await published([...fixed, ...expanding]);
    expect(data.scale.skip).toBeGreaterThan(0);
    for (const chart of await drawn(data.scale)) {
      const marks = slashes(chart);
      expect(marks, chart.at).toHaveLength(expanding.length);
      const caption = omission(chart);
      expect(Boolean(caption), chart.at).toBe(fits);
      expect(chart.seen).toContain(" L omitted");
      if (!caption) continue;
      // The caption is turned on its side, in type of 10 px: half its length each way, then half a slash.
      const reach = (measureName(String(caption[2])) * 10) / 12 / 2 + 6;
      const gaps = marks.map((y) => Math.abs(y - Number(caption[1].y)));
      expect(Math.min(...gaps), chart.at).toBeGreaterThan(reach);
    }
    expect(frame.omits).toBe(`${data.scale.from} to ${data.scale.to}`);
  });
});
