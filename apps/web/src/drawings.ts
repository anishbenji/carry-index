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
  "tortuga-superlite-daily": "slited",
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

/** A drawing's viewBox, its four numbers as its root `<svg>` gives them. */
export type ViewBox = readonly [minX: number, minY: number, width: number, height: number];

/**
 * A bag's body in one view: `[top, bottom, viewBox]`, the top and bottom in units down from the top of that view's
 * viewBox, and the whole viewBox they were measured on. A redraw that changes any of its four numbers (a taller frame,
 * or artwork moved inside it, which shifts the origin) must be measured again.
 */
export type BodyBox = readonly [top: number, bottom: number, viewBox: ViewBox];

/**
 * Where the main body of the bag sits in each front, side and back view, measured on 29 Nov 2026 (brief 36) from 2x
 * renders of the committed drawings: the shell's top edge (grab handles, top straps, shoulder-strap yokes and zip-pull
 * bumps left out) to the base's lowest edge (feet loops, hanging shoulder straps, buckles and hip belts left out). The
 * ¾ views have no box: drawn in perspective, their body cannot be measured against the side view's, and a box on one
 * stops the build. The Superlite back has none either: its hip belt hides the base. Each box carries the whole viewBox
 * of the drawing it was measured on (the heights recorded on 29 Nov; the four numbers read from the same files on
 * 30 Nov), and the build stops when a drawing's viewBox no longer matches. The drawings themselves are the owner's and
 * are not edited.
 */
export const BODY_BOXES: Readonly<Record<string, Partial<Record<View, BodyBox>>>> = {
  cicada: {
    side: [68, 1002.5, [980, 1234, 782, 1032]],
    front: [88, 1040, [43, 38, 722, 1070]],
    back: [92, 1004.5, [43, 1196, 850, 1073]],
  },
  cpp2: {
    side: [41, 793.5, [1236, 1107, 626, 832]],
    front: [73.5, 825.5, [312, 174, 598, 864]],
    back: [78.5, 822, [258, 1079, 696, 862]],
  },
  ct15l: {
    side: [90.5, 856.5, [1302, 1077, 546, 887]],
    front: [77, 870.5, [290, 132, 630, 901]],
    back: [81.5, 861.5, [296, 1072, 616, 916]],
  },
  ct15p: {
    side: [92.5, 858, [1289, 1076, 559, 888]],
    front: [77, 870.5, [290, 132, 630, 901]],
    back: [82, 861.5, [296, 1072, 616, 916]],
  },
  ct21l: {
    side: [90.5, 854.5, [1311, 1075, 551, 887]],
    front: [81, 836.5, [276, 163, 632, 867]],
    back: [76, 841, [266, 1087, 636, 909]],
  },
  ct21p: {
    side: [64.5, 839.5, [1238, 1072, 583, 873]],
    front: [79, 885.5, [214, 96, 672, 916]],
    back: [84, 874, [207, 1032, 678, 944]],
  },
  ctb26: {
    side: [38, 844.5, [1228, 132, 619, 914]],
    front: [30.5, 857, [1219, 1092, 632, 893]],
    back: [29.5, 851, [251, 1094, 698, 902]],
  },
  dfly: {
    side: [73, 946, [1246, 43, 627, 976]],
    front: [90, 958, [252, 26, 628, 988]],
    back: [133.5, 912.5, [336, 1002, 550, 1003]],
  },
  edx: {
    side: [70, 1008, [67, 1228, 757, 1039]],
    front: [74.5, 981.5, [78, 140, 720, 1012]],
    back: [70, 1043.5, [988, 1230, 716, 1076]],
  },
  slite: { side: [54.5, 918.5, [1164, 1062, 765, 966]], front: [92, 959.5, [201, 45, 704, 990]] },
  slited: {
    side: [69.5, 1096, [1334, 1213, 900, 1108]],
    front: [82, 1108, [290, -9, 761, 1121]],
    back: [64, 1093, [311, 1188, 744, 1137]],
  },
  tp4: {
    side: [69, 879.5, [1212, 1040, 670, 922]],
    front: [60, 858.5, [238, 139, 642, 889]],
    back: [67, 870, [234, 1056, 653, 900]],
  },
  wlh30: {
    side: [30.5, 883.5, [1218, 1045, 663, 914]],
    front: [29.5, 883.5, [256, 116, 618, 916]],
    back: [29.5, 880.5, [227, 1072, 680, 912]],
  },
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
  slited: ["back"], // 2.4 %, with the bag on 7 Dec 2026.
  tp4: ["front"],
};

