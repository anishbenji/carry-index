import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { RayLine, Segment } from "../src/chart.ts";
import {
  CHART_NAMES,
  CHART_SIZE,
  captionBox,
  captionTextBox,
  chartGeometry,
  chartLayout,
  chartName,
  chartPoints,
  chartSlotCss,
  detached,
  dotBox,
  GRAMS_PER_POUND,
  hit,
  IMPERIAL_FROM_SLOT,
  IMPERIAL_RATES,
  leaderLine,
  METRIC_RATES,
  modelDots,
  PAIR_SIDES,
  placeNames,
  rangeBars,
  segmentHits,
} from "../src/chart.ts";
import { COMPACT_LINES } from "../src/compact-lines.ts";
import { CATALOGUE } from "./fixtures.ts";

// Placing every name on a full chart is slow work, and these tests check where names land, not how fast. On a busy
// machine the usual 5 s limit fails them for no fault in the chart.
vi.setConfig({ testTimeout: 20_000 });

const linesOf = (g: ReturnType<typeof chartGeometry>, unit: "metric" | "imperial"): RayLine[] =>
  g.slots.flatMap((slot) => slot[unit] ?? []);

const points = [
  { x: 22, y: 520 },
  { x: 34, y: 1480 },
  { x: 26, y: 1180 },
];

describe("chartGeometry", () => {
  const g = chartGeometry(points);
  const { width, height, left, right, top, bottom } = CHART_SIZE;

  it("rounds the axes out to whole steps around the data: 5 L across, 200 g up", () => {
    expect(g.domain).toEqual({ x: [20, 35], y: [400, 1600] });
    expect(g.xTicks.map((t) => t.label)).toEqual(["20\u202fL", "25\u202fL", "30\u202fL", "35\u202fL"]);
    expect(g.yTicks.map((t) => t.label)).toEqual([
      "400\u202fg",
      "600\u202fg",
      "800\u202fg",
      "1\u202f000\u202fg",
      "1\u202f200\u202fg",
      "1\u202f400\u202fg",
      "1\u202f600\u202fg",
    ]);
  });

  it("maps the domain's corners onto the plot area's corners", () => {
    expect(g.x(20)).toBe(left);
    expect(g.x(35)).toBe(width - right);
    expect(g.y(400)).toBe(height - bottom);
    expect(g.y(1600)).toBe(top);
  });

  it("keeps a margin when the data sits on a step: never a dot on the frame", () => {
    const edge = chartGeometry([
      { x: 20, y: 400 },
      { x: 30, y: 1000 },
    ]);
    expect(edge.domain).toEqual({ x: [15, 35], y: [200, 1200] });
  });

  it("draws each density line only inside the plot, in both units, labelled where it leaves", () => {
    expect(linesOf(g, "metric").length).toBeGreaterThan(0);
    expect(linesOf(g, "imperial").length).toBeGreaterThan(0);
    for (const ray of [...linesOf(g, "metric"), ...linesOf(g, "imperial")]) {
      for (const [x, y] of [
        [ray.x1, ray.y1],
        [ray.x2, ray.y2],
      ] as const) {
        expect(x).toBeGreaterThanOrEqual(left - 0.05);
        expect(x).toBeLessThanOrEqual(width - right + 0.05);
        expect(y).toBeGreaterThanOrEqual(top - 0.05);
        expect(y).toBeLessThanOrEqual(height - bottom + 0.05);
      }
    }
    for (const ray of linesOf(g, "metric")) expect(ray.label).toBe(`${ray.rate}\u202fg/L`);
    for (const ray of linesOf(g, "imperial")) expect(ray.label).toBe(`${ray.rate}\u202fL/lb`);
    const rates = linesOf(g, "metric").map((r) => r.rate);
    expect(rates).toContain(60);
    expect(rates).toContain(15);
    expect(rates).not.toContain(10);
    const sixty = linesOf(g, "metric").find((r) => r.rate === 60);
    expect(sixty?.y2).toBe(top);
    expect(sixty?.anchor).toBe("start");
    const fifteen = linesOf(g, "metric").find((r) => r.rate === 15);
    expect(fifteen?.x2).toBe(width - right);
    expect(fifteen?.anchor).toBe("end");
  });

  it("returns coordinates rounded to one decimal, so the page's markup is stable", () => {
    const lines = [...linesOf(g, "metric"), ...linesOf(g, "imperial")];
    for (const value of [
      g.x(22),
      g.y(520),
      g.origin.x,
      g.origin.y,
      ...lines.flatMap((r) => [r.x1, r.y1, r.x2, r.y2]),
    ]) {
      expect(Math.round(value * 10) / 10).toBe(value);
    }
  });

  it("keeps a line label that leaves through the top near the right corner inside the SVG", () => {
    const tight = chartGeometry([
      { x: 20.5, y: 500 },
      { x: 57, y: 1720 },
    ]);
    for (const ray of [...linesOf(tight, "metric"), ...linesOf(tight, "imperial")]) {
      const w = ray.label.length * 7;
      const [from, to] = ray.anchor === "start" ? [ray.lx, ray.lx + w] : [ray.lx - w, ray.lx];
      expect(from, ray.label).toBeGreaterThanOrEqual(0);
      expect(to, ray.label).toBeLessThanOrEqual(width);
    }
  });

  it("refuses an empty chart", () => {
    expect(() => chartGeometry([])).toThrow(/no points/);
  });
});

/**
 * Each name box a leader of another name touches, sampled along the painted line (1 unit wide), independent of the
 * placement code's own clipping.
 */
function leaderTouches(labels: NonNullable<ReturnType<typeof placeNames>>): [number, number][] {
  return labels.flatMap(({ box }, i) =>
    labels.flatMap(({ leader }, j): [number, number][] => {
      if (j === i || !leader) return [];
      const touching = Array.from({ length: 101 }, (_, k) => k / 100).some((t) => {
        const x = leader.x1 + (leader.x2 - leader.x1) * t;
        const y = leader.y1 + (leader.y2 - leader.y1) * t;
        return x > box.x - 0.5 && x < box.x + box.w + 0.5 && y > box.y - 0.5 && y < box.y + box.h + 0.5;
      });
      return touching ? [[i, j]] : [];
    }),
  );
}

/**
 * Each pair of names where one's leader comes within the two strokes' width (1 unit) of the other's pointer: its
 * leader carried on to the point it aims at, the name's anchored edge level with its dot, held within the text box.
 */
