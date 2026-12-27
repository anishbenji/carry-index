/**
 * Which committed line drawing belongs to which bag page: model slug to the drawing set's folder under `drawings/`
 * (git-tracked files only). The build copies every approved view into the site, cleaned (`build/drawings.ts`).
 * A model with no entry shows no drawing.
 */
export const DRAWINGS: Readonly<Record<string, string>> = {
  "carryology-essentials-sling": "carryology-essentials-sling",
  "pioneer-carry-a4u-sling-2-0": "pioneer-carry-a4u-sling-2-0",
  "aer-day-sling-4-max": "aer-day-sling-4-max-ultra",
  "able-carry-core-sling-plus": "able-carry-core-sling-plus",
  "rework-toshi-sling-6l-v2": "rework-toshi-sling-6l-v2",
  "able-carry-daybreaker-2": "able-carry-daybreaker-2",
  "able-carry-max-edc": "able-carry-max-edc",
  "able-carry-daily-plus-21l": "able-carry-daily-plus-21l",
  "able-carry-thirteen-daybag-13l": "able-carry-thirteen-daybag-13l",
  "alpaka-momentum-duffel": "alpaka-momentum-duffel",
  "alpaka-momentum-sling": "alpaka-momentum-sling",
  "alpaka-pivot-backpack-18l": "alpaka-pivot-backpack-18l",
  "alpaka-pivot-duffel-28l": "alpaka-pivot-duffel-28l",
  "alpaka-pivot-tote-28l": "alpaka-pivot-tote-28l",
  "aer-city-pack-2": "cp2",
  "aer-city-pack-pro-2-20l": "cpp2-20",
  "aer-city-pack-pro-2-24l": "cpp2",
  "aer-travel-pack-4-28l": "tp4",
  "aer-travel-pack-4-35l": "tp4-35",
  "alpaka-momentum-backpack": "mmtm",
  "ctactical-ct15-lite": "ct15l",
  "ctactical-ct15-plus": "ct15p",
  "ctactical-ct21-lite": "ct21l",
  "ctactical-ct21-plus": "ct21p",
  "db-weigh-lighter-hugger-30l": "wlh30",
  "dsptch-daypack": "dpx10",
  "evergoods-civic-travel-bag-26l": "ctb26",
  "matador-18l-personal-item-travel-pack": "matador-18l-personal-item-travel-pack",
  "matador-edx": "edx",
  "fyro-levo-36l": "levo36",
  "pioneer-carry-panda-pack": "pioneer-carry-panda-pack",
  "boundary-supply-errant-pro-x-pac-30l": "boundary-supply-errant-pro-x-pac-30l",
  "almond-oak-25l-v2": "ao25v2",
  "matador-24l-adventure-pack": "matador-24l-adventure-pack",
  "rework-toshi-pack-25l-v2": "toshi25",
  "fyro-tenax-22l": "fyro-tenax-22l",
  "matador-x-pack-hacker-refraction-pro-packable-backpack": "matador-x-pack-hacker-refraction-pro-packable-backpack",
  "mission-workshop-meridian-ls": "mission-workshop-meridian-ls",
  "rework-toshi-pack-20l-v2": "toshi20",
  "mokobara-briefcase": "mokobara-briefcase",
  "tomtoc-explorer-t21-s": "tomtoc-explorer-t21-s",
  "scarters-terminal-backpack-t2": "scarters-terminal-backpack-t2",
  "scarters-terminal-backpack-v1": "scarters-terminal-backpack",
  "tortuga-superlite-backpack": "slite",
  "tortuga-superlite-daily": "slited",
  "ula-cicada-22l": "cicada",
  "ula-dragonfly-30l": "dfly",
  "ula-dragonfly-36l": "dfly36",
  "almond-oak-25l-v1": "ao25",
  "fyro-citta-sling-1l": "fyro-citta-sling-1l",
  "fyro-citta-sling-3l": "fyro-citta-sling-3l",
  "aer-sling-bag-3": "aer-sling-bag-3",
  "moment-everything-sling-4l": "moment-everything-sling-4l",
  "evergoods-civic-access-pouch-0-5l": "evergoods-civic-access-pouch-0-5l",
  "evergoods-civic-access-pouch-1l": "evergoods-civic-access-pouch-1l",
  "evergoods-civic-access-pouch-2l": "evergoods-civic-access-pouch-2l",
  "alpaka-flight-pouch": "alpaka-flight-pouch",
  "alpaka-flight-pouch-pro": "alpaka-flight-pouch-pro",
  "evergoods-civic-half-zip-22l": "chz22",
  "evergoods-civic-half-zip-26l": "chz26",
  "evergoods-civic-travel-bag-20l": "ctb20",
  "evergoods-civic-travel-bag-35l": "ctb35",
  "evergoods-civic-panel-loader-16l": "cpl16",
  "evergoods-civic-panel-loader-24l": "cpl24",
  "evergoods-mountain-panel-loader-22l": "mpl22",
  "alpaka-flight-sling-1l": "alpaka-flight-sling-1l",
  "alpaka-flight-sling-2l": "alpaka-flight-sling-2l",
  "alpaka-flight-tote-l": "alpaka-flight-tote-l",
  "alpaka-flight-tote-m": "alpaka-flight-tote-m",
  "niid-neo-n1l": "niid-neo-n1l",
  "niid-neo-n2": "niid-neo-n2",
  "alpaka-flight-satchel": "alpaka-flight-satchel",
  "alpaka-flight-sling-pro-2-5l": "alpaka-flight-sling-pro-2-5l",
  "aer-day-sling-4": "aer-day-sling-4",
  "aer-pro-sling": "aer-pro-sling",
  "aer-city-sling-3": "aer-city-sling-3",
  "aer-travel-sling-2": "aer-travel-sling-2",
  "aer-street-sling": "aer-street-sling",
  "aer-go-sling-2": "aer-go-sling-2",
  "aer-go-pack-2": "aer-go-pack-2",
  "db-weigh-lighter-backpack-25l": "db-weigh-lighter-backpack-25l",
  "db-weigh-lighter-sling-10l": "db-weigh-lighter-sling-10l",
  "db-weigh-lighter-split-duffel-70l": "db-weigh-lighter-split-duffel-70l",
  "dsptch-unit-sling-bag": "dsptch-unit-sling-bag",
  "dsptch-unit-shoulder-bag": "dsptch-unit-shoulder-bag",
  "cotopaxi-allpa-28l-travel-pack": "cotopaxi-allpa-28l-travel-pack",
  "cotopaxi-allpa-35l-travel-pack": "cotopaxi-allpa-35l-travel-pack",
  "cotopaxi-allpa-42l-travel-pack": "cotopaxi-allpa-42l-travel-pack",
  "cotopaxi-allpa-18l-daypack": "cotopaxi-allpa-18l-daypack",
  "cotopaxi-allpa-26l-daypack": "cotopaxi-allpa-26l-daypack",
  "cotopaxi-allpa-30l-gear-hauler-tote": "cotopaxi-allpa-30l-gear-hauler-tote",
  "cotopaxi-allpa-60l-gear-hauler-tote": "cotopaxi-allpa-60l-gear-hauler-tote",
  "goruck-bullet-ruck-classic-15l": "goruck-bullet-ruck-classic-15l",
  "goruck-bullet-ruck-double-compartment-18l": "goruck-bullet-ruck-double-compartment-18l",
  "goruck-bullet-ruck-laptop-16l": "goruck-bullet-ruck-laptop-16l",
  "goruck-gr0-x-pac-16l": "goruck-gr0-x-pac-16l",
  "goruck-gr1-21l": "goruck-gr1-21l",
  "goruck-gr1-26l": "goruck-gr1-26l",
  "goruck-gr2-26l": "goruck-gr2-26l",
  "goruck-gr2-34l": "goruck-gr2-34l",
  "goruck-gr2-40l": "goruck-gr2-40l",
  "goruck-gym-bag-38l": "goruck-gym-bag-38l",
  "peak-design-city-backpack-15l": "peak-design-city-backpack-15l",
  "peak-design-city-backpack-22l": "peak-design-city-backpack-22l",
  "peak-design-travel-backpack-2-in-1-40l": "peak-design-travel-backpack-2-in-1-40l",
  "peak-design-travel-backpack-20l": "peak-design-travel-backpack-20l",
  "peak-design-travel-backpack-30l": "peak-design-travel-backpack-30l",
  "peak-design-travel-backpack-45l": "peak-design-travel-backpack-45l",
  "peak-design-travel-duffel-35l": "peak-design-travel-duffel-35l",
  "peak-design-travel-duffel-50l": "peak-design-travel-duffel-50l",
  "peak-design-travel-duffel-65l": "peak-design-travel-duffel-65l",
  "peak-design-travel-duffel-80l": "peak-design-travel-duffel-80l",
  "bellroy-venture-sling-10l": "bellroy-venture-sling-10l",
  "bellroy-venture-sling-9l": "bellroy-venture-sling-9l",
  "bellroy-venture-sling-6l": "bellroy-venture-sling-6l",
  "bellroy-venture-hip-pack-1-5l": "bellroy-venture-hip-pack-1-5l",
  "bellroy-venture-ready-sling-4l": "bellroy-venture-ready-sling-4l",
  "bellroy-venture-ready-sling-2-5l": "bellroy-venture-ready-sling-2-5l",
  "bellroy-venture-travel-crossbody-3l": "bellroy-venture-travel-crossbody-3l",
  "bellroy-venture-messenger-16l": "bellroy-venture-messenger-16l",
  "bellroy-venture-messenger-22l": "bellroy-venture-messenger-22l",
  "peak-design-travel-duffelpack-65l": "peak-design-travel-duffelpack-65l",
  "peak-design-travel-weekender-25l": "peak-design-travel-weekender-25l",
  "troubadour-apex-backpack-4-0-22l": "troubadour-apex-backpack-4-0-22l",
  "troubadour-apex-slim-backpack-16l": "troubadour-apex-slim-backpack-16l",
  "troubadour-apex-travel-backpack-33l": "troubadour-apex-travel-backpack-33l",
  "bellroy-venture-ready-duffel-40l": "bellroy-venture-ready-duffel-40l",
  "bellroy-venture-ready-duffel-55l": "bellroy-venture-ready-duffel-55l",
  "bellroy-venture-grab-pack-27l": "bellroy-venture-grab-pack-27l",
  "bellroy-venture-hauler-pack-57l": "bellroy-venture-hauler-pack-57l",
  "bellroy-venture-travel-pack-26l": "bellroy-venture-travel-pack-26l",
  "bellroy-lite-travel-pack-30l": "bellroy-lite-travel-pack-30l",
  "bellroy-lite-travel-pack-38l": "bellroy-lite-travel-pack-38l",
  "bellroy-venture-ready-pack-26l": "bellroy-venture-ready-pack-26l",
  "orbitkey-daily-tote-16l": "daily-tote-16l",
  "orbitkey-daily-tote-21l": "daily-tote-21l",
  "thule-aion-sling-2l": "thule-aion-sling-2l",
  "thule-aion-duffel-35l": "thule-aion-duffel-35l",
  "thule-aion-travel-backpack-28l": "thule-aion-travel-backpack-28l",
  "thule-aion-travel-backpack-40l": "thule-aion-travel-backpack-40l",
  "tortuga-travel-backpack-34l": "tortuga-travel-backpack-34l",
  "tortuga-travel-backpack-40l": "tortuga-travel-backpack-40l",
  "aer-slim-pouch-2": "aer-slim-pouch-2",
  "aer-travel-kit-3": "aer-travel-kit-3",
  "aer-travel-kit-3-small": "aer-travel-kit-3-small",
  "alpaka-elements-tech-case-max": "alpaka-elements-tech-case-max",
  "alpaka-elements-tech-case-mini": "alpaka-elements-tech-case-mini",
  "pioneer-carry-panda-pack-xl": "pioneer-carry-panda-pack-xl",
  "pioneer-carry-threshold-pack": "pioneer-carry-threshold-pack",
  "pioneer-carry-duration-pack": "pioneer-carry-duration-pack",
  "pioneer-carry-savant-pack": "pioneer-carry-savant-pack",
  "peak-design-everyday-backpack-20l": "peak-design-everyday-backpack-20l",
  "peak-design-everyday-backpack-30l": "peak-design-everyday-backpack-30l",
  "peak-design-everyday-backpack-zip-15l": "peak-design-everyday-backpack-zip-15l",
  "peak-design-everyday-backpack-zip-20l": "peak-design-everyday-backpack-zip-20l",
  "peak-design-everyday-messenger-13l": "peak-design-everyday-messenger-13l",
  "peak-design-everyday-sling-3l": "peak-design-everyday-sling-3l",
  "peak-design-everyday-sling-6l": "peak-design-everyday-sling-6l",
  "peak-design-everyday-sling-10l": "peak-design-everyday-sling-10l",
  "peak-design-everyday-tote-15l": "peak-design-everyday-tote-15l",
  "peak-design-everyday-totepack-20l": "peak-design-everyday-totepack-20l",
  "peak-design-city-sling-2l": "peak-design-city-sling-2l",
  "able-carry-max-backpack-30l": "able-carry-max-backpack-30l",
  "able-carry-max-backpack-32l": "able-carry-max-backpack-32l",
  "bellroy-tech-kit": "bellroy-tech-kit",
  "bellroy-tech-kit-compact": "bellroy-tech-kit-compact",
  "bellroy-lite-tech-kit": "bellroy-lite-tech-kit",
  "bellroy-transit-sling-5l": "bellroy-transit-sling-5l",
  "bellroy-transit-workpack-20l": "bellroy-transit-workpack-20l",
  "bellroy-transit-workpack-26l": "bellroy-transit-workpack-26l",
  "bellroy-transit-workpack-pro-22l": "bellroy-transit-workpack-pro-22l",
  "bellroy-transit-workpack-pro-28l": "bellroy-transit-workpack-pro-28l",
  "bellroy-transit-travel-pack-pro": "bellroy-transit-travel-pack-pro",
  "bellroy-classic-messenger-6l": "bellroy-classic-messenger-6l",
  "bellroy-classic-messenger-13l": "bellroy-classic-messenger-13l",
  "bellroy-classic-messenger-gaming-edition-8l": "bellroy-classic-messenger-gaming-edition-8l",
  "thule-subterra-2-backpack-21l": "thule-subterra-2-backpack-21l",
  "thule-subterra-2-backpack-27l": "thule-subterra-2-backpack-27l",
  "thule-subterra-2-travel-backpack-26l": "thule-subterra-2-travel-backpack-26l",
  "thule-subterra-2-convertible-carry-on-40l": "thule-subterra-2-convertible-carry-on-40l",
  "alpaka-traverse-backpack-30l": "alpaka-traverse-backpack-30l",
  "alpaka-traverse-backpack-38l": "alpaka-traverse-backpack-38l",
};