/**
 * The body box `b` of the `name` view, after checking it against the drawing's `viewBox`: measured on that very viewBox,
 * all four numbers (else the drawing has changed: remeasure the box), top above bottom, within the viewBox.
 */
function checkedBox(name: View, b: BodyBox | undefined, viewBox: ViewBox): BodyBox {
  if (!b) throw new Error(`the ${name} view has no body box to compare with`);
  const [top, bottom, measuredOn] = b;
  if (measuredOn.length !== 4 || measuredOn.some((n, i) => n !== viewBox[i])) {
    throw new Error(
      `the ${name} view's body box was measured on the viewBox ${measuredOn.join(" ")}, not ${viewBox.join(" ")}: ` +
        "remeasure this body box",
    );
  }
  const height = viewBox[3];
  if (!(top >= 0 && top < bottom && bottom <= height)) {
    throw new Error(`the ${name} view's body box [${top}, ${bottom}] must lie within 0-${height}, top first`);
  }
  return b;
}

/**
 * Checks the `view`'s own body box, where it has one, against its drawing's `viewBox`, as `checkedBox` does; throws on
 * a box for a ¾ view. The build calls it for every view it loads, so a box is checked even when no other view is
 * compared with it (a side box in a set whose other views have none).
 */
export function checkBodyBox(boxes: Partial<Record<View, BodyBox>> | undefined, view: View, viewBox: ViewBox): void {
  const box = boxes?.[view];
  if (!box) return;
  if (view === "iso") throw new Error("the ¾ view is drawn in perspective and is never measured; remove its body box");
  checkedBox(view, box, viewBox);
}

/** The view's box and the side view's, checked; undefined for the side view and a view without a box. */
function boxesFor(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewBox: ViewBox,
  sideViewBox: ViewBox,
): { box: BodyBox; side: BodyBox } | undefined {
  const box = boxes?.[view];
  if (!boxes || !box || view === "side") return undefined;
  if (view === "iso") throw new Error("the ¾ view is drawn in perspective and is never measured; remove its body box");
  return { box: checkedBox(view, box, viewBox), side: checkedBox("side", boxes.side, sideViewBox) };
}

/**
 * The factor a view's drawn height is multiplied by so that its body takes the same share of the drawn height as the
 * side view's body: (side body / side viewBox height) / (view body / view viewBox height). 1 for the side view and for
 * any view without a box. Throws, naming the view, on a box upside down or outside its viewBox, on a box measured on
 * another viewBox (any of its four numbers differs: the drawing has changed), on a box for a ¾ view, or with no side
 * box to compare with.
 */
export function bodyScale(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewBox: ViewBox,
  sideViewBox: ViewBox,
): number {
  const found = boxesFor(boxes, view, viewBox, sideViewBox);
  if (!found) return 1;
  const share = ([top, bottom, [, , , height]]: BodyBox) => (bottom - top) / height;
  return share(found.side) / share(found.box);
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
  viewBox: ViewBox,
  sideViewBox: ViewBox,
  scale: number,
): number {
  const found = boxesFor(boxes, view, viewBox, sideViewBox);
  if (!found) return 0;
  const gap = ([, bottom, [, , , height]]: BodyBox) => (height - bottom) / height;
  return gap(found.box) - gap(found.side) / scale;
}

export type DrawingSet = Record<(typeof VIEWS)[number], Drawing> &
  Partial<Record<(typeof EXTRA_VIEWS)[number], Drawing>>;
