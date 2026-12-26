import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";
import { gotoReady, watch } from "./ready.ts";

/** The types whose page is reached from their heading on /bags, each with a volume filter that shows some of its bags. */
const LISTS = [
  { type: "tote", list: "totes", title: "Totes", band: [20, 25] },
  { type: "duffel", list: "duffels", title: "Duffels", band: [35, 46] },
] as const;
/** The types without a page of their own, whose headings on /bags open /slings with its Type filter on. */
const SHARED = [
  { type: "crossbody", id: "crossbodies", name: "Crossbodies" },
  { type: "hip-pack", id: "hip-packs", name: "Hip packs" },
] as const;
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

for (const { type, list, title } of LISTS)
  test(`the ${title} heading on /bags opens a page of exactly the live ${list}, and Back returns to it in place`, async ({
    page,
  }) => {
    const errors = await watch(page);
    const link = await headingOnBags(page, list);
    await expect(link).toHaveAccessibleName(title);
    const top = () => link.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await link.click();
    await expect(page).toHaveURL(`/${list}`);
    await expect(page.locator("h1")).toHaveText(title);
    await expect.poll(() => visibleCards(page)).toEqual(live(type));
    await page.goBack();
    await expect(page).toHaveURL("/bags");
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    await page.goForward();
    await expect(page).toHaveURL(`/${list}`);
    await expect.poll(() => visibleCards(page)).toEqual(live(type));
    expect(errors).toEqual([]);
  });

for (const { type, id, name } of SHARED)
  test(`the ${name} heading on /bags opens /slings showing that type only, and Back returns to it in place`, async ({
    page,
  }) => {
    const errors = await watch(page);
    const link = await headingOnBags(page, id);
    await expect(link).toHaveAccessibleName(`${name}, on the Slings, crossbodies and hip packs page`);
    const top = () => link.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await link.click();
    await expect(page).toHaveURL(`/slings?type=${type}`);
    await expect.poll(() => visibleCards(page)).toEqual(live(type));
    await page.goBack();
    await expect(page).toHaveURL("/bags");
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    // The same address typed or shared, rather than followed.
    await page.goto("about:blank");
    await page.goto(`/slings#type=${type}`);
    await expect(page).toHaveURL(`/slings?type=${type}`);
    await expect.poll(() => visibleCards(page)).toEqual(live(type));
    expect(errors).toEqual([]);
  });

for (const {
  type,
  list,
  band: [from, below],
} of LISTS)
  test(`/${list} serves itself, filters its bags, and passes axe without sideways scrolling`, async ({ page }) => {
    const errors = await watch(page);
    const response = await page.request.get(`/${list}`, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    // An address kept with a slash ends at the page too, not at the section /bags still has.
    const slashed = await page.request.get(`/${list}/`);
    expect(new URL(slashed.url()).pathname).toBe(`/${list}`);
    await gotoReady(page, `/${list}?volume=${from}-${below - 1}`);
    const inBand = exportedModels()
      .filter(
        (m) => m.category === type && m.builds.some(({ capacityLitres: l }) => l !== null && l >= from && l < below),
      )
      .map(({ slug }) => slug)
      .sort(byText);
    expect(inBand.length).toBeGreaterThan(0);
    await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
    await expect.poll(() => visibleCards(page)).toEqual(inBand);
    await page.goto(`/${list}`);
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
  test("the Totes, Duffels, Crossbodies and Hip packs headings on /bags still lead to their lists", async ({
    page,
  }) => {
    for (const { type, list } of LISTS) {
      await page.goto("/bags");
      await page.locator(`#${list}-h a`).click();
      await expect(page).toHaveURL(`/${list}`);
      expect(await visibleCards(page)).toEqual(live(type));
    }
    for (const { type, id } of SHARED) {
      await page.goto("/bags");
      await page.locator(`#${id}-h a`).click();
      await expect(page).toHaveURL(`/slings#type=${type}`);
      await expect(page.locator("h1")).toContainText("Slings, crossbodies and hip packs");
    }
  });
});
