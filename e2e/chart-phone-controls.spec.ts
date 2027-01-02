import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { APPROVED_TYPE_PATHS } from "../packages/deploy/test/approved-lists.ts";
import { gotoReady } from "./ready.ts";

const LISTS = ["/backpacks", "/backpacks/uhmwpe", ...APPROVED_TYPE_PATHS];

async function openChart(page: Page, path: string) {
  await gotoReady(page, path);
  const plot = page.locator("#vplot");
  await plot.scrollIntoViewIfNeeded();
  await plot.locator("[data-point]").first().waitFor();
  return { plot, svg: plot.locator("svg.chart"), button: (name: string) => plot.getByRole("button", { name }) };
}

/**
 * How far the arrows reach into the plot, below the 25 px margin `draw` leaves over it, and where the chart and what
 * follows it start on the page. Read with the buttons at their own place, not held at the top of the window.
 */
const layout = (page: Page) =>
  page.evaluate(() => {
    const box = (part: string) => {
      const el = document.querySelector(`#vplot ${part}`);
      if (!el) throw new Error(`#vplot ${part} is missing`);
      return el.getBoundingClientRect();
    };
    scrollBy(0, box(".plot-controls").bottom - 200);
    const chart = box("svg.chart");
    return {
      covered: box(".plot-zoom div").bottom - chart.top - 25,
      chart: Math.round(chart.top + scrollY),
      after: Math.round(box("small").bottom + scrollY),
    };
  });

/**
 * Waits until the chart holds its place. A new width or text size changes the height of the cards above it, which brings
 * others on screen. The browser lays those out a frame later, at their real height, and that moves the chart again.
 */
const settle = (page: Page, text: number) =>
  page.evaluate(async (size) => {
    const box = (part: string) => {
      const el = document.querySelector(part);
      if (!el) throw new Error(`${part} is missing`);
      return el.getBoundingClientRect();
    };
    const place = () => {
      const { top, bottom } = box("#vplot");
      return [getComputedStyle(document.documentElement).fontSize, top + scrollY, bottom + scrollY].join();
    };
    for (let was = "", still = 0; still < 3; ) {
      scrollBy(0, box("#vplot .plot-controls").bottom - 200);
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const now = place();
      still = now === was && now.startsWith(size) ? still + 1 : 0;
      was = now;
    }
  }, `${text}px`);

for (const list of LISTS)
  test(`on a phone the arrows cover none of the plot of ${list}, and nothing moves as they come`, {
    tag: "@once",
  }, async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const { svg, button } = await openChart(page, list);
    for (const [width, text] of [
      [320, 16],
      [360, 16],
      [390, 16],
      [412, 16],
      [390, 24],
    ] as const) {
      await page.setViewportSize({ width, height: 800 });
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: text } });
      for (const units of ["metric", "imperial"]) {
        await page.evaluate((units) => {
          document.documentElement.dataset.units = units;
        }, units);
        await expect(svg.locator("text").first()).toHaveText(units === "metric" ? "g" : "lb");
        await expect(svg).toHaveAttribute("aria-busy", "false");
        const at = `${width} px, ${text} px text, ${units}`;
        await settle(page, text);
        const rest = await layout(page);
        await button("Zoom in").click();
        await expect(button("Move right")).toBeVisible();
        const zoomed = await layout(page);
        expect(zoomed.covered, at).toBeLessThanOrEqual(0);
        expect([zoomed.chart, zoomed.after], at).toEqual([rest.chart, rest.after]);
        await button("Reset zoom").click();
        await expect(button("Move right")).toBeHidden();
      }
    }
  });

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("the chart holds no room for its controls", { tag: "@once" }, async ({ page }) => {
    for (const list of LISTS) {
      await page.goto(list);
      const plot = await page.locator("#vplot").boundingBox();
      const picture = await page.locator("#vplot .chart-wrap").boundingBox();
      expect(picture?.y, list).toBe(plot?.y);
    }
  });
});
