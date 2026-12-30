import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MAX_DRAWING_BYTES } from "../../apps/web/build/drawings.ts";
import type { View } from "../../apps/web/src/drawings.ts";
import { EXTRA_VIEWS, OPEN_VIEWS, VIEWS } from "../../apps/web/src/drawings.ts";
import { inputReader, RepoInputError } from "../../packages/deploy/src/repo-read.ts";
import { absentViewsSchema } from "../../packages/schema/src/drawing-measures.ts";
import type { Fit } from "./optimise.ts";
import { fitDrawing, TOLERANCES } from "./optimise.ts";

/** The default required views. Unscaled views are optional. */
export const SERVED_VIEWS = [...VIEWS, ...EXTRA_VIEWS] as const;
/** Kept with the set when the handoff has them, never served: extra views and the sheet of all views (""). */
export const UNSERVED_VIEWS = ["interior", ""] as const;

export const sketchName = (set: string, view: string): string => `${set}-sketch${view && `-${view}`}.svg`;

export const UNSCALED_VIEWS = ["packed", ...OPEN_VIEWS] as const;
type UnscaledView = (typeof UNSCALED_VIEWS)[number];

/**
 * The views a set leaves out on purpose: `none` in its `measures.json` under `repo`. That is all these tools read of the
 * file, as a new set has it before its drawings are prepared and measured.
 */
export function absentViews(repo: string, set: string): View[] {
  const path = `${set}/sketch/measures.json`;
  let text: string;
  try {
    text = inputReader(repo, "drawings").read(path);
  } catch (error) {
    if (error instanceof RepoInputError && error.code === "missing") return [];
    throw error;
  }
  // A parser's own message repeats some of the file's text, so none is passed on.
  const refuse = (reason: string) => new Error(`drawings/${path}: ${reason}`);
  let measures: unknown;
  try {
    measures = JSON.parse(text);
  } catch {
    throw refuse("is not valid JSON");
  }
  if (typeof measures !== "object" || measures === null || Array.isArray(measures)) throw refuse("is not an object");
  if (!("none" in measures)) return [];
  const views = absentViewsSchema.safeParse(measures.none);
  if (!views.success) throw refuse("none is not a list of views to leave out");
  return views.data;
}

/** A redraw must preserve even a missing approved file. */
export function sketchViews(
  set: string,
  folder: string,
  out: string,
  approved: readonly UnscaledView[],
  absent: readonly View[],
) {
  const extras = UNSCALED_VIEWS.filter((view) => {
    const name = sketchName(set, view);
    if (existsSync(join(folder, name))) return true;
    if (approved.includes(view) || existsSync(join(out, name))) throw new Error(`${name}: not in ${folder}`);
    return false;
  });
  if (extras.includes("packed") && extras.length > 1)
    throw new Error(`${set}: only one unscaled drawing allowed with packed`);
  for (const name of readdirSync(folder)) {
    if (
      name.startsWith(`${set}-sketch-open-`) &&
      name.endsWith(".svg") &&
      !OPEN_VIEWS.some((view) => sketchName(set, view) === name)
    )
      throw new Error(`${name}: only open, open-2 and open-3 are allowed`);
  }
  if (!extras.includes("packed"))
    for (const view of OPEN_VIEWS.slice(0, extras.length)) {
      if (!extras.includes(view)) throw new Error(`${sketchName(set, view)}: not in ${folder}`);
    }
  for (const view of absent) {
    const name = sketchName(set, view);
    if (existsSync(join(folder, name)) || existsSync(join(out, name)))
      throw new Error(`${name}: conflicts with "none" in measures.json`);
  }
  return [...SERVED_VIEWS.filter((view) => !absent.includes(view)), ...extras];
}

