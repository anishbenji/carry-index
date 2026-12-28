import type { PublicBuild, PublicModel, WeightChart } from "@cj/schema";
import { expect, it } from "vitest";
import { allowListRow } from "../../../packages/deploy/src/allow-list.ts";
import { chartDetails, detailsAsset, weightAssets } from "../build/weight-chart.ts";
import { openingKey } from "../src/drawing-sets.ts";
import type { DrawingSet } from "../src/drawings.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const { alsoFabrics: _also, secondaryFabrics: _second, ...plain } = base.builds[0] as PublicBuild;
const version = (slug: string, other: Partial<PublicBuild>): PublicBuild => ({
  ...plain,
  slug,
  shortName: slug,
  capacityLitres: 30,
  listPrice: null,
  ...other,
});
const heavy = version("Heavy", { weightGrams: 900, listPrice: { amount: 189, currency: "USD" } });
const light = version("Light", { weightGrams: 700 });
const model = (slug: string, ...builds: [PublicBuild, ...PublicBuild[]]): PublicModel => ({ ...base, slug, builds });
const pair = model("pair", heavy, light);
const src = "/drawings/pair/sketch/pair-sketch-front.svg?v=0a1b2c";
const drawings = { [openingKey(pair)]: { front: { src } } as DrawingSet };

it("lists each bag's versions in the order of the chart's own points", async () => {
  const twoFabrics = model("two", version("Both", { weightGrams: 800, alsoFabrics: ["nylon"] }), light);
  const models = [pair, twoFabrics, model("one", heavy)];
  const { bags } = chartDetails(models, drawings);
  const { files, frame } = await weightAssets(models);
  const chart = JSON.parse(files.get(frame.url.slice(1)) ?? "") as WeightChart;
  expect(bags).toHaveLength(chart.models.length);
  for (const [i, [, , versions]] of bags.entries()) {
    const points = chart.models[i]?.[4] ?? [];
    expect(versions.map(([, , , count]) => count).reduce((a, b) => a + b)).toBe(points.length);
  }
  expect(bags.map(([, , versions]) => versions.map(([name, , price, count]) => [name, price, count]))).toEqual([
    [
      ["Light", "", 1],
      ["Heavy", "$189", 1],
    ],
    [
      ["Light", "", 1],
      ["Both", "", 2],
    ],
    // A bag's only version goes by its fabric.
    [["", "$189", 1]],
  ]);
});

it("gives a bag its card's front drawing, and none to a bag without one", () => {
  const [first, second] = chartDetails([pair, model("bare", heavy)], drawings).bags;
  expect([first?.[1], second?.[1]]).toEqual([src, null]);
});

it("makes a file the deploy accepts, at an address that follows its bytes", () => {
  const asset = detailsAsset([pair], drawings);
  expect(allowListRow(asset.file)?.accepts(new TextEncoder().encode(asset.text))).toBe(true);
  expect(detailsAsset([pair], {}).file).not.toBe(asset.file);
});

it("stops the build where a bag's versions change size differently", () => {
  const source = { name: "Example Size Page", url: "https://example.org/volumes", checked: "2026-12-24" };
  const grows = version("Grows", { weightGrams: 950, expandsTo: { litres: 40, source } });
  expect(() => chartDetails([model("mixed", heavy, grows)], {})).toThrow(/mixed: .*so Grows needs the same/);
  expect(() => chartDetails([model("alike", grows)], {})).not.toThrow();
});
