import type { PublicModel } from "@cj/schema";
import type { Drawing, DrawingSet } from "./drawings.ts";
import { modelSummary } from "./view.ts";

/** Exclusive upper edges in litres; unlisted types also have one band. Owner decision D237. */
export const DRAWING_BANDS: Readonly<Partial<Record<PublicModel["category"], readonly number[]>>> = {
  backpack: [],
  sling: [3, 6, 12],
  duffel: [],
};
/** A slug can join a named band within its type, or use an owner-chosen px/mm factor. */
export const DRAWING_OVERRIDES: Readonly<Partial<Record<string, string | number>>> = {};

/** Smallest current backpack side view: 163px at the old reference scale, 122.25px at 320px (rounded down). */
export const DRAWING_MIN_HEIGHT = 122;
/** 23.5rem column minus padding, ruler clearance and pair gap, at the 16px reference font. */
export const DRAWING_PAIR_WIDTH = 307;
export const DRAWING_ISO_GAP = 8;
export type DrawingScales = Readonly<Partial<Record<string, { pxPerMm: number; minimumZoom: number }>>>;
type Bands = Partial<Record<PublicModel["category"], readonly number[]>>;
type Overrides = Readonly<Partial<Record<string, string | number>>>;

export function drawingBand(
  model: PublicModel,
  bands: Bands = DRAWING_BANDS,
  overrides: Overrides = DRAWING_OVERRIDES,
): string {
  const override = overrides[model.slug];
  if (typeof override === "number") return `${model.category}:override:${model.slug}`;
  if (typeof override === "string") {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(override)) throw new Error("Invalid drawing band name");
    return `${model.category}:${override}`;
  }
  const edges = bands[model.category] ?? [];
  if (edges.some((edge, i) => !Number.isFinite(edge) || edge <= (edges[i - 1] ?? 0)))
    throw new Error("Drawing band edges must be positive and increasing");
  const litres = Math.max(0, ...model.builds.map((build) => build.capacityLitres ?? 0));
  const index = edges.findIndex((edge) => litres < edge);
  return `${model.category}:${index < 0 ? edges.length : index}`;
}

export function drawingViews(set: DrawingSet | undefined): [string, Drawing][] {
  const order: Readonly<Partial<Record<string, number>>> = { front: 0, side: 1, back: 2, iso: 4 };
  return (Object.entries(set ?? {}) as [string, Drawing | undefined][])
    .filter((entry): entry is [string, Drawing] => entry[1] !== undefined)
    .sort(([a], [b]) => (order[a] ?? 3) - (order[b] ?? 3));
}

/**
 * All cards and rulers use the same rounded geometry, including each drawing's body correction. The width is rounded
 * once, from the exact height: the browser paints the height from it, and a second rounding would show beside the ruler.
 */
export function viewSize(drawing: Drawing, heightPx: number): { width: number; height: number } {
  const height = heightPx * (drawing.scale ?? 1);
  return { width: Math.round((height * drawing.width) / drawing.height), height: Math.round(height) };
}

/**
 * The desktop ¾ view's painted height as a multiple of the to-scale views' mean painted height. Owner, 12 Dec 2026:
 * 1 until the owner says otherwise. The phone strip sizes its ¾ to the side view's footprint in CSS (listing.css).
 */
export const DESKTOP_ISO_HEIGHT = 1;

function listingHeight(views: readonly [string, Drawing][], key: string, height: number): number {
  if (key !== "iso") return height;
  const iso = views.find(([view]) => view === "iso")?.[1];
  const scaled = views.filter(([view]) => ["front", "side", "back"].includes(view));
  if (!iso || !scaled.length) return height;
  const mean =
    scaled.reduce((sum, [, view]) => sum + (viewSize(view, height).width * view.height) / view.width, 0) /
    scaled.length;
  // Rounded down to a whole width, but never losing more than a pixel of height: one width step is about 1.2 px of
  // height, so the frame is painted from 1 px under the target to about 0.2 px over it. This bounds the frame only: the
  // ink fills more of a ¾ view's frame than of the others'.
  const width = Math.ceil((mean * DESKTOP_ISO_HEIGHT - 1) * (iso.width / iso.height));
  return (width * iso.height) / iso.width / (iso.scale ?? 1);
}

/** Desktop perspective matches the other views’ mean visual height. The phone strip sets its height in CSS. */
export function listingViewHeight(set: DrawingSet | undefined, key: string, height: number): number {
  return listingHeight(drawingViews(set), key, height);
}

