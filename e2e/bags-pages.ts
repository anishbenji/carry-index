import { directoryPages, sectionPages } from "../apps/web/src/directory.ts";
import { bagsPagePath } from "../apps/web/src/routes.ts";
import { exportedModels } from "./drawing-catalogue.ts";

const pages = directoryPages(exportedModels());

/** The addresses that together list every bag on /bags. */
export const BAGS_PAGES: readonly string[] = pages.map((_, i) => bagsPagePath(i + 1));
/** How many bags each of those pages lists. */
export const BAGS_ON_PAGES: readonly number[] = pages.map((sections) =>
  sections.reduce((sum, { models }) => sum + models.length, 0),
);
export const ALL_BAGS: number = BAGS_ON_PAGES.reduce((sum, count) => sum + count, 0);

/** The page of /bags on which a type starts, by its section's id. */
export function bagsPageOf(id: string): string {
  const path = sectionPages(pages).get(id);
  if (!path) throw new Error(`/bags has no ${id}`);
  return path;
}
