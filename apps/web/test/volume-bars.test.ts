import type { PublicBuild, PublicModel, WeightChart } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { allowListRow } from "../../../packages/deploy/src/allow-list.ts";
import { weightAssets } from "../build/weight-chart.ts";
import { chartScale } from "../build/weight-scale.ts";
import { combinedListings } from "../src/directory.ts";
import type { Shape, View } from "../src/weight/draw.ts";
import { draw, measureName, records } from "../src/weight/draw.ts";
import { all } from "./density-guides.ts";
import { CATALOGUE } from "./fixtures.ts";

type Model = WeightChart["models"][number];
const bag = (slug: string, litres: number, grams: number[], ...others: number[]): Model => [
  slug,
  slug,
  slug,
  0,
  grams.map((g) => [litres, g, 0, "1 lb"]),
  // Every level bar here sits at the bag's first version.
  ...(others.length ? (["in words", grams[0] ?? 0, ...others] as const) : []),
];

const render = async (models: Model[], width = 1082, view?: View) => {
  const bags = records(models);
  const scale = chartScale(bags);
  const height = width < 500 ? 1000 : 1120;
  const result = await draw(bags, width, height, null, false, false, async () => {}, undefined, scale, view);
  const marks = (slug: string) => {
    const group = all(result.shapes).find(([, attrs]) => attrs["data-m"] === slug)?.[2];
    if (typeof group !== "object") return { dots: [], level: [], upright: [] };
    const of = (name: string) =>
      group
        .filter(([, attrs]) => attrs.class === name)
        .map(([, attrs]) => Object.fromEntries(Object.entries(attrs).map(([k, v]) => [k, Number(v)])));
    const bars = of("range-bar") as { x: number; y: number; width: number; height: number }[];
    return {
      dots: of("build-dot") as { cx: number; cy: number; r: number }[],
      level: bars.filter((b) => b.width > b.height),
      upright: bars.filter((b) => b.height > b.width),
    };
  };
  return { ...result, scale, marks };
};

