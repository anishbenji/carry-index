import type { APIRequestContext, Page, Response } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { BAGS_PATH, backpackFallbacks, CARDS_IN_HTML } from "../apps/web/src/routes.ts";

export async function gotoReady(page: Page, path: string): Promise<Response | null> {
  const response = await page.goto(path);
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  if (/^\/bags(?:\/page\/\d+)?(?:[?#]|$)/.test(path)) {
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
  }
  // The comparison table's sort buttons, which a list split into numbered pages has on a page of its own.
  if (path.endsWith("/backpacks/uhmwpe") && (await page.locator("[data-pages]").count()) === 0)
    await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
  return response;
}

/**
 * Sets the open page in Archivo. The font is `font-display: optional`, so a first visit is in Archivo or in the
 * system's font by how fast the file came, and a test that measures text has to choose. A file that uses this also
 * needs `--font-render-hinting=none`, or headless Chromium on Linux rounds each letter to a whole pixel.
 */
export const inArchivo = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    const rule = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .find((found) => found instanceof CSSFontFaceRule);
    if (!(rule instanceof CSSFontFaceRule)) throw new Error("no @font-face rule on the page");
    const of = (name: string) => rule.style.getPropertyValue(name);
    const face = new FontFace("Archivo", of("src"), {
      weight: of("font-weight"),
      stretch: of("font-stretch"),
      display: "block",
    });
    document.fonts.add(await face.load());
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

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

/** How many bags a published list holds, from its status line; NaN for a page without one. */
export async function listCount(request: APIRequestContext, path: string): Promise<number> {
  const html = await (await request.get(path)).text();
  const count = /data-count>(\d+) (?:backpack|bag)s?</;
  return Number(count.exec(html)?.[1]);
}

/**
 * Whether a list is split into numbered pages of its cards: past CARDS_IN_HTML bags (ADR-0060 numbered pages), except
 * the directory, whose pages hold more bags and which filters as one list (ADR-0056). Its comparison table then has a page of its own, and a shared
 * address's filters and sort apply at once, without an Apply step (`numbered.ts`).
 */
export const paged = async (request: APIRequestContext, path: string): Promise<boolean> =>
  path !== BAGS_PATH && (await listCount(request, path)) > CARDS_IN_HTML;

/** The pages that together hold every card of a list: its numbered pages, or the list itself. */
export async function cardPages(request: APIRequestContext, path: string): Promise<string[]> {
  const count = await listCount(request, path);
  if (count <= CARDS_IN_HTML) return [path];
  return [path, ...backpackFallbacks(count).flatMap((part) => (part.startsWith("page/") ? [`${path}/${part}`] : []))];
}

/**
 * Skips a check of a published list's numbered pages while the list still fits on one page. The same check then runs on
 * the sample (`one-page.ts`), whose page is the same (`split-list.spec.ts`).
 */
export const onlySplit = async (request: APIRequestContext, path: string): Promise<void> =>
  test.skip(!(await paged(request, path)), `${path} fits on one page`);

/**
 * The published list's own pages that together hold what the one-page sample holds: its numbered pages of cards, then its
 * comparison. None while the list fits on one page, as the sample is then that page.
 */
export const splitPages = async (request: APIRequestContext, path: string): Promise<string[]> =>
  (await paged(request, path)) ? [...(await cardPages(request, path)), `${path}/compare`] : [];

/** The page holding a list's comparison table. */
export const comparisonOf = async (request: APIRequestContext, path: string): Promise<string> =>
  (await paged(request, path)) ? `${path}/compare` : path;
