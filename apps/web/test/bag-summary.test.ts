import type { PublicModel } from "@cj/schema";
import { expect, it } from "vitest";
import { listingRanks, modelSummary, rankBags } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";
import { PHOTO } from "./photo-fixture.ts";

const model = CATALOGUE.models[0] as PublicModel;

it("orders by metric weight then Standard then name, and keeps independent pound endpoints", () => {
  const [heavy, light] = model.builds as [PublicModel["builds"][number], PublicModel["builds"][number]];
  const builds = [
    { ...light, shortName: "Patchless", imperialWeight: { ...light.imperialWeight, pounds: 1.8 } },
    { ...heavy, shortName: "Pass Thru", weightGrams: 813, imperialWeight: { ...heavy.imperialWeight, pounds: 1.79 } },
    { ...light, slug: "standard", shortName: "Standard" },
  ];
  const summary = modelSummary({ ...model, builds });
  expect(summary.versions.map((build) => build.shortName)).toEqual(["Standard", "Patchless", "Pass Thru"]);
  expect(summary.weight[0].versions.map((build) => build.slug)).toEqual(["standard", light.slug]);
  expect(summary.pounds[0].versions.map((build) => build.slug)).toEqual(["standard", heavy.slug]);
});

it("opens on the lightest version with a photo, and keeps the lightest weight and the rest by weight", () => {
  const [build] = model.builds as [PublicModel["builds"][number]];
  const builds = [900, 700, 800, 600].map((weightGrams) => ({ ...build, slug: `v-${weightGrams}`, weightGrams }));
  const photoOf = (...slugs: string[]) => ({ ...PHOTO, versions: slugs.map((slug) => ({ slug, name: slug })) });
  const opened = (photos: PublicModel["photos"]) => {
    const { versions, weight } = modelSummary({ ...model, builds, photos });
    expect(weight[0].versions.map(({ slug }) => slug)).toEqual(["v-600"]);
    return versions.map(({ slug }) => slug);
  };
  expect(opened([photoOf("v-900"), photoOf("v-800", "v-900")])).toEqual(["v-800", "v-600", "v-700", "v-900"]);
  expect(opened([photoOf("v-600"), photoOf("v-900")])).toEqual(["v-600", "v-700", "v-800", "v-900"]);
  expect(opened(undefined)).toEqual(["v-600", "v-700", "v-800", "v-900"]);
});

it.each<[string, { gone: number[]; limited?: number[]; pictured: number[] }, number[]]>([
  [
    "a lighter discontinued version of a bag still on sale",
    { gone: [600], pictured: [600, 700, 800] },
    [700, 800, 600],
  ],
  ["nothing on sale", { gone: [600, 700, 800], pictured: [700, 800] }, [700, 600, 800]],
  ["photos of its discontinued version alone", { gone: [600], pictured: [600] }, [700, 800, 600]],
  ["a lighter limited edition", { gone: [], limited: [600], pictured: [600, 700, 800] }, [700, 600, 800]],
  ["photos of its limited edition alone", { gone: [], limited: [600], pictured: [600] }, [700, 600, 800]],
  [
    "a limited edition on sale and discontinued regular versions",
    { gone: [600, 800], limited: [700], pictured: [600, 700, 800] },
    [700, 600, 800],
  ],
  ["limited editions alone", { gone: [], limited: [600, 700, 800], pictured: [700, 800] }, [700, 600, 800]],
])("opens on a version on sale, then a regular one, then one with a photo: %s", (_, bag, order) => {
  const [build] = model.builds as [PublicModel["builds"][number]];
  const discontinued = {
    lastSeen: "2026-10-01",
    archived: "https://web.archive.org/web/20261001/https://example.com/",
  };
  const builds = [800, 700, 600].map((weightGrams) => ({
    ...build,
    slug: `v-${weightGrams}`,
    weightGrams,
    ...(bag.gone.includes(weightGrams) && { discontinued }),
    ...(bag.limited?.includes(weightGrams) && { limited: true as const }),
  }));
  const photos = bag.pictured.map((grams) => ({ ...PHOTO, versions: [{ slug: `v-${grams}`, name: `v-${grams}` }] }));
  expect(modelSummary({ ...model, builds, photos }).versions.map((b) => b.weightGrams)).toEqual(order);
});

it("ranks only minimum-weight versions, counts tied bags once, and checks the other bags' maximum weights", () => {
  const ranks = rankBags([
    { slug: "a", low: 500, high: 1200 },
    { slug: "b", low: 500, high: 700 },
    { slug: "c", low: 950, high: 950 },
  ]);
  expect(ranks.get("a")).toMatchObject({ position: 1, of: 3, line: "Joint lightest bag listed" });
  expect(ranks.get("b")).toEqual(ranks.get("a"));
  expect(ranks.get("c")).toMatchObject({ position: 3, of: 3, line: "3rd lightest bag listed" });
  expect(rankBags([{ slug: "a", low: 500, high: 1200 }]).get("a")?.line).toBe("The only bag listed");
});

