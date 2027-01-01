import type { APIRequestContext } from "@playwright/test";
import { expect } from "@playwright/test";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { exportedModels } from "./drawing-catalogue.ts";
import { listCount } from "./ready.ts";

/** The bags the exported catalogue lists on `path`, each with its versions there. */
export function listedBags(path: string): PublicModel[] {
  const types = {
    "/slings": ["sling", "crossbody", "hip-pack"],
    "/pouches": ["pouch"],
    "/totes": ["tote"],
    "/duffels": ["duffel", "weekender"],
    "/messengers": ["messenger", "briefcase"],
  }[path] ?? ["backpack"];
  const only = path.split("/")[2];
  const listed = ({ fabric, alsoFabrics = [] }: PublicModel["builds"][number]) =>
    !only || [fabric, ...alsoFabrics].some((f) => f === only);
  return exportedModels()
    .filter((m) => types.includes(m.category))
    .map((m) => ({ ...m, builds: m.builds.filter(listed) }))
    .filter((m) => m.builds.length > 0);
}

/** Whether a volume from `from` up to, but not including, `below` is in the range of a version's sizes. */
export const inBand = (
  { capacityLitres: litres, compressesTo, expandsTo }: PublicModel["builds"][number],
  from: number,
  below: number,
) => litres !== null && (expandsTo?.litres ?? litres) >= from && (compressesTo?.litres ?? litres) < below;

/** Whether a graph shows the bag: one with no stated volume has no place on it. */
export const hasVolume = ({ builds }: PublicModel) => builds.some((b) => b.capacityLitres !== null);

/** The slugs the graph on `path` must show, once the page's count is all the catalogue lists there. */
export async function chartedBags(request: APIRequestContext, path: string): Promise<string[]> {
  const bags = listedBags(path);
  expect(await listCount(request, path)).toBe(bags.length);
  return bags.filter(hasVolume).map(({ slug }) => slug);
}
