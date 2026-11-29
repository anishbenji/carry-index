/**
 * Which committed line drawing belongs to which bag page: model slug to the drawing set's folder under `drawings/`
 * (git-tracked files only). The build copies the front and side views into the site, cleaned (`build/drawings.ts`).
 * A model with no entry shows no drawing.
 */
export const DRAWINGS: Readonly<Record<string, string>> = {
  "aer-city-pack-pro-2-24l": "cpp2",
  "aer-travel-pack-4-28l": "tp4",
  "ctactical-ct15-lite": "ct15l",
  "ctactical-ct15-plus": "ct15p",
  "ctactical-ct21-lite": "ct21l",
  "ctactical-ct21-plus": "ct21p",
  "db-weigh-lighter-hugger-30l": "wlh30",
  "evergoods-civic-travel-bag-26l": "ctb26",
  "matador-edx": "edx",
  "tortuga-superlite-backpack": "slite",
  "ula-cicada-22l": "cicada",
  "ula-dragonfly-30l": "dfly",
};

/** The views every drawing set has: front and side, drawn on the cards and bag pages. */
export const VIEWS = ["front", "side"] as const;
/** The listing cards' second pair, behind the "Back & ¾ views" switch, where the set has them (`iso` is ¾). */
export const EXTRA_VIEWS = ["back", "iso"] as const;
export type View = (typeof VIEWS)[number] | (typeof EXTRA_VIEWS)[number];

/** The drawing's path in the repository and in the site, which are the same (the gate's drawing row). */
export const drawingFile = (code: string, view: View): string => `drawings/${code}/sketch/${code}-sketch-${view}.svg`;

export interface Drawing {
  src: string;
  width: number;
  height: number;
  /**
   * The body correction (`bodyScale`): how much taller than the shared height this view is drawn so its body matches
   * the side view's. Absent for a view drawn as is.
   */
  scale?: number;
  /**
   * The base alignment (`baseDrop`): how far the view is moved down, as a share of its own drawn height, so its body
   * base lands on the side view's (negative: up). Absent for a view left where it stands.
   */
  drop?: number;
}

/**
 * A bag's body in one view: `[top, bottom, viewBoxHeight]`, the top and bottom in units down from the top of that
 * view's viewBox, and the height of the viewBox they were measured on (a redrawn view must be measured again).
 */
export type BodyBox = readonly [top: number, bottom: number, viewBoxHeight: number];

/**
 * Where the main body of the bag sits in each front, side and back view, measured on 29 Nov 2026 (brief 36) from 2x
 * renders of the committed drawings: the shell's top edge (grab handles, top straps, shoulder-strap yokes and zip-pull
 * bumps left out) to the base's lowest edge (feet loops, hanging shoulder straps, buckles and hip belts left out). The
 * ¾ views have no box: drawn in perspective, their body cannot be measured against the side view's, and a box on one
 * stops the build. The Superlite back has none either: its hip belt hides the base. The drawings themselves are the
 * owner's and are not edited.
 */
export const BODY_BOXES: Readonly<Record<string, Partial<Record<View, BodyBox>>>> = {
  cicada: { side: [68, 1002.5, 1032], front: [88, 1040, 1070], back: [92, 1004.5, 1073] },
  cpp2: { side: [41, 793.5, 832], front: [73.5, 825.5, 864], back: [78.5, 822, 862] },
  ct15l: { side: [90.5, 856.5, 887], front: [77, 870.5, 901], back: [81.5, 861.5, 916] },
  ct15p: { side: [92.5, 858, 888], front: [77, 870.5, 901], back: [82, 861.5, 916] },
  ct21l: { side: [90.5, 854.5, 887], front: [81, 836.5, 867], back: [76, 841, 909] },
  ct21p: { side: [64.5, 839.5, 873], front: [79, 885.5, 916], back: [84, 874, 944] },
  ctb26: { side: [38, 844.5, 914], front: [30.5, 857, 893], back: [29.5, 851, 902] },
  dfly: { side: [73, 946, 976], front: [90, 958, 988], back: [133.5, 912.5, 1003] },
  edx: { side: [70, 1008, 1039], front: [74.5, 981.5, 1012], back: [70, 1043.5, 1076] },
  slite: { side: [54.5, 918.5, 966], front: [92, 959.5, 990] },
  tp4: { side: [69, 879.5, 922], front: [60, 858.5, 889], back: [67, 870, 900] },
  wlh30: { side: [30.5, 883.5, 914], front: [29.5, 883.5, 916], back: [29.5, 880.5, 912] },
};

