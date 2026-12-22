import type { APIRequestContext, Page, Response } from "@playwright/test";
import { expect } from "@playwright/test";
import { TYPE_SECTIONS, typePath } from "../apps/web/src/directory.ts";
import { backpackFallbacks, CARDS_IN_HTML, MAX_ON_PAGE, TYPE_GROUPS } from "../apps/web/src/routes.ts";

const LISTING = "/backpacks/uhmwpe";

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

/** The combined lists (ADR-0060), which split into numbered pages past CARDS_IN_HTML bags. */
const COMBINED: readonly string[] = TYPE_GROUPS.map(({ types }) => typePath(TYPE_SECTIONS[types[0]]));

/** How many bags a published list holds, from its status line; NaN for a page without one. */
export async function listCount(request: APIRequestContext, path: string): Promise<number> {
  const html = await (await request.get(path)).text();
  const count = COMBINED.includes(path) ? /data-count>(\d+) bags?</ : /data-count>(\d+) backpacks?</;
  return Number(count.exec(html)?.[1]);
}

/**
 * Whether a list is split into numbered pages of its cards: past MAX_ON_PAGE backpacks (ADR-0056 large lists, point 8),
 * or past CARDS_IN_HTML bags on a combined list (ADR-0060 numbered pages). Its
 * comparison table then has a page of its own, and a shared address's filters and sort apply at once, without an Apply
 * step (`numbered.ts`).
 */
export const paged = async (request: APIRequestContext, path: string): Promise<boolean> =>
  splits(path, await listCount(request, path));
const splits = (path: string, count: number): boolean =>
  count > (COMBINED.includes(path) ? CARDS_IN_HTML : MAX_ON_PAGE);

/** The pages that together hold every card of a list: its numbered pages, or the list itself (see `laterCardsIn`). */
export async function cardPages(request: APIRequestContext, path: string): Promise<string[]> {
  const count = await listCount(request, path);
  if (!splits(path, count)) return [path];
  return [path, ...backpackFallbacks(count).flatMap((part) => (part.startsWith("page/") ? [`${path}/${part}`] : []))];
}

/** The page holding a list's comparison table. */
export const comparisonOf = async (request: APIRequestContext, path: string): Promise<string> =>
  (await paged(request, path)) ? `${path}/compare` : path;
