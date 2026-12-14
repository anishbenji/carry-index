import type { PublicModel } from "@cj/schema";
import type { DrawingSet } from "../src/drawings.ts";
import { CATALOGUE } from "./fixtures.ts";

const [PACK, SMALL] = CATALOGUE.models as [PublicModel, PublicModel];
const [HEAVY, LIGHT] = PACK.builds as [PublicModel["builds"][number], PublicModel["builds"][number]];

export const largeList = (count: number): PublicModel[] =>
  Array.from({ length: count }, (_, i) => {
    const later = i >= 20;
    const version = (slug: string, from: PublicModel["builds"][number], more: number) => ({
      ...from,
      slug: `synthetic-version-${i + 1}-${slug.toLowerCase()}`,
      shortName: slug,
      fabric: later ? ("nylon" as const) : ("uhmwpe" as const),
      capacityLitres: later ? 40 : 16 + (i % 5) * 4,
      weightGrams: 500 + i * 20 + more,
    });
    return {
      ...(i % 2 ? PACK : SMALL),
      slug: `synthetic-pack-${i + 1}`,
      name: `Synthetic Pack ${i + 1}`,
      brand: `Example Maker ${String.fromCharCode(65 + ((i * 7) % 26))}`,
      category: "backpack",
      builds: i % 3 === 0 ? [version("Light", LIGHT, 0), version("Heavy", HEAVY, 5)] : [version("Light", LIGHT, 0)],
    } as PublicModel;
  });

export const largeDrawings = (models: readonly PublicModel[]): Record<string, DrawingSet> =>
  Object.fromEntries(
    models.map(({ slug }) => [
      slug,
      {
        front: { src: `/drawings/synthetic/sketch/${slug}-front.svg`, width: 70, height: 100 },
        side: { src: `/drawings/synthetic/sketch/${slug}-side.svg`, width: 50, height: 100 },
      },
    ]),
  );
