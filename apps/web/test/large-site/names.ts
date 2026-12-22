import type { PublicModel } from "@cj/schema";

/** The list the synthetic bags fill: the backpacks, or a combined listing. */
export type LargeList = "backpacks" | "slings";
export const inList = (list: LargeList) => (model: PublicModel) =>
  model.builds.length > 0 &&
  (list === "slings" ? model.category === "sling" || model.category === "crossbody" : model.category === "backpack");
/** The published bag that synthetic bag `n` copies. A combined listing's last one is a crossbody, which `export.ts` makes the heaviest, so it falls on the last page. */
export const copied = (published: readonly PublicModel[], n: number, count: number): PublicModel | undefined => {
  const last = n === count ? published.find(({ category }) => category === "crossbody") : undefined;
  return last ?? published[(n * 5) % published.length];
};
export const syntheticSlug = (n: number): string => `synthetic-pack-${n}`;
export const syntheticCode = (n: number): string => `syn${n}`;
