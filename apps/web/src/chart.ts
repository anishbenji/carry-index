import type { PublicModel } from "@cj/schema";
import { formatCapacity, formatGrams, groupThousands, NNBSP } from "./format.ts";
import { modelSummary } from "./view.ts";

/**
 * The "Weight against volume" chart's geometry, worked out at build time so the page draws it as plain SVG with no
 * script. Litres across, grams up, with lines of equal grams per litre fanning from the origin (v29's layout: an
 * 860 by 470 viewBox with the same margins).
 */

export const CHART_SIZE = { width: 860, height: 470, left: 62, right: 24, top: 20, bottom: 46 } as const;

/**
 * Chart names that differ from the model's name, by model id. The owner's choice: the chart names no maker, so a
 * generic model name needs its maker here; the page heading, cards and table already show the maker beside it.
 */
export const CHART_NAMES: ReadonlyMap<string, string> = new Map([
  ["matador-18l-personal-item-travel-pack", "18L Personal Item"],
  ["ula-cicada-22l", "Cicada"],
  ["able-carry-daybreaker-2", "Daybreaker 2"],
  ["boundary-supply-errant-pro-x-pac-30l", "ERRANT PRO"],
  ["mission-workshop-meridian-ls", "Meridian LS"],
  ["alpaka-momentum-backpack", "Momentum"],
  ["pioneer-carry-panda-pack", "Panda Pack"],
  ["fyro-tenax-22l", "Tenax"],
  ["db-weigh-lighter-hugger-30l", "Weigh Lighter Hugger"],
  ["almond-oak-25l-v1", "Almond Oak Travel Backpack V1"],
  ["almond-oak-25l-v2", "Almond Oak Travel Backpack V2"],
  ["matador-x-pack-hacker-refraction-pro-packable-backpack", "ReFraction Pro"],
]);

export const chartName = (model: Pick<PublicModel, "slug" | "name">): string =>
  CHART_NAMES.get(model.slug) ?? model.name;

/*
 * The density lines' reference values. Every reference value a reader sees on a chart (gridlines, tick labels and the
 * density lines) is a round number in the unit shown. A value is never converted from the other unit and printed with
 * its decimals. Each unit gets its own round set. Metric: multiples of 5 g/L. Imperial: whole numbers of L/lb, spaced
 * so the lines sit about as evenly as the metric ones. Each pound tick sits at its weight in grams. (`chartReferenceLabelFindings` in `packages/checks` finds a built chart that breaks this; CI
 * runs it over every page the web app builds, in `test/static-site.test.ts`. It is not part of the deploy gate.)
 *
 * Litres per pound is the reciprocal of grams per litre, so even L/lb steps would bunch on the light side; v29's
 * ladder widens as the values grow. Lines are slots, as in v29: a slot holds a metric line and, where the two lists
 * pair up, an imperial one, and keeps the colour of its metric line (`--y`, red for heavy to teal for light) in both
 * units.
 */
// Neighbouring lines stay at least 3 g/L apart in either list (x L/lb is `GRAMS_PER_POUND` / x in g/L).
/** Grams per litre, densest first: v29's `G_RATES`, with 65 above them (D417). */
export const METRIC_RATES = [65, 60, 55, 50, 45, 40, 35, 30, 25, 20, 15] as const;
/**
 * Litres per pound, densest first: v29's `LB_RATES`, paired with the metric lines from 60 g/L down. A slot with no
 * imperial line of its own rests, hidden, on the nearest end of its chart's imperial lines.
 */
export const IMPERIAL_RATES = [7, 8, 9, 10, 11, 12, 15, 20, 30] as const;
/** The slot of `IMPERIAL_RATES[0]`: the 60 g/L line's. */
export const IMPERIAL_FROM_SLOT = 1;
/**
 * The slings and pouches charts' lines, densest first: g/L, and the L/lb line that shares its slot. The two share one
 * only where each is the other's closest, so a unit switch turns a line only a little; any other line fades in place.
 * Each g/L value is about 1.4 times the next, so the lines fan evenly. Whole L/lb cannot do that at the dense end: the
 * step from 1 to 2 L/lb stays wide. A chart draws the values from just past its densest mark to just past its lightest,
 * where the list reaches that far.
 */
export const COMPACT_LINES: readonly (readonly [gramsPerLitre: number | null, litresPerPound: number | null])[] = [
  [1000, null],
  [800, null],
  [560, null],
  [400, 1],
  [280, null],
  [200, 2],
  [140, 3],
  [null, 4],
  [100, 5],
  [70, 7],
  [50, 10],
  [35, 15],
  [25, 20],
  [20, null],
  [15, 30],
];
const X_STEP = 5;
export const GRAMS_PER_POUND = 453.59237;
const Y_STEP = 200;

/**
 * The backpacks chart's lines in one unit: its listed round values, and the next round value past each end. Past the
 * list, a chart draws one more line at a time until a line sits beyond its densest mark and one beyond its lightest, so
 * a heavier or lighter bag gets its line without a list to edit. Metric continues in fives. Imperial goes one litre
 * per pound denser at a time, and lighter to the next multiple of ten litres per pound at least 3 g/L lighter.
 *
 * At most `MAX_ADDED` lines are added past each end: metric reaches 105 g/L, and imperial stops at 1 L/lb (454 g/L).
 */
const MAX_ADDED = 8;

type ToGramsPerLitre = (rate: number) => number;
const perLitre: ToGramsPerLitre = (rate) => rate;
const perPound: ToGramsPerLitre = (rate) => GRAMS_PER_POUND / rate;

interface Ladder {
  rates: readonly number[];
  gramsPerLitre: ToGramsPerLitre;
  denser: (rate: number) => number | null;
  lighter: (rate: number) => number | null;
}

const METRIC_LADDER: Ladder = {
  rates: METRIC_RATES,
  gramsPerLitre: perLitre,
  denser: (rate) => rate + 5,
  lighter: (rate) => (rate > 5 ? rate - 5 : null),
};

const IMPERIAL_LADDER: Ladder = {
  rates: IMPERIAL_RATES,
  gramsPerLitre: perPound,
  denser: (rate) => (rate > 1 ? rate - 1 : null),
  lighter: (rate) => {
    const target = GRAMS_PER_POUND / rate - 3;
    return target > 0 ? Math.ceil(GRAMS_PER_POUND / target / 10) * 10 : null;
  },
};

/** The lines just past the densest and the lightest mark, in g/L, where the rates reach them. */
const boundsOf = (rates: readonly number[], toGpl: ToGramsPerLitre, densest: number, lightest: number) => {
  const gpl = rates.map(toGpl);
  return [gpl.findLast((d) => d > densest), gpl.find((d) => d < lightest)];
};

