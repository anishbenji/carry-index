import { matchesGlob } from "node:path";
import { cleanDrawing, compactDrawing } from "../../apps/web/build/drawings.ts";
import { parseLimit } from "../../packages/checks/src/edge.ts";
import { compressed, loadRouteBudgets, SITE_DIR } from "../../packages/checks/src/route-budgets.ts";

/** The tolerances tried, in viewBox units, smallest first. Above 0.6 the line work visibly changes, so it ends there. */
export const TOLERANCES: readonly number[] = [0.3, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6];

/** A point in whole tenths of a viewBox unit, the precision the site build can rewrite to relative commands. */
type Point = readonly [x: number, y: number];

/** The squared distance from `p` to the segment `a`-`b` (not its line: a hairpin's tip lies on the line). */
function distanceSquared(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return (p[0] - a[0] - t * dx) ** 2 + (p[1] - a[1] - t * dy) ** 2;
}

/** Douglas-Peucker between the first and last point, with its own stack: one outline can hold thousands of points. */
function simplifyLine(points: readonly Point[], tolerance: number): Point[] {
  const keep = new Set([0, points.length - 1]);
  const spans: Array<readonly [number, number]> = [[0, points.length - 1]];
  for (let span = spans.pop(); span; span = spans.pop()) {
    const [from, to] = span;
    let [far, at] = [tolerance * tolerance, -1];
    for (let i = from + 1; i < to; i++) {
      const d = distanceSquared(points[i] as Point, points[from] as Point, points[to] as Point);
      if (d > far) [far, at] = [d, i];
    }
    if (at < 0) continue;
    keep.add(at);
    spans.push([from, at], [at, to]);
  }
  return points.filter((_, i) => keep.has(i));
}

/**
 * A closed outline has no ends to hold still, so it is split at its first point and the point farthest from that one.
 * An outline too small to keep three corners at this tolerance (a mesh dot) keeps all of its points.
 */
function simplifyRing(ring: readonly Point[], tolerance: number): readonly Point[] {
  const first = ring[0] as Point;
  let [far, at] = [0, 0];
  for (const [i, p] of ring.entries()) {
    const d = (p[0] - first[0]) ** 2 + (p[1] - first[1]) ** 2;
    if (d > far) [far, at] = [d, i];
  }
  const out = simplifyLine(ring.slice(0, at + 1), tolerance);
  const back = simplifyLine([...ring.slice(at), first], tolerance);
  const simplified = [...out, ...back.slice(1, -1)];
  return simplified.length < 3 ? ring : simplified;
}

const SUBPATH = /M([^MZ]*)(Z?)/g;
const COORDINATES = /^\s*-?\d+(?:\.\d+)?(?:[\s,]+-?\d+(?:\.\d+)?)*\s*$/;

/**
 * Path data rounded to whole tenths and simplified to `tolerance` viewBox units, or undefined when it uses anything
 * but absolute `M`, implicit lines and `Z`. Every point written is one of the drawing's own, rounded.
 */
export function simplifyPathData(d: string, tolerance: number): string | undefined {
  if (d.replace(SUBPATH, "").trim() !== "") return undefined;
  let out = "";
  for (const [, body = "", close = ""] of d.matchAll(SUBPATH)) {
    if (!COORDINATES.test(body)) return undefined;
    const numbers = body.trim().split(/[\s,]+/);
    if (numbers.length % 2 !== 0) return undefined;
    const points: Point[] = [];
    for (let i = 0; i < numbers.length; i += 2) {
      const p: Point = [Math.round(Number(numbers[i]) * 10), Math.round(Number(numbers[i + 1]) * 10)];
      const last = points.at(-1);
      if (!last || last[0] !== p[0] || last[1] !== p[1]) points.push(p);
    }
    const kept = (close ? simplifyRing : simplifyLine)(points, tolerance * 10);
    out += `M${kept.map(([x, y]) => `${x / 10} ${y / 10}`).join(" ")}${close}`;
  }
  return out;
}

/**
 * The drawing with its metadata dropped and every line path simplified. Throws on a drawing the site build would
 * refuse, and on one with no path to simplify. A path with other commands (a clip rectangle) is left as drawn.
 */
export function simplifyDrawing(svg: string, tolerance: number): string {
  let simplified = 0;
  // `cleanDrawing` has checked the markup: attribute values are double-quoted, and only a path has a `d`.
  const text = cleanDrawing(svg).replace(/ d="([^"]*)"/g, (whole, d: string) => {
    const path = simplifyPathData(d, tolerance);
    if (path === undefined) return whole;
    simplified++;
    return ` d="${path}"`;
  });
  if (simplified === 0) throw new Error("no path made only of M, lines and Z to simplify");
  return text;
}

/** The bytes a drawing takes as the site serves it: compacted by the build, at the size gate's largest measure. */
export function servedSize(svg: string): number {
  const { gzip, brotli } = compressed(compactDrawing(cleanDrawing(svg)));
  return Math.max(gzip, brotli);
}

/** The smallest per-file limit the size gate holds `file` (its path in the site) to. Throws when no row covers it. */
export function limitFor(root: string, file: string, eachFileRows: readonly { path: string; limit: string }[]): number {
  const loaded = loadRouteBudgets(root);
  if (!loaded.ok) throw new Error(loaded.problems.join("; "));
  const limits = [
    ...eachFileRows.filter((row) => matchesGlob(`${SITE_DIR}/${file}`, row.path)),
    ...loaded.budgets.files.filter((row) => row.files.some((pattern) => matchesGlob(file, pattern))),
  ].map((row) => parseLimit(String(row.limit)) ?? Number.NaN);
  const limit = Math.min(...limits);
  if (!Number.isFinite(limit)) throw new Error(`${file}: no readable size limit covers it`);
  return limit;
}

export interface Fit {
  text: string;
  tolerance: number;
  size: number;
  fits: boolean;
}

/** The drawing at the smallest tolerance that brings it within `limit` bytes; at the largest, with `fits` false, if none does. */
export function fitDrawing(svg: string, limit: number): Fit {
  let fit: Fit | undefined;
  for (const tolerance of TOLERANCES) {
    const text = simplifyDrawing(svg, tolerance);
    const size = servedSize(text);
    fit = { text, tolerance, size, fits: size <= limit };
    if (fit.fits) break;
  }
  return fit as Fit;
}

/**
 * The share of the original's ink that changed: pixels that are ink in one render and paper in the other, over the
 * original's ink pixels. Each render is one grey value per pixel (0 black, 255 white); darker than half is ink.
 */
export function inkDifference(original: ArrayLike<number>, optimised: ArrayLike<number>): number {
  if (original.length !== optimised.length) throw new Error("the two renders have different sizes");
  let [ink, changed] = [0, 0];
  for (let i = 0; i < original.length; i++) {
    const was = (original[i] as number) < 128;
    if (was) ink++;
    if (was !== (optimised[i] as number) < 128) changed++;
  }
  if (ink === 0) throw new Error("the original render has no ink");
  return changed / ink;
}
