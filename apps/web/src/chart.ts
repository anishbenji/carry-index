/**
 * The "Weight against volume" chart's geometry, worked out at build time so the page draws it as plain SVG with no
 * script. Litres across, grams up, with lines of equal grams per litre fanning from the origin (v29's layout: an
 * 860 by 470 viewBox with the same margins).
 */

export const CHART_SIZE = { width: 860, height: 470, left: 62, right: 24, top: 20, bottom: 46 } as const;

/** The grams-per-litre lines tried, densest first; one that never crosses the plot is left out. */
const RATES = [60, 50, 40, 35, 30, 25, 20, 15, 10] as const;
const X_STEP = 5;
const GRAMS_PER_POUND = 453.59237;
const LB_STEP = 0.5;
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
  /** The same line in litres per pound, for the imperial view. */
  labelImperial: string;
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
  /** Pound ticks for the imperial view, every half pound, at their weight in grams. */
  yTicksLb: Tick[];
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

function poundTicks([low, high]: Range, at: (grams: number) => number): Tick[] {
  const out: Tick[] = [];
  for (let lb = Math.ceil(low / GRAMS_PER_POUND / LB_STEP) * LB_STEP; lb * GRAMS_PER_POUND <= high; lb += LB_STEP) {
    out.push({ value: lb, at: at(lb * GRAMS_PER_POUND), label: `${lb.toFixed(1)} lb` });
  }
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
        labelImperial: `${(Math.round((GRAMS_PER_POUND / rate) * 10) / 10).toFixed(1)} L/lb`,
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
    yTicksLb: poundTicks(dy, y),
    rays,
  };
}

/** A chart label's width estimate: 7 px a character at the 13 px label size (the build cannot measure text). */
const CHAR_WIDTH = 7;

export interface LabelSpec {
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end";
}

export interface FittedLabel extends LabelSpec {
  /** The full text, kept for a `<title>` when `text` was cut. */
  full: string;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * v29's label rule, worked out at build time: a label that would run off the plot or into a dot or a label placed
 * before it is cut with "…", whole words first, then letters, never below three letters. Labels are placed in order.
 */
export function fitLabels(
  labels: readonly LabelSpec[],
  dots: readonly { x: number; y: number; r: number }[],
  bounds: { left: number; right: number; top: number },
): FittedLabel[] {
  const dotBoxes = dots.map((d) => ({ x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r }));
  const placed: Box[] = [];
  return labels.map((label) => {
    const box = (text: string): Box => {
      const w = text.length * CHAR_WIDTH;
      return { x: label.anchor === "end" ? label.x - w : label.x, y: label.y - 11, w, h: 14 };
    };
    const bad = (text: string): boolean => {
      const b = box(text);
      return (
        b.x < bounds.left - 2 ||
        b.x + b.w > bounds.right + 2 ||
        b.y < bounds.top - 2 ||
        placed.some((p) => hit(b, p)) ||
        dotBoxes.some((d) => hit(b, d))
      );
    };
    const trim = (text: string) => `${text.replace(/[\s·,-]+$/, "")}…`;
    const full = label.text;
    let text = full;
    const words = full.split(" ");
    for (let k = words.length - 1; bad(text) && k >= 1; k--) text = trim(words.slice(0, k).join(" "));
    for (let n = text.length - 1; bad(text) && n >= 3; n--) text = trim(full.slice(0, n));
    placed.push(box(text));
    return { ...label, text, full };
  });
}
