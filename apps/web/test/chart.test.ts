import { describe, expect, it } from "vitest";
import { CHART_SIZE, chartGeometry } from "../src/chart.ts";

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
