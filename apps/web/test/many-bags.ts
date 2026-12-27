import type { PackedBag } from "../src/scripts/fit.ts";

/**
 * `count` bags: the real ones, then made-up ones named from the same makers' and bags' words, each with sizes and
 * weights of its own so that they compress no better than real ones do. Each `seed` makes up others.
 */
export function manyBags(real: Record<string, PackedBag>, count: number, seed: number): Record<string, PackedBag> {
  let state = seed;
  const below = (n: number) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
  // In name order, so the made-up bags are the same however the real ones were split.
  const entries = Object.entries(real)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(0, count);
  const words = entries.map(([slug]) => slug.split("-"));
  const bags = Object.fromEntries(entries);
  for (let i = entries.length; i < count; i++) {
    const [, versions] = entries[i % entries.length] as (typeof entries)[number];
    const [maker] = words[below(words.length)] as string[];
    const [, ...name] = words[below(words.length)] as string[];
    bags[[maker, ...name, i].join("-")] = versions.map((v) => {
      if (!Array.isArray(v)) return v;
      const [sides, grams, ...dates] = v;
      return [sides.map((side) => Math.max(100, side + 10 * (below(21) - 10))), grams + below(200), ...dates];
    });
  }
  return bags;
}
