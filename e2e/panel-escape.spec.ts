import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";

test("Escape inside the open Filter and sort panel closes it and returns to its button, and does nothing elsewhere", {
  tag: "@light",
}, async ({ page }) => {
  for (const path of ["/backpacks", "/bags", "/slings"]) {
    await gotoReady(page, path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    const button = page.locator("[data-facets-open]");
    const panel = page.locator("#facets");
    await button.press("Enter");
    await expect(panel, path).toBeVisible();

    // On the button, focus is outside the panel.
    await page.keyboard.press("Escape");
    await expect(panel).toBeVisible();

    for (const inside of ["#volume-from", "[data-volume]", "#cj-sort"]) {
      await panel.locator(inside).first().focus();
      await page.keyboard.press("Escape");
      await expect(panel, `${path}, ${inside}`).toBeHidden();
      await expect(button).toBeFocused();
      await expect(button).toBeInViewport();
      await expect(button).toHaveAttribute("aria-expanded", "false");
      // Closed, another Escape leaves it closed; Enter opens it again.
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
      await button.press("Enter");
      await expect(panel).toBeVisible();
    }
  }
});
