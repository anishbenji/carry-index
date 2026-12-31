/**
 * The fabrics with a backpack page of their own (ADR-0056). The gate, the routes, the sitemap, the preview check and the
 * Lighthouse list read this table. It sits here because the gate cannot depend on the web app. `name` is the fabric's
 * name inside a sentence.
 */
export const FABRIC_PAGES = [
  { id: "uhmwpe", name: "UHMWPE" },
  { id: "nylon", name: "nylon" },
  { id: "polyester", name: "polyester" },
  { id: "x-pac", name: "X-Pac" },
  { id: "canvas", name: "canvas" },
  { id: "ecopak", name: "ECOPAK" },
] as const satisfies readonly { id: string; name: string }[];
export type FabricPage = (typeof FABRIC_PAGES)[number];

/* The page scripts import the routes, so the bundler must see that nothing here has an effect. */
const ids = /* @__PURE__ */ (() => FABRIC_PAGES.map(({ id }) => id).join("|"))();
/** A fabric's first page. */
export const FABRIC_FILE = /* @__PURE__ */ new RegExp(`^backpacks/(?:${ids})\\.html$`);
/**
 * The numbered and comparison pages of each approved list. A new combined list is added here only once approved. `/bags`
 * has numbered pages alone: `bags/compare.html` would be a bag's page.
 * The list and suffix captured here also drive redirects when a published page disappears.
 */
export const BACKPACK_FALLBACK_FILE = /* @__PURE__ */ new RegExp(
  `^(bags(?=/page/)|backpacks(?:/(?:${ids}))?|slings|pouches|totes|duffels|messengers)/(page/(?:[2-9]|[1-9]\\d+)|compare)\\.html$`,
);
