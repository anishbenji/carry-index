import type { DrawingMeasures } from "@cj/schema";
import { DRAWING_FAMILIES, DRAWN_HEIGHTS } from "./drawing-decisions.ts";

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
  /** How much taller than its height line this view is drawn, so that its body is as tall as the line (D325). */
  scale?: number;
  /** What hangs under the body's base (straps, feet), in frame units. Absent for a tilted bag or an unmeasured view. */
  below?: number;
  /** How far the body's middle is from the frame's left edge, in frame units. Absent for a ¾ view. */
  middle?: number;
  /** A front's body width over its body height, from its measured edges. Only on a bag wider than tall. */
  aspect?: number;
  /** A ¾ view's row in `ISO_SHARES`. */
  share?: number;
  /** A ¾ view's measured body length. */
  body?: number;
  /** A view of a bag drawn at an angle, whose lines run along the bag's own axes. Absent for a level or unmeasured bag. */
  tilt?: Tilt;
}

/**
 * Where a tilted bag's body sits, seen level with its long edge: `base` its lower edge and `middle` its middle, each from
 * the image's middle as a share of the image's height. `span` is its longest published width over its height.
 */
export interface Tilt {
  readonly angle: number;
  readonly base: number;
  readonly middle: number;
  readonly span: number;
}

/** A drawing's viewBox, its four numbers as its root `<svg>` gives them. */
export type ViewBox = readonly [minX: number, minY: number, width: number, height: number];

/** Where a body sits in a drawing whose raw frame is as big as it was when it was measured. */
export type Body = Omit<NonNullable<DrawingMeasures["back"]>, "of">;

/** Throws unless a view's body, as measured, is inside the drawing's raw `frame`, top above bottom. */
export function checkBody({ top, bottom, middle, angle }: Body, view: View, [, , width, height]: ViewBox): void {
  if (!(top >= 0 && top < bottom && bottom <= height)) {
    throw new Error(`the ${view} view's body [${top}, ${bottom}] must lie within 0-${height}, top first`);
  }
  if (!(middle > 0 && middle < width)) {
    throw new Error(`the ${view} view's body middle ${middle} must lie within 0-${width}`);
  }
  if (angle !== undefined && !(Math.abs(angle) > 0 && Math.abs(angle) < 90)) {
    throw new Error(`the ${view} view's body is at ${angle} degrees, not between -90 and 90; a level bag has no angle`);
  }
}

/** Throws unless a front's edges stand either side of its body's middle, evenly to within 1 % of the body's width. */
export function checkBodyEdges(front: DrawingMeasures["front"]): void {
  if (front?.left === undefined || front.right === undefined)
    throw new Error("a bag wider than tall needs its body's left and right edges in its measures.json");
  const { left, right, middle: centre } = front;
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

/** The one class every version of a bag is drawn in, or none when it publishes no size. */
export function drawingClass(
  slug: string,
  sizes: readonly ({ height: number; width: number } | null)[],
): DrawingClass | undefined {
  const sides = sizes.flatMap((size) => (size ? [DRAWN_HEIGHTS[slug] ?? size.height, size.width] : []));
  if (!sides.length) return undefined;
  const own = sizeClass(Math.max(...sides));
  return DRAWING_FAMILIES.find(({ bags }) => bags.includes(slug))?.limit ?? own;
}

/** A view's `tilt`, from its checked body in its raw frame; undefined for a level bag or one with no published size. */
export function bodyTilt(
  { bottom, middle, angle }: Body,
  [, , width, height]: ViewBox,
  sizes: readonly ({ height: number; width: number } | null)[],
): Tilt | undefined {
  const measured = sizes.filter((size) => size !== null);
  if (angle === undefined || !measured.length) return undefined;
  return {
    angle,
    base: bottom / height - 0.5,
    middle: (middle - width / 2) / height,
    span: Math.max(...measured.map((size) => size.width)) / Math.min(...measured.map((size) => size.height)),
  };
}

/**
 * `limit` is the bag's class (`drawingClass`), the same for all its sets. Absent for a bag that publishes no size.
 * `drawnMm` is its row in `DRAWN_HEIGHTS`, and `lengthMm` a state's in `STATE_LENGTHS`.
 */
interface SetSize {
  limit?: DrawingClass;
  drawnMm?: number;
  lengthMm?: number;
  packed?: Drawing;
  open?: (Drawing & { label: string })[];
}
export type DrawingSet = SetSize & { front: Drawing } & (
    | { side: Drawing; back?: Drawing; iso?: Drawing }
    | { side?: never; back?: Drawing; iso: Drawing }
    | { side?: never; back?: never; iso?: never }
  );
/** A set a bag's own page draws. That of a state may be a ¾ alone, which no list or card takes. */
export type PageSet = DrawingSet | (SetSize & { front?: never; side?: never; back?: never; iso: Drawing });

/**
 * Larger text widens the labels but not the drawings, so the room under a view, and on a phone's row between two, grows
 * faster than the text.
 */
const TILTED_CSS =
  ".tilted{position:relative;display:flex;align-items:flex-start;margin-bottom:max(.4rem,2rem - 26px)}" +
  ".tilted svg{flex:none;zoom:var(--z,1)}" +
  ".tilt-line{position:absolute;inset:0 auto auto 0;display:flex;align-items:flex-end;pointer-events:none}" +
  ".tilt-line>span{width:0;height:0;rotate:calc((var(--ga,0)*10 + var(--gb,0) + var(--gc,0)/10 + var(--gd,0)/100)*var(--gm,1)*1deg)}" +
  ".tilt-line .dw{margin:0}" +
  "@media screen and (max-width:899px){.drawing-strip .vw.vw:has(.tilted){--left:max(.3125rem,1rem - 11px);--right:var(--left)}}";

/** The digits a tilted line's turn is written in (`shiftClass`). */
const DIGIT_CSS = [..."abcd"]
  .flatMap((place) => Array.from({ length: 9 }, (_, i) => `.g${place}${i + 1}{--g${place}:${i + 1}}`))
  .concat(".gm{--gm:-1}")
  .join("");

/** The rules for a tilted bag's lines, for a sheet whose page draws one of these sets; "" for every other. */
export function tiltedCss(sets: readonly (PageSet | undefined)[]): string {
  return sets.some((set) => set?.front?.tilt || set?.back?.tilt) ? TILTED_CSS + DIGIT_CSS : "";
}

/**
 * Digit classes (`ga` tens, `gb` ones, `gc` tenths, `gd` hundredths, `gm` minus) for a number under 100, as
 * `TILTED_CSS` reads them. Zero digits emit no class; non-finite values or 100% and above stop the build.
 */
export function shiftClass(percent: number): string | undefined {
  if (!Number.isFinite(percent)) {
    throw new Error(`shift ${percent}% is outside the digit classes (under 100%)`);
  }
  const hundredths = Math.round(Math.abs(percent) * 100);
  if (hundredths >= 10_000) {
    throw new Error(`shift ${percent}% is outside the digit classes (under 100%)`);
  }
  if (!hundredths) return undefined;
  const digits = [
    Math.floor(hundredths / 1000),
    Math.floor(hundredths / 100) % 10,
    Math.floor(hundredths / 10) % 10,
    hundredths % 10,
  ];
  const out = digits.flatMap((d, i) => (d ? [`g${"abcd"[i]}${d}`] : []));
  if (percent < 0) out.push("gm");
  return out.join(" ");
}
