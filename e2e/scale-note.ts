import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { openingKey } from "../apps/web/src/drawing-sets.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { exportedDrawingSets } from "./drawing-catalogue.ts";

/**
 * Checks the note above a list's cards: shown while every card shown is drawn to one class's scale, and hidden
 * otherwise. A `listed` bag drawn without a side gives the list its own wording.
 */
export async function checkScaleNote(page: Page, listed: readonly PublicModel[]): Promise<void> {
  const sets = exportedDrawingSets();
  const shown = await page
    .locator("#packs .card:visible")
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-model")));
  const classes = listed
    .filter(({ slug }) => shown.includes(slug))
    .map((model) => modelSummary(model).versions[0].dimensionsMm && sets[openingKey(model)]?.limit);
  expect(classes).toHaveLength(shown.length);
  // Found by its place, so a note in other words still fails.
  const note = page.locator("#packsH + p");
  if (classes.length < 2 || !classes[0] || new Set(classes).size > 1) return expect(note).toBeHidden();
  const sideless = listed.some((model) => {
    const set = sets[openingKey(model)];
    return set && !set.side;
  });
  await expect(note).toBeVisible();
  await expect(note).toHaveText(
    sideless
      ? "The front drawings share one scale across all cards. Each card lists height, width and depth."
      : "The front and side drawings share one scale across all cards; read the dimension labels for width and depth.",
  );
}
