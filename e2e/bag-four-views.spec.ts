import { expect, test } from "@playwright/test";
import { BODY_CENTRES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { exportedDrawingSets, exportedModels } from "./drawing-catalogue.ts";
import { gotoReady } from "./ready.ts";

test("every desktop bag page stacks its declared drawings with no switch, and the panel ends at its bar", {
  tag: "@once",
}, async ({ page }) => {
  test.setTimeout(120_000);
  const sets = exportedDrawingSets();
  for (const width of [900, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const slug of Object.keys(DRAWINGS)) {
      const where = `${slug} at ${width} px`;
      await gotoReady(page, `/bags/${slug}`);
      const draw = page.locator("div.card .draw");
      const drawings = page.locator("div.card :is(.draw,.unscaled-panel) img:visible");
      const unscaled = sets[slug]?.packed ?? sets[slug]?.open;
      const count = BODY_CENTRES[DRAWINGS[slug] ?? ""]?.side === null ? 3 : 4;
      await expect(drawings, where).toHaveCount(count + Number(!!unscaled));
      if (unscaled) {
        await expect(drawings.last()).toHaveAttribute("src", unscaled.src);
        await expect(page.locator("div.card .unscaled-panel figcaption").last()).toHaveText(
          exportedModels()
            .find((m) => m.slug === slug)
            ?.drawings.find((d) => d.view === "open")?.label ?? "Packed",
        );
      }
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
      await expect(page.locator("div.card :is(.draw,.unscaled-panel) .fig-cap"), where).toHaveCount(unscaled ? 2 : 1);
      const below = await draw.evaluate((panel) => {
        const bar = [...panel.querySelectorAll(".fig-cap")].at(-1);
        if (!bar) throw new Error("Missing drawing bar");
        return panel.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom;
      });
      for (const bar of await page.locator("div.card :is(.draw,.unscaled-panel) .fig-cap").all())
        expect((await bar.boundingBox())?.height, `${where}: bar height`).toBeLessThanOrEqual(40);
      expect(Math.abs(below), `${where}: panel below its bar`).toBeLessThanOrEqual(1.5);
    }
  }
});
