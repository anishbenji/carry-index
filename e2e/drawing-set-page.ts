import type { Locator, Page } from "@playwright/test";
import { bagOfSet, setPanel } from "./drawing-catalogue.ts";

/** The page of the bag a set in `DRAWINGS` belongs to. */
export const setPath = (key: string): string => `/bags/${bagOfSet(key).slug}`;

/** On that page, chooses a version the set is true of, and returns the panel then showing. */
export async function showSet(page: Page, key: string): Promise<Locator> {
  const [place = 1] = setPanel(key)?.places ?? [];
  if (place > 1) await page.locator(`div.card .bsw input[value="${place}"]`).check();
  return page.locator("div.card .draw:visible");
}
