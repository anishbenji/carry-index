import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { DRAWINGS } from "../apps/web/src/drawings.ts";
import { exportedDrawingSets, recordedViews, setDrawings, setPanel } from "./drawing-catalogue.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { gotoReady } from "./ready.ts";

// One test for every bag's page takes longer with each bag added, and passed two minutes on a busy machine.
const PARTS = 6;
for (let part = 1; part <= PARTS; part++) {
  const title = "every desktop bag page shows all its declared drawings apart, and the panel ends at its bar";
  test(`${title} (part ${part} of ${PARTS})`, { tag: "@once" }, async ({ page }) => {
    test.setTimeout(120_000);
    const keys = Object.keys(DRAWINGS).filter((_, i) => i % PARTS === part - 1);
    expect(keys.length).toBeGreaterThan(0);
    await checkPages(page, keys);
  });
}

async function checkPages(page: Page, keys: readonly string[]): Promise<void> {
  const sets = exportedDrawingSets();
  for (const width of [900, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const key of keys) {
      const where = `${key} at ${width} px`;
      await gotoReady(page, setPath(key));
      const draw = await showSet(page, key);
      const panel = setPanel(key);
      const named = panel ? `${panel.name} · ` : "";
      const drawings = page.locator("div.card :is(.draw,.unscaled-panel) img:visible");
      const extras = setDrawings(key).filter((d) => d.view === "open" || d.view === "packed");
      const count = recordedViews(key).length;
      await expect(drawings, where).toHaveCount(count + extras.length);
      for (const [i, extra] of extras.entries()) {
        const image = drawings.nth(count + i);
        const expected = extra.view === "packed" ? sets[key]?.packed : sets[key]?.open?.[i];
        if (!expected) throw Error(`${key}: missing ${extra.file}`);
        expect(expected.src.split("?")[0]).toBe(`/${extra.file}`);
        await expect(image).toHaveAttribute("src", expected.src);
        await expect(image.locator("xpath=ancestor::figure[1]/figcaption")).toHaveText(
          named + (extra.label ?? "Packed"),
        );
      }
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
      const bars = page.locator("div.card :is(.draw,.unscaled-panel):visible .fig-cap:visible");
      await expect(bars, where).toHaveCount(1 + extras.length);
      const below = await draw.evaluate((panel) => {
        const bar = [...panel.querySelectorAll(".fig-cap")].at(-1);
        if (!bar) throw new Error("Missing drawing bar");
        return panel.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom;
      });
      for (const bar of await bars.all())
        expect((await bar.boundingBox())?.height, `${where}: bar height`).toBeLessThanOrEqual(40);
      expect(Math.abs(below), `${where}: panel below its bar`).toBeLessThanOrEqual(1.5);
    }
  }
}
