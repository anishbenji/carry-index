import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { bagOfSet, setDrawings, setPanel } from "./drawing-catalogue.ts";

/** The page of the bag a set in `DRAWINGS` belongs to. */
export const setPath = (key: string): string => `/bags/${bagOfSet(key).slug}`;

/** On that page, chooses a version the set is true of, and returns the panel then showing, once it is the set's own. */
export async function showSet(page: Page, key: string): Promise<Locator> {
  const [place = 1] = setPanel(key)?.places ?? [];
  if (place > 1) await page.locator(`div.card .bsw input[value="${place}"]`).check();
  const panel = page.locator("div.card .draw:visible");
  const front = setDrawings(key).find(({ view }) => view === "front")?.file;
  if (!front) throw new Error(`${key}: no approved front drawing`);
  // Two sets of one shape would pass every measurement in each other's place.
  await expect(panel, `${key}: one drawing panel shows`).toHaveCount(1);
  await expect
    .poll(async () => (await panel.locator(".v-fs img").first().getAttribute("src"))?.split("?")[0], {
      message: `${key}: the panel showing is its own`,
    })
    .toBe(`/${front}`);
  return panel;
}
