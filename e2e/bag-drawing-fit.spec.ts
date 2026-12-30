import { expect, test } from "@playwright/test";
import { DRAWINGS } from "../apps/web/test/drawing-tables.ts";
import { viewsInRow } from "./drawing-row.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { inParts } from "./parts.ts";
import { gotoReady } from "./ready.ts";

for (const root of [16, 20, 32]) {
  for (const { width, name: part, items: keys } of [320, 390, 1280].flatMap((width) =>
    inParts(Object.keys(DRAWINGS)).map((part) => ({ width, ...part })),
  )) {
    test(`at ${root} px text and ${width} px every bag page paints each drawing at its intended width, inside its panel ${part}`, {
      tag: "@once",
    }, async ({ page }) => {
      test.setTimeout(240_000);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: root } });
      await page.setViewportSize({ width, height: 900 });
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) {
        await gotoReady(page, setPath(key));
        await expect(page.locator("html")).toHaveCSS("font-size", `${root}px`);
        const at = `${key} ${width} px ${root} px text`;
        const found = await viewsInRow(await showSet(page, key));
        expect(found.length, at).toBeGreaterThan(0);
        for (const view of found) {
          const name = `${at}: ${view.view}`;
          const [drawing] = view.parts;
          expect
            .soft(Math.min(drawing?.left ?? -1, drawing?.right ?? -1), `${name} inside`)
            .toBeGreaterThanOrEqual(-0.5);
          expect.soft(Math.abs(view.width - view.intended), `${name} width`).toBeLessThanOrEqual(0.5);
          expect.soft(Math.abs(view.height - view.intendedHeight), `${name} height`).toBeLessThanOrEqual(0.5);
          expect.soft(view.zoom, `${name}: one zoom for every view`).toBeCloseTo(found[0]?.zoom ?? 0, 3);
        }
        expect
          .soft(await page.evaluate(() => document.documentElement.scrollWidth), `${at}: no sideways scroll`)
          .toBe(width);
      }
    });
  }
}
