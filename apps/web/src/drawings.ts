import type { DrawingMeasures } from "@cj/schema";

/** Required unless the set's `measures.json` leaves one out on purpose (`none`). */
export const VIEWS = ["front", "side"] as const;
/** Additional views (`iso` is ¾). */
export const EXTRA_VIEWS = ["back", "iso"] as const;
export type View = (typeof VIEWS)[number] | (typeof EXTRA_VIEWS)[number];

export const OPEN_VIEWS = ["open", "open-2", "open-3"] as const;

/** The drawing's path in the repository and in the site, which are the same (the gate's drawing row). */
export const drawingFile = (code: string, view: View | "packed" | (typeof OPEN_VIEWS)[number]): string =>
  `drawings/${code}/sketch/${code}-sketch-${view}.svg`;

/** A drawing in the frame the page gives it, trimmed to its ink by the build. */
export interface Drawing {
  src: string;
  width: number;
  height: number;
  /**
   * How much taller than its height line this view is drawn, so that its body is as tall as the line (D325), or as wide as
   * the front's for a back drawn lying down.
   */
  scale?: number;
  /** A back drawn lying down, whose upright line is the bag's depth. */
  upright?: "depth" | undefined;
  /** What hangs under the body's base (straps, feet), in frame units. Absent for an unmeasured view. */
  below?: number;
  /** How far the body's middle is from the frame's left edge, in frame units. Absent for a ¾ view. */
  middle?: number;
  /** A front's body width over its body height, from its measured edges. Only on a bag wider than tall. */
  aspect?: number;
  /** A ¾ view's measured body length. */
  body?: number;
}

/** A drawing's viewBox, its four numbers as its root `<svg>` gives them. */
export type ViewBox = readonly [minX: number, minY: number, width: number, height: number];

/** Where a body sits in a drawing whose raw frame is as big as it was when it was measured. */
export type Body = Omit<NonNullable<DrawingMeasures["side"]>, "of"> & {
  left?: number | undefined;
  right?: number | undefined;
};

/** Throws unless a view's body, as measured, is inside the drawing's raw `frame`, top above bottom. */
export function checkBody(
  { top, bottom, middle, left = 0, right = left }: Body,
  view: View,
  [, , width, height]: ViewBox,
): void {
  if (!(top >= 0 && top < bottom && bottom <= height)) {
    throw new Error(`the ${view} view's body [${top}, ${bottom}] must lie within 0-${height}, top first`);
  }
  if (!(middle > 0 && middle < width)) {
    throw new Error(`the ${view} view's body middle ${middle} must lie within 0-${width}`);
  }
  if (!(left >= 0 && right <= width))
    throw new Error(`the ${view} view's left and right edges [${left}, ${right}] must lie within 0-${width}`);
}

/** Throws unless a front's or a back's edges stand either side of its body's middle, evenly to within 1 % of the body's width. */
export function checkBodyEdges(body: DrawingMeasures["front" | "back"]): void {
  if (body?.left === undefined || body.right === undefined)
    throw new Error("a bag wider than tall needs its body's left and right edges in its measures.json");
  const { left, right, middle: centre } = body;
  const middle = (left + right) / 2;
  if (!(right > left && Math.abs(middle - centre) <= (right - left) / 100))
    throw new Error(
      `the middle of its left and right edges, ${middle}, is not its body's, ${centre}: measure both again`,
    );
}

/**
 * The longest published side each drawing class takes, in mm (ADR-0061). A list draws every bag of a class at one scale,
 * its limit `CLASS_LIMIT_PX` long.
 */
export const DRAWING_CLASSES = [300, 400, 600, 800] as const;
export type DrawingClass = (typeof DRAWING_CLASSES)[number];
/** 10 cm is then 64, 48, 32 or 24 px, so a grid square is always whole pixels. */
export const CLASS_LIMIT_PX = 192;

/** The class of a bag whose longest published side is `mm`. A side of exactly 40 cm is in the class above. */
export function sizeClass(mm: number): DrawingClass {
  const limit = DRAWING_CLASSES.find((most) => (most === 400 ? mm < most : mm <= most));
  if (!limit) throw new Error(`its longest side, ${mm} mm, is over the largest drawing class, 800 mm`);
  return limit;
}

/** What sets a bag's class: the size of each of its versions, and what the owner chose in its own set. */
export interface SizedBag {
  sizes: readonly ({ height: number; width: number } | null)[];
  chosen?: DrawingMeasures["chosen"];
}

const longestSide = ({ sizes, chosen }: SizedBag): number =>
  Math.max(0, ...sizes.flatMap((size) => (size ? [chosen?.length ?? size.height, size.width] : [])));

/**
 * The one class every version of a bag is drawn in, or none when it publishes no size: that of the largest of its
 * `product`'s sizes, where it is one of several that would fall in different classes.
 */
export function drawingClass(bag: SizedBag, product: readonly SizedBag[] = []): DrawingClass | undefined {
  const own = longestSide(bag);
  if (!own) return undefined;
  const shared = sizeClass(Math.max(own, ...product.map(longestSide)));
  return bag.chosen?.class ?? shared;
}

/**
 * `limit` is the bag's class (`drawingClass`), the same for all its sets. Absent for a bag that publishes no size.
 * `drawnMm` is the height chosen for the bag, and `lengthMm` the length chosen for a state (`chosen` in `measures.json`).
 * `litres` is the volume the bag's own set shows, where that is not the bag's own (`volume` there).
 */
interface SetSize {
  limit?: DrawingClass;
  drawnMm?: number;
  lengthMm?: number;
  litres?: number;
  packed?: Drawing;
  open?: (Drawing & { label: string })[];
}
export type DrawingSet = SetSize & { front: Drawing } & (
    | { side: Drawing; back?: Drawing; iso?: Drawing }
    | { side?: never; back?: Drawing; iso: Drawing }
    | { side?: never; back?: Drawing; iso?: never }
  );
/** A set a bag's own page draws. That of a state may be a ¾ or a side alone, which no list or card takes. */
export type PageSet =
  | DrawingSet
  | (SetSize & { front?: never; side?: never; back?: never; iso: Drawing })
  | (SetSize & { front?: never; side: Drawing; back?: never; iso?: never });
