import { describe, expect, it } from "vitest";
import { CHART_NAMES, chartName } from "../src/chart.ts";
import { COMPACT_LINES } from "../src/compact-lines.ts";
import { GRAMS_PER_POUND } from "../src/scripts/units.ts";

describe("chartName", () => {
  it("pins the owner-approved chart names", () => {
    expect(Object.fromEntries(CHART_NAMES)).toEqual({
      "able-carry-daybreaker-2": "Daybreaker 2",
      "almond-oak-25l-v1": "Almond Oak Travel Backpack V1",
      "almond-oak-25l-v2": "Almond Oak Travel Backpack V2",
      "alpaka-momentum-backpack": "Momentum",
      "boundary-supply-errant-pro-x-pac-30l": "ERRANT PRO",
      "db-weigh-lighter-hugger-30l": "Weigh Lighter Hugger",
      "fyro-tenax-22l": "Tenax",
      "matador-18l-personal-item-travel-pack": "18L Personal Item",
      "matador-x-pack-hacker-refraction-pro-packable-backpack": "ReFraction Pro",
      "goruck-bullet-ruck-double-compartment-18l": "Bullet Ruck Double",
      "mission-workshop-meridian-ls": "Meridian LS",
      "pioneer-carry-panda-pack": "Panda Pack",
      "ula-cicada-22l": "Cicada",
    });
  });

  it("keeps the model's own name for a slug that matches an inherited object property", () => {
    expect(chartName({ slug: "constructor", name: "Pack 1" })).toBe("Pack 1");
  });
});

it("pairs an imperial line with a metric one only where each is the other's closest", () => {
  const metric = COMPACT_LINES.flatMap(([rate]) => rate ?? []);
  const imperial = COMPACT_LINES.flatMap(([, rate]) => rate ?? []);
  const apart = (gPerL: number, lPerLb: number) => Math.abs(gPerL - GRAMS_PER_POUND / lPerLb);
  const closest = (rates: number[], distance: (rate: number) => number) =>
    rates.toSorted((a, b) => distance(a) - distance(b))[0] as number;
  const mutual = imperial.flatMap((lb) => {
    const g = closest(metric, (rate) => apart(rate, lb));
    return closest(imperial, (rate) => apart(g, rate)) === lb ? [[g, lb]] : [];
  });
  expect(COMPACT_LINES.filter(([g, lb]) => g && lb)).toEqual(mutual);
});
