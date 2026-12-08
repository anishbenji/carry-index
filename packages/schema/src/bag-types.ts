/*
 * How a bag is classified (ADR-0055, ADR-0057; `docs/bag-types.md` defines each value). The one place the values are written in
 * code: the export's enums and the pipeline's checks come from here, and a test holds the hand-kept
 * `schema/carry-journal.schema.json` and the guide to them. Imported by path, not exported from `index.ts`: the deploy
 * gate refuses a public export it cannot read as a schema.
 */

/** The bag types (`model.category`), each with its sub-styles (`model.sub_styles`). */
export const BAG_TYPES = {
  backpack: ["daypack", "travel-pack", "packable-daypack", "rucksack", "haul-pack"],
  sling: ["edc-sling", "tech-sling", "camera-sling"],
  crossbody: ["sacoche", "commuter-crossbody", "mini-crossbody"],
  "hip-pack": ["waist-pack", "lumbar-pack"],
  messenger: ["courier-messenger", "tech-messenger"],
  satchel: [],
  briefcase: ["soft-briefcase", "3-way-briefpack", "attache"],
  tote: ["helmet-bag", "work-tote", "totepack", "gear-tote"],
  duffel: ["convertible-duffel", "packable-duffel", "gym-duffel", "expedition-duffel"],
  weekender: [],
  "garment-bag": ["folding-garment-sleeve", "garment-duffel"],
  roller: ["carry-on-spinner", "two-wheel-roller", "checked-suitcase", "rolling-duffel"],
  pouch: ["tech-pouch", "edc-organizer", "field-pouch", "travel-pouch"],
  "dopp-kit": [],
  "packing-cube": [],
  "laptop-sleeve": [],
} as const satisfies Readonly<Record<string, readonly string[]>>;
export type BagType = keyof typeof BAG_TYPES;
export type SubStyle = (typeof BAG_TYPES)[BagType][number];

/** The ways a bag may be carried (`model.carry_modes`). */
export const CARRY_MODES = ["hand", "shoulder", "backpack_straps", "wheels", "waist"] as const;

/** The types whose `carry_modes` may be empty: organisers and sleeves that live inside another bag. */
export const NO_CARRY_TYPES: readonly BagType[] = ["pouch", "dopp-kit", "packing-cube", "laptop-sleeve"];
