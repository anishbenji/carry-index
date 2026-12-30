import type { Page } from "@playwright/test";
import { gridDrawing, viewBoxOf, viewBoxSize } from "../../apps/web/build/drawings.ts";
import type { PreparedRow } from "../../apps/web/build/prepared-drawings.ts";

/** The drawing moved by `x` and `y` of its units: what a comparison must still tell from the drawing itself. */
export const nudged = (svg: string, x: number, y = x): string =>
  svg.replace(/(<svg\b[^>]*>)/, `$1<g transform="translate(${x} ${y})">`).replace(/<\/svg>\s*$/, "</g></svg>");

// Cap canvases at 2000x2000 (4 Mpx) while tiling at 2x scale so pixel-diff bounds stay valid.
export const TILE = 2000;

export function tilesFor(width: number, height: number) {
  const full = { width: Math.ceil(width * 2), height: Math.ceil(height * 2) };
  const tiles: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (let y = 0; y < full.height; y += TILE) {
    for (let x = 0; x < full.width; x += TILE) {
      tiles.push({ x, y, width: Math.min(TILE, full.width - x), height: Math.min(TILE, full.height - y) });
    }
  }
  return { full, tiles };
}

/** How many pixels of two paintings differ, and by how many levels of 255 the worst does. */
export interface Difference {
  pixels: number;
  worst: number;
}

export async function comparePairs(
  page: Page,
  svgs: string[],
  pairs: Array<[number, number]>,
  width: number,
  height: number,
) {
  const { full, tiles } = tilesFor(width, height);
  return page.evaluate(
    async ({ svgs, pairs, full, tiles }) => {
      const images: HTMLImageElement[] = [];
      for (const svg of svgs) {
        const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        const img = new Image();
        img.src = url;
        await img.decode();
        URL.revokeObjectURL(url);
        images.push(img);
      }
      const canvases = images.map(() => document.createElement("canvas"));
      let canvas = { width: 0, height: 0 };
      let inked = 0;
      const diffs = pairs.map(() => ({ pixels: 0, worst: 0 }));
      for (const tile of tiles) {
        const data = images.map((img, n) => {
          const c = canvases[n] as HTMLCanvasElement;
          c.width = tile.width;
          c.height = tile.height;
          canvas = { width: Math.max(canvas.width, c.width), height: Math.max(canvas.height, c.height) };
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("no 2d context");
          ctx.drawImage(img, -tile.x, -tile.y, full.width, full.height);
          const raw = ctx.getImageData(0, 0, tile.width, tile.height).data;
          return new Uint32Array(raw.buffer, raw.byteOffset, raw.byteLength >>> 2);
        });
        const base = data[0] ?? new Uint32Array();
        for (let i = 0; i < base.length; i++) if (base[i] !== 0) inked++;
        for (let p = 0; p < pairs.length; p++) {
          const [aIdx, bIdx] = pairs[p] as [number, number];
          const a = data[aIdx] as Uint32Array;
          const b = data[bIdx] as Uint32Array;
          const total = diffs[p] as { pixels: number; worst: number };
          for (let i = 0; i < a.length; i++) {
            const av = a[i] as number;
            const bv = b[i] as number;
            if (av === bv) continue;
            total.pixels++;
            let d = Math.abs((av & 255) - (bv & 255));
            const g = Math.abs(((av >>> 8) & 255) - ((bv >>> 8) & 255));
            if (g > d) d = g;
            const r = Math.abs(((av >>> 16) & 255) - ((bv >>> 16) & 255));
            if (r > d) d = r;
            const al = Math.abs((av >>> 24) - (bv >>> 24));
            if (al > d) d = al;
            if (d > total.worst) total.worst = d;
          }
        }
      }
      return { canvas, inked, diffs };
    },
    { svgs, pairs, full, tiles },
  );
}

/** A prepared drawing as a page shows it, cut off at its own frame less `narrower` units, in its place in its raw frame. */
export function cutAtItsFrame(text: string, { frame, grid }: PreparedRow, narrower = 0): string {
  const [x, y, whole, height] = viewBoxOf(text);
  const width = whole - narrower * grid;
  const own = text
    .replace(/ viewBox="[^"]*"/, ` viewBox="${x} ${y} ${width} ${height}"`)
    .replace("<svg", `<svg x="${x}" y="${y}" width="${width}" height="${height}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${frame.map((n) => n * grid).join(" ")}">${own}</svg>`;
}

/** How far one pixel may differ, of 255, where the smallest move differs by less: a browser's own rounding. */
const WORST_LEVELS = 32;
/** Ink cut off takes a pixel from black to nothing; a cut only smooths the edges it leaves another way, by under a third. */
const CUT_LEVELS = 128;

/**
 * Paints a raw drawing and its prepared one, both in the raw frame. The prepared one must draw what the raw one draws on
 * the same grid, closer than a move of 0.003 raw px, and must differ from the raw one by less than the grid's own
 * rounding can. `cut` is the prepared one cut off at its own frame, and must lose no ink. `problems` names what it fails; `notes` holds the figures.
 */
export async function paintDifference(
  page: Page,
  raw: string,
  shown: string,
  cut: string,
): Promise<{ problems: string[]; notes: Record<string, string> }> {
  const { width, height } = viewBoxSize(raw);
  const gridded = viewBoxSize(shown).width !== width;
  const source = gridded ? gridDrawing(raw) : raw;
  const unit = gridded ? 3 : 1;
  const svgs = [source, shown, nudged(source, 0.003 * unit), nudged(source, 0.5 * unit), cut];
  const pairs: Array<[number, number]> = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 4],
  ];
  if (gridded) {
    svgs.push(raw, nudged(raw, 1 / 6, 1 / 6), nudged(raw, 1 / 6, -1 / 6));
    pairs.push([5, 1], [5, 6], [5, 7]);
  }
  const { inked, diffs } = await comparePairs(page, svgs, pairs, width, height);
  const [same, tiny, visible, lost, rounded, downRight, upRight] = diffs as [
    Difference,
    Difference,
    Difference,
    Difference,
    ...Difference[],
  ];
  const problems: string[] = [];
  const notes: Record<string, string> = { pixels: JSON.stringify({ inked, same, tiny, visible, lost }) };
  if (rounded && downRight && upRight) {
    const limit = {
      pixels: Math.max(downRight.pixels, upRight.pixels),
      worst: Math.max(downRight.worst, upRight.worst),
    };
    notes["grid pixels"] = JSON.stringify({ rounded, limit });
    if (rounded.pixels >= limit.pixels || rounded.worst > limit.worst)
      problems.push(`it differs from the raw drawing by more than its grid rounds (${notes["grid pixels"]})`);
  }
  const worst = Math.max(WORST_LEVELS, tiny.worst);
  if (same.pixels > tiny.pixels || same.worst > worst)
    problems.push(`it does not draw what the raw drawing draws (${notes.pixels})`);
  if (lost.worst >= CUT_LEVELS) problems.push(`its frame cuts off ink (${JSON.stringify(lost)})`);
  // Nothing passes on a blank painting, or on one too coarse to show a move. Where even the smallest move turns a pixel
  // from white to black no move can turn one further, so there the count alone must show it.
  if (inked <= 1000 || visible.pixels <= tiny.pixels || (worst < 255 && visible.worst <= worst))
    problems.push(`the comparison could not see a move of half a unit (${notes.pixels})`);
  return { problems, notes };
}