/** The ladder's values for marks from `lightest` to `densest` g/L, densest first, and how many were added above. */
function ladderFor({ rates, gramsPerLitre, denser, lighter }: Ladder, densest: number, lightest: number) {
  const past = (from: number, next: (rate: number) => number | null, beyond: (rate: number) => boolean) => {
    const out: number[] = [];
    for (
      let rate = next(from);
      rate !== null && out.length < MAX_ADDED && !beyond(out.at(-1) ?? from);
      rate = next(rate)
    )
      out.push(rate);
    return out;
  };
  const above = past(rates[0] as number, denser, (rate) => gramsPerLitre(rate) > densest).reverse();
  const below = past(rates[rates.length - 1] as number, lighter, (rate) => gramsPerLitre(rate) < lightest);
  const all = [...above, ...rates, ...below];
  return { rates: all, above: above.length, bounds: boundsOf(all, gramsPerLitre, densest, lightest) };
}

/**
 * One line slot before it is placed: its rate in each unit, the g/L it stands at in each (a unit with no line hides it
 * there) and its colour class.
 */
interface SlotRates {
  rate: number | undefined;
  lpl: number | undefined;
  metricAt: number;
  imperialAt: number;
  className: Slot["className"];
}

interface Lines {
  slots: SlotRates[];
  /** Each unit's lines just past the marks (`boundsOf`). */
  bounds: (number | undefined)[][];
}

function standardLines(densest: number, lightest: number): Lines {
  const metric = ladderFor(METRIC_LADDER, densest, lightest);
  const imperial = ladderFor(IMPERIAL_LADDER, densest, lightest);
  // Slot `first + i` holds metric line i; the imperial lines keep their pairing with the listed metric ones.
  const imperialFrom = metric.above + IMPERIAL_FROM_SLOT - imperial.above;
  const first = Math.min(0, imperialFrom);
  const last = Math.max(metric.rates.length, imperialFrom + imperial.rates.length);
  const ramp = (position: number, from: number, count: number) =>
    METRIC_RATES[from + Math.min(Math.max(position, 0), count - 1)] as number;
  const slots = Array.from({ length: last - first }, (_, i) => i + first).map((at): SlotRates => {
    const rate = metric.rates[at];
    const lpl = imperial.rates[at - imperialFrom];
    const ends = (rates: readonly number[], from: number) => (at < from ? rates[0] : rates[rates.length - 1]) as number;
    const colourM = ramp(at - metric.above, 0, METRIC_RATES.length);
    const colourI =
      lpl === undefined ? colourM : ramp(at - imperialFrom - imperial.above, IMPERIAL_FROM_SLOT, IMPERIAL_RATES.length);
    const colour = rate === undefined ? colourI : colourM;
    return {
      rate,
      lpl,
      metricAt: rate ?? ends(metric.rates, 0),
      imperialAt: perPound(lpl ?? ends(imperial.rates, imperialFrom)),
      className: colourI === colour ? `r${colour}` : `r${colour} i${colourI}`,
    };
  });
  return { slots, bounds: [metric.bounds, imperial.bounds] };
}

function compactLines(densest: number, lightest: number): Lines {
  const drawn = (rates: readonly number[], toGpl: ToGramsPerLitre) => {
    const from = rates.findLastIndex((rate) => toGpl(rate) > densest);
    const to = rates.findIndex((rate) => toGpl(rate) < lightest);
    return rates.slice(Math.max(0, from), to < 0 ? undefined : to + 1);
  };
  const metric = drawn(
    COMPACT_LINES.flatMap(([rate]) => rate ?? []),
    perLitre,
  );
  const imperial = drawn(
    COMPACT_LINES.flatMap(([, lpl]) => lpl ?? []),
    perPound,
  );
  // The metric lines run down the colour ramp from the chart's densest; an imperial line without one takes the next's.
  let colour = 0;
  const slots = COMPACT_LINES.flatMap(([g, lb]): SlotRates[] => {
    const rate = metric.find((value) => value === g);
    const lpl = imperial.find((value) => value === lb);
    const at = rate ?? (lpl && perPound(lpl));
    if (at === undefined) return [];
    const className = `r${METRIC_RATES[Math.min(colour, METRIC_RATES.length - 1)] as number}` as const;
    if (rate !== undefined) colour++;
    return [{ rate, lpl, metricAt: at, imperialAt: lpl ? perPound(lpl) : at, className }];
  });
  return {
    slots,
    bounds: [boundsOf(metric, perLitre, densest, lightest), boundsOf(imperial, perPound, densest, lightest)],
  };
}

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

/** One density line in one unit, clipped to the plot, with its label. */
export interface RayLine {
  /** The line's value in its own unit: g/L in metric, L/lb in imperial. */
  rate: number;
  /** The same line in grams per litre (for imperial, 453.59237 / rate). */
  gramsPerLitre: number;
  label: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** A caption sits just inside the right edge or past the top end of a line. If there is no room past the top
   * end, it sits before that end in the top margin. */
  lx: number;
  ly: number;
  anchor: "start" | "end";
  /** False where no place for the caption is clear (`placeCaptions`): the backpacks chart draws the line without it. */
  captioned: boolean;
}

/**
 * One line slot. The page draws it as one long line from the data origin, rotated by CSS to the slot's angle in the
 * unit showing (`--a-m`, `--ai`, from `chartSlotCss`) and clipped to the plot, so a unit switch turns it about the
 * origin from one rate to the other. A unit with no line for the slot (`metric` or `imperial` null) hides it.
 */
export interface Slot {
  index: number;
  /**
   * The slot’s colour class, `r<n>`, and `i<n>` where its imperial line takes another colour. A listed line keeps its
   * slot's colour; a line past the listed ones takes the colour at that end of its own unit's lines. Compact charts
   * take the colour ramp in order from their densest line.
   */
  className: `r${number}` | `r${number} i${number}`;
  metric: RayLine | null;
  imperial: RayLine | null;
  /** Screen angles in degrees, clockwise from the x axis (so negative is up), about `origin`. */
  angle: { metric: number; imperial: number };
}

export interface ChartGeometry {
  height: number;
  domain: { x: Range; y: Range };
  x: (litres: number) => number;
  y: (grams: number) => number;
  xTicks: Tick[];
  yTicks: Tick[];
  /** Pound ticks for the imperial view, every quarter pound for pouches and half pound otherwise. */
  yTicksLb: Tick[];
  /** Where 0 L and 0 g would sit on screen: below and left of the plot unless the axes start at zero. */
  origin: { x: number; y: number };
  /** A slot's line length from the origin: far enough to cross the whole plot at any angle. */
  rayLength: number;
  /** The plot box relative to `origin`, for the clip of a line drawn in a group translated to the origin. */
  plotClip: { x: number; y: number; width: number; height: number };
  slots: Slot[];
}

