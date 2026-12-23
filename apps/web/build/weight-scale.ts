import type { WeightChart } from "@cj/schema";
import { COMPACT_LINES } from "../src/compact-lines.ts";
import { GRAMS_PER_POUND } from "../src/scripts/units.ts";
import type { BagRecord } from "../src/weight/place.ts";

// Rounded up to tenths of a pixel, measured in Archivo 700 at 12px, starting at space.
// The external still image can fall back to the device sans-serif.
const advances = [
  24, 37, 55, 72, 67, 117, 92, 31, 44, 44, 49, 77, 37, 40, 37, 36, 72, 72, 72, 72, 72, 72, 72, 72, 72, 72, 41, 41, 77,
  77, 77, 74, 121, 87, 87, 89, 89, 82, 75, 97, 91, 37, 73, 88, 71, 105, 91, 96, 82, 96, 88, 82, 77, 90, 84, 116, 85, 84,
  79, 42, 36, 42, 77, 63, 28, 70, 73, 69, 73, 71, 39, 73, 73, 32, 32, 69, 32, 107, 73, 74, 73, 73, 46, 67, 42, 73, 66,
  96, 69, 66, 63, 48, 31, 48, 77,
];

export const fabrics: WeightChart["scale"]["fabrics"] = ["Nylon", "X-Pac", "UHMWPE", "ECOPAK", "Canvas", "Polyester"];
export const light = ["#163877", "#b7490b", "#007763", "#932182", "#734f08", "#697414"];
export const night = ["#73baff", "#ff9758", "#46d6bd", "#c8a1ff", "#ff82ab", "#c2d366"];

interface Scale {
  /** Litres left clear at each side. */
  pad: number;
  grams: number;
  pounds: number;
  /** The density guides, densest first. */
  metric: readonly number[];
  imperial: readonly number[];
}
const SCALES = {
  backpacks: {
    pad: 3,
    grams: 200,
    pounds: 0.5,
    // Whole L/lb values spaced by slope, with smaller angular gaps towards the light end.
    metric: [110, 95, 80, 70, 60, 50, 45, 40, 35, 30, 25, 20, 15],
    imperial: [4, 5, 6, 7, 8, 9, 10, 12, 14, 17, 21, 28],
  },
  slings: {
    pad: 1,
    grams: 100,
    pounds: 0.25,
    metric: COMPACT_LINES.flatMap(([rate]) => rate ?? []),
    imperial: COMPACT_LINES.flatMap(([, rate]) => rate ?? []),
  },
} satisfies Record<string, Scale>;
const STEPS = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50];
export type ScaleName = keyof typeof SCALES;

/** The litres and grams the whole chart covers: where each starts, and how far it runs. */
function extent(bags: readonly BagRecord[], scale: Scale) {
  const x0 = Math.max(0, Math.floor(Math.min(...bags.map((b) => b.minL))) - scale.pad),
    low = Math.max(0, Math.floor(Math.min(...bags.map((b) => b.minG)) / 100) * 100 - 50);
  // Keep two litres above and five below the neighbours, then compress the rest to a two-litre strip.
  const sizes = bags.flatMap((b) => b.builds.map((d) => d.litres)).sort((a, b) => a - b);
  const gap = sizes.findLastIndex((v, i) => v - (sizes[i - 1] ?? v) >= 20);
  const from = gap < 0 ? 0 : Math.ceil(sizes[gap - 1] ?? 0) + 2;
  const skip = gap < 0 ? 0 : Math.floor(sizes[gap] ?? 0) - 5 - from - 2;
  return {
    from,
    skip,
    x0,
    dx: Math.ceil(Math.max(...bags.map((b) => b.maxL))) + scale.pad - x0 - skip,
    low,
    dy: Math.ceil(Math.max(...bags.map((b) => b.maxG)) / 100) * 100 + 80 - low,
  };
}

/** Fixed for the full list so a filter never shifts marks or removes a guide. */
export function chartScale(bags: readonly BagRecord[], name: ScaleName = "backpacks") {
  const scale = SCALES[name];
  const densities = bags.flatMap((b) => b.builds.map((d) => d.grams / d.litres));
  const guides = (imperial: boolean) => {
    const slope = (v: number) => (imperial ? GRAMS_PER_POUND / v : v),
      listed = imperial ? scale.imperial : scale.metric;
    // From the guide at or just past the densest mark to the one just past the lightest.
    const from = listed.findLastIndex((v) => slope(v) >= Math.max(...densities)),
      to = listed.findIndex((v) => slope(v) < Math.min(...densities));
    const rates = listed.slice(Math.max(0, from), to < 0 ? undefined : to + 1);

    const colours = (dark: boolean) => {
      const inks = dark
        ? [
            "#e66680",
            "#e76b6e",
            "#e8705c",
            "#ec8160",
            "#ee9466",
            "#e8a863",
            "#d9bc63",
            "#a9c66f",
            "#86c27f",
            "#67bc8c",
            "#52b79a",
            "#45b0a4",
          ]
        : [
            "#962434",
            "#a52e2e",
            "#b23a28",
            "#bc5030",
            "#c46c37",
            "#c1853c",
            "#a48e3b",
            "#7c9c4d",
            "#5c945a",
            "#3f8f63",
            "#2e8a70",
            "#1b8378",
          ];
      if (rates.length > inks.length) inks.unshift(dark ? "#dc6194" : "#872448");

      return rates.map(
        (_, index) => inks[Math.round((index * (inks.length - 1)) / (rates.length - 1))] ?? "currentColor",
      );
    };
    return { rates, day: colours(false), night: colours(true) };
  };
  return {
    ...extent(bags, scale),
    advances,
    fabrics,
    light,
    night,
    steps: STEPS,
    grams: scale.grams,
    pounds: scale.pounds,
    metric: guides(false),
    imperial: guides(true),
  };
}