/** Required unless `BODY_CENTRES` declares one absent (`absentViews`). */
export const VIEWS = ["front", "side"] as const;
/** Additional views, all shown on listing cards; bag pages put them behind their view switch (`iso` is ¾). */
export const EXTRA_VIEWS = ["back", "iso"] as const;
export type View = (typeof VIEWS)[number] | (typeof EXTRA_VIEWS)[number];

export const OPEN_VIEWS = ["open", "open-2", "open-3"] as const;

/** The drawing's path in the repository and in the site, which are the same (the gate's drawing row). */
export const drawingFile = (code: string, view: View | "packed" | (typeof OPEN_VIEWS)[number]): string =>
  `drawings/${code}/sketch/${code}-sketch-${view}.svg`;

export interface Drawing {
  src: string;
  width: number;
  height: number;
  /**
   * How much taller than the published height this view is drawn, so that the side view's body is that height (D325)
   * and, with the body correction (`bodyScale`), this view's matches it. Absent for a view drawn as is.
   */
  scale?: number;
  /**
   * The base alignment (`baseDrop`): how far the view is moved down, as a share of its own drawn height, so its body
   * base lands on the side view's (negative: up). Absent for a view left where it stands.
   */
  drop?: number;
  /**
   * How far right of the view's middle its width line ends (`lineReach`), as a multiple of the published height. Absent
   * for a line that ends inside the view.
   */
  reach?: number;
  /** A ¾ view's own presence, from `ISO_PRESENCE`, in place of `WIDE_ISO_PRESENCE`. */
  presence?: number;
  /** A listing ¾'s height as a multiple of the views' (`LISTING_FIT`, through `listingSet`), in place of their mean. */
  isoHeight?: number;
  /** Where a back's ink ends, as a share of its height from the top, from `BACK_INK`. Absent for a back framed to its ink. */
  ink?: number;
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

/**
 * A bag's body in one view: `[top, bottom, viewBox]`, the top and bottom in units down from the top of that view's
 * viewBox, and the whole viewBox they were measured on. A redraw that changes any of its four numbers (a taller frame,
 * or artwork moved inside it, which shifts the origin) must be measured again.
 *
 * A bag drawn at an angle also gives the `angle` of its long edge, in degrees clockwise from level (-90 to 90). Its top,
 * its bottom and its `BODY_CENTRES` middle are then measured with the drawing turned level about the viewBox's middle.
 */
export type BodyBox = readonly [top: number, bottom: number, viewBox: ViewBox, angle?: number];
type LevelBox = readonly [top: number, bottom: number, viewBox: ViewBox];
/** A bag's boxes: only its front and back can be drawn at an angle. */
export type BodyBoxes = { front?: BodyBox; side?: LevelBox; back?: BodyBox; iso?: LevelBox };

/**
 * Where the main body of the bag sits in each front, side and back view, measured on 29 Nov 2026 (brief 36) from 2x
 * renders of the committed drawings: the shell's top edge (grab handles, top straps, shoulder-strap yokes and zip-pull
 * bumps left out) to the base's lowest edge (feet loops, hanging shoulder straps, buckles and hip belts left out). The
 * ¾ views have no box: drawn in perspective, their body cannot be measured against the side view's, and a box on one
 * stops the build. Each box carries the whole viewBox of the drawing it was measured on (the heights recorded on 29 Nov;
 * the four numbers read from the same files on 30 Nov; a redrawn bag's boxes are measured again on its new drawings),
 * and the build stops when a drawing's viewBox no longer matches. The drawings themselves are the owner's and are not
 * edited.
 */
export const BODY_BOXES: Readonly<Record<string, BodyBoxes>> = {
  "carryology-essentials-sling": {
    front: [14.5, 763.5, [0, 0, 1552, 776]],
    side: [13.5, 1137, [0, 0, 864, 1152]],
    back: [14.5, 759, [0, 0, 1514, 770]],
  },
  "pioneer-carry-a4u-sling-2-0": {
    front: [24, 547, [77, 156, 1042, 559]],
    side: [12.5, 541.5, [1631, 1048, 244, 554]],
    back: [267, 796, [111, 795, 983, 808]],
  },
  "aer-day-sling-4-max-ultra": {
    front: [61, 644, [144, 45, 919, 656]],
    side: [51, 642, [1507, 960, 578, 693]],
    back: [58, 643, [41, 959, 1122, 696]],
  },
  "able-carry-core-sling-plus": {
    front: [13, 932, [0, 0, 1354, 944]],
    side: [13, 914, [0, 0, 474, 926]],
    back: [13.5, 807, [0, 0, 1364, 821]],
  },
  "rework-toshi-sling-6l-v2": {
    front: [13, 837, [0, 0, 1306, 858]],
    side: [12.5, 835, [0, 0, 512, 848]],
    back: [13.5, 783.5, [0, 0, 1262, 806]],
  },
  "able-carry-daybreaker-2": {
    side: [14, 1018, [0, 0, 500, 1122]],
    front: [13, 1020, [0, 0, 612, 1032]],
    back: [14, 1024, [0, 0, 778, 1120]],
  },
  "able-carry-max-edc": {
    side: [44, 1031, [0, 0, 668, 1046]],
    front: [63, 1070, [0, 0, 716, 1084]],
    back: [12, 1020, [0, 0, 876, 1032]],
  },
  "able-carry-daily-plus-21l": {
    front: [165, 2446, [0, -2, 1628, 2590]],
    back: [161.5, 2412, [22, 17, 1839, 2555]],
    side: [158.5, 2360.5, [0, 0, 1542, 2500]],
  },
  "able-carry-thirteen-daybag-13l": {
    front: [214, 2417, [0, -17, 1729, 2621]],
    back: [121.5, 2133.5, [0, 60, 1743, 2394]],
    side: [212.5, 2397.5, [0, -70, 2002, 2600]],
  },
  "alpaka-momentum-duffel": {
    front: [35.4, 396.2, [105, 19, 792, 408]],
    side: [347.8, 808.8, [397, 208, 417, 821]],
    back: [36.8, 435.2, [99, 20, 816, 447]],
  },
  "alpaka-momentum-sling": {
    front: [9.8, 292.5, [182, 350, 638, 302]],
    side: [10.5, 500.3, [342, 282, 303, 511]],
    back: [10.8, 294.3, [185, 351, 660, 305]],
  },
  "alpaka-pivot-backpack-18l": {
    side: [87.5, 1091.5, [0, 0, 498, 1113]],
    front: [20, 1031.5, [0, 0, 718, 1044]],
    back: [103.5, 1107, [0, 0, 737, 1132]],
  },
  "alpaka-pivot-duffel-28l": {
    side: [19.5, 555.5, [0, 0, 526, 567]],
    front: [22.5, 550, [0, 0, 1100, 561]],
    back: [31, 554, [0, 0, 1134, 566]],
  },
  "alpaka-pivot-tote-28l": {
    side: [20, 1023.5, [0, 0, 718, 1044]],
    front: [26, 1029.5, [0, 0, 892, 1050]],
    back: [38, 1041, [0, 0, 897, 1062]],
  },
  cicada: {
    side: [57, 1002, [980, 1234, 782, 1032]],
    front: [56.5, 921, [43, 108, 722, 934]],
    back: [64.5, 1008, [43, 1196, 850, 1073]],
  },
  cp2: {
    side: [101, 1177.5, [1353, 1357, 819, 1188]],
    front: [84.5, 1159.5, [215, 97, 840, 1172]],
    back: [100.5, 1178, [209, 1356, 854, 1190]],
  },
  cpp2: {
    side: [59, 905.5, [1472, 1319, 710, 930]],
    front: [62, 934, [388, 227, 644, 966]],
    back: [65, 946, [325, 1287, 768, 964]],
  },
  "cpp2-20": {
    side: [40.5, 931, [1451, 1240, 706, 953]],
    front: [42.5, 929.5, [267, 129, 668, 949]],
    back: [57, 941, [256, 1224, 684, 964]],
  },
  ct15l: {
    side: [83.5, 981.5, [1548, 1285, 593, 993]],
    front: [75, 997, [363, 178, 693, 1009]],
    back: [74.5, 985.5, [369, 1280, 675, 1027]],
  },
  ct15p: {
    side: [83, 981.5, [1533, 1285, 608, 994]],
    front: [75, 997, [364, 178, 692, 1009]],
    back: [74, 986, [370, 1280, 674, 1027]],
  },
  ct21l: {
    side: [77, 981.5, [1559, 1282, 599, 994]],
    front: [73, 956.5, [347, 215, 693, 968]],
    back: [67.5, 963.5, [336, 1297, 698, 1018]],
  },
  ct21p: {
    side: [82, 996, [1473, 1246, 638, 1010]],
    front: [70.5, 1017, [273, 134, 742, 1029]],
    back: [76, 1003.5, [265, 1231, 749, 1062]],
  },
  ctb26: {
    side: [22, 909.5, [1462, 207, 681, 962]],
    front: [28.5, 972, [1450, 1302, 697, 1001]],
    back: [31, 961, [317, 1304, 772, 1011]],
  },
  dfly: {
    side: [13.5, 886.5, [1483, 247, 691, 927]],
    front: [20.5, 994, [317, 164, 690, 1002]],
    back: [98, 879, [416, 1365, 600, 961]],
  },
  dfly36: {
    side: [57.5, 1652, [2477, 2232, 995, 1682]],
    front: [57, 1659.5, [566, 156, 1086, 1690]],
    back: [35.5, 1636.5, [518, 2197, 1184, 1792]],
  },
  dpx10: {
    side: [106, 905, [1543, 1394, 605, 917]],
    front: [90, 896, [350, 136, 487, 908]],
    back: [84, 884, [321, 1414, 539, 927]],
  },
  edx: {
    side: [62, 1306, [117, 1670, 961, 1340]],
    front: [69.5, 1269, [132, 213, 910, 1303]],
    back: [34, 1257.5, [1349, 1674, 907, 1389]],
  },
  "matador-18l-personal-item-travel-pack": {
    side: [66, 999, [1393, 1356, 663, 1011]],
    front: [84, 1010, [206, 48, 796, 1047]],
    back: [90, 1016, [160, 1334, 878, 1112]],
  },
  "matador-x-pack-hacker-refraction-pro-packable-backpack": {
    side: [12, 1268, [1356, 1708, 747, 1366]],
    front: [13, 1284, [125, 130, 994, 1296]],
    back: [97, 1369, [178, 1625, 822, 1477]],
  },
  "mission-workshop-meridian-ls": {
    side: [20.5, 1027, [0, 0, 916, 1079]],
    front: [19.5, 1025, [0, 0, 768, 1043]],
    back: [19, 1026, [0, 0, 834, 1086]],
  },
  mmtm: {
    side: [155, 2272, [2121, 2418, 1254, 2300]],
    front: [157, 2258, [222, 91, 1444, 2285]],
    back: [200, 2272, [166, 2418, 1554, 2300]],
  },
  "mokobara-briefcase": {
    front: [147.8, 689.2, [18, 18, 772, 704]],
    side: [153.8, 767.6, [20, 17, 311, 782]],
    back: [141, 679.2, [37, 18, 759, 693]],
  },
  "tomtoc-explorer-t21-s": {
    front: [22.6, 278.6, [65, 267, 674, 292]],
    side: [46.4, 624.6, [150, 89, 597, 641]],
    back: [39.8, 275.2, [35, 251, 655, 385]],
  },
  "scarters-terminal-backpack-t2": {
    front: [70.4, 610.8, [192, 134, 510, 638]],
    side: [157, 1305.2, [-34, 0, 864, 1350]],
    back: [76.8, 604.2, [198, 138, 516, 632]],
  },
  "scarters-terminal-backpack": {
    side: [78.5, 1060.5, [1483, 1357, 632, 1087]],
    front: [91, 1073, [198, 74, 804, 1086]],
    back: [88.5, 1028.5, [162, 1364, 874, 1090]],
  },
  slite: {
    side: [34.5, 897.5, [1385, 1276, 717, 898]],
    front: [47.5, 1091.5, [257, 87, 782, 1092]],
    back: [41, 1086, [274, 1078, 764, 1087]],
  },
  slited: {
    side: [68, 1099.5, [1334, 1213, 900, 1108]],
    front: [70.5, 1096.5, [290, -9, 761, 1121]],
    back: [47.5, 1003, [311, 1217, 744, 1078]],
  },
  toshi20: {
    side: [46, 1056, [1380, 1312, 837, 1068]],
    front: [66, 1090, [210, 44, 774, 1102]],
    back: [64, 1086, [213, 1281, 771, 1099]],
  },
  tp4: {
    side: [55, 1013.5, [1442, 1242, 739, 1034]],
    front: [44, 984, [302, 186, 706, 996]],
    back: [54.5, 997, [296, 1261, 719, 1009]],
  },
  "tp4-35": {
    side: [33, 1219.5, [1353, 1452, 865, 1242]],
    front: [30, 1221, [179, 93, 870, 1235]],
    back: [46.5, 1249.5, [175, 1423, 875, 1265]],
  },
  wlh30: {
    side: [13, 1012, [1451, 1248, 730, 1024]],
    front: [11.5, 1017, [322, 158, 677, 1028]],
    back: [9.5, 1013.5, [289, 1278, 749, 1024]],
  },
  levo36: {
    front: [47.5, 604.0, [683, 48, 455, 630]],
    side: [44.0, 583.0, [1328, 699, 420, 613]],
    back: [41.5, 589.5, [665, 699, 470, 603]],
  },
  "pioneer-carry-panda-pack": {
    front: [82.0, 1030.5, [193, 52, 813, 1043]],
    side: [73.0, 1019.5, [1464, 1229, 671, 1033]],
    back: [83.0, 1029.5, [164, 1219, 873, 1042]],
  },
  "boundary-supply-errant-pro-x-pac-30l": {
    front: [71.0, 1017.0, [0, 0, 728, 1030]],
    side: [49.0, 1021.0, [0, 0, 714, 1052]],
    back: [61.0, 1027.0, [0, 0, 706, 1056]],
  },
  ao25v2: {
    front: [61.0, 892.0, [290, 130, 635, 904]],
    side: [30.0, 855.0, [1406, 1211, 772, 887]],
    back: [20.0, 837.0, [230, 0, 584, 850]],
  },
  "matador-24l-adventure-pack": {
    front: [49.0, 1021.0, [251, 84, 734, 1043]],
    side: [20.0, 991.0, [1414, 1211, 676, 1075]],
    back: [42.0, 1035.5, [278, 1168, 666, 1047]],
  },
  toshi25: {
    front: [29.0, 1819.0, [486, 184, 1291, 1848]],
    side: [42.0, 1752.0, [2467, 2180, 1255, 1785]],
    back: [78.0, 1777.0, [502, 2156, 1260, 1806]],
  },
  "fyro-tenax-22l": {
    front: [42.0, 1049.5, [0, 0, 780, 1062]],
    side: [12.5, 1023.0, [0, 0, 740, 1046]],
    back: [12.5, 1017.0, [0, 0, 768, 1052]],
  },
  ao25: {
    front: [61.5, 791.5, [-8, -8, 560, 800]],
    side: [36, 791.5, [-8, -8, 519, 800]],
    back: [39, 703, [-8, -8, 548, 796]],
  },
  "fyro-citta-sling-1l": {
    front: [36, 501, [46, 96, 1107, 513]],
    side: [8, 660, [-8, -8, 378, 746]],
    back: [27, 495.5, [45, 704, 1212, 613]],
  },
  "fyro-citta-sling-3l": {
    front: [14, 533.5, [123, 113, 1091, 584]],
    side: [13.5, 532.5, [1703, 782, 334, 590]],
    back: [8, 586.5, [-8, -8, 1361, 721]],
  },
  "aer-sling-bag-3": {
    front: [91, 619, [-8, -8, 383, 627]],
    side: [103, 629.5, [-8, -8, 426, 638]],
    back: [120, 645.5, [-8, -8, 418, 654]],
  },
  "moment-everything-sling-4l": {
    front: [22, 602, [0, 0, 1438, 621]],
    side: [46.5, 627, [0, 0, 482, 668]],
    back: [21.5, 577.5, [0, 0, 1152, 620]],
  },
  "evergoods-civic-access-pouch-0-5l": {
    front: [30, 2468, [0, 0, 10129, 2500]],
    back: [56.5, 2377, [0, 0, 8624, 2500]],
  },
  "evergoods-civic-access-pouch-1l": {
    front: [19.5, 2481, [0, 0, 4528, 2500]],
    back: [17, 2485.5, [0, 0, 3604, 2500]],
  },
  "evergoods-civic-access-pouch-2l": {
    front: [19, 2482.5, [0, 0, 4276, 2500]],
    back: [19.5, 2483, [0, 0, 3896, 2500]],
  },
  "alpaka-flight-pouch": {
    front: [77.5, 2422.5, [0, 0, 5411, 2500]],
    back: [78.5, 2423, [0, 0, 5501, 2500]],
  },
  "alpaka-flight-pouch-pro": {
    front: [64.5, 2434, [0, 0, 4623, 2500]],
    back: [67.5, 2431, [0, 0, 4724, 2500]],
  },
  chz22: {
    front: [70, 2430, [0, 0, 1551, 2500]],
    side: [32.5, 2451.5, [0, 0, 1844, 2500]],
    back: [77.5, 2293.5, [0, 0, 1442, 2500]],
  },
  chz26: {
    front: [70, 2430, [0, 0, 1563, 2500]],
    side: [32.5, 2456.5, [0, 0, 2009, 2500]],
    back: [77.5, 2206.5, [0, 0, 1942, 2500]],
  },
  ctb20: {
    front: [67, 2311, [0, 0, 1690, 2500]],
    side: [46, 2418, [0, 0, 2104, 2500]],
    back: [69.5, 2248, [0, 0, 1641, 2500]],
  },
  ctb35: {
    front: [120, 2419.5, [0, 0, 1609, 2500]],
    side: [42.5, 2471, [0, 0, 1961, 2500]],
    back: [66, 2364, [0, 0, 2168, 2500]],
  },
  cpl16: {
    front: [43.5, 2317, [0, 0, 1786, 2500]],
    side: [31.5, 2277, [0, 0, 1825, 2500]],
    back: [41, 2369.5, [0, 0, 1803, 2500]],
  },
  cpl24: {
    front: [43.5, 2459, [0, 0, 2013, 2500]],
    side: [25.5, 2433, [0, 0, 1858, 2500]],
    back: [23, 2319.5, [0, 0, 1638, 2500]],
  },
  mpl22: {
    front: [8, 2372, [0, 0, 1478, 2500]],
    side: [9, 2461, [0, 0, 1921, 2500]],
    back: [7.5, 2335.5, [0, 0, 1396, 2500]],
  },
  "alpaka-flight-sling-1l": {
    front: [49.5, 2453.5, [0, 0, 3819, 2500]],
    back: [51.5, 2454, [0, 0, 3854, 2500]],
  },
  "alpaka-flight-sling-2l": {
    front: [45.5, 2456, [0, 0, 3827, 2500]],
    back: [43, 2458.5, [0, 0, 3926, 2500]],
  },
  "alpaka-flight-tote-l": {
    front: [1086, 2471, [0, 0, 1758, 2500]],
    back: [1039, 2469.5, [0, 0, 1777, 2500]],
  },
  "alpaka-flight-tote-m": {
    front: [1110, 2468.5, [0, 0, 1755, 2500]],
    back: [1110, 2470, [0, 0, 1706, 2500]],
  },
  "niid-neo-n1l": {
    front: [141, 2358.5, [0, 0, 5021, 2500]],
    back: [134.5, 2343, [0, 0, 4928, 2500]],
  },
  "niid-neo-n2": {
    front: [135, 2368, [0, 0, 4239, 2500]],
    back: [128.5, 2359, [0, 0, 4164, 2500]],
    side: [135, 2368.5, [0, 0, 2088, 2500]],
  },
  "alpaka-flight-satchel": {
    front: [170, 2429.5, [0, 0, 3680, 2500]],
    back: [214, 2445.5, [0, 0, 4054, 2500]],
  },
  "alpaka-flight-sling-pro-2-5l": {
    front: [63.5, 2436, [0, 0, 3877, 2500]],
    back: [64, 2433, [0, 0, 3938, 2500]],
  },
  "aer-day-sling-4": {
    front: [179, 2405.5, [0, 0, 3861, 2500]],
    back: [85, 2205.5, [0, 0, 5410, 2500]],
    side: [212, 2405.5, [0, 0, 2101, 2500]],
  },
  "aer-pro-sling": {
    front: [191, 2405.5, [0, 0, 3840, 2500]],
    back: [139, 2106, [0, 0, 3387, 2500]],
    side: [207, 2405.5, [0, 0, 2693, 2500]],
  },
  "aer-city-sling-3": {
    front: [294, 2185.5, [0, 0, 6726, 2500]],
    back: [294, 2122, [0, 0, 7155, 2500]],
  },
  "aer-travel-sling-2": {
    front: [174, 2440.5, [0, 0, 3993, 2500]],
    back: [191, 2455, [0, 0, 3685, 2500]],
  },
  "aer-street-sling": {
    front: [256, 2428, [0, 0, 1904, 2500]],
    back: [265, 2469.5, [0, 0, 1907, 2500]],
    side: [281, 2471, [0, 0, 1397, 2500]],
  },
  "aer-go-sling-2": {
    front: [262, 2469.5, [0, 0, 4228, 2500]],
    back: [184, 2201, [0, 0, 6168, 2500]],
  },
  "aer-go-pack-2": {
    front: [94, 2469, [0, 0, 1792, 2500]],
    back: [108, 2469.5, [0, 0, 2086, 2500]],
    side: [95, 2469.5, [0, 0, 1534, 2500]],
  },
  "db-weigh-lighter-backpack-25l": {
    front: [33, 2468, [0, 0, 1290, 2500]],
    back: [33.5, 2313, [0, 0, 1580, 2500]],
    side: [31.5, 2403, [0, 0, 1121, 2500]],
  },
  "db-weigh-lighter-sling-10l": {
    front: [555, 2454, [0, 0, 3851, 2500]],
    back: [287, 2418, [0, 0, 4199, 2500]],
    side: [200, 2254, [0, 0, 1736, 2500]],
  },
  "db-weigh-lighter-split-duffel-70l": {
    front: [95.5, 2462.5, [0, 0, 1621, 2500]],
    back: [101, 2466.5, [0, 0, 1608, 2500]],
  },
  "dsptch-unit-sling-bag": {
    front: [1159, 2320, [0, 0, 2009, 2500], 53],
    back: [1254, 2428.5, [0, 0, 2230, 2500], -54],
  },
  "dsptch-unit-shoulder-bag": {
    front: [652.5, 2454.5, [0, 0, 2906, 2500]],
    back: [1131.5, 2468, [0, 0, 1994, 2500]],
  },
  "cotopaxi-allpa-28l-travel-pack": {
    front: [228.5, 2177.5, [0, 104, 1388, 2292]],
    back: [80, 2043.5, [0, 104, 1601, 2292]],
    side: [145, 2097.5, [0, 104, 1980, 2292]],
  },
  "cotopaxi-allpa-35l-travel-pack": {
    front: [169.5, 2120.5, [0, 108, 1464, 2284]],
    back: [42, 1987.5, [0, 108, 1623, 2284]],
    side: [169.5, 2115, [0, 108, 1677, 2284]],
  },
  "cotopaxi-allpa-42l-travel-pack": {
    front: [100.5, 2053.5, [0, 179, 1592, 2140]],
    back: [24, 1928, [0, 179, 1636, 2140]],
  },
  "cotopaxi-allpa-18l-daypack": {
    front: [280.4, 2430.4, [0, 0, 1486, 2500]],
    back: [188, 2338, [0, 0, 1571, 2500]],
    side: [175, 2325, [0, 0, 1299, 2500]],
  },
  "cotopaxi-allpa-26l-daypack": {
    front: [245.7, 2395.7, [0, 0, 1382, 2500]],
    back: [216.6, 2366.6, [0, 0, 1616, 2500]],
    side: [226.4, 2376.4, [0, 0, 1614, 2500]],
  },
  "cotopaxi-allpa-30l-gear-hauler-tote": {
    front: [1079.7, 2454.7, [0, 0, 2014, 2500]],
    back: [128.7, 1503.7, [0, 951, 1927, 1549]],
  },
  "cotopaxi-allpa-60l-gear-hauler-tote": {
    front: [919.7, 2419.7, [0, 0, 2249, 2500]],
  },
  "goruck-bullet-ruck-classic-15l": {
    front: [76, 2470, [0, 0, 1689, 2500]],
    side: [96, 2476, [0, 0, 1307, 2500]],
    back: [122, 2516, [0, 0, 1734, 2564]],
  },
  "goruck-bullet-ruck-double-compartment-18l": {
    front: [94, 2474, [0, 0, 1656, 2500]],
    side: [104, 2480, [0, 0, 1631, 2500]],
    back: [98, 2478, [0, 0, 1803, 2530]],
  },
  "goruck-bullet-ruck-laptop-16l": {
    front: [74, 2460, [0, 0, 1649, 2500]],
    side: [70, 2472, [0, 0, 1417, 2500]],
    back: [74, 2460, [0, 0, 1650, 2500]],
  },
  "goruck-gr0-x-pac-16l": {
    front: [138, 2456, [0, 0, 1930, 2500]],
    side: [154, 2444, [0, 0, 1281, 2500]],
    back: [138, 2456, [0, 0, 2026, 2530]],
  },
  "goruck-gr1-21l": {
    front: [60, 2468, [0, 0, 1730, 2500]],
    side: [68, 2480, [0, 0, 1379, 2500]],
    back: [90, 2498, [0, 0, 1933, 2538]],
  },
  "goruck-gr1-26l": {
    front: [80, 2454, [0, 0, 1675, 2500]],
    side: [106, 2464, [0, 0, 1332, 2500]],
    back: [101, 2475, [0, 0, 1930, 2521]],
  },
  "goruck-gr2-26l": {
    front: [82, 2484, [0, 0, 1842, 2500]],
    side: [74, 2480, [0, 0, 2015, 2500]],
    back: [106, 2508, [0, 0, 1998, 2575]],
  },
  "goruck-gr2-34l": {
    front: [80, 2474, [0, 0, 1656, 2500]],
    side: [84, 2480, [0, 0, 1709, 2500]],
    back: [104, 2498, [0, 0, 1942, 2574]],
  },
  "goruck-gr2-40l": {
    front: [85, 2470, [0, 0, 1548, 2500]],
    side: [74, 2468, [0, 0, 1469, 2500]],
    back: [85, 2470, [0, 0, 1580, 2500]],
  },
  "goruck-gym-bag-38l": {
    front: [308, 2368, [0, 0, 4680, 2500]],
    side: [68, 2442, [0, 0, 2542, 2500]],
  },
  "peak-design-city-backpack-15l": {
    front: [138, 2362, [0, 0, 1624, 2500]],
    back: [138, 2362, [0, 0, 1897, 2500]],
    side: [138, 2362, [0, 0, 1575, 2500]],
  },
  "peak-design-city-backpack-22l": {
    front: [138, 2362, [0, 0, 1542, 2500]],
    back: [138, 2362, [0, 0, 1686, 2500]],
    side: [138, 2362, [0, 0, 1333, 2500]],
  },
  "peak-design-travel-backpack-2-in-1-40l": {
    front: [162, 2310, [0, 54, 1613, 2464]],
    back: [161, 2295, [0, 68, 1590, 2448]],
    side: [164, 2343, [0, 0, 1658, 2500]],
  },
  "peak-design-travel-backpack-20l": {
    front: [186, 2410, [0, 0, 1823, 2500]],
    back: [192, 2417, [0, 0, 1839, 2500]],
    side: [174, 2394, [0, 0, 1500, 2500]],
  },
  "peak-design-travel-backpack-30l": {
    front: [138, 2362, [0, 0, 1637, 2500]],
    back: [138, 2362, [0, 0, 1678, 2500]],
    side: [135, 2365, [0, 0, 1769, 2500]],
  },
  "peak-design-travel-backpack-45l": {
    front: [131, 2357, [0, 0, 1621, 2500]],
    back: [156, 2384, [0, 0, 1647, 2500]],
    side: [159, 2381, [0, 0, 1233, 2500]],
  },
  "peak-design-travel-duffel-35l": {
    front: [728, 2351, [0, 0, 3670, 2500]],
    back: [461, 2089, [0, 0, 3340, 2500]],
    side: [512, 2130, [0, 0, 2277, 2500]],
  },
  "peak-design-travel-duffel-50l": {
    front: [911, 2397, [-162, 0, 3594, 2500]],
    side: [864, 2353, [0, 0, 1831, 2500]],
  },
  "peak-design-travel-duffel-65l": {
    front: [781, 2367, [0, 0, 3482, 2500]],
    back: [495, 2089, [0, 0, 3291, 2500]],
    side: [471, 2068, [0, 0, 1996, 2500]],
  },
  "peak-design-travel-duffel-80l": {
    front: [875, 2395, [0, 0, 3324, 2500]],
    side: [872, 2385, [0, 0, 1756, 2500]],
  },
  "bellroy-venture-sling-10l": {
    front: [35, 2408, [0, 0, 6596, 2445]],
    back: [36, 2562, [0, 0, 5746, 2599]],
  },
  "bellroy-venture-sling-9l": {
    front: [34, 2558, [0, 0, 6239, 2593]],
    back: [36, 2564, [0, 0, 5946, 2600]],
  },
  "bellroy-venture-sling-6l": {
    front: [35, 2558, [0, 0, 6339, 2594]],
    back: [37, 2566, [0, 0, 5379, 2604]],
  },
  "bellroy-venture-hip-pack-1-5l": {
    front: [35, 2542, [0, 0, 6596, 2577]],
    back: [35, 2540, [0, 0, 5653, 2596]],
  },
  "bellroy-venture-ready-sling-4l": {
    front: [166, 2224, [0, -131, 6596, 2242]],
    side: [166, 2220, [0, 0, 1650, 2238]],
  },
  "bellroy-venture-ready-sling-2-5l": {
    front: [35, 2066, [0, 0, 6596, 2101]],
    back: [126, 2564, [0, 0, 4933, 2600]],
  },
  "bellroy-venture-travel-crossbody-3l": {
    front: [260, 1920, [0, 0, 3371, 2576]],
    // Blank below, as deep as the strap that hangs under the front, so the back's straps stay clear of the front's label.
    back: [501, 2546, [0, 0, 3382, 3354]],
  },
  "bellroy-venture-messenger-16l": {
    front: [968, 2542, [0, 0, 2776, 2571]],
    back: [1005, 2540, [0, 0, 2658, 2570]],
  },
  "bellroy-venture-messenger-22l": {
    front: [954, 2542, [0, 0, 2797, 2571]],
    back: [918, 2541, [0, 0, 2815, 2571]],
  },
  "peak-design-travel-duffelpack-65l": {
    front: [179, 2368, [0, 0, 1600, 2500]],
    back: [175, 2311, [0, -33, 2079, 2439]],
    side: [182.1, 2410.6, [0, -44, 1158, 2545]],
  },
  "peak-design-travel-weekender-25l": {
    front: [604, 2355, [0, 0, 2822, 2500]],
    back: [624, 2393, [0, -35, 2851, 2536]],
    side: [615, 2359, [0, 0, 2171, 2500]],
  },
  "troubadour-apex-backpack-4-0-22l": {
    front: [175, 2317, [0, 51, 1678, 2445]],
    back: [174, 2302, [0, 22, 1988, 2429]],
    side: [179, 2369, [0, 0, 1681, 2500]],
  },
  "troubadour-apex-slim-backpack-16l": {
    front: [225, 2363, [0, 0, 1593, 2500]],
    back: [189, 2348, [0, 0, 2299, 2500]],
    side: [216, 2365, [0, 0, 1198, 2500]],
  },
  "troubadour-apex-travel-backpack-33l": {
    front: [210, 2322, [0, 44, 1745, 2452]],
    back: [218, 2394, [0, -26, 1674, 2527]],
    side: [215, 2368, [0, 0, 1647, 2500]],
  },
  "bellroy-venture-ready-duffel-40l": {
    front: [1385, 2527.5, [0, 0, 2127, 2565]],
    back: [1416, 2534, [0, 0, 2140, 2565]],
  },
  "bellroy-venture-ready-duffel-55l": {
    front: [1389.5, 2529, [0, 0, 2138, 2565]],
    back: [1375, 2528.5, [0, 0, 2365, 2567]],
  },
  "bellroy-venture-grab-pack-27l": {
    front: [270.5, 2535.5, [0, 0, 1560, 2573]],
    side: [270.5, 2535.5, [0, 0, 1759, 2573]],
    back: [280, 2536.5, [0, 0, 1565, 2573]],
  },
  "bellroy-venture-hauler-pack-57l": {
    front: [108.5, 2533.5, [0, 0, 1406, 2575]],
    side: [101, 2537.5, [0, 0, 1140, 2575]],
    back: [116, 2537.5, [0, 0, 1491, 2575]],
  },
  "bellroy-venture-travel-pack-26l": {
    front: [174.5, 2534.5, [0, 0, 1544, 2573]],
    side: [39, 2534.5, [0, 0, 1319, 2573]],
    back: [195.5, 2534.5, [0, 0, 1598, 2573]],
  },
  "bellroy-lite-travel-pack-30l": {
    front: [272.5, 2532, [0, 0, 1763, 2573]],
    back: [182.5, 2534, [0, 0, 1771, 2573]],
  },
  "bellroy-lite-travel-pack-38l": {
    front: [230.5, 2535.5, [0, 0, 1789, 2573]],
    side: [50, 2536.5, [0, 0, 1353, 2573]],
    back: [141.5, 2534.5, [0, 0, 1896, 2573]],
  },
  "bellroy-venture-ready-pack-26l": {
    front: [179, 2535.5, [0, 0, 1505, 2573]],
    back: [174.5, 2539, [0, 0, 1570, 2573]],
  },
  "daily-tote-16l": {
    front: [1102, 2372, [0, 0, 1940, 2500]],
    back: [1102, 2372, [0, 0, 2102, 2500]],
  },
  "daily-tote-21l": {
    front: [1049, 2372, [0, 0, 2121, 2500]],
  },
  "thule-aion-sling-2l": {
    front: [711, 2366, [0, 0, 4013, 2500]],
    back: [665, 2226, [0, 0, 4094, 2500]],
  },
  "thule-aion-duffel-35l": {
    front: [840, 2214, [0, 0, 2935, 2500]],
    back: [862, 2368, [0, 0, 3162, 2500]],
  },
  "thule-aion-travel-backpack-28l": {
    front: [328, 2367, [0, 0, 1661, 2500]],
    back: [334, 2362, [0, 0, 1652, 2500]],
  },
  "thule-aion-travel-backpack-40l": {
    front: [275, 2367, [0, 0, 1632, 2500]],
    back: [323, 2351, [0, 0, 1579, 2500]],
  },
  "tortuga-travel-backpack-34l": {
    front: [280, 2372, [0, 0, 1656, 2500]],
    side: [232, 2372, [0, 0, 1706, 2500]],
    back: [264, 2372, [0, 0, 1705, 2500]],
  },
  "tortuga-travel-backpack-40l": {
    front: [259, 2372, [0, 0, 1586, 2500]],
    side: [259, 2372, [0, 0, 2374, 2500]],
    back: [242, 2372, [0, 0, 1621, 2500]],
  },
  "aer-slim-pouch-2": {
    front: [307.9, 2528.2, [0, 0, 4350, 2576]],
    side: [281.5, 2515.1, [0, 0, 1192, 2576]],
    back: [267.1, 2533.3, [0, 0, 4401, 2576]],
  },
  "aer-travel-kit-3": {
    front: [37.8, 2532.3, [0, 0, 4143, 2577]],
    side: [27.8, 2538.6, [0, 0, 1666, 2577]],
    back: [41.2, 2488.5, [0, 0, 3913, 2576]],
  },
  "aer-travel-kit-3-small": {
    front: [38.8, 2531.4, [0, 0, 4759, 2578]],
    side: [31, 2533.6, [0, 0, 1887, 2576]],
    back: [38.7, 2501.3, [0, 0, 4760, 2578]],
  },
  "alpaka-elements-tech-case-max": {
    front: [208.7, 2536, [0, 0, 3820, 2577]],
    back: [40.7, 2493.8, [0, 0, 4086, 2578]],
  },
  "alpaka-elements-tech-case-mini": {
    front: [38.2, 2513.9, [0, 0, 4430, 2577]],
    back: [38.4, 2513.7, [0, 0, 4509, 2577]],
  },
  "pioneer-carry-panda-pack-xl": {
    front: [174.3, 2456.4, [0, 0, 1927, 2500]],
    side: [184.9, 2438.4, [0, 0, 1644, 2500]],
    back: [169.3, 2456.8, [0, 0, 2092, 2500]],
  },
  "pioneer-carry-threshold-pack": {
    front: [154.9, 2453.2, [0, 0, 1747, 2500]],
    side: [125, 2391.9, [0, 0, 1439, 2500]],
    back: [163.1, 2397.2, [0, 0, 1833, 2500]],
  },
  "pioneer-carry-duration-pack": {
    front: [189.1, 2450.7, [0, 0, 1772, 2500]],
    side: [128.6, 2448.5, [0, 0, 2088, 2500]],
    back: [139.1, 2447.8, [0, 0, 2178, 2500]],
  },
  "pioneer-carry-savant-pack": {
    front: [176.3, 2453, [0, 0, 1728, 2500]],
    side: [133.9, 2452.8, [0, 0, 1469, 2500]],
    back: [141.3, 2447, [0, 0, 2005, 2500]],
  },
  "peak-design-everyday-backpack-20l": {
    front: [165, 2456, [0, 0, 1950, 2500]],
    side: [223, 2398, [0, 0, 1255, 2500]],
    back: [167, 2422, [0, 0, 1966, 2500]],
  },
  "peak-design-everyday-backpack-30l": {
    front: [120, 2440, [0, 0, 2040, 2500]],
    side: [156, 2418, [0, 0, 1356, 2500]],
    back: [193, 2432, [0, 0, 1872, 2500]],
  },
  "peak-design-everyday-backpack-zip-15l": {
    front: [155, 2456, [0, 0, 1616, 2500]],
    side: [125, 2383, [0, 0, 1240, 2500]],
    back: [141, 2370, [0, 0, 1887, 2500]],
  },
  "peak-design-everyday-backpack-zip-20l": {
    front: [190, 2456, [0, 0, 1562, 2500]],
    side: [145, 2441, [0, 0, 1306, 2500]],
    back: [141, 2354, [0, 0, 1921, 2500]],
  },
  "peak-design-everyday-messenger-13l": {
    front: [185, 2455, [0, 0, 3374, 2500]],
    side: [78, 2453, [0, 0, 2348, 2500]],
    back: [156, 2381, [0, 0, 3539, 2500]],
  },
  "peak-design-everyday-sling-3l": {
    front: [120, 2453, [0, 0, 3958, 2500]],
    side: [70, 2449, [0, 0, 2249, 2500]],
    back: [57, 1874, [0, 0, 4115, 2500]],
  },
  "peak-design-everyday-sling-6l": {
    front: [135, 2453, [0, 0, 3622, 2500]],
    side: [137, 2449, [0, 0, 1830, 2500]],
    back: [94, 2010, [0, 0, 3488, 2500]],
  },
  "peak-design-everyday-sling-10l": {
    front: [47, 2447, [0, 0, 3933, 2500]],
    side: [129, 2449, [0, 0, 2033, 2500]],
    back: [57, 2018, [0, 0, 3829, 2500]],
  },
  "peak-design-everyday-tote-15l": {
    front: [1170, 2456, [0, 0, 1855, 2500]],
    side: [137, 2449, [0, 0, 1581, 2500]],
  },
  "peak-design-everyday-totepack-20l": {
    front: [266, 2456, [0, 0, 1687, 2500]],
    side: [90, 2436, [0, 0, 1403, 2500]],
    back: [120, 2437, [0, 0, 1875, 2500]],
  },
  "peak-design-city-sling-2l": {
    front: [131, 2358, [0, 0, 4691, 2500]],
    back: [131, 2358, [0, 0, 4843, 2500]],
  },
  "able-carry-max-backpack-30l": {
    front: [240, 2368, [0, 0, 1548, 2500]],
    side: [221, 2368, [0, 0, 1475, 2500]],
    back: [286, 2368, [0, 0, 2227, 2500]],
  },
  "able-carry-max-backpack-32l": {
    front: [250, 2368, [0, 0, 1553, 2500]],
    side: [221, 2220, [0, 0, 1529, 2500]],
    back: [256, 2368, [0, 0, 2368, 2500]],
  },
  "bellroy-tech-kit": {
    front: [40.6, 2477.3, [0, 0, 4986, 2577]],
  },
  "bellroy-tech-kit-compact": {
    front: [39.3, 2480.5, [0, 0, 4101, 2577]],
  },
  "bellroy-lite-tech-kit": {
    front: [40.5, 2512.4, [0, 0, 3578, 2577]],
  },
  "bellroy-transit-sling-5l": {
    front: [222, 2540.7, [0, 0, 4200, 2577]],
    back: [905.7, 2542.9, [0, 0, 4491, 2579]],
  },
  "bellroy-transit-workpack-20l": {
    front: [169.2, 2535.5, [0, 0, 1582, 2573]],
    side: [36.2, 2367.2, [0, 0, 1437, 2573]],
    back: [146.9, 2537.8, [0, 0, 1661, 2573]],
  },
  "bellroy-transit-workpack-26l": {
    front: [131.5, 2533.7, [0, 0, 1607, 2573]],
    back: [190, 2533.6, [0, 0, 1560, 2573]],
  },
  "bellroy-transit-workpack-pro-22l": {
    front: [217.4, 2536.6, [0, 0, 1556, 2573]],
    back: [225.9, 2535.9, [0, 0, 1589, 2573]],
  },
  "bellroy-transit-workpack-pro-28l": {
    front: [218.5, 2534.6, [0, 0, 1555, 2573]],
    back: [125.6, 2533.5, [0, 0, 1646, 2573]],
  },
  "bellroy-transit-travel-pack-pro": {
    front: [175.3, 2535.2, [0, 0, 1669, 2573]],
    side: [39.5, 2446.7, [0, 0, 1605, 2573]],
    back: [210.5, 2535.8, [0, 0, 1650, 2573]],
  },
  "bellroy-classic-messenger-6l": {
    front: [1109.8, 2499.2, [0, 0, 2249, 2566]],
    side: [37.6, 2299.2, [0, 0, 1972, 2573]],
    back: [1116.4, 2531.7, [0, 0, 2223, 2566]],
  },
  "bellroy-classic-messenger-13l": {
    front: [1049.1, 2532.6, [0, 0, 2506, 2569]],
    side: [223.4, 2533.8, [0, 0, 2383, 2573]],
    back: [1016.8, 2533.7, [0, 0, 2533, 2569]],
  },
  "bellroy-classic-messenger-gaming-edition-8l": {
    front: [1177.7, 2534.2, [0, 0, 2561, 2569]],
    side: [38, 2536.8, [0, 0, 2291, 2573]],
    back: [1177, 2532.4, [0, 0, 2613, 2569]],
  },
  "thule-subterra-2-backpack-21l": {
    front: [233, 2368, [0, 0, 1591, 2500]],
    back: [241, 2362, [0, 0, 1592, 2500]],
  },
  "thule-subterra-2-backpack-27l": {
    front: [280, 2368, [0, 0, 1684, 2500]],
    back: [287, 2298, [0, 0, 1617, 2500]],
  },
  "thule-subterra-2-travel-backpack-26l": {
    front: [234, 2367, [0, 0, 1755, 2500]],
    back: [294, 2289, [0, 0, 1634, 2500]],
  },
  "thule-subterra-2-convertible-carry-on-40l": {
    front: [176, 2366, [0, 0, 1726, 2500]],
    back: [149, 2367, [0, 0, 1770, 2500]],
  },
  "alpaka-traverse-backpack-30l": {
    front: [125, 2372, [0, 0, 1707, 2500]],
    side: [154, 2354, [0, 0, 2327, 2500]],
    back: [125, 2372, [0, 0, 1876, 2500]],
  },
  "alpaka-traverse-backpack-38l": {
    front: [125, 2372, [0, 0, 1829, 2500]],
  },
};

/** Where a view's width or depth line is centred: `[centre, width]`, the body's middle and the viewBox's width it was
 * measured on, in units from the viewBox's left edge. */
export type BodyCentre = readonly [centre: number, width: number];

/**
 * The middle of the bag's body in each front, side and back view, measured on 13 Dec 2026 halfway between the body's
 * widest left and right edges. Side pockets count as body. Grab handles, shoulder straps, buckles, zip pulls, bungee
 * cords and hip belts do not. Set side to null only for a signed-off front, back and ¾ set, back to null as well only
 * for a signed-off front and ¾ set, and iso (the ¾) to null as well only where the front alone is signed off. The front
 * then anchors scale and alignment.
 */
export const BODY_CENTRES: Readonly<
  Record<
    string,
    Readonly<
      { front: BodyCentre } & (
        | { side: BodyCentre; back?: BodyCentre; iso?: never }
        | { side: null; back: BodyCentre | null; iso?: never }
        | { side: null; back: null; iso: null }
      )
    >
  >
> = {
  "carryology-essentials-sling": { front: [800, 1552], side: [334.5, 864], back: [753, 1514] },
  "pioneer-carry-a4u-sling-2-0": { front: [533.5, 1042], side: [141, 244], back: [506, 983] },
  "aer-day-sling-4-max-ultra": { front: [456, 919], side: [189, 578], back: [555, 1122] },
  "able-carry-core-sling-plus": { front: [673, 1354], side: [228, 474], back: [698.5, 1364] },
  "rework-toshi-sling-6l-v2": { front: [653, 1306], side: [255.5, 512], back: [594, 1262] },
  "able-carry-daybreaker-2": { front: [299, 612], side: [214, 500], back: [417.5, 778] },
  "able-carry-max-edc": { front: [358, 716], side: [373, 668], back: [381.5, 876] },
  "able-carry-daily-plus-21l": { front: [815, 1628], side: [601, 1542], back: [891, 1839] },
  "able-carry-thirteen-daybag-13l": { front: [891, 1729], side: [572.5, 2002], back: [883.5, 1743] },
  "alpaka-momentum-duffel": { front: [408.8, 792], side: [208.2, 417], back: [405.5, 816] },
  "alpaka-momentum-sling": { front: [324.4, 638], side: [163.3, 303], back: [319.4, 660] },
  "alpaka-pivot-backpack-18l": { front: [357.5, 718], side: [262, 498], back: [354, 737] },
  "alpaka-pivot-duffel-28l": { front: [559, 1100], side: [251, 526], back: [571.5, 1134] },
  "alpaka-pivot-tote-28l": { front: [455.5, 892], side: [364.5, 718], back: [436, 897] },
  cicada: { front: [341, 722], side: [291.5, 782], back: [435.5, 850] },
  cp2: { front: [436, 840], side: [280.5, 819], back: [414.5, 854] },
  cpp2: { front: [313, 644], side: [267.5, 710], back: [383.5, 768] },
  "cpp2-20": { front: [333, 668], side: [233, 706], back: [343.5, 684] },
  ct15l: { front: [346, 693], side: [368.5, 593], back: [338, 675] },
  ct15p: { front: [345.5, 692], side: [376, 608], back: [338, 674] },
  ct21l: { front: [346, 693], side: [371.5, 599], back: [350.5, 698] },
  ct21p: { front: [370.5, 742], side: [394, 638], back: [378, 749] },
  ctb26: { front: [363, 697], side: [446.5, 681], back: [383, 772] },
  dfly: { front: [355.5, 690], side: [417.5, 691], back: [289.5, 600] },
  dfly36: { front: [544.5, 1086], side: [491, 995], back: [556, 1184] },
  dpx10: { front: [250, 487], side: [396, 605], back: [285, 539] },
  edx: { front: [455, 910], side: [539, 961], back: [453.5, 907] },
  "matador-18l-personal-item-travel-pack": { front: [390, 796], side: [311, 663], back: [427, 878] },
  "matador-x-pack-hacker-refraction-pro-packable-backpack": { front: [474, 994], side: [334, 747], back: [424, 822] },
  "mission-workshop-meridian-ls": { front: [395, 768], side: [412, 916], back: [415, 834] },
  mmtm: { front: [721.5, 1444], side: [517, 1254], back: [777.5, 1554] },
  "mokobara-briefcase": { front: [385, 772], side: [155.3, 311], back: [378.4, 759] },
  "tomtoc-explorer-t21-s": { front: [358.5, 674], side: [177.4, 597], back: [282, 655] },
  "scarters-terminal-backpack-t2": { front: [253.9, 510], side: [514.1, 864], back: [246.6, 516] },
  "scarters-terminal-backpack": { front: [401.75, 804], side: [407, 632], back: [437.5, 874] },
  slite: { front: [369, 782], side: [263.5, 717], back: [407.5, 764] },
  slited: { front: [387, 761], side: [632, 900], back: [388, 744] },
  toshi20: { front: [390, 774], side: [242, 837], back: [387.5, 771] },
  tp4: { front: [353, 706], side: [234.5, 739], back: [349, 719] },
  "tp4-35": { front: [434.5, 870], side: [285.5, 865], back: [438, 875] },
  wlh30: { front: [338.5, 677], side: [224.5, 730], back: [370, 749] },
  levo36: { front: [218.0, 455], side: [156.0, 420], back: [240.0, 470] },
  "pioneer-carry-panda-pack": { front: [406.5, 813], side: [375.0, 671], back: [436.0, 873] },
  "boundary-supply-errant-pro-x-pac-30l": { front: [363.0, 728], side: [247.0, 714], back: [351.0, 706] },
  ao25v2: { front: [321.0, 635], side: [255.0, 772], back: [291.5, 584] },
  "matador-24l-adventure-pack": { front: [357.0, 734], side: [222.0, 676], back: [333.0, 666] },
  toshi25: { front: [646.0, 1291], side: [445.0, 1255], back: [630.0, 1260] },
  "fyro-tenax-22l": { front: [357.0, 780], side: [465.0, 740], back: [398.0, 768] },
  ao25: { front: [280, 560], side: [210, 519], back: [280, 548] },
  "fyro-citta-sling-1l": { front: [581, 1107], side: [161.5, 378], back: [650.5, 1212] },
  "fyro-citta-sling-3l": { front: [535, 1091], side: [135.5, 334], back: [745, 1361] },
  "aer-sling-bag-3": { front: [202, 383], side: [144.5, 426], back: [197.5, 418] },
  "moment-everything-sling-4l": { front: [654, 1438], side: [203.5, 482], back: [565, 1152] },
  "evergoods-civic-access-pouch-0-5l": { front: [5132, 10129], side: null, back: [3979, 8624] },
  "evergoods-civic-access-pouch-1l": { front: [2263, 4528], side: null, back: [1803, 3604] },
  "evergoods-civic-access-pouch-2l": { front: [2137, 4276], side: null, back: [2157, 3896] },
  "alpaka-flight-pouch": { front: [3155, 5411], side: null, back: [2328, 5501] },
  "alpaka-flight-pouch-pro": { front: [2426, 4623], side: null, back: [2260, 4724] },
  chz22: { front: [743.5, 1551], side: [1164, 1844], back: [697, 1442] },
  chz26: { front: [770.5, 1563], side: [1369, 2009], back: [1199.5, 1942] },
  ctb20: { front: [844.5, 1690], side: [1310, 2104], back: [789, 1641] },
  ctb35: { front: [800.5, 1609], side: [1218, 1961], back: [1239, 2168] },
  cpl16: { front: [893, 1786], side: [1157, 1825], back: [888, 1803] },
  cpl24: { front: [900, 2013], side: [1162, 1858], back: [763, 1638] },
  mpl22: { front: [738, 1478], side: [1216, 1921], back: [698, 1396] },
  "alpaka-flight-sling-1l": { front: [1956.5, 3819], side: null, back: [1825, 3854] },
  "alpaka-flight-sling-2l": { front: [1929.5, 3827], side: null, back: [1860, 3926] },
  "alpaka-flight-tote-l": { front: [879, 1758], side: null, back: [888, 1777] },
  "alpaka-flight-tote-m": { front: [878, 1755], side: null, back: [852.5, 1706] },
  "niid-neo-n1l": { front: [2548, 5021], side: null, back: [2398, 4928] },
  "niid-neo-n2": { front: [2126.5, 4239], side: [1044, 2088], back: [2067, 4164] },
  "alpaka-flight-satchel": { front: [1840, 3680], side: null, back: [2082.5, 4054] },
  "alpaka-flight-sling-pro-2-5l": { front: [1998.5, 3877], side: null, back: [1872, 3938] },
  "aer-day-sling-4": { front: [1890.5, 3861], side: [1422, 2101], back: [2647.5, 5410] },
  "aer-pro-sling": { front: [2030.5, 3840], side: [750.5, 2693], back: [1577, 3387] },
  "aer-city-sling-3": { front: [3468, 6726], side: null, back: [3448, 7155] },
  "aer-travel-sling-2": { front: [1976.5, 3993], side: null, back: [1808, 3685] },
  "aer-street-sling": { front: [1004.5, 1904], side: [804.6, 1397], back: [889, 1907] },
  "aer-go-sling-2": { front: [2153.5, 4228], side: null, back: [2960, 6168] },
  "aer-go-pack-2": { front: [896, 1792], side: [922, 1534], back: [1036.5, 2086] },
  "db-weigh-lighter-backpack-25l": { front: [650.5, 1290], side: [515.5, 1121], back: [783, 1580] },
  "db-weigh-lighter-sling-10l": { front: [2017.5, 3851], side: [822, 1736], back: [2062.5, 4199] },
  "db-weigh-lighter-split-duffel-70l": { front: [810.5, 1621], side: null, back: [804, 1608] },
  "dsptch-unit-sling-bag": { front: [1021, 2009], side: null, back: [1097, 2230] },
  "dsptch-unit-shoulder-bag": { front: [1479.5, 2906], side: null, back: [982.5, 1994] },
  "cotopaxi-allpa-28l-travel-pack": { front: [733, 1388], side: [545.5, 1980], back: [812, 1601] },
  "cotopaxi-allpa-35l-travel-pack": { front: [759.5, 1464], side: [626.5, 1677], back: [800.5, 1623] },
  "cotopaxi-allpa-42l-travel-pack": { front: [856, 1592], side: null, back: [820, 1636] },
  "cotopaxi-allpa-18l-daypack": { front: [742.8, 1486], side: [449, 1299], back: [781.7, 1571] },
  "cotopaxi-allpa-26l-daypack": { front: [723, 1382], side: [1011.3, 1614], back: [876, 1616] },
  "cotopaxi-allpa-30l-gear-hauler-tote": { front: [1009.5, 2014], side: null, back: [958.7, 1927] },
  "cotopaxi-allpa-60l-gear-hauler-tote": { front: [1134.1, 2249], side: null, back: null },
  "goruck-bullet-ruck-classic-15l": { front: [754, 1689], side: [773, 1307], back: [954, 1734] },
  "goruck-bullet-ruck-double-compartment-18l": { front: [782, 1656], side: [988, 1631], back: [890.5, 1803] },
  "goruck-bullet-ruck-laptop-16l": { front: [784, 1649], side: [892, 1417], back: [848, 1650] },
  "goruck-gr0-x-pac-16l": { front: [951, 1930], side: [763, 1281], back: [985, 2026] },
  "goruck-gr1-21l": { front: [868, 1730], side: [795, 1379], back: [1000.5, 1933] },
  "goruck-gr1-26l": { front: [837, 1675], side: [750, 1332], back: [963, 1930] },
  "goruck-gr2-26l": { front: [917, 1842], side: [1299, 2015], back: [1005.5, 1998] },
  "goruck-gr2-34l": { front: [824, 1656], side: [984, 1709], back: [948, 1942] },
  "goruck-gr2-40l": { front: [773, 1548], side: [796, 1469], back: [788, 1580] },
  "goruck-gym-bag-38l": { front: [2350, 4680], side: [1277, 2542] },
  "peak-design-city-backpack-15l": { front: [842, 1624], side: [1071, 1575], back: [935, 1897] },
  "peak-design-city-backpack-22l": { front: [783, 1542], side: [555, 1333], back: [826, 1686] },
  "peak-design-travel-backpack-2-in-1-40l": { front: [854, 1613], side: [744, 1658], back: [767, 1590] },
  "peak-design-travel-backpack-20l": { front: [979, 1823], side: [504.5, 1500], back: [860.5, 1839] },
  "peak-design-travel-backpack-30l": { front: [818.5, 1637], side: [1117, 1769], back: [858.5, 1678] },
  "peak-design-travel-backpack-45l": { front: [807.5, 1621], side: [627.5, 1233], back: [853, 1647] },
  "peak-design-travel-duffel-35l": { front: [1797, 3670], side: [1165.5, 2277], back: [1668.5, 3340] },
  "peak-design-travel-duffel-50l": { front: [1817.5, 3594], side: [905.5, 1831] },
  "peak-design-travel-duffel-65l": { front: [1786.5, 3482], side: [1008.5, 1996], back: [1637.5, 3291] },
  "peak-design-travel-duffel-80l": { front: [1659, 3324], side: [876.5, 1756] },
  "bellroy-venture-sling-10l": { front: [3278.5, 6596], side: null, back: [2915, 5746] },
  "bellroy-venture-sling-9l": { front: [3116.5, 6239], side: null, back: [2604, 5946] },
  "bellroy-venture-sling-6l": { front: [3149.5, 6339], side: null, back: [2702, 5379] },
  "bellroy-venture-hip-pack-1-5l": { front: [3329.5, 6596], side: null, back: [2858.5, 5653] },
  "bellroy-venture-ready-sling-4l": { front: [3236, 6596], side: [797.8, 1650] },
  "bellroy-venture-ready-sling-2-5l": { front: [3355.5, 6596], side: null, back: [2365, 4933] },
  "bellroy-venture-travel-crossbody-3l": { front: [1678, 3371], side: null, back: [1605, 3382] },
  "bellroy-venture-messenger-16l": { front: [1391, 2776], side: null, back: [1328, 2658] },
  "bellroy-venture-messenger-22l": { front: [1399.5, 2797], side: null, back: [1407, 2815] },
  "peak-design-travel-duffelpack-65l": { front: [800, 1600], side: [578.9, 1158], back: [1034, 2079] },
  "peak-design-travel-weekender-25l": { front: [1323, 2822], side: [1409, 2171], back: [1518, 2851] },
  "troubadour-apex-backpack-4-0-22l": { front: [837, 1678], side: [565, 1681], back: [1003, 1988] },
  "troubadour-apex-slim-backpack-16l": { front: [801, 1593], side: [698, 1198], back: [1161, 2299] },
  "troubadour-apex-travel-backpack-33l": { front: [903, 1745], side: [1014, 1647], back: [798, 1674] },
  "bellroy-venture-ready-duffel-40l": { front: [1065, 2127], side: null, back: [1070, 2140] },
  "bellroy-venture-ready-duffel-55l": { front: [1071.5, 2138], side: null, back: [1165.5, 2365] },
  "bellroy-venture-grab-pack-27l": { front: [781.5, 1560], side: [1196.5, 1759], back: [809.5, 1565] },
  "bellroy-venture-hauler-pack-57l": { front: [698.5, 1406], side: [605.5, 1140], back: [774, 1491] },
  "bellroy-venture-travel-pack-26l": { front: [772.5, 1544], side: [796, 1319], back: [799.5, 1598] },
  "bellroy-lite-travel-pack-30l": { front: [864.5, 1763], side: null, back: [930, 1771] },
  "bellroy-lite-travel-pack-38l": { front: [882.5, 1789], side: [620.5, 1353], back: [968.5, 1896] },
  "bellroy-venture-ready-pack-26l": { front: [752.5, 1505], side: null, back: [776, 1570] },
  "daily-tote-16l": { front: [968, 1940], side: null, back: [1050, 2102] },
  "daily-tote-21l": { front: [1059, 2121], side: null, back: null, iso: null },
  "thule-aion-sling-2l": { front: [1956, 4013], side: null, back: [2079, 4094] },
  "thule-aion-duffel-35l": { front: [1486, 2935], side: null, back: [1615, 3162] },
  "thule-aion-travel-backpack-28l": { front: [830, 1661], side: null, back: [845, 1652] },
  "thule-aion-travel-backpack-40l": { front: [816, 1632], side: null, back: [790, 1579] },
  "tortuga-travel-backpack-34l": { front: [776, 1656], side: [1098, 1706], back: [910, 1705] },
  "tortuga-travel-backpack-40l": { front: [795, 1586], side: [1688, 2374], back: [824, 1621] },
  "aer-slim-pouch-2": { front: [2332.5, 4350], side: [593.2, 1192], back: [2025.2, 4401] },
  "aer-travel-kit-3": { front: [2032.8, 4143], side: [836.6, 1666], back: [1937.9, 3913] },
  "aer-travel-kit-3-small": { front: [2292, 4759], side: [960, 1887], back: [2475.2, 4760] },
  "alpaka-elements-tech-case-max": { front: [1773.4, 3820], side: null, back: [2158, 4086] },
  "alpaka-elements-tech-case-mini": { front: [2117.5, 4430], side: null, back: [2361.1, 4509] },
  "pioneer-carry-panda-pack-xl": { front: [965.1, 1927], side: [996.6, 1644], back: [1079, 2092] },
  "pioneer-carry-threshold-pack": { front: [868.2, 1747], side: [925.7, 1439], back: [914.9, 1833] },
  "pioneer-carry-duration-pack": { front: [904.6, 1772], side: [1119.2, 2088], back: [1082.6, 2178] },
  "pioneer-carry-savant-pack": { front: [901.3, 1728], side: [881.9, 1469], back: [1042.4, 2005] },
  "peak-design-everyday-backpack-20l": { front: [1008, 1950], side: [690, 1255], back: [979, 1966] },
  "peak-design-everyday-backpack-30l": { front: [962, 2040], side: [766, 1356], back: [938, 1872] },
  "peak-design-everyday-backpack-zip-15l": { front: [810, 1616], side: [716, 1240], back: [1146, 1887] },
  "peak-design-everyday-backpack-zip-20l": { front: [782, 1562], side: [783, 1306], back: [1182, 1921] },
  "peak-design-everyday-messenger-13l": { front: [1668, 3374], side: [867, 2348], back: [1740, 3539] },
  "peak-design-everyday-sling-3l": { front: [1978, 3958], side: [918, 2249], back: [2042, 4115] },
  "peak-design-everyday-sling-6l": { front: [1804, 3622], side: [834, 1830], back: [1763, 3488] },
  "peak-design-everyday-sling-10l": { front: [1970, 3933], side: [947, 2033], back: [1940, 3829] },
  "peak-design-everyday-tote-15l": { front: [908, 1855], side: [678, 1581] },
  "peak-design-everyday-totepack-20l": { front: [825, 1687], side: [522, 1403], back: [916, 1875] },
  "peak-design-city-sling-2l": { front: [2240, 4691], side: null, back: [2457, 4843] },
  "able-carry-max-backpack-30l": { front: [779, 1548], side: [908, 1475], back: [1164, 2227] },
  "able-carry-max-backpack-32l": { front: [796, 1553], side: [896, 1529], back: [1189, 2368] },
  "bellroy-tech-kit": { front: [2209.7, 4986], side: null, back: null },
  "bellroy-tech-kit-compact": { front: [1796, 4101], side: null, back: null },
  "bellroy-lite-tech-kit": { front: [1788.3, 3578], side: null, back: null },
  "bellroy-transit-sling-5l": { front: [2238.1, 4200], side: null, back: [2070.4, 4491] },
  "bellroy-transit-workpack-20l": { front: [770.6, 1582], side: [889.7, 1437], back: [867, 1661] },
  "bellroy-transit-workpack-26l": { front: [778.3, 1607], side: null, back: [801.1, 1560] },
  "bellroy-transit-workpack-pro-22l": { front: [775.1, 1556], side: null, back: [801, 1589] },
  "bellroy-transit-workpack-pro-28l": { front: [759.8, 1555], side: null, back: [829.8, 1646] },
  "bellroy-transit-travel-pack-pro": { front: [808.5, 1669], side: [966.1, 1605], back: [855.4, 1650] },
  "bellroy-classic-messenger-6l": { front: [1124.2, 2249], side: [792.9, 1972], back: [1112.2, 2223] },
  "bellroy-classic-messenger-13l": { front: [1253.8, 2506], side: [847.9, 2383], back: [1268, 2533] },
  "bellroy-classic-messenger-gaming-edition-8l": { front: [1280.2, 2561], side: [819.6, 2291], back: [1312.6, 2613] },
  "thule-subterra-2-backpack-21l": { front: [799, 1591], side: null, back: [782, 1592] },
  "thule-subterra-2-backpack-27l": { front: [843, 1684], side: null, back: [825, 1617] },
  "thule-subterra-2-travel-backpack-26l": { front: [879, 1755], side: null, back: [816, 1634] },
  "thule-subterra-2-convertible-carry-on-40l": { front: [875, 1726], side: null, back: [871, 1770] },
  "alpaka-traverse-backpack-30l": { front: [892, 1707], side: [644, 2327], back: [1018, 1876] },
  "alpaka-traverse-backpack-38l": { front: [894, 1829], side: null, back: null },
};

/** The views a set's `BODY_CENTRES` row declares it does not have. */
export const absentViews = (centres: (typeof BODY_CENTRES)[string] | undefined): View[] =>
  (["side", "back", "iso"] as const).filter((view) => centres?.[view] === null);

/**
 * Throws unless the set has a middle for this `view`, measured on a drawing of this width and inside it. The ¾ view has
 * no width line, so needs none.
 */
export function checkBodyCentre(
  centres: Partial<Record<View, BodyCentre | null>> | undefined,
  view: View,
  width: number,
): void {
  if (view === "iso") return;
  const centre = centres?.[view];
  if (!centre) throw new Error(`the ${view} view has no body centre in BODY_CENTRES`);
  if (centre[1] !== width) {
    throw new Error(`the ${view} view's body centre was measured at width ${centre[1]}, not ${width}: remeasure it`);
  }
  if (!(centre[0] > 0 && centre[0] < width)) {
    throw new Error(`the ${view} view's body centre ${centre[0]} must lie within 0-${width}`);
  }
}

/**
 * A drawing set whose ¾ the presence rule sizes wrongly, and the presence (`isoPresence`) its ¾ is drawn at instead of
 * `WIDE_ISO_PRESENCE`, with why. Only a wide bag's ¾ is sized by presence (`bagLayout`).
 */
export const ISO_PRESENCE: Readonly<Record<string, number>> = {};

/**
 * A back whose drawing is blank far below its ink, to keep it level with its front in a listing's row: `[foot, height]`,
 * the ink's lowest point, stroke included, and the viewBox's height it was measured on, in units from the viewBox's top.
 * On its bag page, where a back without a side has its row to itself, the drawing is cut below the ink (`loneBackCut`).
 */
export const BACK_INK: Readonly<Record<string, readonly [foot: number, height: number]>> = {
  "bellroy-venture-travel-crossbody-3l": [2550, 3354],
};

/** The share of a back's height its ink takes (`BACK_INK`); throws when it was measured on another drawing. */
export function inkShare([foot, measuredOn]: readonly [foot: number, height: number], height: number): number {
  if (measuredOn !== height) {
    throw new Error(`the back view's ink was measured at height ${measuredOn}, not ${height}: remeasure it`);
  }
  if (!(foot > 0 && foot < height)) throw new Error(`the back view's ink must end within 0-${height}, not at ${foot}`);
  return foot / height;
}

/**
 * The views drawn taller or shorter by their body factor (`bodyScale`): every boxed view whose body differs from its
 * reference view's (side, or front when there is no side) by 1 % or more, so that the height line beside it covers its
 * body (D325). The others keep the reference's, but for the Civic Travel Bag's back, which stays listed at 0.3 %.
 * The City Pack Pro 2's front and back left the list with their redraw of Dec 2026 (0.8 % and 0.4 %).
 * A view listed here must have a box in `BODY_BOXES`, or the build stops.
 */
export const SCALED_VIEWS: Readonly<Record<string, readonly View[]>> = {
  "aer-day-sling-4-max-ultra": ["front", "back"], // 4.0 % and 1.5 %.
  ao25v2: ["back"], // 3.2 %.
  "carryology-essentials-sling": ["front"], // 1.0 %.
  "able-carry-daybreaker-2": ["front"], // 8.3 %.
  "able-carry-max-edc": ["back"], // 3.4 %.
  "alpaka-momentum-duffel": ["front", "back"], // 36.5 % and 37.0 %: the side view has the handles up.
  "alpaka-momentum-sling": ["front", "back"], // 2.4 % and 3.1 %.
  "alpaka-pivot-backpack-18l": ["front", "back"], // 6.9 % and 1.8 %.
  "alpaka-pivot-duffel-28l": ["back"], // 2.3 %.
  "alpaka-pivot-tote-28l": ["back"], // 1.8 %.
  cicada: ["front", "back"], // 1.1 % and 4.1 % since the redraw of Dec 2026.
  cp2: ["front"], // 1.2 %.
  "cpp2-20": ["back"], // 1.9 %.
  ct15l: ["front", "back"],
  ct15p: ["front", "back"],
  ct21l: ["back"],
  ct21p: ["front", "back"],
  ctb26: ["front", "back"],
  dfly: ["front", "back"],
  dfly36: ["back"], // 6.1 % since the redraw of Dec 2026.
  edx: ["back"], // 5.4 % since the redraw of Dec 2026.
  levo36: ["back"], // 3.2 %.
  "matador-24l-adventure-pack": ["front", "back"], // 3.1 % and 4.8 %.
  "matador-18l-personal-item-travel-pack": ["front", "back"], // 4.3 % and 10.8 %.
  "matador-x-pack-hacker-refraction-pro-packable-backpack": ["front", "back"], // 6.2 % and 6.8 %.
  "mission-workshop-meridian-ls": ["front"], // 3.2 %.
  mmtm: ["back"], // 2.2 %, with the bag on 7 Dec 2026.
  "pioneer-carry-a4u-sling-2-0": ["front", "back"], // 2.1 % and 45.8 %: a strap stands above the back's body.
  "rework-toshi-sling-6l-v2": ["back"], // 1.5 %.
  "mokobara-briefcase": ["front", "back"], // 2.1 % and 1.1 %.
  "tomtoc-explorer-t21-s": ["front", "back"], // 2.9 % and 47.5 %: the strap hangs below the back's body.
  "scarters-terminal-backpack-t2": ["back"], // 1.9 %.
  "scarters-terminal-backpack": ["back"], // 4.8 %.
  slited: ["front", "back"], // 1.7 % and 5.0 % since the redraw of Dec 2026.
  tp4: ["front"],
  ao25: ["front", "back"], // 3.5 % and 13.2 %.
  "fyro-citta-sling-1l": ["front", "back"], // 3.6 % and 14.4 %.
  "fyro-citta-sling-3l": ["front", "back"], // 1.1 % and 9.6 %.
  "aer-sling-bag-3": ["front", "back"], // 2.0 % and 2.7 %.
  "moment-everything-sling-4l": ["front", "back"], // 7.0 % and 3.1 %.
  "evergoods-civic-access-pouch-0-5l": ["back"], // 5.1 %.
  chz22: ["front", "back"], // +2.50% and +9.16%.
  chz26: ["front", "back"], // +2.71% and +13.86%.
  ctb20: ["front", "back"], // +5.70% and +8.88%.
  ctb35: ["front", "back"], // +5.61% and +5.68%.
  cpl16: ["front", "back"], // -1.23% and -3.56%.
  cpl24: ["back"], // +4.83%.
  mpl22: ["front", "back"], // +3.72% and +5.33%.
  "alpaka-flight-tote-l": ["back"], // -3.2 %.
  "alpaka-flight-satchel": ["back"], // +1.3 %.
  "aer-day-sling-4": ["front", "back"], // -1.5 % and +3.4 %.
  "aer-pro-sling": ["back"], // +11.8 %.
  "aer-city-sling-3": ["back"], // +3.5 %.
  "aer-go-sling-2": ["back"], // +9.4 %.
  // "scaling changes are fine - this should be the standard going forward got side, back & front views" (owner, 17 Dec 2026, D424)
  "db-weigh-lighter-backpack-25l": ["front", "back"], // -2.6 % and +4.0 %: the hip belt hangs below the back's body.
  // "scaling changes are fine - this should be the standard going forward got side, back & front views" (owner, 17 Dec 2026, D424)
  "db-weigh-lighter-sling-10l": ["front", "back"], // +8.2 % and -3.6 %: the straps stand above the front's body.
  // "scaling changes are fine - this should be the standard going forward got side, back & front views" (owner, 17 Dec 2026, D424)
  "dsptch-unit-shoulder-bag": ["back"], // +34.8 %: the strap stands above the back's body.
  // "ok for all 3" (owner, 23 Dec 2026, D713)
  "dsptch-unit-sling-bag": ["back"], // -1.1 %.
  // "scaling changes are fine - this should be the standard going forward got side, back & front views" (owner, 17 Dec 2026, D424)
  "goruck-gr0-x-pac-16l": ["front"], // -1.2 %.
  // "scaling changes are fine - this should be the standard going forward got side, back & front views" (owner, 17 Dec 2026, D424)
  "goruck-gym-bag-38l": ["front"], // +15.2 %: the handles stand above the front's body.
  // "scaling changes are fine - this should be the standard going forward got side, back & front views" (owner, 17 Dec 2026, D424)
  "goruck-bullet-ruck-classic-15l": ["back"], // +2.0 %.
  "goruck-bullet-ruck-double-compartment-18l": ["back"], // +1.0 %.
  "goruck-gr1-21l": ["back"], // +1.7 %.
  "goruck-gr2-26l": ["back"], // +3.2 %.
  "goruck-gr2-34l": ["back"], // +3.0 %.
  // Approved with its listing size (owner, 24 Dec 2026).
  "cotopaxi-allpa-42l-travel-pack": ["back"], // +2.5 % against the front, as it has no side view.
  "bellroy-venture-ready-sling-2-5l": ["back"], // +3.1 % against the front, as it has no side view.
  "bellroy-venture-travel-crossbody-3l": ["back"], // +5.7 %, with the blank space under its body.
  "bellroy-venture-messenger-16l": ["back"], // +2.5 % against the front, as it has no side view.
  "bellroy-venture-messenger-22l": ["back"], // -2.2 % against the front, as it has no side view.
  "cotopaxi-allpa-30l-gear-hauler-tote": ["back"], // 38.0 %: the front view has the handles up.
  "bellroy-venture-ready-duffel-40l": ["back"], // 2.2 % against the front, as it has no side view.
  "bellroy-venture-travel-pack-26l": ["front", "back"], // +5.7 % and +6.7 %.
  "bellroy-lite-travel-pack-30l": ["back"], // -3.9 % against the front, as it has no side view.
  "bellroy-lite-travel-pack-38l": ["front", "back"], // +7.9 % and +3.9 %.
  "thule-aion-sling-2l": ["back"], // -5.7 % against the front, as it has no side view.
  "thule-aion-duffel-35l": ["back"], // +9.6 % against the front, as it has no side view.
  "thule-aion-travel-backpack-40l": ["back"], // -3.1 % against the front, as it has no side view.
  "tortuga-travel-backpack-34l": ["front", "back"], // -2.2 % and -1.5 %.
  "aer-slim-pouch-2": ["back"], // -1.4 %.
  "aer-travel-kit-3": ["back"], // +2.6 %.
  "aer-travel-kit-3-small": ["back"], // +1.7 %.
  "alpaka-elements-tech-case-max": ["back"], // -5.1 % against the front, as it has no side view.
  "pioneer-carry-panda-pack-xl": ["front", "back"], // -1.3 % and -1.5 %.
  "pioneer-carry-threshold-pack": ["front", "back"], // -1.4 % and +1.5 %.
  "pioneer-carry-duration-pack": ["front"], // +2.6 %.
  "pioneer-carry-savant-pack": ["front"], // +1.9 %.
  "peak-design-everyday-backpack-20l": ["front", "back"], // -5.1 % and -3.5 %.
  "peak-design-everyday-backpack-30l": ["front", "back"], // -2.5 % and +1.0 %.
  "peak-design-everyday-backpack-zip-15l": ["front", "back"], // -1.9 % and +1.3 %.
  "peak-design-everyday-backpack-zip-20l": ["front", "back"], // +1.3 % and +3.8 %.
  "peak-design-everyday-messenger-13l": ["front", "back"], // +4.6 % and +6.7 %.
  "peak-design-everyday-sling-3l": ["front", "back"], // +2.0 % and +30.9 %.
  "peak-design-everyday-sling-6l": ["back"], // +20.7 %.
  "peak-design-everyday-sling-10l": ["front", "back"], // -3.3 % and +18.3 %.
  "peak-design-everyday-tote-15l": ["front"], // +79.8 %.
  "peak-design-everyday-totepack-20l": ["front", "back"], // +7.1 % and +1.3 %.
  "able-carry-max-backpack-30l": ["back"], // +3.1 %.
  "able-carry-max-backpack-32l": ["front", "back"], // -5.6 % and -5.4 %.
  "bellroy-transit-sling-5l": ["back"], // +41.7 % against the front, as it has no side view.
  "bellroy-transit-workpack-20l": ["front", "back"], // -1.5 % and -2.5 %.
  "bellroy-transit-workpack-26l": ["back"], // +2.5 % against the front, as it has no side view.
  "bellroy-transit-workpack-pro-28l": ["back"], // -3.8 % against the front, as it has no side view.
  "bellroy-transit-travel-pack-pro": ["front", "back"], // +2.0 % and +3.5 %.
  "bellroy-classic-messenger-6l": ["front", "back"], // +62.3 % and +59.4 %.
  "bellroy-classic-messenger-13l": ["front", "back"], // +55.5 % and +52.1 %.
  "bellroy-classic-messenger-gaming-edition-8l": ["front", "back"], // +83.9 % and +84.1 %.
  "thule-subterra-2-backpack-27l": ["back"], // +3.8 % against the front, as it has no side view.
  "thule-subterra-2-travel-backpack-26l": ["back"], // +6.9 % against the front, as it has no side view.
  "thule-subterra-2-convertible-carry-on-40l": ["back"], // -1.3 % against the front, as it has no side view.
  "alpaka-traverse-backpack-30l": ["front", "back"], // -2.1 % and -2.1 %.
};

/** A listing fit: the share of its band's scale its views are drawn at, and its ¾'s height over theirs. */
export interface ListingFit {
  readonly views: number;
  readonly iso: number;
}

/**
 * Drawing sets whose back and ¾ pair would otherwise lower their band's shared listing scale, each with its owner-approved
 * fit (17 Dec 2026): on every listing, phone strip included, its front, side and back are drawn at `views` times the
 * band's scale, their dimension lines with them, and its ¾ at `iso` times their height. A row applies only to a bag
 * measured at one height in every version. The build stops on a row for any other bag, on rows that still lower the
 * scale or raise its phone zoom floor, and on a row its set does not need (`drawingScales`).
 */
export const LISTING_FIT: Readonly<Record<string, ListingFit>> = {
  // D399: the ¾ with the front's ink area (1.00×); the views shrunk until the back and ¾ fill the 307 px pair.
  levo36: { views: 0.914, iso: 1.08 },
  // "yes to the Unit Shoulder 92% scale" (owner, 23 Dec 2026, D692): the back and ¾ fill the 307 px pair.
  "dsptch-unit-shoulder-bag": { views: 0.92, iso: 1.63 },
  // "ok for all 3" (owner, 23 Dec 2026, D713): the back and its lines fill the 307 px column; the ¾ keeps the mean of
  // the front's and back's drawn heights.
  "dsptch-unit-sling-bag": { views: 0.92, iso: 2.14 },
  // The middle of three sizes shown (owner, 23 Dec 2026): the back and ¾ fill the 307 px pair, and the front, side and back
  // stay larger than the Allpa 28L's.
  "cotopaxi-allpa-35l-travel-pack": { views: 0.925, iso: 1.188 },
  // Approved by the owner (24 Dec 2026): the largest that keeps every other bag at its size. The back and ¾ fill the
  // 307 px pair, and the ¾ keeps the mean of the views' drawn heights.
  "goruck-gr2-34l": { views: 0.98, iso: 1.056 },
  // The middle of three sizes shown (owner, 24 Dec 2026): the Allpa 35L is as tall a bag, so both are drawn at one scale with
  // their ¾ equally tall. Unscaled, the front and back are wider than the 307 px pair.
  "cotopaxi-allpa-42l-travel-pack": { views: 0.925, iso: 1.118 },
  // The Bellroy sizes are approved (owner, 24 Dec 2026).
  // The front, straps and all, fills the 307 px column; the ¾ has its body as long as the front's.
  // The 9L and 6L share the 10L's scale, so the three keep their true proportion.
  "bellroy-venture-sling-10l": { views: 0.805, iso: 2.136 },
  "bellroy-venture-sling-9l": { views: 0.805, iso: 2.442 },
  "bellroy-venture-sling-6l": { views: 0.805, iso: 2.509 },
  "bellroy-venture-ready-sling-4l": { views: 0.955, iso: 2.663 },
  "bellroy-venture-ready-sling-2-5l": { views: 1, iso: 2.484 },
  // The ¾ with its body as tall as the front's.
  "bellroy-venture-travel-crossbody-3l": { views: 1, iso: 1.16 },
  // The 40L's front and side, hip belt included, fill the 307 px pair. The 34L shares its scale, so the two keep their
  // true proportion. The ¾ keeps the mean of the views' drawn heights.
  "tortuga-travel-backpack-34l": { views: 0.865, iso: 1.18 },
  "tortuga-travel-backpack-40l": { views: 0.865, iso: 1.18 },
  // Equally tall bags, so both are drawn at one scale: the largest at which the 32L's back and ¾ fit the 307 px pair. Each
  // ¾ keeps the mean of its views' drawn heights.
  "able-carry-max-backpack-30l": { views: 0.882, iso: 1.176 },
  "able-carry-max-backpack-32l": { views: 0.882, iso: 1.206 },
  // The largest at which the back fits the 307 px column. The set has no ¾, so its figure is unused.
  "peak-design-everyday-sling-10l": { views: 0.972, iso: 1 },
  // The largest at which the front and side fit the 307 px pair. The ¾ keeps the mean of the views' drawn heights.
  "alpaka-traverse-backpack-30l": { views: 0.976, iso: 1.121 },
  // The largest at which the back, strap and all, fits the 307 px column. The ¾ keeps the mean of the front's and back's
  // drawn heights.
  "bellroy-transit-sling-5l": { views: 0.95, iso: 1.343 },
};

/**
 * Drawing sets whose ¾ is out of size with their front at the views' mean height, as raised straps or a low, wide body
 * make it, each with its ¾'s height over the bag's own as drawn (its height line, so without raised handles). Its body,
 * handles and straps apart, then covers 1.10 times the front's body, as on the bag pages (`WIDE_ISO_PRESENCE`). Unlike
 * a `LISTING_FIT` row, one here leaves the band's scale where the unfitted ¾ sets it, so no other view moves. The build
 * stops on a row that changes nothing, moves the band's phone zoom floor or makes the ¾ too wide (`drawingScales`).
 */
export const LISTING_ISO: Readonly<Record<string, number>> = {
  "alpaka-momentum-duffel": 2.09, // Its body at 0.90, as raised handles make it look larger.
  "alpaka-pivot-duffel-28l": 2.479,
  "bellroy-venture-ready-duffel-40l": 1.5,
  "bellroy-venture-ready-duffel-55l": 1.51,
  "peak-design-travel-duffel-35l": 1.299,
  "peak-design-travel-duffel-50l": 1.25, // Its body at 1.30: a duffel's smallest height, 75 px.
  "peak-design-travel-duffel-65l": 1.361,
  "peak-design-travel-duffel-80l": 1.205,
  "thule-aion-duffel-35l": 1.846, // As the Momentum.
};

/**
 * The body box `b` of the `name` view, after checking it against the drawing's `viewBox`: measured on that very viewBox,
 * all four numbers (else the drawing has changed: remeasure the box), top above bottom, within the viewBox.
 */
function checkedBox(name: View, b: BodyBox | undefined, viewBox: ViewBox): BodyBox {
  if (!b) throw new Error(`the ${name} view has no body box to compare with`);
  const [top, bottom, measuredOn, angle] = b;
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
  if (angle !== undefined && !(Math.abs(angle) > 0 && Math.abs(angle) < 90)) {
    throw new Error(
      `the ${name} view's body box is at ${angle} degrees, not between -90 and 90; a level bag has no angle`,
    );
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

/** The view's box and the reference box, checked. The reference itself needs no correction. */
function boxesFor(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewBox: ViewBox,
  referenceBox: ViewBox,
  reference: "side" | "front" = "side",
): { box: BodyBox; reference: BodyBox } | undefined {
  const box = boxes?.[view];
  if (!boxes || !box || view === reference) return undefined;
  if (view === "iso") throw new Error("the ¾ view is drawn in perspective and is never measured; remove its body box");
  return { box: checkedBox(view, box, viewBox), reference: checkedBox(reference, boxes[reference], referenceBox) };
}

/**
 * The factor a view's drawn height is multiplied by so its body takes the same share of drawn height as `reference`'s.
 * Returns 1 for `reference` or a view without a box; throws on a box upside down or outside its viewBox, measured on
 * another viewBox, for a ¾ view, or with no `reference` box.
 */
export function bodyScale(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewBox: ViewBox,
  referenceBox: ViewBox,
  reference: "side" | "front" = "side",
): number {
  const found = boxesFor(boxes, view, viewBox, referenceBox, reference);
  if (!found) return 1;
  const share = ([top, bottom, [, , , height]]: BodyBox) => (bottom - top) / height;
  return share(found.reference) / share(found.box);
}

/**
 * How far a view moves down, as a share of its own drawn height, for its body base to land on `reference`'s when both
 * stand on one line (negative moves up). Returns 0 for `reference`, a view without a box, or a tilted bag (which has no
 * level base); throws as `bodyScale` does.
 */
export function baseDrop(
  boxes: Partial<Record<View, BodyBox>> | undefined,
  view: View,
  viewBox: ViewBox,
  referenceBox: ViewBox,
  scale: number,
  reference: "side" | "front" = "side",
): number {
  const found = boxesFor(boxes, view, viewBox, referenceBox, reference);
  if (!found || found.box[3] !== undefined || found.reference[3] !== undefined) return 0;
  const gap = ([, bottom, [, , , height]]: BodyBox) => (height - bottom) / height;
  return gap(found.box) - gap(found.reference) / scale;
}

/** A view's `tilt`, from its checked box and body middle; undefined for a level bag or one with no published size. */
export function bodyTilt(
  box: BodyBox | undefined,
  centre: BodyCentre | null | undefined,
  sizes: readonly ({ height: number; width: number } | null)[],
): Tilt | undefined {
  const measured = sizes.filter((size) => size !== null);
  if (box?.[3] === undefined || !centre || !measured.length) return undefined;
  const [, bottom, [, , width, height], angle] = box;
  return {
    angle,
    base: bottom / height - 0.5,
    middle: (centre[0] - width / 2) / height,
    span: Math.max(...measured.map((size) => size.width)) / Math.min(...measured.map((size) => size.height)),
  };
}

/**
 * A level view's `reach`: a width line is as long as the size it states, so where the body is drawn narrower than that
 * the line can pass the view, on a bag page by more than its row has room for (`bagLayout`). The longest published width
 * counts, as for `bodyTilt`.
 */
export function lineReach(
  drawing: Drawing,
  centre: BodyCentre | null | undefined,
  sizes: readonly ({ height: number; width: number } | null)[],
): number | undefined {
  const measured = sizes.filter((size) => size !== null);
  if (!centre || !measured.length) return undefined;
  const width = ((drawing.scale ?? 1) * drawing.width) / drawing.height;
  // At least as long as any build's line, which the page draws at the first build's height.
  const line = Math.max(...measured.map((size) => size.width)) / Math.min(...measured.map((size) => size.height));
  const reach = width * (centre[0] / centre[1] - 0.5) + line / 2;
  return reach > width / 2 ? reach : undefined;
}

export type DrawingSet = { front: Drawing; packed?: Drawing; open?: (Drawing & { label: string })[] } & (
  | { side: Drawing; back?: Drawing; iso?: Drawing }
  | { side?: never; back?: Drawing; iso: Drawing }
  | { side?: never; back?: never; iso?: never }
);

/** In percent of the drawn height: a smaller shift moves a sketch by less than half a pixel, and every page pays for it. */
const SMALLEST_SHIFT = 0.2;

/**
 * Where the body's base stands in a front or back view's image, in percent of that image's height up from its foot.
 * The two images differ in height by their body corrections, so each view's line needs its own.
 */
export function bodyFoot(slug: string, set: DrawingSet, view: "front" | "back" = "front"): number {
  const reference = BODY_BOXES[DRAWINGS[slug] ?? ""]?.[set.side ? "side" : "front"];
  if (!reference) return 0;
  const [top, bottom, [, , , height]] = reference;
  return Math.round(((height - bottom) / (bottom - top) / (set[view]?.scale ?? 1)) * 1e3) / 10;
}

const DRAW_DIGIT_CSS = [..."abcd"]
  .flatMap((place) => Array.from({ length: 9 }, (_, i) => `.g${place}${i + 1}{--g${place}:${i + 1}}`))
  .join("");

const MINUS_CSS = ".gm{--gm:-1}";

const FIXED_BAG_ALIGN_CSS =
  ".dh,.dviews img[class]{--v:calc((var(--ga,0)*10 + var(--gb,0) + var(--gc,0)/10 + var(--gd,0)/100)*var(--gm,1)*1%)}" +
  ".dh{bottom:var(--v)}.dviews img[class]{translate:0 var(--v)}" +
  DRAW_DIGIT_CSS +
  MINUS_CSS;

/**
 * Fixed digit-class rules for a bag page's drawing base alignment, height-line lift and photo crops (`.ga*`/`.gb*`
 * are shared with `photoRules`). Every bag page with drawings or photos carries the same rules so its `<style>` hash
 * does not vary with the bag's numbers.
 */
export function bagAlignCss(): string {
  return FIXED_BAG_ALIGN_CSS;
}

/**
 * The last rule is for a phone strip too narrow for the view. A level height line hangs in the padding before its view,
 * but a tilted view holds its own lines, so there it rests that much nearer the strip's edge. Two views' labels can face
 * each other, so a view has 8 px more beside it. Larger text widens the labels but not the drawings, so that room, and
 * the room under a view, grows faster than the text.
 */
const TILTED_CSS =
  ".tilted{position:relative;display:flex;align-items:flex-start;margin-bottom:.4rem}" +
  ".tilted svg{flex:none;zoom:var(--z,1)}" +
  ".tilt-line{position:absolute;inset:0 auto auto 0;display:flex;align-items:flex-end;pointer-events:none}" +
  ".tilt-line>span{width:0;height:0;rotate:calc((var(--ga,0)*10 + var(--gb,0) + var(--gc,0)/10 + var(--gd,0)/100)*var(--gm,1)*1deg)}" +
  ".tilt-line .dw{margin:0}" +
  "@container (width < 20rem){.listing-draw .vw:has(.tilted){scroll-margin-inline-start:-1.2rem;margin-inline-end:max(0px,2.5rem - 32px)}" +
  ".listing-draw .tilted{margin-bottom:max(.4rem,1.4rem - 16px)}}";

/**
 * The rules for a tilted bag's lines, for a sheet whose page draws one of these sets; "" for every other. Their turn is
 * in `shiftClass`'s digits, which a bag sheet has already (`bagAlignCss`) and a listing's gets here (`digits`).
 */
export function tiltedCss(sets: readonly (DrawingSet | undefined)[], digits = false): string {
  const tilted = sets.some((set) => set?.front.tilt || set?.back?.tilt);
  return tilted ? TILTED_CSS + (digits ? DRAW_DIGIT_CSS + MINUS_CSS : "") : "";
}

/** A view's vertical base drop in percent of its drawn height, rounded to 0.01%. */
export const dropPercent = (drawing: Drawing | undefined): number => Math.round((drawing?.drop ?? 0) * 1e4) / 100;

/**
 * Digit classes (`ga` tens, `gb` ones, `gc` tenths, `gd` hundredths, `gm` minus) for a percent shift up to 99.99%.
 * Zero digits and shifts below `SMALLEST_SHIFT` emit no class; non-finite values or 100% and above stop the build.
 */
export function shiftClass(percent: number): string | undefined {
  if (!Number.isFinite(percent)) {
    throw new Error(`shift ${percent}% is outside the digit classes (under 100%)`);
  }
  if (Math.abs(percent) < SMALLEST_SHIFT) return undefined;
  const hundredths = Math.round(Math.abs(percent) * 100);
  if (hundredths >= 10_000) {
    throw new Error(`shift ${percent}% is outside the digit classes (under 100%)`);
  }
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
