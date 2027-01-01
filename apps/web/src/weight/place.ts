export interface BuildPt {
  litres: number;
  grams: number;
  imperial: string;
  fabricIdx: number;
  /** The version's name where the list has one fabric to name, or both fabrics of a version in two. */
  name?: string | undefined;
}

export interface BagRecord {
  idx: number;
  slug: string;
  fullName: string;
  shortName: string;
  classIdx: number; // 0 structured, 1 ultralight, 2 packable
  builds: BuildPt[];
  volume?: string | undefined; // in words, where it is our estimate or the bag expands
  /** For a bag that expands: the weight its level bar sits at, and its other volumes. */
  level?: number | undefined;
  sizes: readonly number[];
  minL: number;
  maxL: number;
  minG: number;
  maxG: number;
}

export interface ScreenDot {
  x: number;
  y: number;
  r: number;
  /** Each fabric with a build here, lightest first: builds at one spot share a mark. */
  fabrics: number[];
}

export interface ScreenBag {
  bag: BagRecord;
  active: boolean; // matches current filter
  /** Position after separating ranges at the same volume. */
  x: number;

  yTop: number; // heaviest build (smallest screen y)
  yBot: number; // lightest build (largest screen y)
  hasRange: boolean;
  dots: ScreenDot[];
  /** Its bars: upright across its weights, level across its volumes. */
  bars: Box[];
  /** Those bars as drawn, with the slashes of one a break takes the middle out of. */
  parts: Box[];
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where a caption stands. No pointer crosses a solid one. */
export interface Caption extends Box {
  solid?: boolean;
}

export interface PlacedLabel {
  bagIdx: number;
  lines: string[];
  x: number; // text anchor x
  y: number; // first-line baseline y
  align: "left" | "right" | "center";
  /** Leader from anchor on bag (x1,y1) to edge near label (x2,y2), or null if adjacent. */
  leader: Line | null;
  box: Box;
}

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PlotRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
}

const MAIN_R = 5.6;
const SUB_R = 3.4;

/**
 * Assign minimal horizontal micro-lanes to bags that share the EXACT same volume (litres)
 * AND whose vertical spans overlap in screen space. Uses greedy interval graph colouring
 * so non-overlapping bags at the same volume stay on the true gridline (offset = 0).
 */
export function layoutScreenBags(
  bags: readonly BagRecord[],
  activeSet: ReadonlySet<string> | null,
  xOf: (litres: number) => number,
  yOf: (grams: number) => number,
  compact: boolean,
): ScreenBag[] {
  const screenBags = bags.map<ScreenBag>((bag) => ({
    bag,
    active: !activeSet || activeSet.has(bag.slug),
    x: xOf(bag.minL),
    yTop: yOf(bag.maxG),
    yBot: yOf(bag.minG),
    hasRange: bag.maxG > bag.minG && bag.minL === bag.maxL,
    dots: [],
    bars: [],
    parts: [],
  }));

  // Each side stops short of the midpoint to the next volume.
  const volumes = [...new Set(bags.map((b) => b.minL))].sort((a, b) => a - b);
  for (const [i, v] of volumes.entries()) {
    const left = xOf(v - Math.min(0.3995, 0.49 * (v - (volumes[i - 1] ?? v - 1)))) - xOf(v);
    const right = xOf(v + Math.min(0.3995, 0.49 * ((volumes[i + 1] ?? v + 1) - v))) - xOf(v);
    const lanes: number[] = [];
    const col = screenBags
      .filter((s) => s.bag.minL === v)
      .sort((a, b) => a.yTop - b.yTop)
      .map((s) => {
        let j = lanes.findIndex((end) => end + 11 < s.yTop);
        if (j < 0) j = lanes.length;
        lanes[j] = s.yBot;
        return [s, j] as const;
      });
    const gaps = lanes.length - 1;
    if (gaps) {
      const spread = Math.min(right - left, 12 * gaps);
      const offset = Math.max(left, Math.min(-spread / 2, right - spread));
      for (const [s, j] of col) s.x += offset + (j * spread) / gaps;
    }
  }
  for (const sb of screenBags) {
    const b = sb.bag;
    // An expanding version has a mark at each of its volumes.
    const larger = b.builds.flatMap((p) => (p.grams === b.level ? b.sizes.map((litres) => ({ ...p, litres })) : []));
    for (const [j, pt] of [...b.builds, ...larger].entries()) {
      const x = pt.litres === b.minL ? sb.x : xOf(pt.litres);
      const y = yOf(pt.grams);
      const near = (a: number, b: number) => Math.round(a * 2) === Math.round(b * 2);
      const same = sb.dots.find((d) => near(d.x, x) && near(d.y, y));
      if (!same) sb.dots.push({ x, y, r: j ? SUB_R : compact ? 4.9 : MAIN_R, fabrics: [pt.fabricIdx] });
      else if (!same.fabrics.includes(pt.fabricIdx)) same.fabrics.push(pt.fabricIdx);
    }
    if (sb.hasRange) sb.bars.push({ x: sb.x - 1.65, y: sb.yTop, w: 3.3, h: sb.yBot - sb.yTop });
    if (b.level) {
      const xs = sb.dots.map((d) => d.x),
        x = Math.min(...xs);
      sb.bars.push({ x, y: yOf(b.level) - 1.65, w: Math.max(...xs) - x, h: 3.3 });
    }
  }

  return screenBags;
}

/** Straight-line distance across `x` and `y`. Run for every candidate place, where `Math.hypot` is slow. */
export const length = (x: number, y: number) => Math.sqrt(x * x + y * y);

export function boxesHit(a: Box, b: Box, pad = 0): boolean {
  return a.x - pad < b.x + b.w && b.x - pad < a.x + a.w && a.y - pad < b.y + b.h && b.y - pad < a.y + a.h;
}

export function wrapTwoLines(text: string): [string, string] | null {
  if (text.length < 9) return null;
  const off = (i: number) => Math.abs(i - text.length / 2);
  let best = -1;
  for (let i = 0; i < text.length; i++) if (text[i] === " " && (best < 0 || off(i) < off(best))) best = i;
  if (best < 2 || text.length - best < 2) return null;
  return [text.slice(0, best), text.slice(best + 1)];
}
