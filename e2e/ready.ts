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
  if (path.startsWith("/bags") && !path.startsWith("/bags/")) {
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
  }
  if (path === LISTING) await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
  return response;
}

/**
 * Records console errors, page errors and CSP violations (Trusted Types refusals included) on `page`, from before the
 * page's first byte is parsed; call it before the first `goto`. The returned list fills as they happen.
 */
export async function watch(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error" || /content security policy/i.test(message.text())) problems.push(message.text());
  });
  page.on("pageerror", (error) => problems.push(error.message));
  // Injected by the browser's debugging protocol, so the page's CSP does not apply to it.
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP violation: ${event.effectiveDirective}`);
    });
  });
  return problems;
}

/** Whether a bag's card has one column, where a switch shows one pair of drawings at a time; two columns show all four. */
export const oneColumn = (page: Page) => (page.viewportSize()?.width ?? 0) < 900;
