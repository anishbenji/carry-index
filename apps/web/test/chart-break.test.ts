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

  const fixed: Bag[] = [
    [20, 1300],
    [25, 450],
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
      [1280, 1160, 1040, 920, 800, 680, 560, 440].map((grams, i): Bag => [40 + (i % 3), grams, 90 - (i % 4)]),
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
