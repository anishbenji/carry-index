import { describe, expect, it } from "vitest";
import type { RayLine } from "../src/chart.ts";
import {
  CHART_SIZE,
  chartGeometry,
  chartPoints,
  chartSlotCss,
  fitLabels,
  GRAMS_PER_POUND,
  IMPERIAL_RATES,
  leaderLine,
  METRIC_RATES,
  modelDots,
  rangeBars,
} from "../src/chart.ts";

/** Every drawn line of one unit, slot order. */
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
    // 60 g/L leaves through the top (1600 g at 26.7 L); 15 g/L enters at 26.7 L (400 g) and leaves through the right
    // edge (525 g at 35 L); 10 g/L stays under 400 g up to 35 L, so it never enters the plot and is left out.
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

describe("fitLabels", () => {
  const bounds = { left: 0, right: 400, top: 0 };
  const label = (text: string, x: number, anchor: "start" | "end" = "start") => ({ text, x, y: 100, anchor });

  it("keeps a label that touches nothing", () => {
    expect(fitLabels([label("CIVIC Travel Bag 26L", 10)], [], bounds).map((l) => l.text)).toEqual([
      "CIVIC Travel Bag 26L",
    ]);
  });

  it("drops whole words from the end, with an ellipsis, until the label clears a dot", () => {
    // 7 px a character: "CIVIC Travel…" ends at 10 + 13 * 7 = 101, short of the dot's left edge at 104.
    const [fitted] = fitLabels([label("CIVIC Travel Bag 26L", 10)], [{ x: 110, y: 96, r: 6 }], bounds);
    expect(fitted?.text).toBe("CIVIC Travel…");
    expect(fitted?.full).toBe("CIVIC Travel Bag 26L");
  });

  it("cuts a label that runs past the plot's edge, measuring an end-anchored label leftwards", () => {
    const [right] = fitLabels([label("Weigh Lighter Hugger 30L", 300)], [], bounds);
    expect(right?.text).toBe("Weigh Lighter…");
    const [left] = fitLabels([label("Superlite Backpack 34L", 100, "end")], [], bounds);
    expect(left?.text).toBe("Superlite…");
  });

  it("keeps a later label off one already placed, and never cuts below three letters", () => {
    const fitted = fitLabels([label("Travel Pack 4 28L", 10), label("Pack", 20), label("CT15 Plus", 0)], [], bounds);
    expect(fitted.map((l) => l.text)).toEqual(["Travel Pack 4 28L", "Pac…", "CT1…"]);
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

/** Catalogue-like plots: the current listing's span (about 14 to 34 L, 450 to 1,500 g) and two narrower ones. */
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
  it("labels every metric line with a multiple of 5 g/L", () => {
    for (const plot of PLOTS) {
      for (const ray of linesOf(chartGeometry(plot), "metric")) {
        expect(ray.label).toMatch(/^\d+\u202fg\/L$/);
        expect(ray.rate % 5, ray.label).toBe(0);
      }
    }
  });

  it("labels every imperial line with a whole number of L/lb, with no decimal point", () => {
    for (const plot of PLOTS) {
      for (const ray of linesOf(chartGeometry(plot), "imperial")) {
        expect(ray.label).toMatch(/^\d+\u202fL\/lb$/);
        expect(Number.isInteger(ray.rate), ray.label).toBe(true);
      }
    }
  });

  it("keeps adjacent lines at least 3 g/L apart in either unit", () => {
    for (const gpl of [[...METRIC_RATES], IMPERIAL_RATES.map((lpl) => GRAMS_PER_POUND / lpl)]) {
      for (let i = 1; i < gpl.length; i++) {
        expect((gpl[i - 1] as number) - (gpl[i] as number)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("draws at least five lines in each unit across the catalogue's span", () => {
    const g = chartGeometry(PLOTS[0] ?? []);
    expect(linesOf(g, "metric").length).toBeGreaterThanOrEqual(5);
    expect(linesOf(g, "imperial").length).toBeGreaterThanOrEqual(5);
  });

  it("gives metric ten slots and imperial nine, the tenth on the last imperial line with no line of its own", () => {
    const g = chartGeometry([
      { x: 5, y: 60 },
      { x: 60, y: 3000 },
    ]);
    expect(g.slots.map((s) => s.metric?.rate)).toEqual([...METRIC_RATES]);
    expect(g.slots.map((s) => s.imperial?.rate)).toEqual([...IMPERIAL_RATES, undefined]);
    expect(g.slots[9]?.angle.imperial).toBe(g.slots[8]?.angle.imperial);
    // Each slot keeps its metric line's colour class in both units: heavy stays red, light stays teal.
    expect(g.slots.map((s) => s.className)).toEqual(METRIC_RATES.map((rate) => `r${rate}`));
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
      const imperialGpl =
        GRAMS_PER_POUND / (IMPERIAL_RATES[slot.index] ?? IMPERIAL_RATES[IMPERIAL_RATES.length - 1] ?? 1);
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
        // The end points are rounded to 0.1 px and a top end is pinned to the plot's edge: allow 0.3 degrees.
        for (const [px, py] of [
          [ray.x1, ray.y1],
          [ray.x2, ray.y2],
        ] as const) {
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
      // The group is translated to the origin, so the clip box plus the origin is the plot box on the page.
      expect(origin.x + plotClip.x).toBeCloseTo(left, 6);
      expect(origin.y + plotClip.y).toBeCloseTo(top, 6);
      expect(plotClip.width).toBe(width - left - right);
      expect(plotClip.height).toBe(height - top - bottom);
    }
  });

  it("writes each slot's two angles as one stylesheet rule", () => {
    const css = chartSlotCss(g);
    expect(css.split("\n")).toHaveLength(g.slots.length);
    const first = g.slots[0];
    expect(css).toContain(`.chart .s0{--a-m:${first?.angle.metric}deg;--a-i:${first?.angle.imperial}deg}`);
  });
});

describe("chartPoints", () => {
  it("takes every build of every model, litres across and grams up", () => {
    expect(
      chartPoints([
        { builds: [{ capacityLitres: 30, weightGrams: 812 }] },
        {
          builds: [
            { capacityLitres: 20.5, weightGrams: 950 },
            { capacityLitres: 20.5, weightGrams: 990 },
          ],
        },
      ]),
    ).toEqual([
      { x: 30, y: 812 },
      { x: 20.5, y: 950 },
      { x: 20.5, y: 990 },
    ]);
  });
});

describe("chartGeometry, density rays", () => {
  const g = chartGeometry(points);
  const { width, left, right } = CHART_SIZE;
  const litresAt = (px: number) =>
    g.domain.x[0] + ((px - left) / (width - left - right)) * (g.domain.x[1] - g.domain.x[0]);

  it("draws ten metric rays, 60 down to 15 g/L in fives, each with its own class", () => {
    expect(linesOf(g, "metric").map((r) => r.rate)).toEqual([60, 55, 50, 45, 40, 35, 30, 25, 20, 15]);
    expect(g.slots.map((r) => r.className)).toEqual([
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
    // Up and to the right, towards the label's lower-left corner (122, 87), and not into it.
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