describe("a bag that expands or compresses", () => {
  // Bags at round volumes, to read the axis from, close enough together that it has no break.
  const ruler = [20, 25, 30, 40, 45, 50].map((l) => bag(`at-${l}`, l, [400]));

  it.each([348, 1082])("has one level bar with a mark at each volume, at %i px", async (width) => {
    const { marks, scale } = await render([...ruler, bag("three", 35, [1500, 1900], 30, 45)], width);
    expect(scale.skip).toBe(0);
    const { dots, level, upright } = marks("three");
    const [x30, x45] = [30, 45].map((l) => marks(`at-${l}`).dots[0]?.cx ?? 0) as [number, number];
    // The main mark, at the volume every figure uses, is drawn last and largest.
    const main = dots.at(-1);
    if (!main) throw Error("missing mark");
    expect(main.cx).toBeCloseTo(x30 + (x45 - x30) / 3, 6);
    expect(dots.filter((d) => d.r >= main.r)).toEqual([main]);
    expect([level.length, upright.length]).toEqual([1, 1]);
    const [bar] = level as [(typeof level)[number]];
    expect(bar.x).toBeCloseTo(x30, 6);
    expect(bar.x + bar.width).toBeCloseTo(x45, 6);
    expect(bar.y + bar.height / 2).toBeCloseTo(main.cy, 6);
    // One small mark at each other volume, level with the main one, and one for the heavier version.
    const small = dots.filter((d) => d !== main);
    expect(small.filter((d) => Math.abs(d.cy - main.cy) < 1e-6).map((d) => d.cx)).toEqual(
      expect.arrayContaining([expect.closeTo(x30, 6), expect.closeTo(x45, 6)]),
    );
    expect(small).toHaveLength(3);
  });

  it("runs the axis to its larger volume, and changes nothing else about the scale", async () => {
    const others = [15, 20, 25, 30, 36, 40].map((l) => bag(`at-${l}`, l, [500]));
    const plain = await render([...others, bag("grows", 35, [2050])]);
    const grown = await render([...others, bag("grows", 35, [2050], 45)]);
    // Five litres more, from 40 L to 45 L, with the same room after the last mark.
    expect(grown.scale).toEqual({ ...plain.scale, dx: plain.scale.dx + 5 });
    const { left, right } = grown.plot;
    const narrower = plain.scale.dx / grown.scale.dx;
    for (const { slug } of records(others)) {
      const [before, after] = [plain, grown].map((chart) => chart.marks(slug).dots);
      expect(after).toHaveLength(1);
      expect((after?.[0]?.cx ?? 0) - left).toBeCloseTo(((before?.[0]?.cx ?? 0) - left) * narrower, 6);
      expect(after?.[0]?.cy).toBe(before?.[0]?.cy);
    }
    const { dots, level } = grown.marks("grows");
    const [bar] = level;
    if (!bar) throw Error("missing bar");
    // It ends at the mark of its larger volume, inside the plot.
    expect(bar.x + bar.width).toBeCloseTo(Math.max(...dots.map((d) => d.cx)), 6);
    expect(bar.x + bar.width).toBeLessThan(right);
    // All marks sit in the group that the plot clips.
    const clip = grown.shapes.find(([, attrs]) => attrs["clip-path"] === "url(#chartPlot)");
    expect(all(clip?.[2] as Shape[]).some(([, attrs]) => attrs["data-m"] === "grows")).toBe(true);
  });

  it("keeps the exact width of a bar the edge doesn't cut", async () => {
    const { marks } = await render([...ruler, bag("both", 35, [1500, 1900], 45)]);
    expect(marks("both").upright.map((b) => b.width)).toEqual([3.3]);
  });

  it.each([278, 348, 1082])(
    "shows both its volumes on a short list, and is cut at the plot's edges only by a zoom, at %i px",
    async (width) => {
      const others = [2, 4, 6, 8, 10, 13].map((l) => bag(`at-${l}`, l, [300]));
      const grown = await render([...others, bag("grows", 11, [560], 23)], width);
      const { left, right } = grown.plot;
      expect(grown.scale.x0 + grown.scale.dx + grown.scale.skip).toBeGreaterThan(23);
      const { dots, level } = grown.marks("grows");
      // A mark at 11 L and one at 23 L, both on the plot, and a bar from one to the other, in two parts at the break.
      const ends = dots.map((d) => d.cx).sort((a, b) => a - b);
      expect(ends).toHaveLength(2);
      expect(ends[1]).toBeLessThan(right);
      expect(level).toHaveLength(2);
      expect(level[0]?.x).toBeCloseTo(ends[0] ?? 0, 6);
      expect((level[1]?.x ?? 0) + (level[1]?.width ?? 0)).toBeCloseTo(ends[1] ?? 0, 6);
      // Zoomed to its middle, the bar crosses the plot and neither of its marks is there.
      const { scale } = await render([...others, bag("long", 5, [560], 12)], width);
      const view = { x: 0.5, y: 1 - (560 - scale.low) / scale.dy - 1 / 16, kx: 8, ky: 8 };
      const zoomed = (await render([...others, bag("long", 5, [560], 12)], width, view)).marks("long");
      expect(zoomed.dots).toEqual([]);
      expect(zoomed.level.map((b) => [b.x, b.x + b.width])).toEqual([[left - 3, right + 3]]);
    },
  );

  it("stays on a zoomed chart while any part of its bar shows", async () => {
    const models = [...ruler, bag("long", 22, [1800], 48)];
    const { scale } = await render(models);
    const at = (litres: number, grams: number): View => ({
      x: (litres - scale.x0) / scale.dx - 1 / 16,
      y: 1 - (grams - scale.low) / scale.dy - 1 / 16,
      kx: 8,
      ky: 8,
    });
    const shown = async (view: View) => (await render(models, 1082, view)).marks("long").level.length;
    // Between its two marks, then past its larger one, then below it.
    expect([await shown(at(35, 1800)), await shown(at(51, 1800)), await shown(at(35, 1000))]).toEqual([1, 0, 0]);
  });

  it.each([
    ["left", 22, 48],
    ["right", 48, 22],
  ])("leaves out an upright bar that a zoom puts past the %s edge", async (_, litres, other) => {
    const models = [...ruler, bag("both", litres, [1500, 1900], other)];
    const { scale } = await render(models);
    const view = {
      x: (35 - scale.x0) / scale.dx - 1 / 16,
      y: 1 - (1500 - scale.low) / scale.dy - 1 / 16,
      kx: 8,
      ky: 8,
    };
    const { shapes, marks, plot } = await render(models, 1082, view);
    const bars = all(shapes).filter(([, attrs]) => attrs.class === "range-bar");
    expect(bars.map(([, attrs]) => attrs.width)).toEqual([plot.right - plot.left + 6]);
    expect(marks("both").level).toHaveLength(1);
  });

  it("starts the omitted part past its larger volume, so its mark stands at its true size", async () => {
    const others = [bag("small", 15, [500]), bag("mid", 42, [900]), bag("far", 70, [1300])];
    const plain = await render([...others, bag("grows", 35, [2050])]);
    const grown = await render([...others, bag("grows", 35, [2050], 45)]);
    expect(plain.seen).toContain("43–69 L omitted");
    expect(grown.seen).toContain("46–69 L omitted");
    const strip = all(grown.shapes).find(([tag, { opacity }]) => tag === "rect" && opacity === 0.05)?.[1];
    const { dots, level } = grown.marks("grows");
    expect(level).toHaveLength(1);
    const end = (level[0]?.x ?? 0) + (level[0]?.width ?? 0);
    expect(end).toBeCloseTo(Math.max(...dots.map((d) => d.cx)), 6);
    expect(end).toBeLessThan(Number(strip?.x));
  });

  it("crosses the omitted part to a volume beyond it", async () => {
    const { marks, seen } = await render([
      bag("small", 15, [500]),
      bag("far", 70, [1300]),
      bag("grows", 35, [2050], 70),
    ]);
    expect(seen).toContain("36–69 L omitted");
    const { level } = marks("grows");
    expect(level).toHaveLength(2);
    expect((level[1]?.x ?? 0) + (level[1]?.width ?? 0)).toBeCloseTo(marks("far").dots[0]?.cx ?? 0, 6);
  });

  it.each([278, 348, 1082])("never has a name on a bar of a crowded chart, at %i px", async (width) => {
    const crowd = Array.from({ length: 60 }, (_, i) => {
      const litres = 15 + ((i * 8) % 22);
      const grams = Math.min(2000, litres * (20 + ((i * 27) % 71)));
      return bag(`Harbour Pack ${i}`, litres, [grams], ...(i % 4 ? [] : [litres + 3 + (i % 9)]));
    });
    const { shapes, packed } = await render(crowd, width);
    expect(packed.length).toBeGreaterThan(10);
    const drawn = all(shapes);
    const bars = drawn.flatMap(([, a]) =>
      a.class === "range-bar" ? [{ x: Number(a.x), y: Number(a.y), w: Number(a.width), h: Number(a.height) }] : [],
    );
    expect(bars.length).toBe(15);
    for (const [, attrs, marks] of drawn) {
      if (!("data-point" in attrs) || typeof marks !== "object") continue;
      for (const [tag, at, line] of marks) {
        if (tag !== "text") continue;
        const w = measureName(String(line));
        const shift = { start: 0, middle: 0.5, end: 1 }[String(at["text-anchor"])] ?? Number.NaN;
        const left = Number(at.x) - w * shift;
        // Capitals of 12 px text stand 9 px above its line and tails hang 3 px below.
        const top = Number(at.y) - 9;
        const on = bars.filter((b) => left < b.x + b.w && b.x < left + w && top < b.y + b.h && b.y < top + 12);
        expect(on, `${line} at ${width}px`).toEqual([]);
      }
    }
  });
});

