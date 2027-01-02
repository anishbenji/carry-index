import { expect, test } from "@playwright/test";
import { ONE_PAGE_SITE } from "./one-page.ts";
import { gotoReady } from "./ready.ts";

/** One list in numbered pages and one on a single page: each has a script of its own. */
const LISTS = [
  { name: "a numbered list", url: "/slings" },
  { name: "a list on one page", url: `${ONE_PAGE_SITE}/backpacks/uhmwpe` },
] as const;

for (const { name, url } of LISTS)
  for (const width of [390, 1280])
    test(`Reset filters from the keyboard keeps the focus on screen and the sort, on ${name} at ${width} px`, {
      tag: "@once",
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, url);
      const toggle = page.getByRole("button", { name: "Filter and sort", exact: true });
      await toggle.click();
      const sort = page.getByLabel("Sort", { exact: true });
      await sort.selectOption("weight-desc");
      const count = page.locator("[data-count]");
      await page.getByRole("group", { name: "Maker", exact: true }).locator("button:visible").nth(1).press("Enter");
      await expect(count).toContainText(/^\s*\d+ of \d/);
      // The panel's height follows the bags on the list, so the window is cut to less than it.
      const panel = (await page.locator("#facets").boundingBox())?.height ?? 0;
      await page.setViewportSize({ width, height: Math.floor(panel * 0.75) });
      const reset = page.getByRole("button", { name: "Reset filters" });
      await reset.focus();
      await reset.evaluate((button) => button.scrollIntoView({ block: "end", behavior: "instant" }));
      await expect(toggle).not.toBeInViewport();

      await page.keyboard.press("Enter");
      await expect(reset).toBeHidden();
      await expect(count).not.toContainText(/^\s*\d+ of \d/);
      await expect(page.locator(":focus")).toBeInViewport({ ratio: 1 });
      await expect(toggle).toBeFocused();
      await expect(sort).toHaveValue("weight-desc");
      await expect(page).toHaveURL(/\?sort=weight-desc$/);

      // The same button closes the panel, which is most of the page's height here.
      await page.keyboard.press("Enter");
      await expect(page.locator("#facets")).toBeHidden();
      await expect(toggle).toBeFocused();
      await expect(toggle).toBeInViewport({ ratio: 1 });

      // Reset at the window's top, as when the keyboard comes back up from the cards, after a filter that hid little:
      // what comes back does not fill the window, and the panel can end above it.
      await page.setViewportSize({ width, height: 900 });
      await page.keyboard.press("Enter");
      await page.getByRole("group", { name: "Volume" }).locator("button:visible").first().press("Enter");
      await expect(count).toContainText(/^\s*\d+ of \d/);
      await reset.focus();
      await reset.evaluate((button) => button.scrollIntoView({ block: "start", behavior: "instant" }));
      await expect(toggle).not.toBeInViewport();
      await page.keyboard.press("Enter");
      await expect(reset).toBeHidden();
      await expect(toggle).toBeFocused();
      await expect(toggle).toBeInViewport({ ratio: 1 });
    });
