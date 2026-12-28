import { expect, test } from "@playwright/test";
import { BAGS_PATH } from "../apps/web/src/routes.ts";
import { publishedLists } from "./drawing-catalogue.ts";
import { gotoReady } from "./ready.ts";

// Without the browser's own scroll anchoring too, which older Safari has not got.
for (const anchoring of ["auto", "none"])
  test(`Reset filters leaves the line a reader sees where it was on every list, with scroll anchoring ${anchoring}`, {
    tag: "@light",
  }, async ({ page }) => {
    test.setTimeout(120_000);
    // An address that names a section holds that section still when nothing else is.
    for (const path of [...publishedLists(), BAGS_PATH, "/backpacks#packs"]) {
      await gotoReady(page, path);
      await page.evaluate((value) => {
        document.documentElement.style.overflowAnchor = value;
      }, anchoring);
      const toggle = page.getByRole("button", { name: "Filter and sort", exact: true });
      await toggle.click();
      const makers = page.getByRole("group", { name: "Maker", exact: true }).locator("button:visible");
      await expect(makers.first()).toBeVisible();
      const reset = page.getByRole("button", { name: "Reset filters" });
      const count = page.locator("[data-count]");
      // "12 of 152 backpacks", and not the "Page 1 of 8" that a whole numbered list ends with.
      const some = /^\s*\d+ of \d/;
      for (const maker of [1, (await makers.count()) - 1]) {
        await makers.nth(maker).click();
        // The filtered list is in, not still on its way, so nothing but Reset changes the page from here.
        await expect(count).toContainText(some);
        // The panel's first line on screen, with Reset filters at the window's foot, where scrolling down brings it.
        await reset.evaluate((button) => button.scrollIntoView({ block: "end", behavior: "instant" }));
        // The pointer goes there first, as Playwright can scroll a pixel more to reach a button on the window's edge.
        await reset.hover();
        const line = await reset.evaluateHandle((button) => {
          const lines = [...(button.parentElement?.querySelectorAll("legend, label, button") ?? [])];
          const el = lines.find((each) => each.getClientRects().length && each.getBoundingClientRect().top >= 0);
          if (!el || el === button) throw new Error("no line of the panel is on screen");
          return { el, top: el.getBoundingClientRect().top };
        });
        await reset.click();
        await expect(reset).toBeHidden();
        await expect(count).not.toContainText(some);
        await expect(toggle).toBeFocused();
        // Two frames, as a browser's own anchoring acts when it next draws.
        const moved = await line.evaluate(async ({ el, top }) => {
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          return el.getBoundingClientRect().top - top;
        });
        expect.soft(Math.abs(moved), `${path}, maker ${maker}: ${moved} px`).toBeLessThanOrEqual(1);
      }
    }
  });