type Range = [number, number];

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round2 = (value: number): number => Math.round(value * 100) / 100;

/** The data's range rounded out to whole steps, with at least `margin` clear at each end but never below zero. */
function niceRange(values: readonly number[], step: number, margin: number): Range {
  return [
    Math.max(0, Math.floor((Math.min(...values) - margin) / step) * step),
    Math.ceil((Math.max(...values) + margin) / step) * step,
  ];
}

function ticks([low, high]: Range, step: number, at: (v: number) => number, format: (value: number) => string): Tick[] {
  const out: Tick[] = [];
  for (let value = low; value <= high; value += step) out.push({ value, at: at(value), label: format(value) });
  return out;
}

function poundTicks([low, high]: Range, at: (grams: number) => number, pouches: boolean): Tick[] {
  const step = pouches ? 0.25 : 0.5;
  const out: Tick[] = [];
  for (let lb = Math.ceil(low / GRAMS_PER_POUND / step) * step; lb * GRAMS_PER_POUND <= high; lb += step) {
    out.push({ value: lb, at: at(lb * GRAMS_PER_POUND), label: `${lb.toFixed(pouches ? 2 : 1)}${NNBSP}lb` });
  }
  return out;
}

export function chartGeometry(
  points: readonly Point[],
  height: number = CHART_SIZE.height,
  preset: import("./routes.ts").TypeGroup["chart"] | "pouches" = "standard",
): ChartGeometry {
  if (points.length === 0) throw new Error("chartGeometry: no points to draw");
  const { width, left, right, top, bottom } = CHART_SIZE;
  const pouches = preset === "pouches";
  const compact = preset === "compact" || pouches;
  const xStep = compact ? 1 : X_STEP;
  const yStep = compact ? 100 : Y_STEP;
  // Only finite, positive densities steer the lines; with none, the listed lines stand alone.
  const densities = points.map((p) => p.y / p.x).filter((d) => Number.isFinite(d) && d > 0);
  const [densest, lightest] = [Math.max(...densities), Math.min(...densities)];
  const lines = (compact ? compactLines : standardLines)(densest, lightest);
  const dx = niceRange(
    points.map((p) => p.x),
    xStep,
    0.5,
  );
  const dy = niceRange(
    points.map((p) => p.y),
    yStep,
    50,
  );
  // Each unit's lines past the densest and the lightest mark must cross the plot. Where the marks' own gram range
  // leaves one wholly outside, the range grows by whole steps until it crosses.
  for (const [over, under] of lines.bounds) {
    if (over !== undefined && over * dx[0] >= dy[1]) dy[1] = (Math.floor((over * dx[0]) / yStep) + 1) * yStep;
    if (under !== undefined && under * dx[1] <= dy[0])
      dy[0] = Math.max(0, (Math.ceil((under * dx[1]) / yStep) - 1) * yStep);
  }
  const pxPerLitre = (width - left - right) / (dx[1] - dx[0]);
  const pxPerGram = (height - top - bottom) / (dy[1] - dy[0]);
  const x = (v: number) => round1(left + (v - dx[0]) * pxPerLitre);
  const y = (v: number) => round1(height - bottom - (v - dy[0]) * pxPerGram);
  const origin = { x: x(0), y: y(0) };
  const corners = [
    [left, top],
    [width - right, top],
    [left, height - bottom],
    [width - right, height - bottom],
  ] as const;
  const rayLength = Math.ceil(Math.max(...corners.map(([cx, cy]) => Math.hypot(cx - origin.x, cy - origin.y))));
  // Every point's box at the full dot size, so a caption clears whichever dot is drawn there.
  const dotBoxes = points.map((p) => dotBox(x(p.x), y(p.y), DOT_R.main));
  const angleOf = (gramsPerLitre: number) =>
    round2((-Math.atan((gramsPerLitre * pxPerGram) / pxPerLitre) * 180) / Math.PI);
  // A line's caption sits just past its top end, else before it in the top margin; a line leaving by the right edge
  // has its caption just inside that edge. `placeCaptions` picks among them.
  const line = (rate: number, gramsPerLitre: number, label: string): (RayLine & { spots: Spot[] }) | null => {
    // The line grams = gramsPerLitre * litres, clipped to the plot box.
    const x1 = Math.max(dx[0], dy[0] / gramsPerLitre);
    const x2 = Math.min(dx[1], dy[1] / gramsPerLitre);
    if (x1 >= x2) return null;
    const throughTop = x2 < dx[1];
    const end = { x: x(x2), y: y(gramsPerLitre * x2) };
    const spot = (before: boolean, shift = 0): Spot => ({
      lx: throughTop ? round1(end.x + (before ? -3 - shift : 3)) : round1(width - right - 4),
      ly: throughTop ? top + (before ? -5 : 11) : round1(end.y - 5),
      anchor: throughTop && !before ? "start" : "end",
    });
    const inside = spot(false);
    // In the top margin a caption may move up to 12 units further from its line's end to clear a neighbour's.
    const margin = [0, 4, 8, 12].map((shift) => spot(true, shift));
    const room = compact ? width - right : width;
    const spots = !throughTop ? [inside] : end.x + 3 + label.length * CHAR_WIDTH > room ? margin : [inside, ...margin];
    return {
      rate,
      gramsPerLitre,
      label,
      x1: x(x1),
      y1: y(gramsPerLitre * x1),
      x2: end.x,
      y2: throughTop ? top : end.y,
      ...(spots[0] as Spot),
      captioned: true,
      spots,
    };
  };
  const candidates = lines.slots.flatMap(({ rate, lpl, metricAt, imperialAt, className }, index): Slot[] => {
    const metric = rate === undefined ? null : line(rate, rate, `${groupThousands(rate)}${NNBSP}g/L`);
    const imperial = lpl === undefined ? null : line(lpl, imperialAt, `${lpl}${NNBSP}L/lb`);
    // A slot with no line inside the plot in either unit is left out.
    if (metric === null && imperial === null) return [];
    return [
      { index, className, metric, imperial, angle: { metric: angleOf(metricAt), imperial: angleOf(imperialAt) } },
    ];
  });
  for (const unit of ["metric", "imperial"] as const) placeCaptions(candidates, unit, dotBoxes, compact);
  const slots = candidates.filter((slot) => slot.metric || slot.imperial);
  return {
    height,
    domain: { x: dx, y: dy },
    x,
    y,
    xTicks: ticks(dx, xStep, x, formatCapacity),
    yTicks: ticks(dy, yStep, y, formatGrams),
    yTicksLb: poundTicks(dy, y, pouches),
    origin,
    rayLength,
    plotClip: {
      x: round1(left - origin.x),
      y: round1(top - origin.y),
      width: width - left - right,
      height: height - top - bottom,
    },
    slots,
  };
}