describe("the chart's data for a bag with other volumes", () => {
  const base = CATALOGUE.models[0] as PublicModel;
  const source = { name: "Example Size Page", url: "https://example.org/volumes", checked: "2026-12-24" };
  const version = (slug: string, weightGrams: number, other: Partial<PublicBuild> = {}): PublicBuild => ({
    ...(base.builds[0] as PublicBuild),
    slug,
    weightGrams,
    capacityLitres: 35,
    ...other,
  });
  const chart = async (...builds: [PublicBuild, ...PublicBuild[]]) => {
    // Two more bags carry the axis past the volumes below: a mark beyond it isn't drawn.
    const axis = [20, 50].map(
      (capacityLitres): PublicModel => ({
        ...base,
        slug: `at-${capacityLitres}`,
        builds: [version("plain", 2050, { capacityLitres })],
      }),
    );
    const { files, frame } = await weightAssets([{ ...base, builds }, ...axis]);
    const text = files.get(frame.url.slice(1)) ?? "";
    const picture = files.get(frame.wide.slice(1)) ?? "";
    const still = new RegExp(`<g [^>]*data-m="${base.slug}".*?</g>`, "s").exec(picture)?.[0] ?? "";
    return { frame, text, data: JSON.parse(text) as WeightChart, still };
  };
  const [expandsTo, compressesTo] = [
    { litres: 45, source },
    { litres: 30, source },
  ];

  it.each([
    [{ expandsTo }, "35\u202fL, expands to 45\u202fL", [45]],
    [{ compressesTo }, "35\u202fL, compresses to 30\u202fL", [30]],
    [{ compressesTo, expandsTo }, "35\u202fL, compresses to 30\u202fL, expands to 45\u202fL", [30, 45]],
  ])("says every volume in words and gives each a mark (%#)", async (other, words, volumes) => {
    const { frame, data, still } = await chart(version("only", 2050, other));
    expect(data.models[0]?.slice(5)).toEqual([words, 2050, ...volumes]);
    expect(frame.expands).toBe(true);
    // The picture that shows without scripts has the bar too.
    expect(still.match(/class="range-bar"/g)).toHaveLength(1);
    expect(still.match(/class="build-dot"/g)).toHaveLength(1 + volumes.length);
  });

  it("puts one bar at the first version that has another volume, never one for each", async () => {
    const { data, still } = await chart(
      version("plain", 1800),
      version("light", 1900, { expandsTo }),
      version("heavy", 2100, { expandsTo }),
    );
    expect(data.models[0]?.slice(6)).toEqual([1900, 45]);
    // An upright bar across the weights, and one level bar.
    expect(still.match(/class="range-bar"/g)).toHaveLength(2);
  });

  it.each([
    ["another base volume", version("other", 2400, { capacityLitres: 40 })],
    ["another base volume at the bar's weight", version("other", 2050, { capacityLitres: 40, expandsTo })],
    ["the bar's weight and no larger volume", version("other", 2050)],
    ["the bar's weight and another larger volume", version("other", 2050, { expandsTo: { litres: 50, source } })],
    ["the bar's weight and a smaller volume too", version("other", 2050, { compressesTo, expandsTo })],
  ])("stops the build where another version has %s", async (_, other) => {
    const grows = version("grows", 2050, { expandsTo });
    for (const builds of [[grows, other] as const, [other, grows] as const])
      await expect(chart(...builds)).rejects.toThrow(`${base.slug}: the weight chart has one volume bar for a bag`);
  });

  it.each([
    ["/slings", "sling", 11, 23],
    ["/slings", "crossbody", 4, 8],
    ["/slings", "hip-pack", 2.3, 7],
    ["/pouches", "pouch", 1.5, 3],
    ["/totes", "tote", 15, 20],
    ["/duffels", "duffel", 45, 65],
    ["/messengers", "messenger", 13, 18],
  ] as const)("has the bar on %s for a %s", async (path, category, litres, larger) => {
    const builds: PublicModel["builds"] = [
      version("only", 400, { capacityLitres: litres, expandsTo: { litres: larger, source } }),
    ];
    // /slings opens with its first sling, and lists the crossbodies and hip packs too.
    const plain: PublicModel["builds"] = [version("plain", 300, { capacityLitres: 6 })];
    const sling = { ...base, slug: "plain", category: "sling" as const, builds: plain };
    const group = combinedListings([{ ...base, category, builds }, sling]).find((list) => list.path === path);
    if (!group) throw Error("missing list");
    const { files, frame } = await weightAssets(group.models, group.scale);
    const still = files.get(frame.wide.slice(1)) ?? "";
    const { models, scale }: WeightChart = JSON.parse(files.get(frame.url.slice(1)) ?? "");
    // One bar, in two parts where the axis leaves out some of its litres.
    const cut = scale.skip > 0 && litres <= scale.from && larger >= scale.to;
    expect(still.match(/class="range-bar"/g)).toHaveLength(cut ? 2 : 1);
    expect(frame.expands).toBe(true);
    expect(models.find(([slug]) => slug === base.slug)?.[5]).toBe(`${litres}\u202fL, expands to ${larger}\u202fL`);
    expect(allowListRow(frame.url.slice(1))?.accepts(Buffer.from(files.get(frame.url.slice(1)) ?? ""))).toBe(true);
  });

  it("has no bar for a bag of one volume", async () => {
    const { frame, data } = await chart(version("only", 2050));
    expect(data.models[0]).toHaveLength(5);
    expect(frame.expands).toBe(false);
  });

  it("is refused by the seal when a level bar is not one the chart can draw truly", async () => {
    const { frame, data } = await chart(version("only", 2050, { compressesTo, expandsTo }));
    const row = allowListRow(frame.url.slice(1));
    if (!row) throw Error("missing row");
    const accepted = (change: (model: unknown[]) => void, scale = {}) => {
      const models = structuredClone(data.models) as unknown[][];
      change(models[0] as unknown[]);
      return row.accepts(Buffer.from(JSON.stringify({ ...data, models, scale: { ...data.scale, ...scale } })));
    };
    expect(accepted(() => {})).toBe(true);
    // A weight no version has, no other volume, and a volume inside the omitted part.
    expect(accepted((m) => m.splice(6, 1, 2049))).toBe(false);
    expect(accepted((m) => m.splice(7))).toBe(false);
    const gap = { from: 36, to: 47, skip: 10, beside: [35, 48], dx: data.scale.dx + 20 };
    expect(accepted((m) => m.splice(8, 1, 48), gap)).toBe(true);
    expect(accepted((m) => m.splice(8, 1, 45), gap)).toBe(false);
  });
});
