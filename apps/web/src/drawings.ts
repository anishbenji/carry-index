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
}

/**
 * A bag's body in one view: `[top, bottom, viewBoxHeight]`, the top and bottom in units down from the top of that
 * view's viewBox, and the height of the viewBox they were measured on (a redrawn view must be measured again).
 */
export type BodyBox = readonly [top: number, bottom: number, viewBoxHeight: number];

/**
 * Where the main body of the bag sits in the views that need a correction, and in the side view they are matched to,
 * measured on 29 Nov 2026 (brief 36) from 2x renders of the committed drawings: the shell's top edge (grab handles,
 * top straps and shoulder-strap yokes left out) to the base's lowest edge (feet loops, hanging shoulder straps and
 * buckles left out). Every view is drawn to the published height, so each view's body should take the same share of
 * its drawn height; a view listed here differed from its side view by 2 % or more (the CT21 Plus front by 0.8 %,
 * listed because the owner asked for it, and the CT15 Lite front, the CT15 Plus front's drawing, at 2.0 %). Views
 * not listed agree within 2 %, or could not be judged (the ¾ views, drawn in perspective; the Superlite back, whose
 * hip belt hides the base). The drawings themselves are the owner's and are not edited.
 */
export const BODY_BOXES: Readonly<Record<string, Partial<Record<View, BodyBox>>>> = {
  cicada: { side: [68, 1002.5, 1032], back: [92, 1004.5, 1073] },
  cpp2: { side: [41, 793.5, 832], front: [73.5, 825.5, 864], back: [78.5, 822, 862] },
  ct15l: { side: [90.5, 856.5, 887], front: [77, 870.5, 901] },
  ct15p: { side: [92.5, 858, 888], front: [77, 870.5, 901] },
  ct21l: { side: [90.5, 854.5, 887], back: [76, 841, 909] },
  ct21p: { side: [64.5, 839.5, 873], front: [79, 885.5, 916], back: [84, 874, 944] },
  ctb26: { side: [38, 844.5, 914], front: [30.5, 857, 893], back: [29.5, 851, 902] },
  dfly: { side: [73, 946, 976], back: [133.5, 912.5, 1003] },
  slite: { side: [54.5, 918.5, 966], front: [92, 959.5, 990] },
  tp4: { side: [69, 879.5, 922], front: [60, 858.5, 889] },
};

/**
 * The factor a view's drawn height is multiplied by so that its body takes the same share of the drawn height as the
 * side view's body: (side body / side viewBox height) / (view body / view viewBox height). 1 for the side view and for
 * any view without a box. Throws, naming the view, on a box upside down or outside its viewBox, on a box measured on
 * a viewBox of another height (the drawing has changed), or with no side box to compare with.
 */
export function bodyScale(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewHeight: number,
  sideHeight: number,
): number {
  const box = boxes?.[view];
  if (!boxes || !box || view === "side") return 1;
  const share = (name: View, b: BodyBox | undefined, height: number): number => {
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
    return (bottom - top) / height;
  };
  const viewShare = share(view, box, viewHeight);
  return share("side", boxes.side, sideHeight) / viewShare;
}

export type DrawingSet = Record<(typeof VIEWS)[number], Drawing> &
  Partial<Record<(typeof EXTRA_VIEWS)[number], Drawing>>;