/**
 * The slots' angles as stylesheet rules, one per slot (`.chart .s<i>{--a-m:…;--ai:…}`). The listing sheet's static
 * rules rotate each line by `--a-m`, or `--ai` under `:root[data-units="imperial"]`, and transition between them. The
 * site's Content Security Policy allows no inline `style` attribute, so the build appends these rules to the listing
 * stylesheet, which is inlined and hashed (`listingStylesheet`).
 *
 * Each chart also states its viewBox's ratio (`aspect-ratio`), grown height included: the listing sheet skips the chart
 * until it nears the viewport, and a skipped SVG has no intrinsic size of its own.
 */
export function chartSlotCss(geometry: Pick<ChartGeometry, "slots" | "height">, scope = ".chart"): string {
  return [
    `${scope}{aspect-ratio:${CHART_SIZE.width}/${geometry.height}}`,
    ...geometry.slots.map(
      (slot) => `${scope} .s${slot.index}{--a-m:${slot.angle.metric}deg;--ai:${slot.angle.imperial}deg}`,
    ),
  ].join("\n");
}

/**
 * One sheet's line angles for the charts of several pages: `base`'s, then, by the class only its chart has, those of
 * each later page whose lines would otherwise turn to another page's angles. A chart that also has an earlier page's
 * class must come after that page.
 */
export function chartRules(
  base: readonly PublicModel[],
  others: readonly (readonly [models: readonly PublicModel[], scope: string])[],
): string {
  const rules = (models: readonly PublicModel[], scope?: string) => chartSlotCss(chartLayout(models).geometry, scope);
  let applied = base.length > 0 ? rules(base) : "";
  const css = [applied];
  for (const [models, scope] of others) {
    if (models.length === 0 || rules(models) === applied) continue;
    applied = rules(models);
    css.push(rules(models, scope));
  }
  return css.join("\n");
}

/** The chart's points: every build of every listed model, litres across and grams up. */
export function chartPoints(models: readonly PublicModel[]): Point[] {
  return models.flatMap((model) =>
    modelSummary(model).versions.map((build) => ({ x: build.capacityLitres, y: build.weightGrams })),
  );
}

/** v29's variant bar: 11 units wide with fully rounded ends, centred on the dots it joins. */
const BAR_WIDTH = 11;

