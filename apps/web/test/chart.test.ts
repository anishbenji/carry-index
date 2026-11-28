import { describe, expect, it } from "vitest";
import { CHART_SIZE, chartGeometry, fitLabels } from "../src/chart.ts";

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
    expect(g.xTicks.map((t) => t.label)).toEqual(["20 L", "25 L", "30 L", "35 L"]);
    expect(g.yTicks.map((t) => t.label)).toEqual(["400 g", "600 g", "800 g", "1000 g", "1200 g", "1400 g", "1600 g"]);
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
      expect(ray.label).toBe(`${ray.rate} g/L`);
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
    expect(g.yTicksLb.map((t) => t.label)).toEqual(["1.0 lb", "1.5 lb", "2.0 lb", "2.5 lb", "3.0 lb", "3.5 lb"]);
    expect(g.yTicksLb[0]?.at).toBe(g.y(453.59237));
  });

  it("labels each grams-per-litre line in litres per pound too", () => {
    const sixty = g.rays.find((r) => r.rate === 60);
    expect(sixty?.labelImperial).toBe("7.6 L/lb");
    expect(g.rays.find((r) => r.rate === 15)?.labelImperial).toBe("30.2 L/lb");
  });
});
