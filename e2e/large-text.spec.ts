import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { KEEP_DRAWING } from "./launch.ts";
import { comparisonOf, gotoReady, inArchivo } from "./ready.ts";

// Without this, Chromium on Linux makes EMBERTEX 109 px wide at 150% text, not the 104 px a phone shows.
test.use({ launchOptions: { args: ["--font-render-hinting=none", KEEP_DRAWING] } });

/** The reader's text size, set on the page's root as a browser extension or a reader's own style does. */
const textAt = (page: Page, size: string) =>
  page.evaluate(async (value) => {
    document.documentElement.style.fontSize = value;
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, size);

for (const list of ["/backpacks", "/slings", "/pouches"])
  test(`the comparison table of ${list} keeps words whole in its Fabric column with large text on a phone`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    for (const width of [390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      await gotoReady(page, await comparisonOf(page.request, list));
      await inArchivo(page);
      for (const size of ["150%", "200%"]) {
        await textAt(page, size);
        const cells = page.locator(".table-scroll tr > :nth-child(2)");
        await cells.first().scrollIntoViewIfNeeded();
        const split = await cells.evaluateAll((all) =>
          all.flatMap((cell) => {
            const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            const range = document.createRange();
            const words: string[] = [];
            for (let node = texts.nextNode(); node; node = texts.nextNode()) {
              if (node.parentElement?.closest(".vh, .sr-only")) continue;
              for (const word of (node.textContent ?? "").matchAll(/\p{L}[\p{L}\p{M}]+/gu)) {
                range.setStart(node, word.index);
                range.setEnd(node, word.index + word[0].length);
                if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1)
                  words.push(word[0]);
              }
            }
            return words;
          }),
        );
        expect([...new Set(split)], `${width} px at ${size}`).toEqual([]);
      }
    }
  });

test("the home page's introduction and numbers stay on a phone's screen with large text", {
  tag: "@phone-light",
}, async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await gotoReady(page, "/");
    await inArchivo(page);
    for (const size of ["150%", "200%"]) {
      await textAt(page, size);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width} px at ${size}`).toBe(width);
    }
  }
});