function widestPair(views: readonly [string, Drawing][], height: number): number {
  let max = 0;
  for (let i = 0; i < views.length; i += 2)
    max = Math.max(
      max,
      views
        .slice(i, i + 2)
        .reduce((sum, [key, view]) => sum + viewSize(view, listingHeight(views, key, height)).width, 0) +
        (views.slice(i, i + 2).length === 2 && views.slice(i, i + 2).some(([key]) => key === "iso")
          ? DRAWING_ISO_GAP
          : 0),
    );
  return max;
}

/** How far a height line and its label reach past the strip's edge beside a centred pair as wide as its column, in px. */
const LINE_OVERHANG = 9.25;

/**
 * How far right of the middle a card's pairs stand on the desktop, so that its height lines start in the strip: 0 where
 * they already do, else what the widest pair's line lacks, in rem, rounded up to a tenth.
 */
export function pairLead(set: DrawingSet, height: number): number {
  const spare = DRAWING_PAIR_WIDTH - widestPair(drawingViews(set), height);
  return Math.max(0, Math.ceil(((LINE_OVERHANG - spare / 2) / 16) * 10) / 10);
}

/** A drawing without measurements still fits its column. */
export function unscaledDrawingHeight(set: DrawingSet | undefined): number {
  const views = drawingViews(set);
  const ratio = widestPair(views, 1000) / 1000;
  let height = ratio > 0 ? Math.min(180, Math.floor(DRAWING_PAIR_WIDTH / ratio)) : 180;
  while (height > 1 && widestPair(views, height) > DRAWING_PAIR_WIDTH) height--;
  return height;
}

export function drawingScales(
  models: readonly PublicModel[],
  sets: Readonly<Record<string, DrawingSet>>,
  bands: Bands = DRAWING_BANDS,
  overrides: Overrides = DRAWING_OVERRIDES,
): DrawingScales {
  const groups = new Map<
    string,
    { model: PublicModel; set: DrawingSet; height: number; views: [string, Drawing][] }[]
  >();
  for (const model of models) {
    const set = sets[model.slug];
    if (!set) continue;
    const key = drawingBand(model, bands, overrides);
    const group = groups.get(key) ?? [];
    group.push({
      model,
      set,
      height: modelSummary(model).versions[0]?.dimensionsMm?.height ?? 0,
      views: drawingViews(set),
    });
    groups.set(key, group);
  }
  const result: Record<string, { pxPerMm: number; minimumZoom: number }> = {};
  for (const [key, entries] of groups) {
    const heightAt = (entry: (typeof entries)[number], factor: number) =>
      entry.height > 0 ? Math.round(entry.height * factor) : unscaledDrawingHeight(entry.set);
    const fits = (factor: number) =>
      entries.every((entry) => widestPair(entry.views, heightAt(entry, factor)) <= DRAWING_PAIR_WIDTH);
    const chosen = overrides[entries[0]?.model.slug ?? ""];
    let factor: number;
    if (typeof chosen === "number") {
      if (!Number.isFinite(chosen) || chosen <= 0 || !fits(chosen))
        throw new Error(`Drawing override does not fit ${key}`);
      factor = chosen;
    } else {
      const measured = entries.filter((entry) => entry.height > 0);
      let low = 0;
      let high = measured.length ? 1000 / Math.min(...measured.map((entry) => entry.height)) : 0;
      for (let i = 0; i < 40; i++) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
      }
      factor = low;
    }
    const minimum = Math.min(
      ...entries.flatMap((entry) =>
        entry.views.map(
          ([key, view]) =>
            (viewSize(view, listingHeight(entry.views, key, heightAt(entry, factor))).width * view.height) / view.width,
        ),
      ),
    );
    if (minimum < DRAWING_MIN_HEIGHT) throw new Error(`Drawing scale cannot fit ${key} above its minimum height`);
    result[key] = { pxPerMm: factor, minimumZoom: Math.ceil((DRAWING_MIN_HEIGHT / minimum) * 1e6) / 1e6 };
  }
  return result;
}

/** A shared zoom floor keeps every bag in a band at one factor, instead of clamping individual views. */
export function drawingScaleCss(scales: DrawingScales): string {
  return (
    `.listing-draw{--pair:${DRAWING_PAIR_WIDTH}px;--ig:${DRAWING_ISO_GAP}px}` +
    Object.entries(scales)
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([key, scale]) => (scale ? [`.listing-draw[data-scale="${key}"]{--mz:${scale.minimumZoom}}`] : []))
      .join("")
  );
}
