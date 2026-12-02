import type { Page, Response } from "@playwright/test";
import { expect } from "@playwright/test";

/** The listing's route (ADR-0023). */
const LISTING = "/uhmwpe-backpacks";

/**
 * Opens `path` and waits for the controls it carries to be revealed. The boot snippet adds the controls module only
 * after the page has painted (ADR-0051), so `goto` returns while the controls are still hidden; a check of the page as
 * a visitor uses it (axe, overflow, the keyboard order) must measure it with them on screen.
 */
export async function gotoReady(page: Page, path: string): Promise<Response | null> {
  const response = await page.goto(path);
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  if (path === LISTING) await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
  return response;
}
