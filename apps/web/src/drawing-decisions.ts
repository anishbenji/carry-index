import type { DrawingClass } from "./drawings.ts";

/**
 * The sizes of one product that would fall in different classes, by slug, and the one class they share: the largest
 * size's. Every other product's sizes land in one class anyway, or the owner chose it in a bag's `measures.json`.
 */
export const DRAWING_FAMILIES: readonly {
  readonly limit: DrawingClass;
  readonly bags: readonly string[];
}[] = [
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
  { limit: 800, bags: ["bellroy-classic-duffel-35l", "bellroy-classic-duffel-45l"] },
  { limit: 600, bags: ["cotopaxi-allpa-30l-gear-hauler-tote", "cotopaxi-allpa-60l-gear-hauler-tote"] },
  {
    limit: 600,
    bags: ["peak-design-everyday-sling-3l", "peak-design-everyday-sling-6l", "peak-design-everyday-sling-10l"],
  },
  { limit: 600, bags: ["bellroy-classic-messenger-6l", "bellroy-classic-messenger-13l"] },
  {
    limit: 600,
    bags: [
      "waterfield-shinjuku-messenger-compact",
      "waterfield-shinjuku-messenger-full",
      "waterfield-shinjuku-messenger-16-inch",
    ],
  },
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
  { limit: 600, bags: ["alpaka-flight-tote-s", "alpaka-flight-tote-m", "alpaka-flight-tote-l"] },
  { limit: 600, bags: ["alpaka-flow-satchel-2l", "alpaka-flow-satchel-4l", "alpaka-flow-satchel-10l"] },
  { limit: 600, bags: ["tomtoc-explorer-t21-10l", "tomtoc-explorer-t21-s"] },
  { limit: 400, bags: ["able-carry-core-sling-mini", "able-carry-core-sling", "able-carry-core-sling-plus"] },
  { limit: 400, bags: ["evergoods-civic-access-sling-1l", "evergoods-civic-access-sling-2l"] },
  {
    limit: 400,
    bags: ["peak-design-outdoor-sling-2l", "peak-design-outdoor-sling-4l", "peak-design-outdoor-sling-7l"],
  },
];