/**
 * The views drawn taller or shorter by their body factor (`bodyScale`), as the owner approved on 29 Nov 2026: 13 views,
 * the 11 that differ from their side view by 2 % or more, plus the CT21 Plus front (0.8 %, the owner's own report) and
 * the CT15 Lite front (1.9 %; the CT15 Plus front's drawing). Every other boxed view agrees within 2 % and keeps its size.
 * A view listed here must have a box in `BODY_BOXES`, or the build stops.
 */
export const SCALED_VIEWS: Readonly<Record<string, readonly View[]>> = {
  cicada: ["back"],
  cpp2: ["front", "back"],
  ct15l: ["front"],
  ct15p: ["front"],
  ct21l: ["back"],
  ct21p: ["front", "back"],
  ctb26: ["front", "back"],
  dfly: ["back"],
  slite: ["front"],
  tp4: ["front"],
};

/**
 * The share of `height` units the body box `b` of the `name` view spans, after checking it: measured on a viewBox of
 * this height (else the drawing has changed: measure it again), top above bottom, within the viewBox.
 */
function checkedBox(name: View, b: BodyBox | undefined, height: number): BodyBox {
  if (!b) throw new Error(`the ${name} view has no body box to compare with`);
  const [top, bottom, measuredOn] = b;
  if (measuredOn !== height) {
    throw new Error(
      `the ${name} view's body box was measured on a viewBox ${measuredOn} high, not ${height}: measure it again`,
    );
  }
  if (!(top >= 0 && top < bottom && bottom <= height)) {
    throw new Error(`the ${name} view's body box [${top}, ${bottom}] must lie within 0-${height}, top first`);
  }
  return b;
}

/** The view's box and the side view's, checked; undefined for the side view and a view without a box. */
function boxesFor(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewHeight: number,
  sideHeight: number,
): { box: BodyBox; side: BodyBox } | undefined {
  const box = boxes?.[view];
  if (!boxes || !box || view === "side") return undefined;
  if (view === "iso") throw new Error("the ¾ view is drawn in perspective and is never measured; remove its body box");
  return { box: checkedBox(view, box, viewHeight), side: checkedBox("side", boxes.side, sideHeight) };
}

/**
 * The factor a view's drawn height is multiplied by so that its body takes the same share of the drawn height as the
 * side view's body: (side body / side viewBox height) / (view body / view viewBox height). 1 for the side view and for
 * any view without a box. Throws, naming the view, on a box upside down or outside its viewBox, on a box measured on
 * a viewBox of another height (the drawing has changed), on a box for a ¾ view, or with no side box to compare with.
 */
export function bodyScale(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewHeight: number,
  sideHeight: number,
): number {
  const found = boxesFor(boxes, view, viewHeight, sideHeight);
  if (!found) return 1;
  const share = ([top, bottom]: BodyBox, height: number) => (bottom - top) / height;
  return share(found.side, sideHeight) / share(found.box, viewHeight);
}

/**
 * How far a view must move down, as a share of its own drawn height, for its body base to land on the side view's
 * when both stand on one line (their image bottoms): the gap below its base, (viewBox height - bottom) / height, less
 * the side view's gap divided by the view's `scale` (the side view is drawn at the shared height, this view at `scale`
 * times it). Negative when the view's base sits lower than the side view's. 0 for the side view and a view without a
 * box; throws as `bodyScale` does.
 */
export function baseDrop(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewHeight: number,
  sideHeight: number,
  scale: number,
): number {
  const found = boxesFor(boxes, view, viewHeight, sideHeight);
  if (!found) return 0;
  const gap = ([, bottom]: BodyBox, height: number) => (height - bottom) / height;
  return gap(found.box, viewHeight) - gap(found.side, sideHeight) / scale;
}

export type DrawingSet = Record<(typeof VIEWS)[number], Drawing> &
  Partial<Record<(typeof EXTRA_VIEWS)[number], Drawing>>;
