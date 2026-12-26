import { expect, test, webkit } from "@playwright/test";

// Safari's engine alone: CI installs only Chromium, which does not do this.
for (const list of ["/backpacks", "/slings"])
  test(`scrolling up from the chart of ${list} never throws the reader back down in webkit`, {
    tag: "@once",
  }, async () => {
    test.setTimeout(90_000);
    const browser = await webkit.launch();
    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 800 },
        baseURL: test.info().project.use.baseURL ?? "",
      });
      const page = await context.newPage();
      await page.goto(list);
      await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
      // Straight to the chart, so the cards above it have not been drawn.
      const toChart = () =>
        page.locator("#map").evaluate((el) => {
          scrollBy({ top: el.getBoundingClientRect().top - 300, behavior: "instant" });
        });
      await toChart();
      await page.waitForTimeout(500);
      await toChart();
      await page.waitForTimeout(500);
      await page.mouse.move(195, 400);
      const back: number[] = [];
      let y = await page.evaluate(() => scrollY);
      for (let step = 0; step < 120; step++) {
        await page.mouse.wheel(0, -100);
        await page.waitForTimeout(50);
        const now = await page.evaluate(() => scrollY);
        if (now > y) back.push(Math.round(now - y));
        y = now;
      }
      expect(back, "px thrown back at each step").toEqual([]);
    } finally {
      await browser.close();
    }
  });
