import { expect, test } from "@playwright/test";
import { DRAWINGS } from "../apps/web/src/drawings.ts";
import { gotoReady } from "./ready.ts";

test("every desktop bag page stacks its four drawings with no switch, and the panel ends at its bar", async ({
  page,
}) => {
  test.setTimeout(120_000);
  // 900 px is the narrowest two-column card.
  for (const width of [900, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const slug of Object.keys(DRAWINGS)) {
      const where = `${slug} at ${width} px`;
      await gotoReady(page, `/bags/${slug}`);
      const draw = page.locator("div.card .draw");
      const drawings = draw.locator("img:visible");
      await expect(drawings, where).toHaveCount(4);
      await expect(draw.locator(".vsw"), where).toBeHidden();
      const boxes = await drawings.evaluateAll((images) =>
        images.map((image) => {
          const { left, right, top, bottom } = image.getBoundingClientRect();
          return { left, right, top, bottom };
        }),
      );
      for (const [i, a] of boxes.entries()) {
        expect((a.right - a.left) * (a.bottom - a.top), `${where}: drawing ${i + 1} has a size`).toBeGreaterThan(0);
        for (const [j, b] of boxes.slice(i + 1).entries()) {
          const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
          expect(apart, `${where}: drawings ${i + 1} and ${i + j + 2} are apart`).toBe(true);
        }
      }
      const below = await draw.evaluate((panel) => {
        const bar = panel.querySelector(".fig-cap");
        if (!bar) throw new Error("Missing drawing bar");
        return panel.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom;
      });
      // A panel that stretched would stretch its bar, which is one row high.
      expect((await draw.locator(".fig-cap").boundingBox())?.height, `${where}: bar height`).toBeLessThanOrEqual(40);
      // The panel's own bottom border is the 1 px below the bar.
      expect(Math.abs(below), `${where}: panel below its bar`).toBeLessThanOrEqual(1.5);
    }
  }
});
