import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";

const NOTES = ["/fabrics", "/fabrics/ultra", "/fabrics/x-pac", "/fabrics/nylon", "/fabrics/uhmwpe", "/glossary"];

/** Two frames, enough for a section that comes into view to be drawn. */
const settled = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** How far a link's target is from the top of the window, or 0 when the page ends before it can get there. */
async function miss(page: Page, id: string, scripts: boolean): Promise<number> {
  // No frame callback runs in a page without scripts.
  await (scripts ? settled(page) : page.waitForTimeout(100));
  return page.locator(`[id="${id}"]`).evaluate((target) => {
    const top = Math.round(target.getBoundingClientRect().top);
    const atEnd = scrollY >= document.documentElement.scrollHeight - innerHeight - 1;
    return Math.abs(top) <= 1 || (atEnd && top > 0 && top < innerHeight) ? 0 : top;
  });
}

/** The page's contents links, and its last source link where the note numbers its own sources. */
async function targets(page: Page): Promise<string[]> {
  const ids = await page.locator("main").evaluate((main) => {
    const own = (selector: string) =>
      [...main.querySelectorAll(selector)].map((a) => a.getAttribute("href")?.slice(1) ?? "");
    return [...own('.toc a[href^="#"]'), ...own('sup a[href^="#"]').slice(-1)];
  });
  expect(ids.length, "links to follow").toBeGreaterThan(3);
  return ids;
}

const phoneOrDesktop = (page: Page) =>
  page.setViewportSize(
    (page.viewportSize()?.width ?? 0) < 700 ? { width: 390, height: 844 } : { width: 1280, height: 800 },
  );

/** Follows each link from a fresh load, so no section has been drawn by an earlier jump. */
async function followed(
  page: Page,
  path: string,
  follow: (id: string) => Promise<void>,
  scripts = true,
): Promise<string[]> {
  const missed: string[] = [];
  await page.goto(path);
  for (const id of await targets(page)) {
    await page.goto("about:blank");
    await follow(id);
    const off = await miss(page, id, scripts);
    if (off !== 0) missed.push(`#${id} by ${off} px`);
  }
  return missed;
}

async function withoutScripts(browser: Browser, page: Page, baseURL: string | undefined): Promise<Page> {
  const viewport = page.viewportSize();
  const context = await browser.newContext({ baseURL: baseURL ?? "", javaScriptEnabled: false, viewport });
  return context.newPage();
}

const click = (page: Page, path: string) => async (id: string) => {
  await page.goto(path);
  await page.locator(`main a[href="#${id}"]`).first().click();
};

for (const path of NOTES)
  test(`every contents link on ${path} lands on its heading`, { tag: "@light" }, async ({ page }) => {
    await phoneOrDesktop(page);
    expect(await followed(page, path, click(page, path))).toEqual([]);
  });

test("contents links land on their headings by keyboard, in the address and without scripts", {
  tag: "@light",
}, async ({ page, browser, baseURL }) => {
  test.setTimeout(60_000);
  const path = "/fabrics/x-pac";
  await phoneOrDesktop(page);
  const byKeyboard = await followed(page, path, async (id) => {
    await page.goto(path);
    await page.locator(`main a[href="#${id}"]`).first().focus();
    await page.keyboard.press("Enter");
  });
  expect.soft(byKeyboard, "by keyboard").toEqual([]);
  const opened = await followed(page, path, async (id) => {
    await page.goto(`${path}#${id}`);
  });
  expect.soft(opened, "in the address").toEqual([]);
  const plain = await withoutScripts(browser, page, baseURL);
  expect.soft(await followed(plain, path, click(plain, path), false), "without scripts").toEqual([]);
  await plain.context().close();
});

test("Back from a source or a section returns to the link that was followed", { tag: "@light" }, async ({ page }) => {
  await phoneOrDesktop(page);
  for (const path of ["/fabrics/ultra", "/fabrics/x-pac"]) {
    await gotoReady(page, path);
    for (const id of (await targets(page)).slice(-3)) {
      await page.goto("about:blank");
      await gotoReady(page, path);
      const link = page.locator(`main a[href="#${id}"]`).first();
      await link.scrollIntoViewIfNeeded();
      await settled(page);
      const top = () => link.evaluate((el) => Math.round(el.getBoundingClientRect().top));
      const before = await top();
      await link.click();
      await settled(page);
      await page.goBack();
      await expect.poll(async () => Math.abs((await top()) - before), `${path}#${id}`).toBeLessThanOrEqual(1);
    }
  }
});
