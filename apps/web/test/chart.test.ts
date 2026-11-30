import { describe, expect, it } from "vitest";
import { CHART_SIZE, chartGeometry, fitLabels, leaderLine, modelDots, rangeBars } from "../src/chart.ts";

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

  it("draws each grams-per-litre line only inside the plot, labelled where it leaves", () => {
    expect(g.rays.length).toBeGreaterThan(0);
    for (const ray of g.rays) {
      for (const [x, y] of [
        [ray.x1, ray.y1],
        [ray.x2, ray.y2],
      ] as const) {
        expect(x).toBeGreaterThanOrEqual(left - 0.05);
        expect(x).toBeLessThanOrEqual(width - right + 0.05);
        expect(y).toBeGreaterThanOrEqual(top - 0.05);
        expect(y).toBeLessThanOrEqual(height - bottom + 0.05);
      }
      expect(ray.label).toBe(`${ray.rate}\u202fg/L`);
    }
    // 60 g/L leaves through the top (1600 g at 26.7 L); 15 g/L enters at 26.7 L (400 g) and leaves through the right
    // edge (525 g at 35 L); 10 g/L stays under 400 g up to 35 L, so it never enters the plot and is left out.
    const rates = g.rays.map((r) => r.rate);
    expect(rates).toContain(60);
    expect(rates).toContain(15);
    expect(rates).not.toContain(10);
    const sixty = g.rays.find((r) => r.rate === 60);
    expect(sixty?.y2).toBe(top);
    expect(sixty?.anchor).toBe("start");
    const fifteen = g.rays.find((r) => r.rate === 15);
    expect(fifteen?.x2).toBe(width - right);
    expect(fifteen?.anchor).toBe("end");
  });

  it("returns coordinates rounded to one decimal, so the page's markup is stable", () => {
    for (const value of [g.x(22), g.y(520), ...g.rays.flatMap((r) => [r.x1, r.y1, r.x2, r.y2])]) {
      expect(Math.round(value * 10) / 10).toBe(value);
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

  it("labels each grams-per-litre line in litres per pound too", () => {
    const sixty = g.rays.find((r) => r.rate === 60);
    expect(sixty?.labelImperial).toBe("7.6\u202fL/lb");
    expect(g.rays.find((r) => r.rate === 15)?.labelImperial).toBe("30.2\u202fL/lb");
  });
});

describe("chartGeometry, density rays", () => {
  const g = chartGeometry(points);
  const { width, left, right } = CHART_SIZE;
  const litresAt = (px: number) =>
    g.domain.x[0] + ((px - left) / (width - left - right)) * (g.domain.x[1] - g.domain.x[0]);

  it("draws ten rays, 60 down to 15 g/L in fives, each with its own class", () => {
    expect(g.rays.map((r) => r.rate)).toEqual([60, 55, 50, 45, 40, 35, 30, 25, 20, 15]);
    expect(g.rays.map((r) => r.className)).toEqual([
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

  it("keeps both ends of every ray on weight = density x volume", () => {
    for (const ray of g.rays) {
      for (const [px, py] of [
        [ray.x1, ray.y1],
        [ray.x2, ray.y2],
      ] as const) {
        expect(Math.abs(py - g.y(ray.rate * litresAt(px)))).toBeLessThanOrEqual(0.2);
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
