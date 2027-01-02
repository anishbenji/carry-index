/**
 * The list pages the owner has approved, for the tests of every workspace. Written out, not read from `FABRIC_PAGES` or
 * `TYPE_GROUPS`, so a row lost or changed there fails a test.
 */
export const APPROVED_TYPE_LISTS = [
  {
    id: "slings",
    name: "Slings",
    title: "Slings, crossbodies and hip packs",
    types: ["sling", "crossbody", "hip-pack"],
  },
  { id: "pouches", name: "Pouches", title: "Pouches", types: ["pouch"] },
  { id: "totes", name: "Totes", title: "Totes and totepacks", types: ["tote"] },
  { id: "duffels", name: "Duffels", title: "Duffels and weekenders", types: ["duffel", "weekender"] },
  { id: "messengers", name: "Messengers", title: "Messengers and briefcases", types: ["messenger", "briefcase"] },
] as const;
export const APPROVED_TYPE_PATHS = APPROVED_TYPE_LISTS.map(({ id }) => `/${id}` as const);

export const APPROVED_FABRICS = ["uhmwpe", "nylon", "polyester", "x-pac", "canvas", "ecopak"] as const;
export const APPROVED_FABRIC_PATHS = APPROVED_FABRICS.map((id) => `/backpacks/${id}` as const);
