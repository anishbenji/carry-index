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
}

export type DrawingSet = Record<(typeof VIEWS)[number], Drawing> &
  Partial<Record<(typeof EXTRA_VIEWS)[number], Drawing>>;
