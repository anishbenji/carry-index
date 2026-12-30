import type { PublicBuild } from "@cj/schema";
import type { DrawingPanelSet } from "./drawing-sets.ts";
import type { Drawing, DrawingSet, PageSet } from "./drawings.ts";
import { CLASS_LIMIT_PX } from "./drawings.ts";

/** The widest pair of views a list's card shows side by side, in px. */
export const DRAWING_PAIR_WIDTH = 307;
/** The widest single view on a list, which a phone's row shows whole. */
export const LIST_VIEW_WIDTH = 305;
/** The same two in a bag page's 375 px panel: less 2rem beside its views, and a pair's 0.75rem gap. */
export const PAGE_PAIR_WIDTH = 331;
export const PAGE_VIEW_WIDTH = 343;
/** That pair in a bag's other state, whose rows have no height line to keep 1.25rem more for (`panelRules`). */
export const PAGE_STATE_PAIR_WIDTH = 351;
/** What a ¾, and a back beside a front, keep from the view before them, over the row's own gap (listing.css). */
const DRAWING_ISO_GAP = 8;
const RULE_ROOM = 22;
/** What a set with no published size is drawn at: its front's longest side, in px on a list. */
const UNSIZED_PX = 160;
/** On a phone's row a ¾ is at most this many times as tall as the tallest other view (owner, 26 Dec 2026). */
const ROW_ISO_MOST = 1.75;

export function drawingViews(set: PageSet | undefined): [string, Drawing][] {
  const order: Readonly<Partial<Record<string, number>>> = { front: 0, side: 1, back: 2, iso: 4 };
  const { open, packed, limit, drawnMm, lengthMm, ...views } = set ?? {};
  return Object.entries(views)
    .filter((entry): entry is [string, Drawing] => entry[1] !== undefined)
    .sort(([a], [b]) => (order[a] ?? 3) - (order[b] ?? 3));
}

/**
 * All cards and rulers use the same rounded geometry, including each drawing's body correction. The box is a whole
 * number of pixels, so layout never moves by a fraction of one; the drawing is fitted into it by its height
 * (`object-fit: contain`, card.css), which lands every body within half a pixel of its true height. The width is
 * rounded up so the height always binds: fitted by a rounded width, a tall, narrow view's height moved by up to half a
 * pixel times its height over width (0.8 px for a 0.62 view), enough to set bodies a pixel apart.
 */
export function viewSize(drawing: Drawing, heightPx: number): { width: number; height: number } {
  const height = Math.round(heightPx * (drawing.scale ?? 1));
  return { width: Math.ceil((height * drawing.width) / drawing.height - 1e-9), height };
}

/** How a set is drawn. Every height is what `viewSize` takes for the view it is of. */
export interface DrawnSize {
  /** The scale its lines are drawn at, in px for each published mm. Absent where the bag publishes no size. */
  pxPerMm?: number;
  /** The height line's length. */
  linePx: number;
  /** The front's, side's and back's, whose bodies are all this tall. */
  bodyPx: number;
  isoPx: number;
  /** The ¾'s on a phone's row, where a tall one would leave the other views under empty space. */
  rowIsoPx: number;
}

/**
 * How large a set is drawn for a version of this published size (ADR-0061): the front's body has the longer of its
 * published height and width at the class's scale, and the ¾'s longest inked side is as long as the front's, or its
 * `ISO_SHARES` share of it. A ¾ in `ISO_BODY_LENGTHS` has its body as long as the front's body instead. A state of the
 * bag has no published size: it is drawn to its `STATE_LENGTHS` row, at the same scale. `times` is the page's scale over
 * a list's.
 */