/** The file's text, or undefined when there is none. Throws, before reading, on a file larger than the build takes. */
export function readSketch(folder: string, name: string): string | undefined {
  const path = join(folder, name);
  if (!existsSync(path)) return undefined;
  if (statSync(path).size > MAX_DRAWING_BYTES) throw new Error(`${name}: larger than ${MAX_DRAWING_BYTES} bytes`);
  return readFileSync(path, "utf8");
}

/** The command line's set id and folder, then any further arguments. The id becomes a path, so it must be a plain name. */
export function setArguments(args: readonly string[], usage: string): { set: string; folder: string; rest: string[] } {
  const [set, folder, ...rest] = args;
  if (!set || !folder || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(set)) throw new Error(`usage: bun tools/drawings/${usage}`);
  return { set, folder, rest };
}

/** Whether two paths lead to one file, through links or a different spelling. */
function isSameFile(a: string, b: string): boolean {
  if (!existsSync(a) || !existsSync(b)) return false;
  const [x, y] = [statSync(a, { bigint: true }), statSync(b, { bigint: true })];
  return x.dev === y.dev && x.ino === y.ino;
}

/**
 * Optimises the set in `folder` into `out`, or writes nothing (`fits` false) when a served view is over its limit at the
 * largest tolerance. A file the site never serves cannot stop the set: one that is missing or cannot be optimised is
 * left out. Any other sketch of the set directly in `out` is then removed, so no old drawing stays beside new views.
 * Throws, with nothing written, on a served view the build would refuse, and when a file in `out` is the signed-off
 * file itself: overwriting it would leave nothing to compare the result with.
 */
export function optimiseSet(
  set: string,
  folder: string,
  out: string,
  limitOf: (name: string) => number,
  approved: readonly UnscaledView[] = [],
  absent: readonly View[] = [],
): { fits: boolean; report: string[] } {
  const views = sketchViews(set, folder, out, approved, absent);
  for (const name of [...views, ...UNSERVED_VIEWS].map((view) => sketchName(set, view))) {
    if (isSameFile(join(folder, name), join(out, name)))
      throw new Error(`${name}: ${out} holds the signed-off file itself`);
  }
  const written = new Map<string, string>();
  const report: string[] = [];
  let over = false;
  for (const view of views) {
    const name = sketchName(set, view);
    const svg = readSketch(folder, name);
    if (svg === undefined) throw new Error(`${name}: not in ${folder}`);
    const limit = limitOf(name);
    let fit: Fit;
    try {
      fit = fitDrawing(svg, limit);
    } catch (error) {
      throw new Error(`${name}: ${error instanceof Error ? error.message : error}`);
    }
    const { text, tolerance, size, fits } = fit;
    written.set(name, text);
    if (!fits) over = true;
    const verdict = fits ? "" : `: OVER at the largest tolerance, ${TOLERANCES.at(-1)}`;
    report.push(
      `${name}: ${svg.length} B to ${text.length} B, tolerance ${tolerance}, served ${size} B of ${limit} B${verdict}`,
    );
  }
  for (const view of UNSERVED_VIEWS) {
    const name = sketchName(set, view);
    try {
      const svg = readSketch(folder, name);
      if (svg === undefined) continue;
      const { text, tolerance } = fitDrawing(svg, Number.POSITIVE_INFINITY);
      written.set(name, text);
      report.push(`${name}: ${svg.length} B to ${text.length} B, tolerance ${tolerance} (not served)`);
    } catch (error) {
      report.push(`${name}: skipped, not served: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (over) return { fits: false, report: [...report, `${set}: nothing written`] };
  mkdirSync(out, { recursive: true });
  for (const [name, text] of written) writeFileSync(join(out, name), text);
  for (const entry of readdirSync(out, { withFileTypes: true })) {
    const { name } = entry;
    if (entry.isDirectory() || written.has(name) || !name.startsWith(`${set}-sketch`) || !name.endsWith(".svg"))
      continue;
    rmSync(join(out, name));
    report.push(`${name}: the replaced file is removed`);
  }
  return { fits: true, report: [...report, `${set}: ${written.size} files written`] };
}
