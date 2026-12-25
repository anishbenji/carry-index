import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";
import { gotoReady, watch } from "./ready.ts";

const byText = (a: string, b: string) => a.localeCompare(b);
const live = (type: string) =>
  exportedModels()
    .filter((model) => model.category === type && model.builds.length > 0)
    .map(({ slug }) => slug)
    .sort(byText);
const visibleCards = async (page: Page) =>
  (
    await page
      .locator(".cards .card:visible")
      .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-model") ?? ""))
  ).sort(byText);

/** Opens /bags, brings a type's heading to the top as a reader part way down has it, and returns its link. */
async function headingOnBags(page: Page, type: string) {
  // The font is optional: a first visit can keep the fallback, whose lines wrap elsewhere, and Back would then have it.
  await page.goto("/about");
  await page.evaluate(() => document.fonts.load("400 16px Archivo"));
  await gotoReady(page, "/bags");
  await page.locator(`#${type}`).evaluate((section) => section.scrollIntoView());
  return page.locator(`#${type}-h a`);
}

test("the Totes heading on /bags opens a page of exactly the live totes, and Back returns to it in place", async ({
  page,
}) => {
  const errors = await watch(page);
  const link = await headingOnBags(page, "totes");
  await expect(link).toHaveAccessibleName("Totes");
  const top = () => link.evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await link.click();
  await expect(page).toHaveURL("/totes");
  await expect(page.locator("h1")).toHaveText("Totes");
  await expect.poll(() => visibleCards(page)).toEqual(live("tote"));
  await page.goBack();
  await expect(page).toHaveURL("/bags");
  await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

test("the Crossbodies heading on /bags opens /slings showing crossbodies only, and Back returns to it in place", async ({
  page,
}) => {
  const errors = await watch(page);
  const link = await headingOnBags(page, "crossbodies");
  await expect(link).toHaveAccessibleName("Crossbodies, on the Slings and crossbodies page");
  const top = () => link.evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await link.click();
  await expect(page).toHaveURL("/slings?type=crossbody");
  await expect.poll(() => visibleCards(page)).toEqual(live("crossbody"));
  await page.goBack();
  await expect(page).toHaveURL("/bags");
  await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  // The same address typed or shared, rather than followed.
  await page.goto("about:blank");
  await page.goto("/slings#type=crossbody");
  await expect(page).toHaveURL("/slings?type=crossbody");
  await expect.poll(() => visibleCards(page)).toEqual(live("crossbody"));
  expect(errors).toEqual([]);
});

test("/totes serves itself, filters its bags, and passes axe without sideways scrolling", async ({ page }) => {
  const errors = await watch(page);
  const response = await page.request.get("/totes", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  await gotoReady(page, "/totes?volume=20-24");
  const inBand = exportedModels()
    .filter((m) => m.category === "tote" && m.builds.some((b) => b.capacityLitres >= 20 && b.capacityLitres < 25))
    .map(({ slug }) => slug)
    .sort(byText);
  expect(inBand.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect.poll(() => visibleCards(page)).toEqual(inBand);
  await page.goto("/totes");
  for (const card of await page.locator(".cards .card").all()) {
    await card.scrollIntoViewIfNeeded();
    for (const image of await card.locator(".listing-draw img").all())
      await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations).toEqual([]);
  expect(errors).toEqual([]);
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("the Totes and Crossbodies headings on /bags still lead to their lists", async ({ page }) => {
    await page.goto("/bags");
    await page.locator("#totes-h a").click();
    await expect(page).toHaveURL("/totes");
    expect(await visibleCards(page)).toEqual(live("tote"));
    await page.goto("/bags");
    await page.locator("#crossbodies-h a").click();
    await expect(page).toHaveURL("/slings#type=crossbody");
    await expect(page.locator("h1")).toContainText("Slings and crossbodies");
  });
});
