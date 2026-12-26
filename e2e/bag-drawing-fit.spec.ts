import { expect, test } from "@playwright/test";
import { DRAWINGS } from "../apps/web/src/drawings.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { gotoReady, oneColumn } from "./ready.ts";

/**
 * Each view as the page paints it, against the box the build gave it (its `width` and `height`, times the zoom it is
 * drawn at): a front, side or back drawn narrower than its box is no longer to scale, and a ¾ drawn narrower than its
 * box has to have been given only the room its row leaves.
 */
function views(draw: Element) {
  const panel = draw.getBoundingClientRect();
  return [...draw.querySelectorAll(".dviews img")]
    .filter((img) => img.checkVisibility({ visibilityProperty: true }))
    .map((img) => {
      const box = img.getBoundingClientRect();
      const zoom = (img as HTMLElement & { currentCSSZoom: number }).currentCSSZoom;
      const row = img.closest(".dviews") as HTMLElement;
      const style = getComputedStyle(row);
      const room = row.getBoundingClientRect().right - (parseFloat(style.paddingRight) * zoom || 0) - box.left;
      return {
        view: /-sketch-(\w+)\.svg/.exec(img.getAttribute("src") ?? "")?.[1] ?? "",
        width: box.width,
        height: box.height,
        intended: Number(img.getAttribute("width")) * zoom,
        intendedHeight: Number(img.getAttribute("height")) * zoom,
        room,
        outside: Math.max(panel.left - box.left, box.right - panel.right, 0),
      };
    });
}

// One test a text size and width, so none nears its time limit as bags are added.
for (const root of [16, 20, 32]) {
  for (const width of [320, 390, 1280]) {
    test(`at ${root} px text and ${width} px every bag page paints each drawing at its intended width, inside its panel`, {
      tag: "@once",
    }, async ({ page }) => {
      test.setTimeout(240_000);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: root } });
      await page.setViewportSize({ width, height: 900 });
      for (const key of Object.keys(DRAWINGS)) {
        await gotoReady(page, setPath(key));
        await expect(page.locator("html")).toHaveCSS("font-size", `${root}px`);
        const draw = await showSet(page, key);
        const wide = await draw.evaluate((el) => el.classList.contains("wide-bag"));
        const switchable = oneColumn(page) && (await draw.locator(".vsw input").count()) > 0;
        for (const checked of switchable ? [false, true] : [false]) {
          if (switchable) await draw.locator(".vsw input").setChecked(checked);
          await draw.locator("img:visible").evaluateAll((els) =>
            Promise.all(
              els.map((el) => {
                // A lazy open view far below the fold would otherwise never load.
                (el as HTMLImageElement).loading = "eager";
                return (el as HTMLImageElement).decode();
              }),
            ),
          );
          const at = `${key} ${width} px ${root} px text${checked ? " switched" : ""}`;
          const found = await draw.evaluate(views);
          expect(found.length, at).toBeGreaterThan(0);
          for (const view of found) {
            const name = `${at}: ${view.view}`;
            expect.soft(view.outside, `${name} inside the panel`).toBeLessThanOrEqual(0.5);
            if (view.view === "iso" && !wide) {
              // The two-row ¾ is drawn to no scale and yields only what the back leaves short, keeping its shape.
              expect.soft(view.width, `${name} width`).toBeGreaterThanOrEqual(Math.min(view.intended, view.room) - 0.5);
              expect
                .soft(view.width / view.height, `${name} shape`)
                .toBeCloseTo(view.intended / view.intendedHeight, 1);
            } else {
              expect.soft(Math.abs(view.width - view.intended), `${name} width`).toBeLessThanOrEqual(0.5);
              expect.soft(Math.abs(view.height - view.intendedHeight), `${name} height`).toBeLessThanOrEqual(0.5);
            }
          }
          expect
            .soft(await page.evaluate(() => document.documentElement.scrollWidth), `${at}: no sideways scroll`)
            .toBe(width);
        }
      }
    });
  }
}