it.each([
  [900, "Joint heaviest bag listed"],
  [1000, "Joint 2nd lightest bag listed"],
])("gives both tied bags the same rank line when one tops out at %i g", (high, line) => {
  const ranks = rankBags([
    { slug: "a", low: 500, high: 500 },
    { slug: "b", low: 900, high: 900 },
    { slug: "c", low: 900, high },
  ]);
  expect(ranks.get("b")?.line).toBe(line);
  expect(ranks.get("c")?.line).toBe(line);
});

it.each([
  [2, "2nd lightest bag listed"],
  [3, "3rd lightest bag listed"],
  [10, "10th lightest bag listed"],
  [11, "In the lightest 40% of bags listed"],
  [15, "In the lightest 50% of bags listed"],
  [16, "In the heaviest 50% of bags listed"],
  [27, "In the heaviest 20% of bags listed"],
  [28, "In the heaviest 10% of bags listed"],
  [30, "Heaviest bag listed"],
])("tells place %i of 30 as %s", (place, line) => {
  const bags = Array.from({ length: 30 }, (_, i) => ({ slug: `b${i}`, low: 100 + i, high: 100 + i }));
  expect(rankBags(bags).get(`b${place - 1}`)?.line).toBe(line);
});

/** `count` bags of rising weight, but for the places `from` to `to`, which share one. */
const rising = (count: number, from = 0, to = from) =>
  Array.from({ length: count }, (_, i) => {
    const low = 100 + (i + 1 > from && i + 1 <= to ? from : i + 1);
    return { slug: `b${i + 1}`, low, high: low };
  });

it.each([
  ["exactly a tenth from the light end", 120, 12, "In the lightest 10% of bags listed"],
  ["one bag past that tenth", 120, 13, "In the lightest 20% of bags listed"],
  ["exactly a tenth from the heavy end", 120, 109, "In the heaviest 10% of bags listed"],
  ["one bag before that tenth", 120, 108, "In the heaviest 20% of bags listed"],
  ["the last of the lighter half", 120, 60, "In the lightest 50% of bags listed"],
  ["the first of the heavier half", 120, 61, "In the heaviest 50% of bags listed"],
  ["the exact middle", 121, 61, "In the middle of the bags listed"],
  ["the bag before the middle", 121, 60, "In the lightest 50% of bags listed"],
  ["the bag after the middle", 121, 62, "In the heaviest 50% of bags listed"],
])("tells a bag at %s of %i, place %i, as %s", (_, count, place, line) => {
  expect(rankBags(rising(count)).get(`b${place}`)?.line).toBe(line);
});

it.each([
  ["a tenth from the light end", 12, 13, "In the lightest 20% of bags listed"],
  ["a tenth from the heavy end", 108, 109, "In the heaviest 20% of bags listed"],
  ["the middle", 60, 61, "In the middle of the bags listed"],
])("gives bags tied across %s a line true of them all", (_, from, to, line) => {
  const ranks = rankBags(rising(120, from, to));
  for (let place = from; place <= to; place++) expect(ranks.get(`b${place}`)?.line).toBe(line);
});

it("counts the whole tie for bags tied past the tenth place, and gives no weight for it", () => {
  const bags = Array.from({ length: 20 }, (_, i) => {
    const low = i === 11 || i === 12 ? 111 : 100 + i;
    return { slug: `b${i}`, low, high: low, poundsAtLow: [i] };
  });
  // Places 12 and 13 share one weight, so 9 of the 20 are no lighter.
  const rank = rankBags(bags, "UHMWPE backpack").get("b12");
  expect(rank).toEqual({
    position: 12,
    of: 20,
    weightGrams: 111,
    line: "In the heaviest 50% of UHMWPE backpacks listed",
  });
});

const generatedBags = (n: number) =>
  Array.from({ length: n }, (_, i) => {
    const low = 400 + ((i * 7919) % Math.max(1, Math.floor(n / 3)));
    return { slug: `b${i}`, low, high: low + (i % 11) };
  });
const naiveRank = (bags: ReturnType<typeof generatedBags>, bag: ReturnType<typeof generatedBags>[number]) => {
  const tied = bags.filter((other) => other.low === bag.low);
  return {
    position: 1 + bags.filter((other) => other.low < bag.low).length,
    tie: tied.length > 1,
    heaviest: tied.every((member) => !bags.some((other) => other !== member && other.high > member.low)),
  };
};

