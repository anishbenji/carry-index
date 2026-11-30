import { formatCapacity, formatGrams, NNBSP } from "./format.ts";

/**
 * The "Weight against volume" chart's geometry, worked out at build time so the page draws it as plain SVG with no
 * script. Litres across, grams up, with lines of equal grams per litre fanning from the origin (v29's layout: an
 * 860 by 470 viewBox with the same margins).
 */

export const CHART_SIZE = { width: 860, height: 470, left: 62, right: 24, top: 20, bottom: 46 } as const;

/**
 * The grams-per-litre lines tried, densest first, as v29 draws them; one that never crosses the plot is left out.
 * Each has its own colour token, `--ray-<rate>`, on a ramp from red (heavy for its volume) to teal (light).
 */
const RATES = [60, 55, 50, 45, 40, 35, 30, 25, 20, 15] as const;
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
  /** The class the page puts on the ray's group; the stylesheet gives each its colour token. */
  className: `r${number}`;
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

function ticks([low, high]: Range, step: number, at: (v: number) => number, format: (value: number) => string): Tick[] {
  const out: Tick[] = [];
  for (let value = low; value <= high; value += step) out.push({ value, at: at(value), label: format(value) });
  return out;
}

function poundTicks([low, high]: Range, at: (grams: number) => number): Tick[] {
  const out: Tick[] = [];
  for (let lb = Math.ceil(low / GRAMS_PER_POUND / LB_STEP) * LB_STEP; lb * GRAMS_PER_POUND <= high; lb += LB_STEP) {
    out.push({ value: lb, at: at(lb * GRAMS_PER_POUND), label: `${lb.toFixed(1)}${NNBSP}lb` });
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
        className: `r${rate}`,
        x1: x(x1),
        y1: y(rate * x1),
        x2: end.x,
        y2: throughTop ? top : end.y,
        label: `${rate}${NNBSP}g/L`,
        labelImperial: `${(Math.round((GRAMS_PER_POUND / rate) * 10) / 10).toFixed(1)}${NNBSP}L/lb`,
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
    xTicks: ticks(dx, X_STEP, x, formatCapacity),
    yTicks: ticks(dy, Y_STEP, y, formatGrams),
    yTicksLb: poundTicks(dy, y),
    rays,
  };
}

/** v29's variant bar: 11 units wide with fully rounded ends, centred on the dots it joins. */
const BAR_WIDTH = 11;

export interface RangeBar {
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
}

/**
 * One bar for each volume at which a model has builds of more than one weight, from its lightest to its heaviest
 * build there, so the page can draw the spread behind the dots. `models` holds each model's builds.
 */
export function rangeBars(models: readonly (readonly Point[])[], geometry: Pick<ChartGeometry, "x" | "y">): RangeBar[] {
  const half = BAR_WIDTH / 2;
  return models.flatMap((builds) => {
    const byVolume = new Map<number, Point[]>();
    for (const build of builds) byVolume.set(build.x, [...(byVolume.get(build.x) ?? []), build]);
    return [...byVolume].flatMap(([litres, same]): RangeBar[] => {
      const grams = same.map((build) => build.y);
      const heaviest = Math.max(...grams);
      const lightestGrams = Math.min(...grams);
      // One build, or builds of one weight: no spread to draw.
      if (heaviest === lightestGrams) return [];
      const high = geometry.y(heaviest);
      const low = geometry.y(lightestGrams);
      return [
        {
          x: round1(geometry.x(litres) - half),
          y: round1(high - half),
          width: BAR_WIDTH,
          height: round1(low - high + BAR_WIDTH),
          rx: half,
        },
      ];
    });
  });
}

/** Dot radii: the full dot for a model's lightest build, the small one for its other builds (v29). */
const DOT_R = { main: 6, other: 3.2 } as const;

export interface Dot {
  x: number;
  y: number;
  r: number;
}

/**
 * A model's dots: the full dot for its main (lightest) build, then a small dot for each other build at a point not
 * already drawn for the model. A build at the same volume and weight as one drawn adds nothing, so it shows as the
 * one plain dot, as v29 does, never as a small dot over the full one.
 */
export function modelDots(main: Point, others: readonly Point[], geometry: Pick<ChartGeometry, "x" | "y">): Dot[] {
  const seen = new Set([`${main.x}:${main.y}`]);
  const dots: Dot[] = [{ x: geometry.x(main.x), y: geometry.y(main.y), r: DOT_R.main }];
  for (const build of others) {
    const key = `${build.x}:${build.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    dots.push({ x: geometry.x(build.x), y: geometry.y(build.y), r: DOT_R.other });
  }
  return dots;
}

/** A leader's longest run, and the clear space it keeps from the dot's outline and from the label. */
const LEADER = { length: 10, fromDot: 1, toLabel: 2 } as const;

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The short line from a dot towards its label, for a label placed above or below the dot rather than level beside
 * it: it starts just outside the dot and runs towards the nearest point of the label's anchored edge, at most 10
 * units, stopping short of the text. Null when the label sits level with the dot or too close for a line.
 */
export function leaderLine(
  dot: { x: number; y: number; r: number },
  label: Pick<LabelSpec, "x" | "y" | "anchor">,
): Segment | null {
  // The label's text box runs from 11 units above its baseline to 3 below (fitLabels uses the same box).
  const boxTop = label.y - 11;
  const boxBottom = label.y + 3;
  if (dot.y >= boxTop && dot.y <= boxBottom) return null;
  const target = { x: label.x, y: Math.min(Math.max(dot.y, boxTop), boxBottom) };
  const dx = target.x - dot.x;
  const dy = target.y - dot.y;
  const distance = Math.hypot(dx, dy);
  const start = dot.r + LEADER.fromDot;
  const length = Math.min(LEADER.length, distance - start - LEADER.toLabel);
  if (length < 2) return null;
  const ux = dx / distance;
  const uy = dy / distance;
  return {
    x1: round1(dot.x + ux * start),
    y1: round1(dot.y + uy * start),
    x2: round1(dot.x + ux * (start + length)),
    y2: round1(dot.y + uy * (start + length)),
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
