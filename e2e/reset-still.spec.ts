import { expect, test } from "@playwright/test";
import { publishedLists } from "./drawing-catalogue.ts";
import { gotoReady } from "./ready.ts";

// Without the browser's own scroll anchoring too, which older Safari has not got.
for (const anchoring of ["auto", "none"])
  test(`Reset filters leaves the line a reader sees where it was on every list, with scroll anchoring ${anchoring}`, {
    tag: "@light",
  }, async ({ page }) => {
    test.setTimeout(120_000);
    for (const path of publishedLists()) {
      await gotoReady(page, path);
      await page.evaluate((value) => {
        document.documentElement.style.overflowAnchor = value;
      }, anchoring);
      const toggle = page.getByRole("button", { name: "Filter and sort", exact: true });
      await toggle.click();
      const makers = page.getByRole("group", { name: "Maker", exact: true }).locator("button:visible");
      await expect(makers.first()).toBeVisible();
      const reset = page.getByRole("button", { name: "Reset filters" });
      for (const maker of [1, (await makers.count()) - 1]) {
        await makers.nth(maker).click();
        await expect(reset).toBeVisible();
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
