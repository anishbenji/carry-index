import type { PreparedRow } from "../../apps/web/build/prepared-drawings.ts";

type Point = [number, number];

// Independent of the build's converter, so the two cannot share a mistake.
export function absolutePoints(
  d: string,
  add = (a: number, b: number) => a + b,
): Array<{ cmd: string; pts: number[] }> {
  const tokens = d.match(/[MLQCSZmlqcsz]|[-+]?(?:\d+\.?\d*|\.\d+)/g) ?? [];
  const out: Array<{ cmd: string; pts: number[] }> = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let cmd = "";
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i] ?? "";
    if (/[A-Za-z]/.test(token)) {
      cmd = token;
      i++;
      if (cmd === "Z" || cmd === "z") {
        out.push({ cmd: "Z", pts: [] });
        x = startX;
        y = startY;
        continue;
      }
    } else if (cmd === "M") cmd = "L";
    else if (cmd === "m") cmd = "l";
    const rel = cmd === cmd.toLowerCase();
    const count = { Q: 4, S: 4, C: 6 }[cmd.toUpperCase()] ?? 2;
    const args = tokens.slice(i, i + count).map(Number);
    i += count;
    const pts = args.map((v, k) => (rel ? add(k % 2 === 0 ? x : y, v) : v));
    out.push({ cmd: cmd.toUpperCase(), pts });
    x = pts[count - 2] ?? x;
    y = pts[count - 1] ?? y;
    if (cmd === "M" || cmd === "m") {
      startX = x;
      startY = y;
    }
  }
  return out;
}

const pathData = (svg: string): string[] => [...svg.matchAll(/<path\b[^>]*\sd="([^"]*)"/g)].map((m) => m[1] ?? "");

function outlines(d: string): Point[][] {
  const out: Point[][] = [];
  for (const { cmd, pts } of absolutePoints(d)) {
    if (cmd === "M") out.push([]);
    const outline = out.at(-1);
    if (cmd === "Z") outline?.push([...(outline[0] as Point)]);
    else outline?.push([pts[0] ?? Number.NaN, pts[1] ?? Number.NaN]);
  }
  return out;
}

function toSegment(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** The most a point may move on the grid, in raw units. */
const GRID_MOVE = 1 / 3;

function strayPoint(points: Point[], outline: Point[]): Point | undefined {
  let at = 0;
  return points.find((p) => {
    const away = () => toSegment(p, outline[at] as Point, outline[at + 1] ?? (outline[at] as Point));
    while (at < outline.length - 1 && away() > GRID_MOVE) at++;
    return away() > GRID_MOVE;
  });
}

/** Everything but what preparing may change: the frame, the paths' points and, on the grid, the units of a line's width. */
const rest = (svg: string, unit: number, grid: PreparedRow["grid"]): string =>
  svg
    .replace(/^<svg\b[^>]*>/, (root) => root.replace(/\s(?:viewBox|width|height)="[^"]*"/g, ""))
    .replace(/(<path\b[^>]*\sd=")[^"]*"/g, '$1"')
    .replace(/(\sstroke-width=")([^"]*)"/g, (own, start: string, width: string) =>
      grid === 1 ? own : `${start}${(Number(width) / unit).toFixed(2)}"`,
    );

/** Why the prepared path `after` does not draw the raw path `before`, or undefined. */
function pathProblem(before: string, after: string, grid: PreparedRow["grid"]): string | undefined {
  if (/[^MLQZmlqz\d\s,.eE+-]/.test(before)) return after === before ? undefined : "it is changed, not copied";
  if (grid === 1) {
    const [want, got] = [absolutePoints(before), absolutePoints(after)];
    if (got.map(({ cmd }) => cmd).join("") !== want.map(({ cmd }) => cmd).join("")) return "its commands differ";
    const moved = want.findIndex(({ pts }, n) => pts.some((v, k) => !(Math.abs(v - (got[n]?.pts[k] ?? NaN)) <= 0.05)));
    return moved < 0 ? undefined : `its point ${moved + 1} is more than 0.05 of a unit away`;
  }
  if (/[CSQ]/i.test(after)) return "it has a curve, and the grid draws lines only";
  const [inputs, outputs] = [outlines(before), outlines(after)];
  if (outputs.length !== inputs.length) return `it has ${outputs.length} outlines, not ${inputs.length}`;
  for (const [k, input] of inputs.entries()) {
    const output = (outputs[k] ?? []).map(([x, y]): Point => [x / grid, y / grid]);
    const [last, end] = [input.at(-1) as Point, output.at(-1) as Point];
    const missed =
      strayPoint(input, output) ??
      strayPoint(output, input) ??
      (Math.hypot(end[0] - last[0], end[1] - last[1]) < GRID_MOVE ? undefined : end);
    if (missed) return `outline ${k + 1}: the point ${missed.join(" ")} is more than 1/3 of a unit away`;
  }
  return undefined;
}

/**
 * Why a prepared drawing is not its raw one, or undefined: only its frame and its paths' numbers may differ, each point
 * stays where it was (within 0.05 of a raw unit, or 1/3 on the grid), and it is no longer than the raw one.
 */
export function rawProblem(raw: string, text: string, { grid }: Pick<PreparedRow, "grid">): string | undefined {
  if (rest(text, grid, grid) !== rest(raw, 1, grid))
    return "more than its frame and points differ from the raw drawing";
  const [inputs, outputs] = [pathData(raw), pathData(text)];
  for (const [k, before] of inputs.entries()) {
    const problem = pathProblem(before, outputs[k] ?? "", grid);
    if (problem) return `path ${k + 1} does not draw its raw path: ${problem}`;
  }
  const length = (svg: string) => svg.length - (/^<svg\b[^>]*>/.exec(svg)?.[0].length ?? 0);
  if (length(text) > length(raw)) return `it is longer than the raw drawing, ${length(text)} and ${length(raw)}`;
  return undefined;
}
