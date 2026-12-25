import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady, watch } from "./ready.ts";

const NOTES = ["/fabrics/ultra", "/fabrics/compare", "/glossary"];
const numbers = (page: Page) => page.locator('sup a[href^="#src-"]');
const scrolled = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

async function follow(page: Page, index: number, how: "Enter" | "click"): Promise<void> {
  const link = numbers(page).nth(index);
  const href = (await link.getAttribute("href")) ?? "";
  if (how === "click") await link.click();
  else await link.press("Enter");
  await expect(page).toHaveURL(new RegExp(`${href}$`));
}

test("Back from the sources returns the keyboard to the number it followed, without moving the page", {
  tag: "@light",
}, async ({ page }) => {
  const problems = await watch(page);
  for (const path of NOTES) {
    await gotoReady(page, path);
    const last = (await numbers(page).count()) - 1;
    expect(last).toBeGreaterThan(2);
    for (const index of [0, Math.floor(last / 2), last]) {
      await numbers(page).nth(index).focus();
      const before = await scrolled(page);
      await follow(page, index, "Enter");
      await page.goBack();
      await expect(numbers(page).nth(index), `${path}, number ${index}`).toBeFocused();
      expect(Math.abs((await scrolled(page)) - before)).toBeLessThanOrEqual(1);
    }
    // Two numbers in a row: each Back goes to its own.
    await follow(page, 1, "Enter");
    await follow(page, last, "Enter");
    await page.goBack();
    await expect(numbers(page).nth(last)).toBeFocused();
    await page.goBack();
    await expect(numbers(page).nth(1)).toBeFocused();
  }
  expect(problems).toEqual([]);
});

test("Back takes no focus after a click, a link to a section, a page load or another page", {
  tag: "@light",
}, async ({ page }) => {
  const path = "/fabrics/ultra";
  const focused = () => page.evaluate(() => document.activeElement?.tagName);
  await gotoReady(page, path);
  await follow(page, 5, "Enter");
  await page.goBack();
  await expect(numbers(page).nth(5)).toBeFocused();

  // The number followed from here before is forgotten once the reader clicks one, or follows another link.
  await follow(page, 6, "click");
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  expect(await focused()).toBe("BODY");
  await follow(page, 5, "Enter");
  await page.goBack();
  await page.locator('.toc a[href^="#"]').first().press("Enter");
  await expect(page).toHaveURL(/#/);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  expect(await focused()).toBe("BODY");

  await follow(page, 5, "Enter");
  await page.goBack();
  await expect(numbers(page).nth(5)).toBeFocused();
  await page.reload();
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  expect(await focused()).toBe("BODY");
  await page.goto("/about");
  await page.goBack();
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  expect(await focused()).toBe("BODY");
});
