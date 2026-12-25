import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { KEEP_DRAWING } from "./launch.ts";

// Headless Chromium hides scroll bars; without that flag a page can take a classic one, whose gutter narrows the page.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"], args: [KEEP_DRAWING] } });

const PAGES = ["/backpacks", "/backpacks/uhmwpe", "/pouches"] as const;
const WIDTHS = [320, 390, 1036, 1440] as const;

/** The chart's height and whether its drawing is laid out (`content-visibility: auto` skips it far from view). */
const chart = (page: Page) =>
  page.locator(".chart").evaluate((svg) => ({
    height: svg.getBoundingClientRect().height,
    laidOut: svg.querySelector(":scope > g")?.checkVisibility({ contentVisibilityAuto: true }) ?? false,
  }));

for (const gutter of ["none", "classic"] as const) {
  test(`the chart's height is the same skipped and drawn, with ${gutter === "none" ? "no scroll bar gutter" : "a classic scroll bar"}`, {
    tag: "@once",
  }, async ({ page }) => {
    // The site's policy allows no injected stylesheet; a constructed one, added through the object model before the
    // page is parsed (so the root scroll bar is built with it), is allowed.
    await page.addInitScript((classic) => {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(
        classic
          ? "::-webkit-scrollbar { width: 17px; height: 17px; background: #ccc }"
          : ":root { scrollbar-width: none }",
      );
      document.adoptedStyleSheets = [sheet];
    }, gutter === "classic");
    const off: string[] = [];
    for (const path of PAGES) {
      for (const width of WIDTHS) {
        // Reloading the same address would restore the last scroll position, with the chart already in view.
        await page.goto("about:blank");
        // Short enough that the chart is far below the first screen, so it starts skipped.
        await page.setViewportSize({ width, height: 400 });
        await page.goto(path, { waitUntil: "load" });
        const bar = await page.evaluate(() => innerWidth - document.documentElement.clientWidth);
        expect(bar, `${path} at ${width} px: scroll bar gutter`).toBe(gutter === "classic" ? 17 : 0);
        const skipped = await chart(page);
        expect(skipped.laidOut, `${path} at ${width} px: the chart is skipped at first`).toBe(false);
        await page.locator(".chart-wrap").scrollIntoViewIfNeeded();
        await expect.poll(async () => (await chart(page)).laidOut, `${path} at ${width} px: drawn`).toBe(true);
        const drawn = await chart(page);
        if (Math.abs(drawn.height - skipped.height) > 1) {
          off.push(
            `${path} at ${width} px: skipped ${skipped.height.toFixed(1)} px, drawn ${drawn.height.toFixed(1)} px`,
          );
        }
      }
    }
    expect(off, "chart height differences beyond 1 px").toEqual([]);
  });
}
