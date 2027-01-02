import type { PublicModel } from "@cj/schema";

type Category = PublicModel["category"];

/** A bag type's section of `/bags`: its name, and its id there, which is also its short address (ADR-0056). */
export interface TypeSection {
  id: string;
  name: string;
}

/** The bag types in the order of `docs/bag-types.md`, which is the order of the sections. */
export const TYPE_SECTIONS: Readonly<Record<Category, TypeSection>> = {
  backpack: { id: "backpacks", name: "Backpacks" },
  sling: { id: "slings", name: "Slings" },
  crossbody: { id: "crossbodies", name: "Crossbodies" },
  "hip-pack": { id: "hip-packs", name: "Hip packs" },
  messenger: { id: "messengers", name: "Messengers" },
  satchel: { id: "satchels", name: "Satchels" },
  briefcase: { id: "briefcases", name: "Briefcases" },
  tote: { id: "totes", name: "Totes" },
  duffel: { id: "duffels", name: "Duffels" },
  weekender: { id: "weekenders", name: "Weekenders" },
  "garment-bag": { id: "garment-bags", name: "Garment bags" },
  roller: { id: "rollers", name: "Rollers" },
  pouch: { id: "pouches", name: "Pouches" },
  "dopp-kit": { id: "wash-bags", name: "Wash bags" },
  "packing-cube": { id: "packing-cubes", name: "Packing cubes" },
  "laptop-sleeve": { id: "laptop-sleeves", name: "Laptop sleeves" },
};

export interface TypeGroup {
  types: readonly [Category, ...Category[]];
  title: string;
  /** The interactive chart's axes and guides (`apps/web/src/weight/draw.ts`). */
  scale: "slings";
}

/**
 * The approved lists of bag types other than the backpacks (ADR-0060). The first type's section gives a list its name
 * and its address. The web app, the gate, the size check and the Lighthouse list read this table. It sits here because
 * the gate cannot depend on the web app.
 */
export const TYPE_GROUPS: readonly TypeGroup[] = [
  {
    types: ["sling", "crossbody", "hip-pack"],
    title: "Slings, crossbodies and hip packs",
    scale: "slings",
  },
  { types: ["pouch"], title: "Pouches", scale: "slings" },
  { types: ["tote"], title: "Totes and totepacks", scale: "slings" },
  { types: ["duffel", "weekender"], title: "Duffels and weekenders", scale: "slings" },
  { types: ["messenger", "briefcase"], title: "Messengers and briefcases", scale: "slings" },
];

/** Each list's id, which is its address without the slash and its file without the extension. */
export const TYPE_LIST_IDS: readonly string[] = /* @__PURE__ */ (() =>
  TYPE_GROUPS.map(({ types }) => TYPE_SECTIONS[types[0]].id))();
