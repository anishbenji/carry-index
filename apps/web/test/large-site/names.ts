import type { PublicModel } from "@cj/schema";
import { DRAWINGS, LISTING_FIT } from "../../src/drawings.ts";

/** The list the synthetic bags fill: the backpacks, or a combined listing. */
export type LargeList = "backpacks" | "slings";
export const inList = (list: LargeList) => (model: PublicModel) =>
  model.builds.length > 0 &&
  (list === "slings" ? model.category === "sling" || model.category === "crossbody" : model.category === "backpack");
/** Most published backpacks have one or two versions; copies of the few with more would make pages no real list has. */
const plain = ({ category, builds }: PublicModel) => category !== "backpack" || builds.length <= 2;
/** The published bag that synthetic bag `n` copies. A combined listing's last one is a crossbody, which `export.ts` makes the heaviest, so it falls on the last page. */
export const copied = (published: readonly PublicModel[], n: number, count: number): PublicModel | undefined => {
  // Vite loads its own drawing tables, so the renderer cannot look up a fit under a synthetic slug.
  const from = published.filter((model) => plain(model) && !LISTING_FIT[DRAWINGS[model.slug] ?? ""]);
  const last = n === count ? from.find(({ category }) => category === "crossbody") : undefined;
  return last ?? from[(n * 5) % from.length];
};
export const syntheticSlug = (n: number): string => `synthetic-pack-${n}`;
export const syntheticCode = (n: number): string => `syn${n}`;