export function drawnSize(
  set: PageSet,
  size: { height: number; width: number } | null | undefined,
  times = 1,
): DrawnSize {
  const { limit, front, side, back, iso } = set;
  const scale = limit && (CLASS_LIMIT_PX * times) / limit;
  const pxPerMm = size && scale ? scale : undefined;
  const tall = set.drawnMm ?? size?.height ?? 0;
  const state = scale && set.lengthMm && scale * set.lengthMm;
  if (!front) {
    const longest = state || UNSIZED_PX * times;
    const isoPx = (longest * iso.height) / Math.max(iso.width, iso.height) / (iso.scale ?? 1);
    return { linePx: 0, bodyPx: 0, isoPx, rowIsoPx: isoPx };
  }
  let body = state || (UNSIZED_PX * times * front.height) / Math.max(front.width, front.height) / (front.scale ?? 1);
  if (size && pxPerMm) body = pxPerMm * (size.width > tall && front.aspect ? size.width / front.aspect : tall);
  const bodyPx = Math.round(body);
  const linePx = pxPerMm ? Math.round(tall * pxPerMm) : bodyPx;
  const drawn = [front, side, back].flatMap((view) => (view ? [viewSize(view, bodyPx)] : []));
  const [first] = drawn;
  let [isoPx, rowIsoPx] = [bodyPx, bodyPx];
  if (iso && first) {
    const height = iso.body
      ? (bodyPx * Math.max(1, front.aspect ?? 1) * iso.height) / iso.body
      : (Math.max(first.width, first.height) * (iso.share ?? 1) * iso.height) / Math.max(iso.width, iso.height);
    const most = ROW_ISO_MOST * Math.max(...drawn.map((view) => view.height));
    [isoPx, rowIsoPx] = [height, Math.min(height, most)].map((px) => px / (iso.scale ?? 1)) as [number, number];
  }
  return { ...(pxPerMm && { pxPerMm }), linePx, bodyPx, isoPx, rowIsoPx };
}

/** `builds` with the height `set` is drawn at (`DRAWN_HEIGHTS`), which its height line's label must read. */
export const drawnBuilds = (set: PageSet | undefined, builds: readonly PublicBuild[]): readonly PublicBuild[] => {
  const height = set?.drawnMm;
  if (!height) return builds;
  return builds.map((build) => ({
    ...build,
    dimensionsMm: build.dimensionsMm && { ...build.dimensionsMm, height },
    dimensionsInches: build.dimensionsInches && { ...build.dimensionsInches, height: height / 25.4 },
  }));
};

/** The height `viewSize` takes for one of the views `drawnSize` sized. */
export const drawnHeight = (view: string, size: DrawnSize): number => (view === "iso" ? size.isoPx : size.bodyPx);

/**
 * Throws where a set, drawn on a list for one of its published `sizes`, has a view wider than a phone's row shows whole,
 * or a body longer than its class's limit allows, as a family's exception could make it.
 */
export function checkDrawnSizes(
  set: DrawingSet,
  sizes: readonly ({ height: number; width: number } | null)[],
  most = LIST_VIEW_WIDTH,
): void {
  for (const size of sizes.length ? sizes : [null]) {
    const drawn = drawnSize(set, size);
    for (const [view, drawing] of drawingViews(set)) {
      const width = viewWidth(view, drawing, drawn);
      if (width > most)
        throw new Error(`the ${view} view is ${width} px wide on a list, over the ${most} px its row holds`);
    }
    const body = Math.max(drawn.bodyPx, drawn.linePx, drawn.bodyPx * (set.front.aspect ?? 0));
    // Bodies are whole pixels, so the limit is too.
    if (size !== null && body > Math.round(1.05 * CLASS_LIMIT_PX))
      throw new Error(
        `its body is ${Math.round(body)} px long on a list, over 1.05 times its class's ${CLASS_LIMIT_PX} px`,
      );
  }
}

/**
 * The rows a page puts a set's views in: the first two and the next two side by side where the pair, and its lines for
 * each of the `builds` drawn, fit in `most` px, and one above the other where they do not.
 */
