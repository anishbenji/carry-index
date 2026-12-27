import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";

/** Without photos, with photos, and a wide bag whose rows a desktop stacks. */
const BAGS = ["aer-travel-pack-4-28l", "tortuga-superlite-backpack", "thule-aion-duffel-35l"];

for (const slug of BAGS)
  test(`the keyboard brings each drawing of ${slug} whole into a phone's row`, { tag: "@once" }, async ({ page }) => {
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, `/bags/${slug}`);
      const links = page.locator(".draw a[data-viewer]");
      const count = await links.count();
      expect(count).toBeGreaterThan(2);
      await links.first().focus();
      for (let i = 0; i < count; i++) {
        if (i > 0) await page.keyboard.press("Tab");
        const where = `${slug} at ${width} px, drawing ${i + 1}`;
        await expect(links.nth(i), where).toBeFocused();
        await expect
          .poll(
            () =>
              links.nth(i).evaluate((link) => {
                const { left, right } = link.getBoundingClientRect();
                return Math.min(left, innerWidth - right);
              }),
            { message: where },
          )
          .toBeGreaterThanOrEqual(3);
      }
    }
  });

test("a ¾ viewer, opened on a desktop and closed in a phone-width window, gives focus to a control shown", {
  tag: "@once",
}, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoReady(page, "/bags/thule-aion-duffel-35l");
  await page.locator(".draw .view-iso a[data-viewer]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 390, height: 900 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // The dialog's close event, which moves focus, fires a task after it hides.
  await expect(page.locator(".draw .view-iso a[data-viewer]")).toBeFocused();
  // The page goes back to where it was scrolled, which in another layout may cut the drawing.
  await expect(page.locator(".draw .view-iso img")).toBeInViewport();
});
