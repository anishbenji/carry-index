import type { DrawingClass } from "./drawings.ts";

/**
 * The sizes of one product that would fall in different classes, by slug, and the one class they share: the largest
 * size's, unless the owner set another (`reason`). Every other product's sizes land in one class anyway.
 */
export const DRAWING_FAMILIES: readonly {
  readonly limit: DrawingClass;
  readonly bags: readonly string[];
  readonly reason?: string;
}[] = [
  {
    limit: 400,
    bags: [
      // One a line: side by side, the secret scan takes these two names for a key and its value.
      "orbitkey-daily-tote-16l",
      "orbitkey-daily-tote-21l",
    ],
    reason: "Owner, 26 Dec 2026: the 21L is 1 cm over the limit, and that alone would shrink both.",
  },
  {
    limit: 400,
    bags: ["bellroy-venture-sling-6l", "bellroy-venture-sling-9l", "bellroy-venture-sling-10l"],
  },
  { limit: 400, bags: ["aer-day-sling-4", "aer-day-sling-4-max"] },
  {
    limit: 800,
    bags: [
      "peak-design-travel-duffel-35l",
      "peak-design-travel-duffel-50l",
      "peak-design-travel-duffel-65l",
      "peak-design-travel-duffel-80l",
    ],
  },
  { limit: 800, bags: ["bellroy-venture-ready-duffel-40l", "bellroy-venture-ready-duffel-55l"] },
  { limit: 600, bags: ["cotopaxi-allpa-30l-gear-hauler-tote", "cotopaxi-allpa-60l-gear-hauler-tote"] },
  {
    limit: 600,
    bags: ["peak-design-everyday-sling-3l", "peak-design-everyday-sling-6l", "peak-design-everyday-sling-10l"],
  },
  { limit: 600, bags: ["bellroy-classic-messenger-6l", "bellroy-classic-messenger-13l"] },
  {
    limit: 800,
    bags: [
      "patagonia-black-hole-duffel-40l",
      "patagonia-black-hole-duffel-55l",
      "patagonia-black-hole-duffel-70l",
      "patagonia-black-hole-duffel-100l",
    ],
  },
  { limit: 800, bags: ["osprey-farpoint-40", "osprey-farpoint-55", "osprey-farpoint-70"] },
  { limit: 800, bags: ["osprey-fairview-40", "osprey-fairview-70"] },
  { limit: 800, bags: ["osprey-sojourn-porter-30l", "osprey-sojourn-porter-46l", "osprey-sojourn-porter-65l"] },
  { limit: 600, bags: ["alpaka-bravo-brief-14", "alpaka-bravo-brief-16"] },
  { limit: 600, bags: ["alpaka-flow-satchel-2l", "alpaka-flow-satchel-4l", "alpaka-flow-satchel-10l"] },
  { limit: 600, bags: ["tomtoc-explorer-t21-10l", "tomtoc-explorer-t21-s"] },
  { limit: 400, bags: ["able-carry-core-sling-mini", "able-carry-core-sling", "able-carry-core-sling-plus"] },
  { limit: 400, bags: ["evergoods-civic-access-sling-1l", "evergoods-civic-access-sling-2l"] },
  {
    limit: 400,
    bags: ["peak-design-outdoor-sling-2l", "peak-design-outdoor-sling-4l", "peak-design-outdoor-sling-7l"],
  },
];

/**
 * The bags drawn at another height than the published one, by slug, with that height in mm. It sets the bag's class, its
 * scale and its height line; the specs keep the published figure.
 */
export const DRAWN_HEIGHTS: Readonly<Record<string, number>> = {
  // Owner, 27 Dec 2026: drawn rolled, about 475 mm, measured from the maker's photos by the published 280 mm width.
  // The published 640 mm would draw it a third too wide.
  "heimplanet-carry-essentials-commuter-pack-18l": 475,
};

/**
 * A ¾ is drawn with its longest inked side as long as the front's. These keep the size the owner approved on 23 and 24
 * Dec 2026 instead, given as a share of the front's (ADR-0061).
 */
export const ISO_SHARES: Readonly<Record<string, number>> = {
  "alpaka-pivot-duffel-28l": 1.191,
  "bellroy-venture-ready-duffel-40l": 0.887,
  "bellroy-venture-ready-sling-2-5l": 0.754,
  "bellroy-venture-ready-sling-4l": 0.819,
  "bellroy-venture-sling-10l": 0.757,
  "peak-design-travel-duffel-35l": 0.891,
  "peak-design-travel-duffel-50l": 1.166,
  "thule-aion-duffel-35l": 0.821,
};

/**
 * How long each state of a bag is drawn, in mm, by drawing folder: the front's body height, or a ¾'s longest inked side
 * where that is its only view. A state has no published size of its own in the catalogue, so its page prints none.
 */
export const STATE_LENGTHS: Readonly<Record<string, number>> = {
  // Piorama publishes no length at 46 L. Measured by the width of the front pocket, which is the same at every size: 582 mm
  // against the published 406 mm at 31 L, and 653 mm against the published 813 mm at 62 L. This is halfway.
  "piorama-adjustable-bag-a10-46l": 617,
  // Published.
  "piorama-adjustable-bag-a10-62l": 813,
  // Measured against the published 311 mm width; Piorama publishes no size for the bag worn on the back.
  "piorama-adjustable-bag-a10-backpack": 575,
};