export function viewRows(
  set: PageSet | undefined,
  size: DrawnSize,
  most: number,
  builds: readonly Pick<PublicBuild, "dimensionsMm">[] = [],
): [string, Drawing][][] {
  const views = drawingViews(set);
  const rows: [string, Drawing][][] = [];
  for (let i = 0; i < views.length; i += 2) {
    const pair = views.slice(i, i + 2);
    if (rowWidth(pair, size) + lineOver(pair, size, builds) <= most) rows.push(pair);
    else rows.push(...pair.map((view) => [view]));
  }
  return rows;
}

/**
 * How far the width or depth line of a row's last view passes its drawing on the right, in px: the line is as long as the
 * size it states, and stands under the body's middle. Its left end is not counted: the row keeps room there for the
 * height line.
 */
export function lineOver(
  row: readonly [string, Drawing][],
  { bodyPx, pxPerMm = 0 }: DrawnSize,
  builds: readonly Pick<PublicBuild, "dimensionsMm">[],
): number {
  const [view, drawing] = row.at(-1) ?? [];
  if (!drawing || view === "iso" || drawing.tilt) return 0;
  const longest = Math.max(0, ...builds.map((b) => b.dimensionsMm?.[view === "side" ? "depth" : "width"] ?? 0));
  const end = viewMiddle(drawing, bodyPx) + (longest * pxPerMm) / 2;
  return Math.max(0, Math.ceil(end - viewSize(drawing, bodyPx).width));
}

/** The width a row's views take: their own, and the room a ¾ or a back's height line keeps from the view before it. */
export const rowWidth = (row: readonly [string, Drawing][], size: DrawnSize): number =>
  row.reduce((sum, [view, drawing], i) => {
    const before = i === 0 || drawing.tilt ? 0 : view === "iso" ? DRAWING_ISO_GAP : view === "back" ? RULE_ROOM : 0;
    return sum + viewWidth(view, drawing, size) + before;
  }, 0);

/** One of a tilted view's lines: its middle, in px from the image's top left, and its label's turn in degrees. */
export interface TiltedLine {
  x: number;
  y: number;
  turn: number;
}

/**
 * Where a tilted view's lines run, as long as the sizes they state: the width line under the bag along its long edge, the
 * height line square to it past the bag's lower end, each label outside its line. `room` is how far the lines pass the
 * image. Undefined for a level view.
 */
export function tiltedLines(
  drawing: Drawing,
  { bodyPx, linePx }: Pick<DrawnSize, "bodyPx" | "linePx">,
): { width: TiltedLine; height: TiltedLine; room: { left: number; right: number; bottom: number } } | undefined {
  const { tilt } = drawing;
  if (!tilt) return undefined;
  const image = viewSize(drawing, bodyPx);
  const cos = Math.cos((tilt.angle * Math.PI) / 180);
  const sin = Math.sin((tilt.angle * Math.PI) / 180);
  // From a point seen level, px from the image's middle, back to the image as drawn.
  const drawn = (along: number, down: number) => ({
    x: image.width / 2 + along * cos - down * sin,
    y: image.height / 2 + along * sin + down * cos,
  });
  const lower = Math.sign(tilt.angle);
  const middle = tilt.middle * image.height;
  const base = tilt.base * image.height;
  const reach = (tilt.span * linePx) / 2;
  // In shares of the bag's height, so a small drawing keeps its proportions. A sling's strap ends pass its stated width.
  const under = base + 0.1 * linePx;
  const beside = middle + lower * (reach + 0.2 * linePx);
  const ends = [
    drawn(middle - reach, under),
    drawn(middle + reach, under),
    drawn(beside, base - (bodyPx + linePx) / 2),
    drawn(beside, base - (bodyPx - linePx) / 2),
  ];
  // With the thickness of a line, which its turn puts on either side.
  const past = (by: readonly number[]) => Math.ceil(Math.max(0, ...by.map((px) => px + 1)));
  return {
    width: { ...drawn(middle, under), turn: tilt.angle },
    height: { ...drawn(beside, base - bodyPx / 2), turn: tilt.angle - lower * 90 },
    room: {
      left: past(ends.map(({ x }) => -x)),
      right: past(ends.map(({ x }) => x - image.width)),
      bottom: past(ends.map(({ y }) => y - image.height)),
    },
  };
}

