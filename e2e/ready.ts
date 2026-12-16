import type { Page, Response } from "@playwright/test";
import { expect } from "@playwright/test";

const LISTING = "/uhmwpe-backpacks";

export async function gotoReady(page: Page, path: string): Promise<Response | null> {
  const response = await page.goto(path);
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  if (path.startsWith("/bags") && !path.startsWith("/bags/")) {
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
  }
  if (path === LISTING) await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
  return response;
}

// Call before the first goto, or startup errors go unrecorded.
export async function watch(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || /content security policy/i.test(message.text())) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP violation: ${event.effectiveDirective}`);
    });
  });
  return problems;
}

export const oneColumn = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;

/** Waits for a list's later cards, which the page holds as top rows until its script fills them in, to be full cards. */
export const laterCardsIn = (page: Page, timeout?: number): Promise<void> =>
  expect(page.locator("[data-facet-list] > .card:not([data-model])")).toHaveCount(0, timeout ? { timeout } : {});