export interface RangeBar {
  litres: number;
  lightestGrams: number;
  heaviestGrams: number;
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
          litres,
          lightestGrams,
          heaviestGrams: heaviest,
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
/** listing.css's dot stroke widths: half of each lies outside the radius. */
const DOT_STROKE = { usual: 2, packable: 3 } as const;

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

/** `size`: the outer size of the mark's build, height x width x depth in mm³, where the maker lists it. */
type Mark = Dot & { model: string; c?: PublicModel["buildClass"]; size?: number | undefined };

/** Half a mark's painted width: its radius and the half of its stroke that lies outside it. */
const markExtent = (d: Mark) => d.r + DOT_STROKE[d.c === "packable" ? "packable" : "usual"] / 2;

/**
 * How far apart two marks' centres must sit across for their painted shapes not to overlap at their heights: a dot is
 * a circle, an ultralight mark a square, each grown by half its stroke. 0 when they clear each other at any distance.
 */
function clearAcross(a: Mark, b: Mark): number {
  const [ea, eb] = [markExtent(a), markExtent(b)];
  const dy = Math.abs(a.y - b.y);
  const [squareA, squareB] = [a.c === "ultralight", b.c === "ultralight"];
  if (squareA && squareB) return dy < ea + eb ? ea + eb : 0;
  if (!squareA && !squareB) return dy < ea + eb ? Math.sqrt((ea + eb) ** 2 - dy ** 2) : 0;
  // A dot beside a square meets one of its sides within the square's height, and a corner above or below it.
  const [box, round] = squareA ? [ea, eb] : [eb, ea];
  const corner = Math.max(0, dy - box);
  return corner < round ? box + Math.sqrt(round ** 2 - corner ** 2) : 0;
}

const covers = (a: Mark, b: Mark) => Math.abs(a.x - b.x) < clearAcross(a, b) - 1e-9;

/**
 * Which side each bag of a pair takes where the owner has decided against the outer size rule (`markPositions`), with the
 * reason in `note`, which is never shown. A pair whose marks no longer cover each other leaves its entry unused.
 */
export interface PairSide {
  left: string;
  right: string;
  note: string;
}

export const PAIR_SIDES: readonly PairSide[] = [];

/**
 * Where each mark is drawn across. Two marks that cover each other move apart sideways, half each way, just far enough
 * that both show whole, outline included, in the plain case only: they cover no other mark, each is its bag's only mark
 * at its volume (so no range bar joins it), and once moved, inward from the plot's edge where they need to be, neither
 * covers any other mark. Every other mark stays where it is, and `placeNames` fans the names out. The left mark stays
 * left; at one volume a `PAIR_SIDES` entry decides, else the smaller build by outer size (height x width x depth) goes
 * left, so the chart reads as the bags feel; where a size is missing or both match, the lighter goes left, then the slug.
 */
function markPositions(marks: readonly Mark[], [low, high]: readonly [number, number], sides: readonly PairSide[]) {
  const pairKey = (a: string, b: string) => (a < b ? `${a} ${b}` : `${b} ${a}`);
  const named = new Set<string>();
  for (const { left, right, note } of sides) {
    if (left === right || !note.trim() || named.has(pairKey(left, right)))
      throw new Error(`PAIR_SIDES: ${left} and ${right} need two different bags, a note and a single entry`);
    named.add(pairKey(left, right));
  }
  const xs = marks.map((mark) => mark.x);
  const now = (i: number) => ({ ...(marks[i] as Mark), x: xs[i] as number });
  const alone = (mark: Mark) => marks.filter((m) => m.model === mark.model && m.x === mark.x).length === 1;
  const order = marks
    .map((_, i) => i)
    .sort((i, j) => {
      const [a, b] = [marks[i] as Mark, marks[j] as Mark];
      return a.x - b.x || b.y - a.y || (a.model < b.model ? -1 : 1);
    });
  const touching = (i: number) => order.filter((j) => j !== i && covers(now(i), now(j)));
  for (const i of order) {
    const [j] = touching(i);
    if (j === undefined || order.indexOf(j) < order.indexOf(i) || touching(i).length !== 1) continue;
    if (touching(j).length !== 1 || !alone(marks[i] as Mark) || !alone(marks[j] as Mark)) continue;
    let [left, right] = [i, j];
    const [a, b] = [marks[i] as Mark, marks[j] as Mark];
    if (a.model === b.model) continue;
    if (a.x === b.x) {
      const chosen = sides.find((side) => pairKey(side.left, side.right) === pairKey(a.model, b.model));
      const swap = chosen ? chosen.left === b.model : a.size !== undefined && b.size !== undefined && a.size > b.size;
      if (swap) [left, right] = [j, i];
    }
    const [p, q] = [now(left), now(right)];
    // Rounded up to the chart's tenth of a unit, so the rounding never leaves the outlines overlapping.
    const half = Math.ceil(((clearAcross(p, q) - (q.x - p.x)) / 2) * 10 - 1e-9) / 10;
    // Either mark's outline can be the outermost: a ring is wider than a small dot.
    const span = (x: number, mark: Mark) => [x - markExtent(mark), x + markExtent(mark)];
    const edges = [...span(p.x - half, p), ...span(q.x + half, q)];
    const inward = Math.max(0, low - Math.min(...edges)) + Math.min(0, high - Math.max(...edges));
    const nudge = (Math.sign(inward) * Math.ceil(Math.abs(inward) * 10 - 1e-9)) / 10;
    const moved = [round1(p.x - half + nudge), round1(q.x + half + nudge)] as const;
    const [was, wasRight] = [xs[left] as number, xs[right] as number];
    [xs[left], xs[right]] = moved;
    const outside = [...span(moved[0], p), ...span(moved[1], q)].some((x) => x < low - 1e-9 || x > high + 1e-9);
    if (outside || touching(left).length || touching(right).length) [xs[left], xs[right]] = [was, wasRight];
  }
  return xs;
}

/** A leader's usual length, and the clear space it keeps from the dot's outline and from the label. */
const LEADER = { length: 10, fromDot: 1, toLabel: 2, maxGap: 9 } as const;

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * The point a leader aims at: the anchored edge (the centre for stacked names), level with the dot but held within the
 * label's text box, which runs from 11 units above its baseline to 3 below.
 */
const leaderTarget = (dot: { y: number }, label: Pick<LabelSpec, "x" | "y">) => ({
  x: label.x,
  y: Math.min(Math.max(dot.y, label.y - 11), label.y + 3),
});

/** Aim at the leader's target. Extend the usual short leader across larger gaps. */
export function leaderLine(
  dot: { x: number; y: number; r: number },
  label: Pick<LabelSpec, "x" | "y" | "anchor">,
): Segment | null {
  const target = leaderTarget(dot, label);
  if (target.y === dot.y && round1(Math.abs(label.x - dot.x)) <= 13) return null;
  const dx = target.x - dot.x;
  const dy = target.y - dot.y;
  const distance = Math.hypot(dx, dy);
  const start = dot.r + LEADER.fromDot;
  const available = distance - start - LEADER.toLabel;
  const length = distance - start - LEADER.length > LEADER.maxGap ? available : Math.min(LEADER.length, available);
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

/** A density caption's width estimate: 7 px a character at the 13 px label size (the build cannot measure text). */
const CHAR_WIDTH = 7;

export interface LabelSpec {
  text: string;
  x: number;
  y: number;
  anchor: "start" | "end" | "middle";
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The room a density line's caption takes, with a margin, whichever side of its point it is anchored. */
export const captionBox = (r: Pick<RayLine, "lx" | "ly" | "anchor">): Box => ({
  x: r.lx - (r.anchor === "end" ? 55 : 0),
  y: r.ly - 14,
  w: 55,
  h: 19,
});

/**
 * The room a density caption's text takes, for its clearance from lines and other captions: 11 units above its baseline
 * to 3 below, as for names, and 2 units clear at each end.
 */
export const captionTextBox = (r: Pick<RayLine, "lx" | "ly" | "anchor" | "label">): Box => {
  const w = r.label.length * CHAR_WIDTH + 4;
  return { x: r.lx - (r.anchor === "end" ? w - 2 : 2), y: r.ly - 11, w, h: 14 };
};

/** The room a dot takes, with 2 units clear around it. */
export const dotBox = (x: number, y: number, r: number): Box => ({
  x: x - r - 2,
  y: y - r - 2,
  w: 2 * r + 4,
  h: 2 * r + 4,
});

export const hit = (a: Box, b: Box): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Whether a name reads as no dot's: its box is more than 16 units from the dot's centre, with no leader running from
 * within 8 units of that centre to within 8 units of the box. The placer and the static site's label check share it.
 */
export function detached(dot: { x: number; y: number }, box: Box, leader: Segment | null): boolean {
  const fromBox = (x: number, y: number) =>
    Math.hypot(Math.max(box.x - x, x - box.x - box.w, 0), Math.max(box.y - y, y - box.y - box.h, 0));
  if (fromBox(dot.x, dot.y) <= 16) return false;
  return !leader || Math.hypot(leader.x1 - dot.x, leader.y1 - dot.y) > 8 || fromBox(leader.x2, leader.y2) > 8;
}

type Spot = Pick<RayLine, "lx" | "ly" | "anchor">;

/**
 * Each caption of one unit, lightest line first, takes its first place clear of every dot, the captions already placed
 * and the unit's other lines. Where no place is clear, the line is drawn without its caption, or, with `dropLine`, is
 * left out.
 */
function placeCaptions(slots: Slot[], unit: "metric" | "imperial", dots: readonly Box[], dropLine: boolean): void {
  const lines = slots.flatMap((slot) => (slot[unit] ? [slot[unit] as RayLine & { spots?: Spot[] }] : [])).reverse();
  const placed: Box[] = [];
  for (const line of lines) {
    const spot = (line.spots ?? [line]).find((s) => {
      const text = captionTextBox({ ...s, label: line.label });
      return (
        !dots.some((dot) => hit(captionBox(s), dot)) &&
        !placed.some((other) => hit(text, other)) &&
        !lines.some((other) => other !== line && segmentHits(other, text, 0))
      );
    });
    delete line.spots;
    if (!spot) {
      line.captioned = false;
      const slot = slots.find((s) => s[unit] === line);
      if (dropLine && slot) slot[unit] = null;
      continue;
    }
    Object.assign(line, { lx: spot.lx, ly: spot.ly, anchor: spot.anchor });
    placed.push(captionTextBox({ ...spot, label: line.label }));
  }
}

/** Half the leader's 1-unit stroke (listing.css), so a name clears the painted line, not just its centre. */
const LEADER_CLEARANCE = 0.5;

/** Whether the segment passes through the box grown by `pad` on every side (Liang–Barsky clipping). */
export function segmentHits(s: Segment, b: Box, pad = LEADER_CLEARANCE): boolean {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  let enter = 0;
  let leave = 1;
  for (const [p, q] of [
    [-dx, s.x1 - (b.x - pad)],
    [dx, b.x + b.w + pad - s.x1],
    [-dy, s.y1 - (b.y - pad)],
    [dy, b.y + b.h + pad - s.y1],
  ] as const) {
    if (p === 0) {
      if (q <= 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) enter = Math.max(enter, t);
    else leave = Math.min(leave, t);
    if (enter >= leave) return false;
  }
  return true;
}

/** The distance from a point to the nearest point of the segment. */
function fromSegment(s: Segment, p: { x: number; y: number }): number {
  const dx = s.x2 - s.x1;
  const dy = s.y2 - s.y1;
  const t = Math.max(0, Math.min(1, ((p.x - s.x1) * dx + (p.y - s.y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(s.x1 + t * dx - p.x, s.y1 + t * dy - p.y);
}

/** In the first line's coordinate system its stroke is a horizontal box. */
function leadersTouch(a: Segment, b: Segment) {
  const dx = a.x2 - a.x1,
    dy = a.y2 - a.y1;
  const length = Math.hypot(dx, dy);
  const along = (x: number, y: number) => ((x - a.x1) * dx + (y - a.y1) * dy) / length;
  const across = (x: number, y: number) => ((y - a.y1) * dx - (x - a.x1) * dy) / length;
  return segmentHits(
    { x1: along(b.x1, b.y1), y1: across(b.x1, b.y1), x2: along(b.x2, b.y2), y2: across(b.x2, b.y2) },
    { x: 0, y: -LEADER_CLEARANCE, w: length, h: 2 * LEADER_CLEARANCE },
  );
}

/**
 * Two names in one row for marks drawn over each other (centres within half the smaller radius): side by side they
 * read as one name across both marks. Marks merely overlapping keep the side-by-side names the placer gives them.
 */
const sameRow = (a: { dot: Dot; box: Box }, b: { dot: Dot; box: Box }) =>
  Math.hypot(a.dot.x - b.dot.x, a.dot.y - b.dot.y) < Math.min(a.dot.r, b.dot.r) / 2 &&
  a.box.y < b.box.y + b.box.h &&
  b.box.y < a.box.y + a.box.h;

type LabelSearch = { reach: number; passes: number; expanded?: boolean };

type Names = readonly { model: string; text: string; dot: Dot }[];
type Marks = readonly (Dot & { c?: PublicModel["buildClass"] })[];

/**
 * Reserve the wider names first, with a stable tie break independent of listing order.
 * Both sets of ray captions need clearance because changing units never moves the bags.
 * Only a layout with two `sameRow` names is searched again with that rule, so every other chart keeps its layout
 * until the chart rework (D602); where the second search places no layout, the first stands.
 */
export function placeNames(
  names: Names,
  dots: Marks,
  bars: readonly RangeBar[],
  geometry: Pick<ChartGeometry, "slots" | "height">,
  search: LabelSearch = CROWDED.usual,
) {
  const first = placeAll(names, dots, bars, geometry, search, false);
  const rows = (first ?? []).map((label, i) => ({ dot: (names[i] as Names[number]).dot, box: label.box }));
  if (!rows.some((a, i) => rows.some((b, j) => j > i && sameRow(a, b)))) return first;
  return placeAll(names, dots, bars, geometry, search, true) ?? first;
}

function placeAll(
  names: Names,
  dots: Marks,
  bars: readonly RangeBar[],
  { slots, height }: Pick<ChartGeometry, "slots" | "height">,
  search: LabelSearch,
  apart: boolean,
) {
  const { width, left, right, top, bottom } = CHART_SIZE;
  // A caption left off keeps its place clear too, so one rule covers every line, as the label checks expect.
  const captions = slots.flatMap((s) => [s.metric, s.imperial].flatMap((r) => (r ? [captionBox(r)] : [])));
  const dotBoxes = dots.map(({ x, y, r }) => dotBox(x, y, r));
  const occupied = [
    ...captions,
    ...dotBoxes,
    ...bars.map(({ x, y, width, height }) => ({ x, y, w: width, h: height })),
  ];

  // Each model competes for one label here. Its full range still blocks label boxes.
  const neighbours = search.expanded ? names.map((n) => n.dot) : dots;
  const order = names
    .map((name, index) => ({
      ...name,
      index,
      nearby: names.filter((n) => Math.hypot(n.dot.x - name.dot.x, n.dot.y - name.dot.y) <= 2 * name.dot.r).length,
      crowd: neighbours.filter((d) => Math.hypot(d.x - name.dot.x, d.y - name.dot.y) <= CROWDED.radius).length,
    }))
    .sort((a, b) => b.text.length - a.text.length || (a.model < b.model ? -1 : 1));

  let worst = 0;
  const arrange = (outward = false, crowded = false) => {
    const leaders: Segment[] = [];
    const gaps: Segment[] = [];
    const boxes: Box[] = [];
    const named: { dot: Dot; box: Box }[] = [];
    const place = ({ model, text, dot, nearby }: (typeof order)[number]) => {
      // Include the halo and leave room for bold capitals in the fallback font.
      const w =
        Math.ceil([...text].reduce((sum, c) => sum + (/[ ilI]/.test(c) ? 5 : /[WMmw]/.test(c) ? 13 : 9.2), 0)) + 6;
      // The expanded search also checks nearby marks within one label row against their actual outlines.
      // A dot overlapping this one leaves no room for the usual margin: in the crowded round a leader's centre line
      // need only stay outside its painted outline, stroke included. The page draws dots over leaders, so the
      // leader's own half-unit stroke runs under that outline, never across it.
      const overlaps = (d: Dot) => crowded && Math.hypot(d.x - dot.x, d.y - dot.y) <= (search.expanded ? 20 : dot.r);
      const obstacles = [
        ...captions,
        ...dots.flatMap((d) => ((d.x === dot.x && d.y === dot.y) || overlaps(d) ? [] : [dotBox(d.x, d.y, d.r)])),
      ];
      const outlines = dots
        .filter((d) => overlaps(d) && (d.x !== dot.x || d.y !== dot.y))
        .map((d) => ({
          x: d.x,
          y: d.y,
          square: d.c === "ultralight",
          clear: d.r + DOT_STROKE[d.c === "packable" ? "packable" : "usual"] / 2,
        }));
      // An ultralight mark is a square, so its outline is a box, not a circle.
      const crosses = (leader: Segment, d: (typeof outlines)[number]) =>
        d.square
          ? segmentHits(leader, { x: d.x - d.clear, y: d.y - d.clear, w: 2 * d.clear, h: 2 * d.clear }, 0)
          : fromSegment(leader, d) <= d.clear;
      const blocked = (leader: Segment) =>
        obstacles.some((b) => segmentHits(leader, b)) || outlines.some((d) => crosses(leader, d));
      // Prefer a start within 8 units of the centre. Overlapping marks may need a larger gap.
      for (const limit of crowded ? [0.9] : [0.9, 5])
        for (const { x, y, anchor } of candidates(
          dot,
          nearby,
          outward ? names.length : 0,
          crowded ? search.reach : 72,
        )) {
          const inset = anchor === "middle" ? w / 2 : anchor === "start" ? 3 : w - 3;
          const box = { x: round1(x - inset), y: round1(y - 15), w, h: 21 };
          if (
            box.x <= left ||
            box.y <= top ||
            box.x + w >= width - right ||
            box.y + box.h >= height - bottom ||
            occupied.some((b) => hit(box, b)) ||
            boxes.some((b) => hit(box, b)) ||
            leaders.some((line) => segmentHits(line, box)) ||
            (apart && named.some((n) => sameRow(n, { dot, box })))
          )
            continue;
          const label = { text, x, y, anchor };
          const leader = leaderLine(dot, label);
          let gap: Segment | null = null;
          if (leader) {
            // Separate the starts of lines fanning out from the same point.
            if (outward && Math.abs(y - dot.y) > 22) {
              const side = x > dot.x ? 1 : -1;
              const sign = y > dot.y ? 1 : -1;
              const count = leaders.filter(
                (l) => Math.abs(l.x1 - dot.x) < 8 && Math.abs(l.y1 - dot.y) < 8 && (l.y1 - dot.y) * sign > 0,
              ).length;
              leader.x1 = round1(dot.x + side * (3 - count * 2));
              leader.y1 = round1(dot.y + sign * 7);
            }
            if (blocked(leader)) {
              const dx = leader.x2 - leader.x1,
                dy = leader.y2 - leader.y1;
              const len = Math.hypot(dx, dy);
              if (len <= limit + 1) continue;
              leader.x1 = round1(leader.x1 + (limit * dx) / len);
              leader.y1 = round1(leader.y1 + (limit * dy) / len);
              if (blocked(leader)) continue;
            }
            // No other line may pass through the gap between a line and its name either.
            const target = leaderTarget(dot, label);
            const toName = { x1: leader.x2, y1: leader.y2, x2: target.x, y2: target.y };
            if (
              boxes.some((b) => segmentHits(leader, b)) ||
              [...leaders, ...gaps].some((line) => leadersTouch(line, leader) || leadersTouch(line, toName))
            )
              continue;
            gap = toName;
          }
          // Moving the start off a blocked dot can take it too far out to read as this dot's line.
          if (detached(dot, box, leader)) continue;
          boxes.push(box);
          named.push({ dot, box });
          if (leader) leaders.push(leader);
          if (gap) gaps.push(gap);
          return { ...label, model, box, leader };
        }
      return null;
    };
    const placed: NonNullable<ReturnType<typeof place>>[] = [];
    for (const name of order) {
      const label = place(name);
      if (!label) {
        worst = name.index;
        return null;
      }
      placed[name.index] = label;
    }
    return placed;
  };
  // A short name can be boxed in by earlier placements. Give the most displaced name first choice
  // on the next pass, retaining the layout with the shortest worst leader.
  let best: ReturnType<typeof arrange> = null;
  let shortest = Infinity;
  const passes = (crowded = false) => {
    const seen = new Set<string>();
    // Past the usual 16 passes, the first complete layout will do.
    for (let pass = 0; pass < 16 || (crowded && !best && pass < search.passes); pass++) {
      // Once an order repeats, moving the same failed name to the front repeats the whole cycle.
      if (crowded) {
        const key = order.map((n) => n.index).join(",");
        if (seen.has(key)) break;
        seen.add(key);
      }
      const layout = arrange(false, crowded);
      if (layout) {
        let longest = 0;
        for (const { index } of order) {
          const l = layout[index]?.leader;
          if (!l) continue;
          const length = Math.hypot(l.x2 - l.x1, l.y2 - l.y1);
          if (length > longest) {
            longest = length;
            worst = index;
          }
        }
        if (longest < shortest) {
          best = layout;
          shortest = longest;
        }
        if (search.expanded || longest <= LEADER.length + 0.1) break;
      }
      const at = order.findIndex((n) => n.index === worst);
      if (at === 0) break;
      order.unshift(...order.splice(at, 1));
    }
  };
  if (!search.expanded) passes();
  if (!search.expanded && !best && order.some((n) => n.nearby > 3)) {
    // When several crowded points share a row, fill from the edges in, leaving space for the inner leaders.
    order.sort((a, b) => Math.abs(b.dot.x - PLOT_CENTRE) - Math.abs(a.dot.x - PLOT_CENTRE));
    best = arrange(true);
  }
  // Only when the usual passes and the edge-in pass all fail, so a chart they can place keeps its layout. A crowded
  // band needs the names with the most dots around them placed first and room looked for farther out.
  if (!best) {
    order.sort((a, b) => b.crowd - a.crowd || b.text.length - a.text.length || (a.model < b.model ? -1 : 1));
    passes(true);
  }
  return best;
}

const CROWDED = {
  radius: 60,
  usual: { reach: 120, passes: 16 },
  last: { reach: 180, passes: 64 },
} as const;

const PLOT_CENTRE = (CHART_SIZE.left + CHART_SIZE.width - CHART_SIZE.right) / 2;

/** Try either side, diagonals and directly above/below, expanding outwards. */
function* candidates(dot: Dot, nearby: number, outwardRows: number, reach: number): Generator<Omit<LabelSpec, "text">> {
  const step = 6;
  const offsets = (dy: number) => (dy === 0 ? [0] : [-dy, dy]);
  if (nearby > 3) {
    // Fan out from overlapping dots. Leave a gutter wide enough for the outer lines to clear the inner names.
    const dx = Math.max(outwardRows ? 60 : 18, nearby * 4);
    const sideOut = dot.x < PLOT_CENTRE ? -1 : 1;
    const sides = outwardRows ? [sideOut] : [sideOut, -sideOut];
    for (let row = 0; row <= (outwardRows || nearby); row++) {
      for (const dy of offsets(row * (outwardRows ? 22 : 30))) {
        for (const side of sides)
          yield { x: round1(dot.x + side * dx), y: round1(dot.y + 4 + dy), anchor: side > 0 ? "start" : "end" };
      }
    }
  }
  for (let radius = 0; radius <= reach; radius += step) {
    if (radius >= 24) {
      for (const dy of [-radius, radius]) yield { x: dot.x, y: round1(dot.y + 4 + dy), anchor: "middle" };
    }
    for (let offset = 0; offset <= radius; offset += step) {
      for (const dy of offsets(offset)) {
        const y = round1(dot.y + 4 + dy);
        const dx = 13 + radius - offset;
        yield { x: round1(dot.x + dx), y, anchor: "start" };
        yield { x: round1(dot.x - dx), y, anchor: "end" };
      }
    }
  }
}

type Preset = import("./routes.ts").TypeGroup["chart"];

const layouts = new WeakMap<
  PublicModel,
  {
    models: readonly PublicModel[];
    preset: Preset | undefined;
    sides: readonly PairSide[];
    layout: ReturnType<typeof layOut>;
  }
>();

/**
 * The SVG and its CSS angles must use the same geometry. A long list's pages each draw the same chart several times,
 * and placing its names is most of the work of building them, so the last layout of a list is kept.
 */
export function chartLayout(
  models: readonly PublicModel[],
  preset?: Preset,
  sides: readonly PairSide[] = PAIR_SIDES,
): ReturnType<typeof layOut> {
  // Each render sorts its models into a new array, so compare the models, not the array.
  const [first] = models;
  const kept = first && layouts.get(first);
  if (
    kept?.preset === preset &&
    kept?.sides === sides &&
    kept.models.length === models.length &&
    kept.models.every((model, i) => model === models[i])
  )
    return kept.layout;
  const layout = layOut(models, preset, sides);
  if (first) layouts.set(first, { models: [...models], preset, sides, layout });
  return layout;
}

function layOut(models: readonly PublicModel[], preset: Preset | undefined, sides: readonly PairSide[]) {
  const first = atHeight(models, preset, sides, 18);
  if (first.labels.length) return first;
  // A taller plot separates weight rows without changing volumes.
  for (const spacing of [24, 36, 60, 72]) {
    const taller = atHeight(models, preset, sides, spacing);
    if (taller.labels.length) return taller;
  }
  // Only when every search above has failed, so a chart they can place stays as it is. A crowded chart can need more
  // than 16 passes. The tallest go first: on the 43 to 45 bag charts measured, they failed fastest.
  for (const spacing of [36, 38, 34, 32]) {
    const longer = atHeight(models, preset, sides, spacing, CROWDED.last.passes);
    if (longer.labels.length) return longer;
  }
  // Coincident marks may leave no clear leader. Keep the original scale and the complete comparison table.
  return first;
}

function atHeight(
  models: readonly PublicModel[],
  preset: Preset | undefined,
  sides: readonly PairSide[],
  spacing: number,
  passes = 16,
) {
  const point = (build: PublicModel["builds"][number]) => ({ x: build.capacityLitres, y: build.weightGrams });
  const points = chartPoints(models);
  const { top, bottom } = CHART_SIZE;
  const initialHeight = Math.max(CHART_SIZE.height, top + bottom + spacing * models.length);
  const pouches = preset === "compact" && models.every((m) => m.category === "pouch");
  const g = chartGeometry(points, initialHeight, pouches ? "pouches" : preset);
  // Each model's lightest build gets the full dot; its other builds a smaller, lighter one, one per point (v29).
  // Dots and range bars carry the model's build class (`c-<class>`), which the stylesheet colours.
  const marks = models.flatMap((model) => {
    const { versions, weight } = modelSummary(model);
    const lightest = weight[0].versions[0];
    const other = versions.filter((version) => version !== lightest);
    return modelDots(point(lightest), other.map(point), g).map((dot) => {
      const here = versions.filter((b) => g.x(b.capacityLitres) === dot.x && g.y(b.weightGrams) === dot.y);
      const v = here.map((b) => b.slug).join(" ");
      const mm = here.find((b) => b.dimensionsMm)?.dimensionsMm;
      const size = mm ? mm.height * mm.width * mm.depth : undefined;
      return { ...dot, model: model.slug, v, c: model.buildClass, size };
    });
  });
  const xs = markPositions(marks, [CHART_SIZE.left, CHART_SIZE.width - CHART_SIZE.right], sides);
  const bars = models.flatMap((model) => {
    const versions = modelSummary(model).versions;
    return rangeBars([versions.map(point)], g).map((bar) => {
      const v = [bar.lightestGrams, bar.heaviestGrams]
        .map((grams) =>
          versions
            .filter((b) => b.capacityLitres === bar.litres && b.weightGrams === grams)
            .map((b) => b.slug)
            .join(" "),
        )
        .join("|");
      return { ...bar, model: model.slug, v, c: model.buildClass };
    });
  });
  const layout = (dots: typeof marks, search?: LabelSearch, useChartWidths = false) => {
    const names = models.map((model) => {
      // A model's first dot is its main one, where it now sits.
      const { x, y, r } = dots.find((dot) => dot.model === model.slug) as Dot;
      // Place by the full name's width, then draw the shorter chart name at the same anchor. Placing by the
      // short widths changes the search order and left /backpacks with 0 of 32 names. Until the chart rework (D416).
      const text = chartName(model);
      return {
        model: model.slug,
        text: !useChartWidths && text.length < model.name.length ? model.name : text,
        dot: { x, y, r },
      };
    });
    const labels = placeNames(names, dots, bars, g, search) ?? [];
    for (const label of labels) label.text = CHART_NAMES.get(label.model) ?? label.text;
    return { geometry: g, dots, bars, labels };
  };
  const apart = marks.map((dot, i) => ({ ...dot, x: xs[i] as number }));
  const byModel = () => layout(apart, { reach: spacing > 18 ? 300 : 180, passes, expanded: true }, true);
  if (spacing > 18) return byModel();
  const split = layout(apart);
  // Splitting a pair must never cost a name. A complete chart already wins any tie.
  if (split.labels.length === models.length) return split;
  const original = marks.every((dot, i) => dot.x === xs[i]) ? split : layout(marks);
  if (original.labels.length) return original;
  // Reclaim the space reserved for words the chart omits before changing the axes.
  const compact = layout(split.dots, CROWDED.last, true);
  return compact.labels.length ? compact : byModel();
}