/** The width a view takes in its row: its image's, and what a tilted view's lines add beside it. */
export function viewWidth(view: string, drawing: Drawing, size: DrawnSize): number {
  const room = tiltedLines(drawing, size)?.room;
  return viewSize(drawing, drawnHeight(view, size)).width + (room ? room.left + room.right : 0);
}

/** How far a view's ink hangs under its body's base at `heightPx`, in px: 0 for a ¾ or a tilted view. */
export const viewHang = (drawing: Drawing, heightPx: number): number =>
  Math.round(((drawing.below ?? 0) * viewSize(drawing, heightPx).height) / drawing.height);

/** How far a view's body middle is from its left edge at `heightPx`, in px: half its width where none is measured. */
export function viewMiddle(drawing: Drawing, heightPx: number): number {
  const { width, height } = viewSize(drawing, heightPx);
  // The image keeps its shape inside a width rounded up (`viewSize`), so its ink starts half the difference in.
  const px = height / drawing.height;
  return (width - drawing.width * px) / 2 + (drawing.middle ?? drawing.width / 2) * px;
}

/**
 * How rows that stand one above the other, each starting with a front or a back, share one body middle: `pad` is the
 * width that moves a centred row by half as much, to the right when positive, and `line` how much further left than its
 * view the row's height line stands, to share the widest view's. A row too wide for its `room` moves as far as it can,
 * and one whose line passes its last drawing (`over`, from `lineOver`) no further than leaves the line in the room.
 * A stack of single views (`alone`) puts their bodies in the middle of the room; rows of two are centred whole.
 */
export function stackRows(
  rows: readonly { left: number; width: number; over?: number }[],
  room: number,
  alone: boolean,
): { pad: number; line: number }[] {
  // All from the middle of the room, where each row is centred: its body's middle, and how far that can move either way.
  const centred = rows.map(({ left, width, over = 0 }) => ({
    width,
    over,
    at: left - width / 2,
    spare: Math.max(0, room - width) / 2,
  }));
  const from = Math.max(...centred.map(({ at, spare }) => at - spare));
  const to = Math.min(...centred.map(({ at, spare }) => at + spare));
  const lines = centred.flatMap(({ at, spare, over }) => (over ? [at + spare - over] : []));
  const shared = alone && from <= to ? Math.min(to, Math.max(from, 0)) : (from + to) / 2;
  const middle = Math.min(shared, ...lines);
  const within = (move: number, spare: number) => Math.min(spare, Math.max(-spare, move));
  const moved = centred.map(({ width, at, spare }) => ({ width, spare, move: within(middle - at, spare) }));
  const leftmost = Math.min(...moved.map(({ width, move }) => move - width / 2));
  return moved.map(({ width, spare, move }) => ({
    pad: Math.round(2 * move),
    // Beside a row wider than the room, no further left than the room.
    line: Math.round(Math.min(move - width / 2 - leftmost, spare + move)),
  }));
}

/**
 * How much larger than on a list a bag's page draws it: one scale for all its sets, so its versions and sizes compare,
 * to 1.4 and no more than leaves every view within a panel (`PAGE_VIEW_WIDTH`).
 */
export function pageScale(drawn: readonly Pick<DrawingPanelSet, "set" | "builds">[]): number {
  const fits = (times: number) =>
    drawn.every(({ set, builds }) => {
      if (!set) return true;
      const size = drawnSize(set, builds[0]?.dimensionsMm, times);
      return drawingViews(set).every(([view, drawing]) => viewWidth(view, drawing, size) <= PAGE_VIEW_WIDTH);
    });
  let percent = 140;
  while (percent > 1 && !fits(percent / 100)) percent--;
  return percent / 100;
}
