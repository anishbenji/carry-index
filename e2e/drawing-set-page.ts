import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { bagOfSet, firstView, setDrawings, setPanel, setsShown } from "./drawing-catalogue.ts";

/** The page of the bag a set in `DRAWINGS` belongs to. */
export const setPath = (key: string): string => `/bags/${bagOfSet(key).slug}`;

/**
 * On that page, chooses a version the set is true of, and returns the panel then showing, once it is the set's own. An
 * expanding bag shows both its sizes at once, and a bag its other states: the others' drawings are taken off the page, so a test measures one set.
 */
export async function showSet(page: Page, key: string): Promise<Locator> {
  const [place = 1] = setPanel(key)?.places ?? [];
  if (place > 1) await page.locator(`div.card .bsw input[value="${place}"]`).check();
  const panel = page.locator("div.card .draw:visible");
  const others = setsShown(key).filter((each) => each !== key);
  // A page a test only resizes has had them taken off already.
  if (others.length && !(await page.locator("div.card[data-one-set]").count())) {
    await expect(panel, `${key}: a drawing panel for each of its sets shows`).toHaveCount(1 + others.length);
    const files = others.flatMap((other) => setDrawings(other).map(({ file }) => `/${file}`));
    await page.locator("div.card").evaluate((card, files) => {
      for (const figure of card.querySelectorAll("figure:not(:has(figure))")) {
        const src = figure.querySelector("img")?.getAttribute("src")?.split("?")[0];
        if (src && files.includes(src)) figure.remove();
      }
      (card as HTMLElement).dataset.oneSet = "";
    }, files);
  }
  const opens = firstView(key);
  const first = setDrawings(key).find(({ view }) => view === (opens === "iso" ? "three-quarter" : opens))?.file;
  if (!first) throw new Error(`${key}: no approved front drawing`);
  // Two sets of one shape would pass every measurement in each other's place.
  await expect(panel, `${key}: one drawing panel shows`).toHaveCount(1);
  await expect
    .poll(async () => (await panel.locator(`.view-${opens} img`).getAttribute("src"))?.split("?")[0], {
      message: `${key}: the panel showing is its own`,
    })
    .toBe(`/${first}`);
  return panel;
}
