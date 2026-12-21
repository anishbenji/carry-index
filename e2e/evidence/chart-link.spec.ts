import type { Page } from "@playwright/test";
import { chromium, expect, test, webkit } from "@playwright/test";
import { CARDS_IN_HTML } from "../../apps/web/src/routes.ts";

// The published backpack list's "Chart on page 1" link, in the two engines readers use most (CI installs Chromium only).
test.describe.configure({ mode: "default", timeout: 60000 });
const once = { tag: "@once" };
const cards = ".cards > .card";
const ready = (page: Page) => expect(page.locator("[data-facets][data-ready]")).toBeVisible();
const link = (page: Page, n: number) => page.locator("[data-pages]").getByText(`Page ${n}`, { exact: true });

const chart = "#map .chart";
const chartLink = (page: Page) => page.getByRole("link", { name: "Chart on page 1", exact: true });
/** The heading ends up near the top of the screen and stays there: nothing that arrives later moves it. */
const landed = async (page: Page) => {
  await ready(page);
  const top = () => page.locator("#mapH").evaluate((el) => el.getBoundingClientRect().top);
  const near = async () => Math.abs((await top()) - 50) < 60;
  await expect.poll(near).toBe(true);
  await page.waitForTimeout(1000);
  expect(await near(), `heading at ${await top()} px`).toBe(true);
};

for (const engine of [chromium, webkit]) {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ]) {
    const on = `in ${engine.name()} at ${viewport.width} px`;
    const open = async (use: (page: Page) => Promise<void>) => {
      const browser = await engine.launch();
      try {
        const context = await browser.newContext({ viewport, baseURL: test.info().project.use.baseURL ?? "" });
        const page = await context.newPage();
        await use(page);
      } finally {
        await browser.close();
      }
    };

    test(`the link on page 2 opens the chart on page 1 ${on}`, once, async () => {
      await open(async (page) => {
        await page.goto("/backpacks/page/2");
        await ready(page);
        await chartLink(page).click();
        await expect(page).toHaveURL(/\/backpacks#map$/);
        await expect(page.locator(chart)).toBeInViewport();
        await landed(page);
      });
    });

    test(`page 2, then page 1 in place, then the link shows the chart ${on}`, once, async () => {
      await open(async (page) => {
        await page.goto("/backpacks/page/2");
        await ready(page);
        const here = await page.locator(cards).count();
        await link(page, 1).click();
        await expect(page).toHaveURL(/\/backpacks$/);
        await expect(page.locator(cards)).toHaveCount(CARDS_IN_HTML);
        await expect(page.locator(chart)).toHaveCount(0);
        await chartLink(page).click();
        await expect(page.locator(chart)).toBeInViewport();
        await expect(page).toHaveURL(/\/backpacks#map$/);
        await landed(page);
        await page.goBack();
        await expect(page).toHaveURL(/\/backpacks$/);
        await page.goBack();
        await expect(page).toHaveURL(/\/page\/2$/);
        await expect(page.locator("[data-count]")).toContainText("Page 2 of");
        await expect(page.locator(cards)).toHaveCount(here);
        await page.goForward();
        await expect(page.locator("[data-count]")).toContainText("Page 1 of");
        await expect(page.locator(chart)).toHaveCount(1);
      });
    });

    test(`a bag opened from page 2 leads Back to it ${on}`, once, async () => {
      await open(async (page) => {
        await page.goto("/backpacks/page/2");
        await ready(page);
        await page.locator(`${cards} .card-link`).first().click();
        await expect(page).toHaveURL(/\/bags\//);
        await page.goBack();
        await expect(page).toHaveURL(/\/backpacks\/page\/2$/);
        await ready(page);
        await expect(chartLink(page)).toHaveCount(1);
      });
    });

    test(`a filter set and cleared, then the link shows the chart ${on}`, once, async () => {
      await open(async (page) => {
        await page.goto("/backpacks/page/2");
        await ready(page);
        await page.locator("[data-facets-open]").click();
        const pill = page.locator('[data-volume="20-24"]');
        await pill.click();
        await expect(page).toHaveURL(/backpacks\?volume=20-24$/);
        await pill.click();
        await expect(page).toHaveURL(/\/backpacks$/);
        await chartLink(page).click();
        await expect(page.locator(chart)).toBeInViewport();
        await expect(page).toHaveURL(/\/backpacks#map$/);
        await landed(page);
      });
    });

    test(`the link drops a filter that is on and shows the chart ${on}`, once, async () => {
      await open(async (page) => {
        await page.goto("/backpacks/page/2?volume=20-24");
        await ready(page);
        await expect(page).toHaveURL(/backpacks\?volume=20-24$/);
        await chartLink(page).click();
        await expect(page.locator(chart)).toBeInViewport();
        await expect(page).toHaveURL(/\/backpacks#map$/);
        await landed(page);
      });
    });

    test(`the jump link and an old #map address reach the section on page 2 ${on}`, once, async () => {
      await open(async (page) => {
        await page.goto("/backpacks/page/2#map");
        await landed(page);
        await expect(chartLink(page)).toBeInViewport();
        await page.goto("/backpacks/page/2");
        await ready(page);
        await page.locator(".jump-sections").getByRole("link", { name: "Chart", exact: true }).click();
        await landed(page);
        await expect(chartLink(page)).toBeInViewport();
      });
    });

    test(`cards that fail to load leave page 2 and a working link ${on}`, once, async () => {
      await open(async (page) => {
        await page.route("**/later-data-*.json", (route) => route.abort("connectionfailed"));
        await page.goto("/backpacks/page/2");
        await ready(page);
        const here = await page.locator(cards).count();
        await link(page, 1).click();
        await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
        await expect(page.locator(cards)).toHaveCount(here);
        await expect(page).toHaveURL(/\/page\/2$/);
        await chartLink(page).click();
        await expect(page.locator(chart)).toBeInViewport();
        await expect(page).toHaveURL(/\/backpacks#map$/);
        await landed(page);
      });
    });

    test(`a sort and a bag link work on a page without the chart ${on}`, once, async () => {
      await open(async (page) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        await page.goto("/backpacks");
        const bag = await page.locator(cards).first().getAttribute("id");
        await page.goto("/backpacks/page/2");
        await ready(page);
        await page.locator("[data-facets-open]").click();
        await page.selectOption("#cj-sort", "weight-desc");
        await expect(page).toHaveURL(/backpacks\?sort=weight-desc$/);
        await page.goto(`/backpacks/page/2#${bag}`);
        await expect(page.locator(`.cards #${bag}`)).toBeInViewport();
        await expect(page.locator(chart)).toHaveCount(0);
        expect(errors).toEqual([]);
      });
    });

    test(`keyboard focus carries on from the chart after the reload ${on}`, once, async () => {
      await open(async (page) => {
        await page.goto("/backpacks/page/2");
        await ready(page);
        await link(page, 1).click();
        await expect(page).toHaveURL(/\/backpacks$/);
        await chartLink(page).press("Enter");
        await expect(page.locator(chart)).toBeInViewport();
        await landed(page);
        await page.keyboard.press(engine === webkit ? "Alt+Tab" : "Tab");
        const place = await page.evaluate(() => {
          const at = document.activeElement;
          const map = document.getElementById("map");
          return {
            tag: at?.outerHTML.slice(0, 120),
            after: !!at && !!map && (map.contains(at) || !!(map.compareDocumentPosition(at) & 4)),
          };
        });
        expect(place, JSON.stringify(place)).toMatchObject({ after: true });
      });
    });
  }
}