it("matches the reference rank for ties, the lowest and highest, and every share holds", () => {
  for (const n of [1, 2, 3, 7, 18, 50, 333]) {
    const bags = generatedBags(n);
    const ranks = rankBags(bags);
    for (const bag of bags) {
      const rank = ranks.get(bag.slug);
      const expected = naiveRank(bags, bag);
      expect(rank).toMatchObject({ position: expected.position, of: n });
      const line = rank?.line ?? "";
      const noHeavier = bags.filter((other) => other.low <= bag.low).length;
      const noLighter = bags.filter((other) => other.low >= bag.low).length;
      if (n === 1) expect(line).toBe("The only bag listed");
      else if (expected.position <= 10 || expected.heaviest) {
        expect(line.startsWith("Joint ")).toBe(expected.tie);
        expect(line.replace(/^Joint /, "")).toMatch(
          expected.position === 1
            ? /^lightest bag listed$/i
            : expected.heaviest
              ? /^heaviest bag listed$/i
              : /^\d+(st|nd|rd|th) lightest bag listed$/,
        );
        expect(line.replace(/\b\d+(st|nd|rd|th)\b/, "")).not.toMatch(/\d/);
      } else {
        const [, end, percent = ""] = /^In the (lightest|heaviest) (\d+)% of bags listed$/.exec(line) ?? [];
        const count = Math.min(noHeavier, noLighter);
        if (count * 2 > n) expect(line).toBe("In the middle of the bags listed");
        else {
          expect(end).toBe(noHeavier === count ? "lightest" : "heaviest");
          // The smallest whole tenth that holds the bag and all it ties with.
          expect([10, 20, 30, 40, 50].find((share) => count * 100 <= share * n)).toBe(Number(percent));
        }
      }
    }
  }
  expect(
    rankBags([
      { slug: "a", low: 500, high: 550 },
      { slug: "b", low: 600, high: 650 },
    ]).get("b")?.line,
  ).toBe("Heaviest bag listed");
});

it("rejects non-finite weights instead of ranking them", () => {
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    expect(() => rankBags([{ slug: "missing-low", low: bad, high: 500 }])).toThrow(/finite/);
    expect(() => rankBags([{ slug: "missing-high", low: 500, high: bad }])).toThrow(/finite/);
  }
});

function cpu(run: () => unknown) {
  const started = process.threadCpuUsage();
  run();
  const used = process.threadCpuUsage(started);
  return used.user + used.system;
}

it("ranks 20,000 bags in well under 35 times what 2,000 take", () => {
  const small = generatedBags(2_000);
  const large = generatedBags(20_000);
  const time = (bags: ReturnType<typeof generatedBags>, times: number) =>
    cpu(() => {
      for (let i = 0; i < times; i++) expect(rankBags(bags).size).toBe(bags.length);
    });
  time(small, 10);
  time(large, 1);
  let tenSmall = Number.POSITIVE_INFINITY;
  let oneLarge = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 5; round++) {
    tenSmall = Math.min(tenSmall, time(small, 10));
    oneLarge = Math.min(oneLarge, time(large, 1));
  }
  expect(oneLarge / tenSmall).toBeLessThan(3.5);
});

it("ranks 2,000 bags with heavy ties faster than the one-pass reference", () => {
  const bags = generatedBags(2_000);
  const rank = () => expect(rankBags(bags).size).toBe(2_000);
  const naive = () => bags.map((bag) => naiveRank(bags, bag));
  rank();
  let sorted = Number.POSITIVE_INFINITY;
  let reference = Number.POSITIVE_INFINITY;
  for (let round = 0; round < 2; round++) {
    sorted = Math.min(sorted, cpu(rank));
    reference = Math.min(reference, cpu(naive));
  }
  expect(sorted).toBeLessThan(reference);
});

it("gives a discontinued bag no weight rank and no price range", () => {
  const builds = model.builds.map((build) => ({
    ...build,
    productUrl: null,
    listPrice: null,
    priceSource: null,
    discontinued: {
      archived: "https://web.archive.org/web/20230924065313/https://example.com/pack",
      lastSeen: "2023-09-24",
    },
  }));
  const former = { ...model, builds };
  expect(modelSummary(former)).toMatchObject({ count: builds.length, priced: 0, prices: [] });
  // The other bag is not "The only backpack listed": the discontinued one is listed too.
  const ranks = [...listingRanks([former, ...CATALOGUE.models.slice(1)])];
  expect(ranks.map(([slug, { line }]) => [slug, line])).toEqual([["test-bag-20l", "Lightest backpack listed"]]);
});
