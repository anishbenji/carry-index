/**
 * The "Weight against volume" chart's geometry, worked out at build time so the page draws it as plain SVG with no
 * script. Litres across, grams up, with lines of equal grams per litre fanning from the origin (v29's layout: an
 * 860 by 470 viewBox with the same margins).
 */

export const CHART_SIZE = { width: 860, height: 470, left: 62, right: 24, top: 20, bottom: 46 } as const;

/** The grams-per-litre lines tried, densest first; one that never crosses the plot is left out. */
const RATES = [60, 50, 40, 35, 30, 25, 20, 15, 10] as const;
const X_STEP = 5;
const Y_STEP = 200;

export interface Point {
  /** Litres. */
  x: number;
  /** Grams. */
  y: number;
}

export interface Tick {
  value: number;
  at: number;
  label: string;
}

export interface Ray {
  rate: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  label: string;
  /** Where the label goes: past the top end of a line that leaves through the top, else inside the right edge. */
  lx: number;
  ly: number;
  anchor: "start" | "end";
}

export interface ChartGeometry {
  domain: { x: Range; y: Range };
  x: (litres: number) => number;
  y: (grams: number) => number;
  xTicks: Tick[];
  yTicks: Tick[];
  rays: Ray[];
}

type Range = [number, number];

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** The data's range rounded out to whole steps, with at least `margin` clear at each end. */
function niceRange(values: readonly number[], step: number, margin: number): Range {
  return [
    Math.floor((Math.min(...values) - margin) / step) * step,
    Math.ceil((Math.max(...values) + margin) / step) * step,
  ];
}

function ticks([low, high]: Range, step: number, at: (v: number) => number, unit: string): Tick[] {
  const out: Tick[] = [];
  for (let value = low; value <= high; value += step) out.push({ value, at: at(value), label: `${value} ${unit}` });
  return out;
}

export function chartGeometry(points: readonly Point[]): ChartGeometry {
  if (points.length === 0) throw new Error("chartGeometry: no points to draw");
  const { width, height, left, right, top, bottom } = CHART_SIZE;
  const dx = niceRange(
    points.map((p) => p.x),
    X_STEP,
    0.5,
  );
  const dy = niceRange(
    points.map((p) => p.y),
    Y_STEP,
    50,
  );
  const x = (v: number) => round1(left + ((v - dx[0]) / (dx[1] - dx[0])) * (width - left - right));
  const y = (v: number) => round1(height - bottom - ((v - dy[0]) / (dy[1] - dy[0])) * (height - top - bottom));
  const rays = RATES.flatMap((rate): Ray[] => {
    // The line grams = rate * litres, clipped to the plot box.
    const x1 = Math.max(dx[0], dy[0] / rate);
    const x2 = Math.min(dx[1], dy[1] / rate);
    if (x1 >= x2) return [];
    const throughTop = x2 < dx[1];
    const end = { x: x(x2), y: y(rate * x2) };
    return [
      {
        rate,
        x1: x(x1),
        y1: y(rate * x1),
        x2: end.x,
        y2: throughTop ? top : end.y,
        label: `${rate} g/L`,
        lx: throughTop ? round1(end.x + 3) : round1(width - right - 4),
        ly: throughTop ? top + 11 : round1(end.y - 5),
        anchor: throughTop ? "start" : "end",
      },
    ];
  });
  return {
    domain: { x: dx, y: dy },
    x,
    y,
    xTicks: ticks(dx, X_STEP, x, "L"),
    yTicks: ticks(dy, Y_STEP, y, "g"),
    rays,
  };
}