function pointerCrossings(
  labels: readonly { text: string; x: number; y: number; leader: Segment | null }[],
  dots: readonly { y: number }[],
): [string, string][] {
  const near = (s: Segment, x: number, y: number) => {
    const [dx, dy] = [s.x2 - s.x1, s.y2 - s.y1];
    const t = Math.max(0, Math.min(1, ((x - s.x1) * dx + (y - s.y1) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(s.x1 + t * dx - x, s.y1 + t * dy - y) < 1;
  };
  return labels.flatMap((a, i) =>
    labels.flatMap((b): [string, string][] => {
      if (a === b || !a.leader || !b.leader) return [];
      const dot = dots[i] as { y: number };
      const target = { x: a.x, y: Math.min(Math.max(dot.y, a.y - 11), a.y + 3) };
      const pointer = { x1: a.leader.x1, y1: a.leader.y1, x2: target.x, y2: target.y };
      const l = b.leader;
      const crossing = Array.from({ length: 101 }, (_, k) => k / 100).some((t) =>
        near(pointer, l.x1 + (l.x2 - l.x1) * t, l.y1 + (l.y2 - l.y1) * t),
      );
      return crossing ? [[a.text, b.text]] : [];
    }),
  );
}

describe("chartLayout near distinct dots", () => {
  function bags(points: [number, number][]) {
    const base = CATALOGUE.models[0];
    const build = base?.builds[0];
    if (!base || !build) throw new Error("Missing fixture");
    return points.map(([capacityLitres, weightGrams], i) => ({
      ...base,
      name: `Example Pack ${i}`,
      slug: `pack-${i}`,
      builds: [{ ...build, capacityLitres, weightGrams }],
    }));
  }

  function expectClearLeaders({ labels, dots }: ReturnType<typeof chartLayout>) {
    expect(labels.some((l) => l.leader)).toBe(true);
    for (const { leader, model } of labels) {
      if (!leader) continue;
      const { x1, y1, x2, y2 } = leader;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const source = dots.find((d) => d.model === model);
      if (!source) throw new Error("Missing source dot");
      for (const d of dots) {
        if (source.x === d.x && source.y === d.y) continue;
        // Project the centre onto the finite segment, including both endpoints.
        const t = Math.max(0, Math.min(1, ((d.x - x1) * dx + (d.y - y1) * dy) / (dx * dx + dy * dy)));
        expect(Math.hypot(x1 + t * dx - d.x, y1 + t * dy - d.y), `${model} crosses ${d.model}`).toBeGreaterThan(d.r);
      }
    }
  }

  it("fits five distinct dots in one tight row without growing the chart", () => {
    const models = bags([
      [24, 1100],
      [24.1, 1100],
      [24.2, 1100],
      [24.3, 1100],
      [24.4, 1100],
      [15, 400],
      [45, 2300],
    ]);
    const layout = chartLayout(models);
    expect(layout.geometry.height).toBe(CHART_SIZE.height);
    expect(layout.labels.map((l) => l.text)).toEqual(models.map((m) => m.name));
    expect(leaderTouches(layout.labels)).toEqual([]);
    expectClearLeaders(layout);
  });

  it("starts and ends leaders clear of even the closest neighbouring dot", () => {
    const layout = chartLayout(
      bags([
        [24, 1100],
        [24.1, 1100],
        [40, 1800],
      ]),
    );
    expectClearLeaders(layout);
  });
});

/**
 * A crowded band: 32 bags at real listing points (litres, grams of each build), under synthetic slugs and synthetic
 * names of the same width class letter by letter, so the placement sees what the real listing gave it. The last
 * column marks the six bags beyond the 26 the usual passes already place; with all 32, every usual pass fails.
 */
const CROWDED_BAND: [name: string, slug: string, builds: [number, number][], added: boolean][] = [
  ["mamaaaam Baaaaaaa Baa", "bag-08", [[22, 700]], false],
  [
    "Baaaaaaaaa B Baa",
    "bag-00",
    [
      [25, 720],
      [25, 720],
    ],
    true,
  ],
  ["maa Baa", "bag-01", [[26, 1550]], true],
  ["Blaa Baaa B", "bag-02", [[16, 960]], false],
  ["Blaa Baaa Baa B Baa", "bag-03", [[20, 1120]], false],
  ["Blaa Baaa Baa B Baa", "bag-04", [[24, 1170]], false],
  ["Baaaal Baaa B Baa", "bag-05", [[28, 1480]], false],
  ["Baaaal Baaa B Baa", "bag-06", [[35, 1610]], false],
  ["Blmaaa Baa Baaaal Baaaaaaa Ba", "bag-07", [[25, 975]], false],
  ["Baaaaa Baa Baaaa Baa", "bag-09", [[31, 1940]], false],
  ["Baaa Blaa", "bag-10", [[22, 1180]], false],
  ["Baaa Blaa", "bag-11", [[28, 1440]], false],
  [
    "Baaa Blaa",
    "bag-12",
    [
      [27, 1150],
      [27, 1190],
    ],
    false,
  ],
  [
    "Baaa Blaa",
    "bag-13",
    [
      [33, 1390],
      [33, 1440],
    ],
    false,
  ],
  [
    "Baaaaaa",
    "bag-15",
    [
      [22, 1332],
      [22, 1503],
    ],
    true,
  ],
  ["malaa Blaaaaa Baaaaa Baa", "bag-14", [[30, 520]], false],
  ["Blala Baaaal Baa Baa", "bag-16", [[26, 1459]], false],
  ["Baaa Baa", "bag-17", [[36, 1100]], false],
  ["Baaaa Baa", "bag-18", [[22, 1200]], false],
  ["Baa Baaaaaal laam Baaaal Baaa", "bag-19", [[18, 823]], true],
  ["Baa Baaaaaaaa Baaa", "bag-20", [[24, 1163]], false],
  ["Baa", "bag-21", [[22, 520]], false],
  ["Baaaaaalaa Baa Baaaaala Baaaaaaa", "bag-22", [[16, 283]], true],
  ["maalalaa Ba Baa", "bag-23", [[28, 1240]], false],
  ["Baaaa Baaa Baa", "bag-24", [[25, 1220]], false],
  ["Baaal Baaa Baa Ba", "bag-25", [[20, 1050]], true],
  ["Baaal Baaa Baa Ba", "bag-26", [[25, 1140]], false],
  ["Baaaallaa Baaaaaaa", "bag-27", [[34, 1000]], false],
  ["Baaaallaa Balla", "bag-28", [[20, 680]], false],
  [
    "Blaaaa Baa",
    "bag-29",
    [
      [22, 800],
      [22, 800],
      [22, 800],
    ],
    false,
  ],
  [
    "Baaaaaala Baa",
    "bag-30",
    [
      [30, 777],
      [30, 777],
      [30, 880],
    ],
    false,
  ],
  [
    "Baaaaaala Baa",
    "bag-31",
    [
      [36, 879],
      [36, 879],
      [36, 956],
    ],
    false,
  ],
];

describe("chartLayout in a crowded band", () => {
  const base = CATALOGUE.models[0];
  const build = base?.builds[0];
  if (!base || !build) throw new Error("Missing fixture");
  const bags = (rows: typeof CROWDED_BAND, packable?: string, ultralight?: string) =>
    rows.map(([name, slug, builds]) => ({
      ...base,
      // The real band's marks are all structured (filled dots); the fixture's base model is ultralight.
      buildClass: "structured" as const,
      ...(slug === packable ? { buildClass: "packable" as const } : {}),
      ...(slug === ultralight ? { buildClass: "ultralight" as const } : {}),
      name,
      slug,
      builds: builds.map(([capacityLitres, weightGrams], i) => ({
        ...build,
        slug: `${slug}-${i}`,
        capacityLitres,
        weightGrams,
      })),
    }));
  const all = bags(CROWDED_BAND);
  const usual = bags(CROWDED_BAND.filter(([, , , added]) => !added));
  /**
   * A synthetic third bag at bag-04's and bag-20's point: three marks at one place never move apart, so the two keep
   * overlapping and the leaders must keep off each other's painted outline.
   */
  const grouped: typeof CROWDED_BAND = [...CROWDED_BAND, ["Baa", "bag-32", [[24, 1166]], true]];
  function expectStillOverlapping({ dots, geometry: g }: ReturnType<typeof chartLayout>) {
    for (const slug of ["bag-04", "bag-20", "bag-32"])
      expect(dots.find((d) => d.model === slug)?.x, slug).toBe(g.x(24));
  }

  /** The rules the static-site test holds the real listings to (`checkChartLabels`), on synthetic bags. */
  function expectPlacedClear(models: ReturnType<typeof bags>) {
    const { labels, dots, geometry } = chartLayout(models);
    const { left, width, right, top, bottom } = CHART_SIZE;
    expect(labels.map((l) => l.text)).toEqual(models.map((m) => m.name));
    expect(chartLayout(models.toReversed()).labels.reverse()).toEqual(labels);
    const straddles = (a: Segment, b: Segment) => {
      const side = (x: number, y: number) => (x - a.x1) * (a.y2 - a.y1) - (y - a.y1) * (a.x2 - a.x1);
      return side(b.x1, b.y1) * side(b.x2, b.y2) < 0;
    };
    const detached: string[] = [];
    for (const { box, model, leader } of labels) {
      const distance = (x: number, y: number) =>
        Math.hypot(Math.max(box.x - x, x - box.x - box.w, 0), Math.max(box.y - y, y - box.y - box.h, 0));
      expect(box.x, model).toBeGreaterThan(left);
      expect(box.y, model).toBeGreaterThan(top);
      expect(box.x + box.w, model).toBeLessThan(width - right);
      expect(box.y + box.h, model).toBeLessThan(geometry.height - bottom);
      for (const { box: b } of labels) if (b !== box) expect(hit(box, b), model).toBe(false);
      for (const dot of dots) expect(distance(dot.x, dot.y), model).toBeGreaterThan(dot.r);
      expect(
        dots.some((d) => hit(box, dotBox(d.x, d.y, d.r))),
        model,
      ).toBe(false);
      for (const slot of geometry.slots) {
        for (const ray of [slot.metric, slot.imperial]) {
          if (ray) expect(hit(box, captionBox(ray)), model).toBe(false);
          if (ray && leader) expect(segmentHits(leader, captionBox(ray)), model).toBe(false);
        }
      }
      if (leader)
        for (const other of labels)
          if (other.leader)
            expect(straddles(leader, other.leader) && straddles(other.leader, leader), model).toBe(false);
      const main = dots.find((d) => d.model === model);
      if (!main) throw new Error(`Missing dot for ${model}`);
      if (
        distance(main.x, main.y) > 16 &&
        (!leader || Math.hypot(leader.x1 - main.x, leader.y1 - main.y) > 8 || distance(leader.x2, leader.y2) > 8)
      )
        detached.push(model);
    }
    expect(detached).toEqual([]);
    expect(leaderTouches(labels)).toEqual([]);
    expectLeadersOffOutlines(chartLayout(models));
  }

  function expectLeadersOffOutlines({ labels, dots }: ReturnType<typeof chartLayout>) {
    for (const { leader, model } of labels) {
      if (!leader) continue;
      const source = dots.find((d) => d.model === model);
      if (!source) throw new Error("Missing source dot");
      const dx = leader.x2 - leader.x1;
      const dy = leader.y2 - leader.y1;
      for (const d of dots) {
        if (source.x === d.x && source.y === d.y) continue;
        if (d.c === "ultralight") {
          // A square: its painted outline is the box grown by half the 2-unit stroke.
          expect(
            segmentHits(leader, { x: d.x - d.r - 1, y: d.y - d.r - 1, w: 2 * d.r + 2, h: 2 * d.r + 2 }, 0),
            `${model} crosses ${d.model}`,
          ).toBe(false);
          continue;
        }
        const t = Math.max(0, Math.min(1, ((d.x - leader.x1) * dx + (d.y - leader.y1) * dy) / (dx * dx + dy * dy)));
        // Clear of the painted outline: half of listing.css's stroke lies outside the radius (3 units for a packable
        // ring, 2 for the others).
        expect(
          Math.hypot(leader.x1 + t * dx - d.x, leader.y1 + t * dy - d.y),
          `${model} crosses ${d.model}`,
        ).toBeGreaterThan(d.r + (d.c === "packable" ? 1.5 : 1));
      }
    }
  }

  it("keeps every name connected when a five-version mark spans a shared weight row", () => {
    const models = bags([
      ...CROWDED_BAND.map((row): (typeof CROWDED_BAND)[number] =>
        row[1] === "bag-10" ? [row[0], row[1], [1180, 1230, 1240, 1320, 1440].map((g) => [22, g]), true] : row,
      ),
      [
        "Example Travel Pack",
        "range-pack",
        [
          [22, 1300],
          [22, 1350],
          [22, 1420],
        ],
        true,
      ],
      ["Test City Backpack", "same-pack", [[24, 1300]], true],
      ["Example Daypack", "day-pack", [[25, 1300]], true],
      ["Sample City Backpack", "sample-pack", [[24, 1300]], true],
      ["Example Carry Bag", "example-pack", [[26.6, 1300]], true],
      ["Left Daypack", "left-pack", [[17, 900]], true],
      ["Right Daypack", "right-pack", [[17.1, 902]], true],
    ]);
    expectPlacedClear(models);
    // The search that rescues the names still moves two lone dots apart.
    const { dots } = chartLayout(models);
    const [left, right] = ["left-pack", "right-pack"].map((slug) => dots.find((dot) => dot.model === slug));
    if (!left || !right) throw new Error("Missing pair");
    expect(Math.hypot(right.x - left.x, right.y - left.y)).toBeGreaterThan(left.r + right.r);
  });

  it("keeps every name on the chart, clear of dots, captions and other names", () => {
    expectPlacedClear(all);
  });

  it("keeps every mark at its measured position when splitting would lose names", () => {
    const sides = [{ left: "bag-04", right: "bag-20", note: "This order leaves no room for all 32 names." }];
    const { labels, dots, geometry } = chartLayout(all, undefined, sides);
    expect(labels.map((l) => l.text)).toEqual(all.map((m) => m.name));
    for (const model of all)
      for (const build of model.builds)
        expect(dots).toContainEqual(
          expect.objectContaining({
            model: model.slug,
            x: geometry.x(build.capacityLitres),
            y: geometry.y(build.weightGrams),
          }),
        );
  });

  // bag-04's dot sits 2.2 units above bag-20's, the closest pair in the band.
  it("keeps leaders off the painted stroke of a packable ring overlapping their own dot", () => {
    expectStillOverlapping(chartLayout(bags(grouped, "bag-20")));
    expectPlacedClear(bags(grouped, "bag-20"));
  });

  it("keeps leaders off the painted outline of an ultralight square overlapping their own dot", () => {
    const layout = chartLayout(bags(grouped, undefined, "bag-04"));
    expectStillOverlapping(layout);
    expectLeadersOffOutlines(layout);
    expect([0, grouped.length]).toContain(layout.labels.length);
  });

  it("keeps the table rather than run a leader across a packable ring", () => {
    // With bag-04 a ring, bag-20's name has no route clear of it, so the chart places all names or none.
    const layout = chartLayout(bags(grouped, "bag-04"));
    expectStillOverlapping(layout);
    expectLeadersOffOutlines(layout);
    expect([0, grouped.length]).toContain(layout.labels.length);
  });

  it("keeps the 26 bags' layout with their three overlapping pairs moved apart", () => {
    expectPlacedClear(usual);
    // Moved apart, the pairs leave the usual passes no room, so the crowded round places these 26. The 48-name digests
    // below still hold layouts from before the crowded round.
    const digest = createHash("sha256")
      .update(JSON.stringify(chartLayout(usual).labels))
      .digest("hex");
    expect(digest).toBe("c30e0a7563839f29e689ff68bbeb728da802c2a44cee49263e9f3a3e777f3edd");
  });
});

describe("chartLayout, a chart the edge-in fallback places", () => {
  const base = CATALOGUE.models[0];
  const build = base?.builds[0];
  if (!base || !build) throw new Error("Missing fixture");
  // static-site.test.ts's 48 clustered names; the digests are the layouts from before the crowded round existed.
  it.each([
    [79, "5bd92d944ed046ae5edbef0c174199924fb293781cb8191dcdec41b91e6a0870"],
    [0, "26a5e2976ab6ca755c81409ab69d898fbb3401f4fa286f21e67bbb30d9720517"],
  ])("keeps the layout of 48 clustered names with a weight step of %i g", (step, digest) => {
    const models = Array.from({ length: 48 }, (_, i) => ({
      ...base,
      slug: `model-${i}`,
      name: `Example Pack ${i}`,
      builds: [
        { ...build, slug: `version-${i}`, capacityLitres: 20 + (i % 11), weightGrams: 1100 + ((i * step) % 401) },
      ],
    }));
    const { labels } = chartLayout(models);
    expect(labels).toHaveLength(48);
    expect(createHash("sha256").update(JSON.stringify(labels)).digest("hex")).toBe(digest);
  });
});

describe("chartLayout, the slings chart's pointer lines", () => {
  const base = CATALOGUE.models[0];
  const build = base?.builds[0];
  if (!base || !build) throw new Error("Missing fixture");
  // The slings of 21 Dec 2026 (litres, grams of each build, from the exported catalogue) in their slugs' order, under
  // synthetic names of the same width class letter by letter. The fourth bag's line ran between the ninth bag's line
  // and its name.
  const SLINGS: [string, [number, number][]][] = [
    [
      "Xxxx Xllxx Xlxx",
      [
        [4.5, 550],
        [4.5, 570],
        [4.5, 590],
      ],
    ],
    [
      "Xxx Xllxx 9 Mxx",
      [
        [6, 458],
        [6, 503],
        [6, 481],
      ],
    ],
    ["Xllxx Xxx 9", [[13.5, 590]]],
    ["Mxmxxxxm Xllxx", [[2, 275]]],
    ["Xxxxxxlxlx Xllxx", [[4, 360]]],
    ["Xlxxx Xllxx 9X", [[1, 176]]],
    ["Xlxxx Xllxx 9X", [[3, 267]]],
    ["Xxxxxxxlxx Xllxx 9X", [[4, 408]]],
    ["X9X Xllxx 9.9", [[2.5, 227]]],
    [
      "Xxxxl Xllxx 9X X9",
      [
        [6, 460],
        [6, 488],
      ],
    ],
    [
      "Xxxlxxxx-X99 Xllxx Xxx X",
      [
        [3, 280],
        [3, 350],
      ],
    ],
  ];
  const models = SLINGS.map(([name, builds], i) => ({
    ...base,
    buildClass: "structured" as const,
    name,
    slug: `sling-${String(i).padStart(2, "0")}`,
    builds: builds.map(([capacityLitres, weightGrams], j) => ({
      ...build,
      slug: `sling-${i}-${j}`,
      capacityLitres,
      weightGrams,
    })),
  }));

  it("runs no name's leader across another name's pointer, its line on to the name", () => {
    const { labels, dots } = chartLayout(models, "compact");
    expect(labels.map((l) => l.text)).toEqual(models.map((m) => m.name));
    expect(labels[3]?.leader).toBeTruthy();
    const main = labels.map((l) => dots.find((d) => d.model === l.model) ?? { y: Number.NaN });
    expect(pointerCrossings(labels, main)).toEqual([]);
    expect(leaderTouches(labels)).toEqual([]);
  });
});

describe("chartLayout, two bags' marks at one point", () => {
  const base = CATALOGUE.models[0];
  const build = base?.builds[0];
  if (!base || !build) throw new Error("Missing fixture");
  type BuildClass = (typeof base)["buildClass"];
  type Size = (typeof build)["dimensionsMm"];
  const same = build.dimensionsMm;
  const bigger = { height: 215, width: 305, depth: 100 };
  const smaller = { height: 200, width: 290, depth: 100 };
  const pair = (one: BuildClass, two: BuildClass, grams: readonly [number, number], sizes: readonly [Size, Size]) =>
    [
      ["Example Sling One", "pack-a", one, grams[0], sizes[0]],
      ["Example Sling Two", "pack-b", two, grams[1], sizes[1]],
      ["Example Pack Far", "pack-c", "structured", 1400, same],
    ].map(([name, slug, buildClass, weightGrams, dimensionsMm]) => ({
      ...base,
      name: name as string,
      slug: slug as string,
      buildClass: buildClass as BuildClass,
      builds: [
        {
          ...build,
          slug: `${slug}-0`,
          capacityLitres: slug === "pack-c" ? 30 : 22,
          weightGrams: weightGrams as number,
          dimensionsMm: dimensionsMm as Size,
        },
      ],
    }));
  /** Half the painted mark's width: the radius plus the half of listing.css's stroke that lies outside it. */
  const extent = (d: { r: number; c: BuildClass }) => d.r + (d.c === "packable" ? 1.5 : 1);

  it.each([
    ["two dots", "structured", "structured", [458, 458], [same, same], "pack-a"],
    ["a dot and a ring", "structured", "packable", [458, 458], [same, same], "pack-a"],
    ["a square and a dot", "ultralight", "structured", [458, 458], [same, same], "pack-a"],
    ["two dots at 458 and 460 g", "structured", "structured", [458, 460], [same, same], "pack-a"],
    // The smaller bag by outer size (height x width x depth) goes left, even when it is the heavier one.
    ["the smaller bag left of the bigger", "structured", "structured", [458, 458], [bigger, smaller], "pack-b"],
    ["the smaller, heavier bag left", "structured", "structured", [458, 460], [bigger, smaller], "pack-b"],
    // Without both sizes, or with equal ones, the lighter bag goes left, then the slug decides.
    ["the lighter bag left when one size is missing", "structured", "structured", [458, 460], [bigger, null], "pack-a"],
    ["the lighter bag left at equal sizes", "structured", "structured", [460, 458], [same, same], "pack-b"],
  ] as const)(
    "%s: moves both apart sideways until their marks show whole, each name beside its own",
    (_, one, two, grams, sizes, leftModel) => {
      const models = pair(one, two, grams, sizes);
      const { dots, labels, geometry: g } = chartLayout(models);
      const a = dots.find((d) => d.model === "pack-a");
      const b = dots.find((d) => d.model === "pack-b");
      if (!a || !b) throw new Error("Missing dot");
      // Sideways only, in opposite directions about the shared volume, by no more than the marks need.
      expect(a.y).toBe(g.y(grams[0]));
      expect(b.y).toBe(g.y(grams[1]));
      const [left, right] = leftModel === "pack-a" ? [a, b] : [b, a];
      expect(left.x).toBeLessThan(g.x(22));
      expect(right.x).toBeGreaterThan(g.x(22));
      expect(Math.abs(g.x(22) - left.x - (right.x - g.x(22)))).toBeLessThanOrEqual(0.1);
      const reach = extent(a) + extent(b);
      expect(right.x - left.x).toBeLessThanOrEqual(reach + 0.2);
      // Fully visible, painted outline included: a square's outline is a box, so it needs the whole reach across.
      if (a.c === "ultralight" || b.c === "ultralight") expect(right.x - left.x).toBeGreaterThanOrEqual(reach);
      else expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThanOrEqual(reach);
      // The far bag keeps its place.
      const far = dots.find((d) => d.model === "pack-c");
      expect(far && [far.x, far.y]).toEqual([g.x(30), g.y(1400)]);
      // Each name is placed against its own dot where it now sits: nearer its own dot than the other one.
      expect(labels.map((l) => l.model)).toEqual(["pack-a", "pack-b", "pack-c"]);
      for (const [own, other] of [
        [a, b],
        [b, a],
      ] as const) {
        const label = labels.find((l) => l.model === own.model);
        if (!label) throw new Error("Missing label");
        const near = (d: { x: number; y: number }) => {
          const { box, leader } = label;
          const from = leader ? { x: leader.x1, y: leader.y1 } : null;
          const toBox = Math.hypot(
            Math.max(box.x - d.x, d.x - box.x - box.w, 0),
            Math.max(box.y - d.y, d.y - box.y - box.h, 0),
          );
          return from ? Math.hypot(from.x - d.x, from.y - d.y) : toBox;
        };
        expect(near(own), own.model).toBeLessThan(near(other));
        if (label.leader)
          expect(Math.hypot(label.leader.x1 - own.x, label.leader.y1 - own.y)).toBeLessThanOrEqual(own.r + 2);
      }
      // The same places in either listing order.
      expect(chartLayout(models.toReversed()).dots.toReversed()).toEqual(dots);
    },
  );
});

describe("chartLayout, moving overlapping marks apart safely", () => {
  const base = CATALOGUE.models[0];
  const build = base?.builds[0];
  if (!base || !build) throw new Error("Missing fixture");
  type BuildClass = (typeof base)["buildClass"];
  type Size = (typeof build)["dimensionsMm"];
  type Bag = [slug: string, builds: [litres: number, grams: number, size?: Size][], buildClass?: BuildClass];
  const bags = (rows: Bag[]) =>
    rows.map(([slug, builds, buildClass = "structured"]) => ({
      ...base,
      name: `Example ${slug}`,
      slug,
      buildClass,
      builds: builds.map(([capacityLitres, weightGrams, size], i) => ({
        ...build,
        slug: `${slug}-${i}`,
        capacityLitres,
        weightGrams,
        dimensionsMm: size === undefined ? build.dimensionsMm : size,
      })),
    }));
  type Placed = ReturnType<typeof chartLayout>["dots"][number];
  const extent = (d: Placed) => d.r + (d.c === "packable" ? 1.5 : 1);
  /** Whether two marks' painted shapes overlap: a circle, or an ultralight square, grown by half its stroke. */
  const covers = (a: Placed, b: Placed) => {
    const [ea, eb] = [extent(a), extent(b)];
    const [dx, dy] = [Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
    const [sa, sb] = [a.c === "ultralight", b.c === "ultralight"];
    if (sa && sb) return dx < ea + eb - 1e-6 && dy < ea + eb - 1e-6;
    if (!sa && !sb) return Math.hypot(dx, dy) < ea + eb - 1e-6;
    const [box, round] = sa ? [ea, eb] : [eb, ea];
    return Math.hypot(Math.max(dx - box, 0), Math.max(dy - box, 0)) < round - 1e-6;
  };
  const unmoved = ({ dots, geometry: g }: ReturnType<typeof chartLayout>, models: ReturnType<typeof bags>) =>
    models.flatMap((m) =>
      m.builds.map((b) =>
        dots.some((d) => d.model === m.slug && d.x === g.x(b.capacityLitres) && d.y === g.y(b.weightGrams)),
      ),
    );

  it.each([
    // A small dot (a bag's other build, not its lightest) beside a packable ring, whose painted outline is the wider:
    // the small dot sits left at the left edge, right at the right edge, so the ring is not the outermost centre.
    ["left", 5.5, [200, 150, 100], [400, 300, 200]],
    ["right", 99.5, [400, 300, 200], [200, 150, 100]],
  ] as const)(
    "keeps a small dot and a ring at the plot's %s edge inside the plot",
    (_, litres, smallSize, ringSize) => {
      const size = ([height, width, depth]: readonly [number, number, number]) => ({ height, width, depth });
      const far = litres < 50 ? 99 : 5;
      const models = bags([
        [
          "pack-a",
          [
            [far, 850],
            [litres, 923, size(smallSize)],
          ],
        ],
        ["pack-b", [[litres, 900, size(ringSize)]], "packable"],
        ["pack-c", [[50, 1500]]],
      ]);
      const layout = chartLayout(models);
      const small = layout.dots.find((d) => d.model === "pack-a" && d.r < 6);
      const ring = layout.dots.find((d) => d.model === "pack-b");
      if (!small || !ring) throw new Error("Missing dot");
      // The two marks start overlapping, so the rule is in play.
      const g = layout.geometry;
      expect(Math.abs(g.y(923) - g.y(900))).toBeLessThan(extent(small) + extent(ring));
      for (const d of layout.dots) {
        expect(d.x - extent(d), d.model).toBeGreaterThanOrEqual(CHART_SIZE.left);
        expect(d.x + extent(d), d.model).toBeLessThanOrEqual(CHART_SIZE.width - CHART_SIZE.right);
      }
      expect(covers(small, ring)).toBe(false);
    },
  );

  it("moves a pair at the plot's left edge inward, so both marks stay inside the plot", () => {
    const models = bags([
      ["pack-a", [[5.5, 900]]],
      ["pack-b", [[5.5, 900]]],
      ["pack-c", [[45, 1400]]],
    ]);
    const layout = chartLayout(models);
    const [a, b] = ["pack-a", "pack-b"].map((slug) => layout.dots.find((d) => d.model === slug));
    if (!a || !b) throw new Error("Missing dot");
    for (const d of layout.dots) {
      expect(d.x - extent(d), d.model).toBeGreaterThanOrEqual(CHART_SIZE.left);
      expect(d.x + extent(d), d.model).toBeLessThanOrEqual(CHART_SIZE.width - CHART_SIZE.right);
    }
    expect(covers(a, b)).toBe(false);
    expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(extent(a) + extent(b) + 0.2);
  });

  it("leaves a pair in place when moving it apart would cover a third bag's mark", () => {
    const models = bags([
      ["pack-a", [[22, 900]]],
      ["pack-b", [[22, 900]]],
      ["pack-c", [[22.3, 900]]],
      ["pack-d", [[30, 1400]]],
    ]);
    const layout = chartLayout(models);
    expect(unmoved(layout, models)).toEqual([true, true, true, true]);
  });

  it("moves no mark of a bag whose marks at one volume cover two other bags, so its marks keep to their bar", () => {
    const big = { height: 500, width: 330, depth: 230 };
    const small = { height: 400, width: 250, depth: 150 };
    const models = bags([
      [
        "pack-a",
        [
          [22, 900, big],
          [22, 1300, small],
        ],
      ],
      ["pack-b", [[22, 900, small]]],
      ["pack-c", [[22, 1300, big]]],
      ["pack-d", [[30, 1500]]],
    ]);
    const layout = chartLayout(models);
    expect(unmoved(layout, models)).toEqual([true, true, true, true, true]);
    const bar = layout.bars.find((b) => b.model === "pack-a");
    expect(bar && bar.x + bar.width / 2).toBe(layout.geometry.x(22));
  });

  it("leaves a pair in place when moving it apart would cover another build of either bag", () => {
    const models = bags([
      [
        "pack-a",
        [
          [21.7, 900],
          [22, 900],
        ],
      ],
      ["pack-b", [[22, 900]]],
      ["pack-c", [[30, 1400]]],
    ]);
    expect(unmoved(chartLayout(models), models)).toEqual([true, true, true, true]);
  });

  it("leaves a pair in place where one bag has another build at that volume", () => {
    // Only pack-a's heavier, bigger build covers pack-b's mark.
    const models = bags([
      [
        "pack-a",
        [
          [22, 900, { height: 400, width: 250, depth: 150 }],
          [22, 1300, { height: 500, width: 330, depth: 230 }],
        ],
      ],
      ["pack-b", [[22, 1300, { height: 450, width: 300, depth: 200 }]]],
      ["pack-c", [[30, 1500]]],
    ]);
    const layout = chartLayout(models);
    expect(unmoved(layout, models)).toEqual([true, true, true, true]);
    const bar = layout.bars.find((b) => b.model === "pack-a");
    expect(bar && bar.x + bar.width / 2).toBe(layout.geometry.x(22));
  });

  it("moves a dot and a square apart only as far as their real shapes need", () => {
    // About 10 units apart in height: the square's corner leaves the dot room to sit nearer than a box's width.
    const models = bags([
      ["pack-a", [[22, 900]], "ultralight"],
      ["pack-b", [[22, 920]]],
      ["pack-c", [[30, 1400]]],
    ]);
    const { dots } = chartLayout(models);
    const [a, b] = ["pack-a", "pack-b"].map((slug) => dots.find((d) => d.model === slug));
    if (!a || !b) throw new Error("Missing dot");
    expect(Math.abs(a.y - b.y)).toBeGreaterThan(extent(a));
    expect(covers(a, b)).toBe(false);
    const corner = Math.abs(a.y - b.y) - extent(a);
    const needed = extent(a) + Math.sqrt(extent(b) ** 2 - corner ** 2);
    expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(needed + 0.2);
  });

  describe("PAIR_SIDES", () => {
    const models = bags([
      ["pack-a", [[22, 900, { height: 500, width: 330, depth: 230 }]]],
      ["pack-b", [[22, 900, { height: 400, width: 250, depth: 150 }]]],
      ["pack-c", [[30, 1400]]],
    ]);
    const sideOf = (layout: ReturnType<typeof chartLayout>) => {
      const [a, b] = ["pack-a", "pack-b"].map((slug) => layout.dots.find((d) => d.model === slug));
      if (!a || !b) throw new Error("Missing dot");
      return a.x < b.x ? ["pack-a", "pack-b"] : ["pack-b", "pack-a"];
    };

    it("ships empty: the outer size rule decides every pair", () => {
      expect(PAIR_SIDES).toEqual([]);
      expect(sideOf(chartLayout(models))).toEqual(["pack-b", "pack-a"]);
    });

    it("puts an entry's left bag on the left, against the outer size rule", () => {
      const sides = [{ left: "pack-a", right: "pack-b", note: "Synthetic: the first bag reads smaller in person." }];
      expect(sideOf(chartLayout(models, undefined, sides))).toEqual(["pack-a", "pack-b"]);
    });

    it("changes nothing for an entry naming a pair whose marks no longer overlap", () => {
      const sides = [{ left: "pack-c", right: "pack-a", note: "Synthetic: a pair that has since moved apart." }];
      const { dots, bars, labels } = chartLayout(models, undefined, sides);
      expect({ dots, bars, labels }).toEqual(
        (({ dots, bars, labels }) => ({ dots, bars, labels }))(chartLayout(models)),
      );
    });

    it("stops the build on an entry with no note, one bag on both sides, or a pair listed twice", () => {
      for (const sides of [
        [{ left: "pack-a", right: "pack-b", note: " " }],
        [{ left: "pack-a", right: "pack-a", note: "Synthetic." }],
        [
          { left: "pack-a", right: "pack-b", note: "Synthetic." },
          { left: "pack-b", right: "pack-a", note: "Synthetic." },
        ],
      ])
        expect(() => chartLayout(models, undefined, sides)).toThrow(/PAIR_SIDES/);
    });
  });
});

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

describe("detached", () => {
  const box = { x: 100, y: 100, w: 80, h: 21 };
  const near = { x: 84, y: 110 };
  const far = { x: 70, y: 110 };
  const line = (x1: number, x2: number) => ({ x1, y1: 110, x2, y2: 110 });

  it("accepts a name up to 16 units from its dot, whatever its leader", () => {
    expect(detached(near, box, null)).toBe(false);
    expect(detached(near, box, line(96, 98))).toBe(false);
    expect(detached({ x: 83.9, y: 110 }, box, null)).toBe(true);
    // The distance is to the nearest corner, not to each side: 12 across and 12 up is 17 away.
    expect(detached({ x: 88, y: 88 }, box, null)).toBe(true);
  });

  it("needs a farther name's leader to start within 8 units of the dot and end within 8 of the box", () => {
    expect(detached(far, box, line(78, 92))).toBe(false);
    expect(detached(far, box, line(78.1, 92))).toBe(true);
    expect(detached(far, box, line(78, 91.9))).toBe(true);
  });
});

describe("placeNames", () => {
  const geometry = chartGeometry(points);
  const left = { x: 75, y: 140, r: 6 };
  const right = { x: 820, y: 140, r: 6 };
  const names = [
    { model: "travel", text: "CIVIC Travel Bag 26L", dot: left },
    { model: "light", text: "Superlite Backpack 34L", dot: right },
    { model: "hugger", text: "Weigh Lighter Hugger 30L", dot: left },
  ];

  it("keeps complete names inside both edges and separates names sharing a dot", () => {
    const labels = placeNames(names, [left, right], [], geometry);
    expect(labels?.map((l) => l.text)).toEqual(names.map((n) => n.text));
    for (const { box } of labels ?? []) {
      expect(box.x).toBeGreaterThan(CHART_SIZE.left);
      expect(box.x + box.w).toBeLessThan(CHART_SIZE.width - CHART_SIZE.right);
      expect(box.y).toBeGreaterThan(CHART_SIZE.top);
      expect(box.y + box.h).toBeLessThan(geometry.height - CHART_SIZE.bottom);
      for (const { box: other } of labels ?? []) {
        if (box !== other)
          expect(
            box.x + box.w <= other.x ||
              other.x + other.w <= box.x ||
              box.y + box.h <= other.y ||
              other.y + other.h <= box.y,
          ).toBe(true);
      }
    }
  });

  it("avoids secondary dots and range bars as well as the named dot", () => {
    const small = { x: 145, y: left.y, r: 3.2 };
    const bar = { x: 185, y: 110, width: 11, height: 60, rx: 5.5, litres: 20, lightestGrams: 700, heaviestGrams: 800 };
    const byDot = placeNames(names.slice(0, 1), [left, small], [], geometry)?.[0];
    const byBar = placeNames(names.slice(0, 1), [left], [bar], geometry)?.[0];
    if (!byDot || !byBar) throw new Error("expected a placed name beside each obstacle");
    const { box } = byBar;
    expect(box.x >= bar.x + bar.width || box.y + box.h <= bar.y || box.y >= bar.y + bar.height).toBe(true);
    expect(
      byDot.box.x >= small.x + small.r ||
        byDot.box.y + byDot.box.h <= small.y - small.r ||
        byDot.box.y >= small.y + small.r,
    ).toBe(true);
  });

  it("keeps every name clear of the other names' leader lines in a tight cluster", () => {
    const named = (
      [
        ["Pack XXXXXXX", 471, 309],
        ["Pack XXXXXX", 471, 320],
        ["Pack XXX", 471, 310],
        ["Pack XXXX", 465, 316],
      ] as const
    ).map(([text, x, y], i) => ({ model: `m${i}`, text, dot: { x, y, r: 6 } }));
    const cluster = named.map((n) => n.dot);
    const labels = placeNames(named, cluster, [], geometry);
    if (!labels) throw new Error("expected the cluster's names placed");
    expect(labels.filter((label) => label.leader).length).toBeGreaterThan(1);
    expect(leaderTouches(labels)).toEqual([]);
  });

  it("places a name beside another bag's leader when it clears the drawn line, not just the line's box", () => {
    const named = (
      [
        ["Pack XXX", 328, 309],
        ["Pack XXXXX", 328, 313],
        ["Pack ", 329, 291],
        ["Pack ", 327, 304],
      ] as const
    ).map(([text, x, y], i) => ({ model: `m${i}`, text, dot: { x, y, r: 6 } }));
    const labels = placeNames(
      named,
      named.map((n) => n.dot),
      [],
      geometry,
    );
    if (!labels) throw new Error("expected the names placed");
    expect(labels.map((l) => [l.x, l.y])).toEqual([
      [315, 313],
      [341, 317],
      [342, 295],
      [314, 290],
    ]);
    expect(leaderTouches(labels)).toEqual([]);
  });

  it("keeps another leader out of the whole gap between a capped leader and its name", () => {
    // The fourth name's leader stops 8.5 units short of its name; a line running 2 units on still left room past it.
    const named = (
      [
        ["Pack XXXXXXX", 210, 213],
        ["Pack X", 211, 243],
        ["Pack XXXXX", 214, 223],
        ["Pack XXX", 236, 233],
        ["Pack XXXXX", 259, 224],
        ["Pack XXXXXXXXX", 256, 225],
      ] as const
    ).map(([text, x, y], i) => ({ model: `m${i}`, text, dot: { x, y, r: 6 } }));
    const labels = placeNames(
      named,
      named.map((n) => n.dot),
      [],
      geometry,
    );
    if (!labels) throw new Error("expected the names placed");
    expect(labels[3]?.leader).toBeTruthy();
    expect(
      pointerCrossings(
        labels,
        named.map((n) => n.dot),
      ),
    ).toEqual([]);
    expect(leaderTouches(labels)).toEqual([]);
  });

  it("keeps the names of two marks drawn over each other in separate rows", () => {
    // Two bags at one volume 1.3 units apart, each with lighter builds above it, as on a slings chart.
    const lower = { x: 400, y: 183, r: 6 };
    const upper = { x: 400, y: 181.7, r: 6 };
    const pair = [
      { model: "day", text: "Example Day Sling 4 Max", dot: lower },
      { model: "city", text: "Sample City Sling 6L v2", dot: upper },
    ];
    const others = [167.5, 152.6, 162.7].map((y) => ({ x: 400, y, r: 3.2 }));
    const labels = placeNames(pair, [lower, upper, ...others], [], geometry);
    if (!labels) throw new Error("expected both names placed");
    const [a, b] = labels.map((l) => l.box);
    if (!a || !b) throw new Error("expected two boxes");
    expect(a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
  });

  it("gives a name placed away from its mark a leader that starts at the mark", () => {
    // Two bags at one volume drawn over each other with lighter builds above, and a third bag down to the left, as
    // on a slings chart. The lower bag's name sits up and to the left, clear of the upper bag's dot.
    const lower = { x: 393.7, y: 182.9, r: 6 };
    const upper = { x: 393.7, y: 181.6, r: 6 };
    const third = { x: 283.1, y: 216.6, r: 6 };
    const named = [
      { model: "day", text: "Bay Sling 4 Max", dot: lower },
      { model: "every", text: "Sample Sling 4L X", dot: third },
      { model: "city", text: "Town Sling 6L V2", dot: upper },
    ];
    const lighter = [
      { x: 393.7, y: 167.5, r: 3.2 },
      { x: 393.7, y: 152.6, r: 3.2 },
      { x: 393.7, y: 162.7, r: 3.2 },
    ];
    const labels = placeNames(named, [...named.map((n) => n.dot), ...lighter], [], geometry);
    if (!labels) throw new Error("expected the names placed");
    for (const [i, { box, leader }] of labels.entries()) {
      const { dot } = named[i] as (typeof named)[number];
      const gap = Math.hypot(
        Math.max(box.x - dot.x, dot.x - box.x - box.w, 0),
        Math.max(box.y - dot.y, dot.y - box.y - box.h, 0),
      );
      if (gap <= 16) continue;
      expect(leader, named[i]?.text).toBeTruthy();
      if (leader) expect(Math.hypot(leader.x1 - dot.x, leader.y1 - dot.y), named[i]?.text).toBeLessThanOrEqual(8);
    }
  });

  it("keeps a name clear of a caption's place where the line is drawn without its caption", () => {
    // A light, large bag by the right edge: its own mark stands where the 20 g/L caption would go.
    const g = chartGeometry([
      { x: 20, y: 1000 },
      { x: 44.5, y: 920 },
    ]);
    const line = g.slots.map((s) => s.metric).find((ray) => ray?.rate === 20);
    if (!line) throw new Error("expected a 20 g/L line");
    expect(line.captioned).toBe(false);
    const dot = { x: g.x(44.5), y: g.y(920), r: 6 };
    const [label] = placeNames([{ model: "large", text: "Sample Bag 3", dot }], [dot], [], g) ?? [];
    if (!label) throw new Error("expected the name placed");
    expect(hit(label.box, captionBox(line))).toBe(false);
  });

  it("reserves the same places for tied names in either listing order", () => {
    const tied = names.map((n) => ({ ...n, text: "Travel Pack", dot: left }));
    const forward = placeNames(tied, [left], [], geometry);
    expect(forward).toHaveLength(3);
    expect(placeNames(tied.toReversed(), [left], [], geometry)?.reverse()).toEqual(forward);
  });
});

describe("chartGeometry, imperial", () => {
  const g = chartGeometry([
    { x: 22, y: 520 },
    { x: 34, y: 1480 },
  ]);

  it("gives pound ticks every half pound inside the gram domain, placed at their weight in grams", () => {
    expect(g.yTicksLb.map((t) => t.label)).toEqual([
      "1.0\u202flb",
      "1.5\u202flb",
      "2.0\u202flb",
      "2.5\u202flb",
      "3.0\u202flb",
      "3.5\u202flb",
    ]);
    expect(g.yTicksLb[0]?.at).toBe(g.y(453.59237));
  });

  it("labels its lines with v29's own round litres-per-pound set, never a converted metric value", () => {
    expect(IMPERIAL_RATES).toEqual([7, 8, 9, 10, 11, 12, 15, 20, 30]);
    const labels = linesOf(g, "imperial").map((r) => r.label);
    expect(labels).toContain("7\u202fL/lb");
    expect(labels).not.toContain("7.6\u202fL/lb");
    expect(labels).not.toContain("30.2\u202fL/lb");
  });
});

const PLOTS: readonly (readonly { x: number; y: number }[])[] = [
  [
    { x: 14, y: 450 },
    { x: 22, y: 520 },
    { x: 26, y: 1180 },
    { x: 34, y: 1480 },
  ],
  points,
  [
    { x: 20, y: 700 },
    { x: 30, y: 1100 },
  ],
];

describe("chartGeometry, round reference values in each unit (F-3)", () => {
  it("gives the listed eleven metric and nine imperial slots, the first resting on the first imperial line", () => {
    // The lightest mark, 12 g/L, sits under both lists' lightest lines, so each unit adds one line below it. The added
    // 40 L/lb shares the 15 g/L slot and takes the imperial lines' end colour, 30 L/lb's.
    const g = chartGeometry([
      { x: 5, y: 60 },
      { x: 60, y: 3000 },
    ]);
    expect(g.slots.map((s) => s.metric?.rate)).toEqual([...METRIC_RATES, 10]);
    expect(g.slots.map((s) => s.imperial?.rate)).toEqual([undefined, ...IMPERIAL_RATES, 40, undefined]);
    expect(g.slots[0]?.angle.imperial).toBe(g.slots[1]?.angle.imperial);
    expect(g.slots[11]?.angle.imperial).toBe(g.slots[10]?.angle.imperial);
    expect(g.slots.map((s) => s.className)).toEqual([
      ...METRIC_RATES.slice(0, -1).map((rate) => `r${rate}`),
      "r15 i20",
      "r15",
    ]);
  });
});

describe("chartGeometry, lines above 60 g/L (D417)", () => {
  // Backpacks as listed on 17 Dec 2026: three builds at 60.0, 61.0 and 62.6 g/L, with the lightest near 17 g/L.
  const heavy = chartGeometry([
    { x: 16, y: 960 },
    { x: 20, y: 1220 },
    { x: 31, y: 1940 },
    { x: 30, y: 520 },
  ]);

  it("draws 65 g/L above the heaviest bags when the plot reaches it, in its own colour", () => {
    expect(linesOf(heavy, "metric").map((r) => r.rate)).toEqual([65, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15]);
    expect(heavy.slots.slice(0, 2).map((s) => s.className)).toEqual(["r65", "r60"]);
  });

  it("does not draw it where the plot stays below it", () => {
    const light = chartGeometry([
      { x: 31, y: 600 },
      { x: 38, y: 1100 },
    ]);
    const rates = linesOf(light, "metric").map((r) => r.rate);
    expect(rates).not.toContain(65);
  });

  it("adds no imperial line: 7 L/lb (64.8 g/L) already sits above every bag, and the new slot rests on it", () => {
    expect(linesOf(heavy, "imperial").map((r) => r.rate)).toEqual([7, 8, 9, 10, 11, 12, 15, 20, 30]);
    const [sixtyFive, sixty] = heavy.slots;
    expect(sixtyFive?.imperial).toBeNull();
    expect(sixty?.imperial?.rate).toBe(7);
    expect(sixtyFive?.angle.imperial).toBe(sixty?.angle.imperial);
  });

  it("keeps every line caption clear of every dot, in either unit, at the grown height too", () => {
    // The Errant Pro X-Pac 30L sits just under the 65 g/L line's top end on /backpacks (534 units high).
    const bags = [
      { x: 16, y: 960 },
      { x: 31, y: 1940 },
      { x: 36, y: 880 },
      { x: 30, y: 520 },
    ];
    for (const height of [470, 534]) {
      const g = chartGeometry(bags, height);
      const dots = bags.map((p) => ({ x: g.x(p.x) - 8, y: g.y(p.y) - 8, w: 16, h: 16 }));
      for (const unit of ["metric", "imperial"] as const) {
        for (const r of linesOf(g, unit)) {
          const box = { x: r.lx - (r.anchor === "end" ? 55 : 0), y: r.ly - 14, w: 55, h: 19 };
          for (const d of dots) {
            const clear = box.x >= d.x + d.w || d.x >= box.x + box.w || box.y >= d.y + d.h || d.y >= box.y + box.h;
            expect(clear, `${r.label} at height ${height}`).toBe(true);
          }
        }
      }
    }
  });

  it("keeps neighbouring lines at least 3 g/L apart in either unit", () => {
    for (const unit of ["metric", "imperial"] as const) {
      const gpl = linesOf(heavy, unit).map((r) => r.gramsPerLitre);
      for (let i = 1; i < gpl.length; i++)
        expect((gpl[i - 1] as number) - (gpl[i] as number)).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("chartGeometry, lines past the listed ones", () => {
  const ratesOf = (g: ReturnType<typeof chartGeometry>, unit: "metric" | "imperial") =>
    linesOf(g, unit).map((r) => r.rate);
  // Made-up marks: a 20 L bag at 80 g/L, heavier than 65 g/L and 7 L/lb (64.8 g/L), and a light one at 18 g/L.
  const heavy = [
    { x: 20, y: 1600 },
    { x: 25, y: 1200 },
    { x: 30, y: 540 },
  ];

  it("draws a line above a mark heavier than the listed lines, in each unit", () => {
    const g = chartGeometry(heavy);
    expect(ratesOf(g, "metric").slice(0, 5)).toEqual([85, 80, 75, 70, 65]);
    expect(ratesOf(g, "imperial").slice(0, 3)).toEqual([5, 6, 7]);
    for (const unit of ["metric", "imperial"] as const) expect(linesOf(g, unit)[0]?.gramsPerLitre).toBeGreaterThan(80);
  });

  it("draws a line below a mark lighter than the listed lines, in each unit", () => {
    const g = chartGeometry([...heavy, { x: 40, y: 480 }]);
    expect(ratesOf(g, "metric").at(-1)).toBe(10);
    expect(ratesOf(g, "imperial").at(-1)).toBe(40);
    for (const unit of ["metric", "imperial"] as const) expect(linesOf(g, unit).at(-1)?.gramsPerLitre).toBeLessThan(12);
  });

  it("adds nothing past the listed lines while they already reach past every mark", () => {
    const g = chartGeometry(PLOTS[0] ?? []);
    expect(g.slots.map((s) => s.metric?.rate)).toEqual([...METRIC_RATES]);
  });

  it("brackets dense pouches in both units while retaining compact axes", () => {
    const bag = CATALOGUE.models[1];
    if (!bag) throw new Error("missing single-build fixture");
    const models = (
      [
        [0.5, 200],
        [1, 180],
        [2, 300],
      ] as const
    ).map(([capacityLitres, weightGrams], index) => ({
      ...bag,
      category: "pouch" as const,
      slug: `zip-${index}`,
      name: `Zip ${index}`,
      builds: bag.builds.map((build) => ({ ...build, capacityLitres, weightGrams })),
    }));
    const g = chartLayout(models, "compact").geometry;
    const single = chartLayout(models.slice(0, 1), "compact").geometry;
    expect(single.yTicks.map((t) => t.label)).toEqual(["100\u202fg", "200\u202fg", "300\u202fg"]);
    expect(single.yTicksLb.map((t) => t.label)).toEqual(["0.25\u202flb", "0.50\u202flb"]);
    expect(g.yTicks.map((t) => t.label)).toEqual(["100\u202fg", "200\u202fg", "300\u202fg", "400\u202fg"]);
    expect(g.yTicksLb.map((t) => t.label)).toEqual(["0.25\u202flb", "0.50\u202flb", "0.75\u202flb"]);
    expect(ratesOf(g, "metric")).toEqual([560, 400, 280, 200, 140]);
    expect(ratesOf(g, "imperial")).toEqual([1, 2, 3, 4]);
    expect(g.xTicks.map((t) => t.value)).toEqual([0, 1, 2, 3]);
    expect(g.slots.filter((s) => s.imperial).map((s) => [s.metric?.rate, s.imperial?.rate, s.className])).toEqual([
      [400, 1, "r60"],
      [200, 2, "r50"],
      [140, 3, "r45"],
      [undefined, 4, "r40"],
    ]);
  });

  it("gives wash bags the pouches' quarter-pound axis, and slings the half-pound one", () => {
    const bag = CATALOGUE.models[1];
    if (!bag) throw new Error("missing single-build fixture");
    const pounds = (category: "dopp-kit" | "sling") => {
      const models = [
        [1.5, 160],
        [3, 240],
        [4, 380],
      ].map(([capacityLitres = 0, weightGrams = 0], index) => ({
        ...bag,
        category,
        slug: `fold-${index}`,
        name: `Fold ${index}`,
        builds: bag.builds.map((build) => ({ ...build, capacityLitres, weightGrams })),
      }));
      return chartLayout(models, "compact").geometry.yTicksLb.map((t) => t.label);
    };
    expect(pounds("dopp-kit")).toEqual(["0.25\u202flb", "0.50\u202flb", "0.75\u202flb", "1.00\u202flb"]);
    expect(pounds("sling")).toEqual(["0.5\u202flb", "1.0\u202flb"]);
  });

  it("draws a line lighter than a 13.8 g/L sling in both units", () => {
    const g = chartGeometry(
      [
        { x: 10, y: 138 },
        { x: 5, y: 300 },
      ],
      undefined,
      "compact",
    );
    expect(ratesOf(g, "metric")).toEqual([70, 50, 35, 25, 20, 15, 10]);
    expect(ratesOf(g, "imperial")).toEqual([7, 10, 15, 20, 30, 45]);
  });

  it("starts at zero for a small, light pouch and takes its lines from the same list as the slings", () => {
    // Volume and weight of the smallest, densest pouch and the largest one, then a pouch light enough to pass 0 g.
    const pouches = [
      { x: 0.3, y: 180 },
      { x: 2, y: 218 },
    ];
    const g = chartGeometry(pouches, undefined, "pouches");
    expect(g.xTicks.map((t) => t.value)).toEqual([0, 1, 2, 3]);
    expect(ratesOf(g, "metric")).toEqual([800, 560, 400, 280, 200, 140, 100]);
    const light = chartGeometry([...pouches, { x: 1, y: 40 }], undefined, "pouches");
    expect(light.yTicks[0]?.value).toBe(0);
  });

  // The slings and pouches of 21 Dec 2026 (litres, grams of each version).
  const SMALL_BAGS = {
    slings: [
      [1, 176],
      [1, 190],
      [1, 200],
      [2, 220],
      [2, 240],
      [2, 275],
      [2.5, 227],
      [3, 267],
      [3, 280],
      [3, 350],
      [4, 360],
      [4, 408],
      [4.5, 550],
      [4.5, 590],
      [5, 370],
      [6, 458],
      [6, 503],
      [9, 500],
      [13.5, 590],
    ],
    pouches: [
      [0.3, 180],
      [0.5, 83],
      [0.5, 108],
      [0.7, 210],
      [0.7, 230],
      [1, 147],
      [1, 194],
      [2, 218],
      [2, 300],
    ],
  };
  const small = (list: keyof typeof SMALL_BAGS) =>
    chartGeometry(
      SMALL_BAGS[list].map(([x = 0, y = 0]) => ({ x, y })),
      undefined,
      list === "slings" ? "compact" : "pouches",
    );

  it("draws one round line past the densest and the lightest small bag, and none further", () => {
    expect(ratesOf(small("slings"), "metric")).toEqual([280, 200, 140, 100, 70, 50, 35]);
    expect(ratesOf(small("slings"), "imperial")).toEqual([2, 3, 4, 5, 7, 10, 15]);
    expect(ratesOf(small("pouches"), "metric")).toEqual([800, 560, 400, 280, 200, 140, 100]);
    // Whole litres per pound go no denser than 1 L/lb (454 g/L).
    expect(ratesOf(small("pouches"), "imperial")).toEqual([1, 2, 3, 4, 5]);
  });

  it("fans the small bags' lines evenly: the widest step between two is under 1.75 times the narrowest", () => {
    for (const [list, unit] of [
      ["slings", "metric"],
      ["slings", "imperial"],
      ["pouches", "metric"],
    ] as const) {
      const angles = small(list).slots.flatMap((s) => (s[unit] ? [s.angle[unit]] : []));
      const steps = angles.slice(1).map((angle, i) => angle - (angles[i] as number));
      expect(Math.max(...steps) / Math.min(...steps), `${list}, ${unit}`).toBeLessThan(1.75);
    }
  });

  it("captions every line on the small bags' charts and runs the metric lines down the colour ramp", () => {
    for (const list of ["slings", "pouches"] as const) {
      const g = small(list);
      for (const unit of ["metric", "imperial"] as const)
        expect(
          linesOf(g, unit).filter((line) => !line.captioned),
          `${list}, ${unit}`,
        ).toEqual([]);
      const metric = g.slots.filter((s) => s.metric).map((s) => s.className);
      expect(metric).toEqual(METRIC_RATES.slice(0, metric.length).map((rate) => `r${rate}`));
    }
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

  it("turns no small bags' line by more than 5 degrees on a unit switch", () => {
    for (const list of ["slings", "pouches"] as const)
      for (const { angle, metric, imperial } of small(list).slots)
        expect(Math.abs(angle.metric - angle.imperial), `${metric?.label}, ${imperial?.label}`).toBeLessThan(5);
  });

  it("keeps new lines round, 3 g/L apart, in the end colour, and their captions clear of every dot", () => {
    const g = chartGeometry(heavy);
    for (const r of linesOf(g, "metric")) expect(r.rate % 5).toBe(0);
    for (const r of linesOf(g, "imperial")) expect(Number.isInteger(r.rate)).toBe(true);
    for (const unit of ["metric", "imperial"] as const) {
      const gpl = linesOf(g, unit).map((r) => r.gramsPerLitre);
      for (let i = 1; i < gpl.length; i++)
        expect((gpl[i - 1] as number) - (gpl[i] as number)).toBeGreaterThanOrEqual(3);
    }
    // Each unit's added lines take its own end colour: 65 g/L's in metric, 7 L/lb's (r60) in imperial.
    expect(g.slots.slice(0, 6).map((s) => s.className)).toEqual(["r65", "r65", "r65", "r65 i60", "r65 i60", "r60"]);
    const dots = heavy.map((p) => ({ x: g.x(p.x) - 8, y: g.y(p.y) - 8, w: 16, h: 16 }));
    for (const unit of ["metric", "imperial"] as const) {
      for (const r of linesOf(g, unit)) {
        const box = { x: r.lx - (r.anchor === "end" ? 55 : 0), y: r.ly - 14, w: 55, h: 19 };
        for (const d of dots) {
          const clear = box.x >= d.x + d.w || d.x >= box.x + box.w || box.y >= d.y + d.h || d.y >= box.y + box.h;
          expect(clear, r.label).toBe(true);
        }
      }
    }
  });
});

describe("chartGeometry, lines past the listed ones: limits, clipping, colour and captions", () => {
  it("adds at most eight lines past each end, however dense or light a mark", () => {
    for (const marks of [[{ x: 0.000001, y: 1000 }], [{ x: 20, y: 1 }], [{ x: 20, y: 10_000 }]]) {
      for (const preset of ["standard", "compact", "pouches"] as const) {
        const g = chartGeometry(marks, undefined, preset);
        // The slings and pouches charts add none: they draw from their fixed list.
        const most = preset === "standard" ? METRIC_RATES.length + 2 * 8 : COMPACT_LINES.length;
        expect(g.slots.length).toBeLessThanOrEqual(most);
      }
    }
  });

  it("skips a mark with no finite density instead of extending without end", () => {
    const g = chartGeometry([
      { x: 0, y: 500 },
      { x: 25, y: 1000 },
    ]);
    expect(linesOf(g, "metric").map((r) => r.rate)).toEqual([...METRIC_RATES]);
  });

  it("grows the plot so a lone bag's line past it in each unit is drawn", () => {
    // 1,500 g at 16 L is 93.75 g/L: 95 g/L and 4 L/lb (113.4 g/L) sit past it.
    const g = chartGeometry([{ x: 16, y: 1500 }]);
    for (const unit of ["metric", "imperial"] as const)
      expect(Math.max(...linesOf(g, unit).map((r) => r.gramsPerLitre))).toBeGreaterThan(93.75);
    expect(linesOf(g, "imperial").map((r) => r.rate)).toContain(4);
    // And under a lone light bag.
    const light = chartGeometry([{ x: 30, y: 300 }]);
    for (const unit of ["metric", "imperial"] as const)
      expect(Math.min(...linesOf(light, unit).map((r) => r.gramsPerLitre))).toBeLessThan(10);
  });

  it("keeps each caption off its unit's other lines and captions, as on the slings chart", () => {
    // The slings and crossbodies as listed on 21 Dec 2026: a caption past its line's end can lie across the next line.
    const slings = [
      { x: 2, y: 275 },
      { x: 4.5, y: 550 },
      { x: 4.5, y: 570 },
      { x: 4.5, y: 590 },
      { x: 6, y: 458 },
      { x: 6, y: 503 },
      { x: 6, y: 481 },
      { x: 4, y: 360 },
      { x: 2.5, y: 227 },
      { x: 6, y: 460 },
      { x: 6, y: 488 },
      { x: 3, y: 280 },
      { x: 3, y: 350 },
    ];
    for (const [marks, preset] of [
      [slings, "compact"],
      [
        [
          { x: 26, y: 1900 },
          { x: 22, y: 372 },
          { x: 31, y: 1940 },
        ],
        "standard",
      ],
    ] as const) {
      const g = chartGeometry(marks, undefined, preset);
      for (const unit of ["metric", "imperial"] as const) {
        const lines = linesOf(g, unit);
        expect(lines.every((line) => line.captioned)).toBe(true);
        lines.forEach((line, i) => {
          const box = captionTextBox(line);
          for (const other of lines.slice(i + 1)) {
            expect(segmentHits(other, box, 0), `${other.label} across ${line.label}`).toBe(false);
            expect(hit(box, captionTextBox(other)), `${line.label} and ${other.label}`).toBe(false);
          }
          for (const other of lines.slice(0, i)) expect(segmentHits(other, box, 0), `${other.label}`).toBe(false);
        });
      }
    }
  });
});

describe("chartGeometry, a caption with no clear place", () => {
  it("draws the line without it rather than across a neighbouring line", () => {
    // Lines five g/L apart end close together at the top of a plot that starts far from the origin.
    const g = chartGeometry([
      { x: 14, y: 1900 },
      { x: 20, y: 400 },
    ]);
    for (const unit of ["metric", "imperial"] as const) {
      const lines = linesOf(g, unit);
      const shown = lines.filter((line) => line.captioned);
      expect(shown.length).toBeGreaterThan(0);
      for (const line of shown) {
        const box = captionTextBox(line);
        for (const other of lines)
          if (other !== line) expect(segmentHits(other, box, 0), `${other.label} across ${line.label}`).toBe(false);
        for (const other of shown)
          if (other !== line) expect(hit(box, captionTextBox(other)), `${line.label} and ${other.label}`).toBe(false);
      }
    }
    expect(linesOf(g, "metric").some((line) => !line.captioned)).toBe(true);
  });

  it("leaves the line out on a compact chart", () => {
    // The large, light sling's own mark stands where the 35 g/L caption would go.
    const g = chartGeometry(
      [
        { x: 1, y: 176 },
        { x: 13.5, y: 510 },
      ],
      undefined,
      "compact",
    );
    expect(linesOf(g, "metric").map((line) => line.rate)).toEqual([200, 140, 100, 70, 50]);
    for (const unit of ["metric", "imperial"] as const)
      expect(linesOf(g, unit).every((line) => line.captioned)).toBe(true);
  });
});

describe("chartGeometry, slot angles (F-4)", () => {
  const g = chartGeometry(PLOTS[0] ?? []);
  const { width, height, left, right, top, bottom } = CHART_SIZE;
  const pxPerLitre = (width - left - right) / (g.domain.x[1] - g.domain.x[0]);
  const pxPerGram = (height - top - bottom) / (g.domain.y[1] - g.domain.y[0]);
  const degrees = (radians: number) => (radians * 180) / Math.PI;

  it("puts the origin where 0 L and 0 g would be drawn", () => {
    expect(g.origin).toEqual({ x: g.x(0), y: g.y(0) });
  });

  it("gives each slot, in each unit, the angle of its rate in screen space", () => {
    for (const slot of g.slots) {
      const metricGpl = METRIC_RATES[slot.index] as number;
      const restsOn =
        slot.index < IMPERIAL_FROM_SLOT ? IMPERIAL_RATES[0] : (IMPERIAL_RATES[IMPERIAL_RATES.length - 1] as number);
      const imperialGpl = GRAMS_PER_POUND / (IMPERIAL_RATES[slot.index - IMPERIAL_FROM_SLOT] ?? restsOn);
      for (const [angle, gpl] of [
        [slot.angle.metric, metricGpl],
        [slot.angle.imperial, imperialGpl],
      ] as const) {
        expect(angle).toBeLessThan(0);
        expect(Math.abs(angle - degrees(-Math.atan((gpl * pxPerGram) / pxPerLitre)))).toBeLessThanOrEqual(0.005);
      }
    }
  });

  it("draws both units' lines on rays from the one origin, at the slot's angle for that unit", () => {
    for (const slot of g.slots) {
      for (const [ray, angle] of [
        [slot.metric, slot.angle.metric],
        [slot.imperial, slot.angle.imperial],
      ] as const) {
        if (ray === null) continue;
        for (const [px, py] of [
          [ray.x1, ray.y1],
          [ray.x2, ray.y2],
        ] as const) {
          // Ends are rounded to 0.1 px, which can turn a ray by up to 0.3 degrees.
          expect(Math.abs(degrees(Math.atan2(py - g.origin.y, px - g.origin.x)) - angle), ray.label).toBeLessThan(0.3);
        }
      }
    }
  });

  it("makes each line long enough to cross the whole plot from the origin", () => {
    for (const [cx, cy] of [
      [left, top],
      [width - right, top],
      [width - right, height - bottom],
    ] as const) {
      expect(g.rayLength).toBeGreaterThanOrEqual(Math.hypot(cx - g.origin.x, cy - g.origin.y));
    }
  });

  it("clips each line to the plot box, given relative to the origin the line's group is moved to", () => {
    for (const plot of PLOTS) {
      const { origin, plotClip } = chartGeometry(plot);
      expect(origin.x + plotClip.x).toBeCloseTo(left, 6);
      expect(origin.y + plotClip.y).toBeCloseTo(top, 6);
      expect(plotClip.width).toBe(width - left - right);
      expect(plotClip.height).toBe(height - top - bottom);
    }
  });

  it("writes each slot's two angles as one stylesheet rule", () => {
    const css = chartSlotCss(g);
    expect(css.split("\n").filter((rule) => rule.includes("--a-m"))).toHaveLength(g.slots.length);
    const first = g.slots[0];
    expect(css).toContain(`.chart .s0{--a-m:${first?.angle.metric}deg;--ai:${first?.angle.imperial}deg}`);
  });

  it("states each chart's viewBox ratio, its grown height included", () => {
    expect(chartSlotCss(g).split("\n")[0]).toBe(".chart{aspect-ratio:860/470}");
    expect(chartSlotCss(chartGeometry(points, 534), ".bc").split("\n")[0]).toBe(".bc{aspect-ratio:860/534}");
  });
});

describe("chartPoints", () => {
  it("takes every build of every model, litres across and grams up", () => {
    expect(chartPoints(CATALOGUE.models)).toEqual([
      { x: 30, y: 812 },
      { x: 30, y: 1234 },
      { x: 20.5, y: 950 },
    ]);
  });
});
describe("chartGeometry, density rays", () => {
  const g = chartGeometry(points);
  const { width, left, right } = CHART_SIZE;
  const litresAt = (px: number) =>
    g.domain.x[0] + ((px - left) / (width - left - right)) * (g.domain.x[1] - g.domain.x[0]);

  it("draws eleven metric rays, 65 down to 15 g/L in fives, each with its own class", () => {
    expect(linesOf(g, "metric").map((r) => r.rate)).toEqual([65, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15]);
    expect(g.slots.map((r) => r.className)).toEqual([
      "r65",
      "r60",
      "r55",
      "r50",
      "r45",
      "r40",
      "r35",
      "r30",
      "r25",
      "r20",
      "r15",
    ]);
  });

  it("keeps both ends of every ray, in either unit, on weight = density x volume", () => {
    for (const ray of [...linesOf(g, "metric"), ...linesOf(g, "imperial")]) {
      for (const [px, py] of [
        [ray.x1, ray.y1],
        [ray.x2, ray.y2],
      ] as const) {
        expect(Math.abs(py - g.y(ray.gramsPerLitre * litresAt(px)))).toBeLessThanOrEqual(0.2);
      }
    }
  });
});

describe("rangeBars", () => {
  const g = chartGeometry([
    { x: 30, y: 812 },
    { x: 30, y: 1234 },
    { x: 20.5, y: 950 },
    { x: 26, y: 700 },
    { x: 28, y: 900 },
  ]);

  it("gives a model with two builds at one volume one bar from its lightest to its heaviest build", () => {
    const bars = rangeBars(
      [
        [
          { x: 30, y: 1234 },
          { x: 30, y: 812 },
        ],
        [{ x: 20.5, y: 950 }],
      ],
      g,
    );
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({ x: g.x(30) - 5.5, y: g.y(1234) - 5.5, width: 11, rx: 5.5 });
    expect(bars[0]?.height).toBeCloseTo(g.y(812) - g.y(1234) + 11, 6);
  });

  it("gives no bar to a model whose builds differ in volume, or that has one build", () => {
    expect(
      rangeBars(
        [
          [
            { x: 26, y: 700 },
            { x: 28, y: 900 },
          ],
          [{ x: 20.5, y: 950 }],
        ],
        g,
      ),
    ).toEqual([]);
  });

  it("gives no bar where the builds at one volume weigh the same: there is no spread to show", () => {
    expect(
      rangeBars(
        [
          [
            { x: 30, y: 900 },
            { x: 30, y: 900 },
          ],
        ],
        g,
      ),
    ).toEqual([]);
  });

  it("spans every build at that volume, whatever their order", () => {
    const [bar] = rangeBars(
      [
        [
          { x: 30, y: 1000 },
          { x: 30, y: 812 },
          { x: 30, y: 1234 },
        ],
      ],
      g,
    );
    expect(bar?.y).toBe(g.y(1234) - 5.5);
    expect(bar?.height).toBeCloseTo(g.y(812) - g.y(1234) + 11, 6);
  });
});

describe("leaderLine", () => {
  const dot = { x: 100, y: 100, r: 6 };
  const length = (l: { x1: number; y1: number; x2: number; y2: number }) => Math.hypot(l.x2 - l.x1, l.y2 - l.y1);

  it("draws none when the label sits level beside its dot", () => {
    expect(leaderLine(dot, { x: 113, y: 104, anchor: "start" })).toBeNull();
    expect(leaderLine(dot, { x: 87, y: 104, anchor: "end" })).toBeNull();
  });

  it("draws a short line from outside the dot towards an offset label, stopping short of it", () => {
    const line = leaderLine(dot, { x: 122, y: 84, anchor: "start" });
    expect(line).not.toBeNull();
    if (!line) return;
    expect(Math.hypot(line.x1 - dot.x, line.y1 - dot.y)).toBeGreaterThan(dot.r);
    expect(length(line)).toBeGreaterThan(8);
    expect(length(line)).toBeLessThanOrEqual(10.2);
    expect(line.x2).toBeGreaterThan(line.x1);
    expect(line.y2).toBeLessThan(line.y1);
    expect(line.x2).toBeLessThan(122);
  });

  it("points left for an end-anchored label below the dot", () => {
    const line = leaderLine(dot, { x: 87, y: 113, anchor: "end" });
    expect(line).not.toBeNull();
    expect(line?.x2).toBeLessThan(line?.x1 ?? 0);
    expect(line?.y2).toBeGreaterThan(line?.y1 ?? 0);
  });
});

describe("modelDots", () => {
  const g = chartGeometry([
    { x: 22, y: 800 },
    { x: 30, y: 780 },
    { x: 30, y: 880 },
  ]);

  it("draws one plain dot for a model whose two builds sit at one point", () => {
    expect(modelDots({ x: 22, y: 800 }, [{ x: 22, y: 800 }], g)).toEqual([{ x: g.x(22), y: g.y(800), r: 6 }]);
  });

  it("keeps the main dot, the small dot and one bar for builds of different weights at one volume", () => {
    const main = { x: 30, y: 780 };
    const others = [
      { x: 30, y: 880 },
      { x: 30, y: 780 },
    ];
    expect(modelDots(main, others, g)).toEqual([
      { x: g.x(30), y: g.y(780), r: 6 },
      { x: g.x(30), y: g.y(880), r: 3.2 },
    ]);
    expect(rangeBars([[main, ...others]], g)).toHaveLength(1);
  });

  it("draws each other point once, however many builds share it", () => {
    const dots = modelDots(
      { x: 22, y: 800 },
      [
        { x: 30, y: 880 },
        { x: 30, y: 880 },
      ],
      g,
    );
    expect(dots.map((d) => d.r)).toEqual([6, 3.2]);
  });
});

it("draws compact reference lines in both units with litre ticks", () => {
  const geometry = chartGeometry(
    [
      { x: 2.5, y: 227 },
      { x: 6, y: 550 },
    ],
    undefined,
    "compact",
  );
  expect(geometry.xTicks.map((t) => t.value)).toEqual([2, 3, 4, 5, 6, 7]);
  expect(linesOf(geometry, "metric").map((l) => l.rate)).toEqual([100, 70]);
  expect(linesOf(geometry, "imperial").map((l) => l.rate)).toEqual([4, 5]);
  expect(chartSlotCss(geometry)).toContain(".s1");
});

it("keeps a list's layout until its order, a bag, the preset or the pair sides change", () => {
  const [a, b] = CATALOGUE.models;
  if (!a || !b) throw new Error("needs two bags");
  const order = (layout: ReturnType<typeof chartLayout>) => [...new Set(layout.dots.map((dot) => dot.model))];
  // Each change is asked for straight after the plain list, so only that change can stop the kept layout being used.
  // The kept layout hangs off the first bag, so every change leaves that one alone.
  const c = { ...b, slug: "example-third" };
  const plain = () => chartLayout([a, b, c]);
  expect(plain()).toBe(plain());
  expect(order(plain())).toEqual([a.slug, b.slug, c.slug]);
  expect(order(chartLayout([a, c, b]))).toEqual([a.slug, c.slug, b.slug]);
  const heavier = { ...b, builds: b.builds.map((build) => ({ ...build, weightGrams: build.weightGrams + 400 })) };
  const { dots } = plain();
  expect(chartLayout([a, heavier, c]).dots).not.toEqual(dots);
  plain();
  expect(order(chartLayout([a, b]))).toEqual([a.slug, b.slug]);
  expect(order(plain())).toEqual([a.slug, b.slug, c.slug]);
  const { xTicks } = plain().geometry;
  expect(chartLayout([a, b, c], "compact").geometry.xTicks).not.toEqual(xTicks);
  const kept = plain();
  expect(chartLayout([a, b, c], undefined, [])).not.toBe(kept);
});
