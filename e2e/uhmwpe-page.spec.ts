import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady, paged, watch } from "./ready.ts";

const UHMWPE = "/backpacks/uhmwpe";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

/** What the list shows: each bag's card, and each of its versions. A bag with one version names it on the card. */
const shown = (page: Page) =>
  page
    .locator("#packs .card:not([hidden])")
    .evaluateAll((cards) =>
      cards.map((card) => [
        card.id,
        ...[card, ...card.querySelectorAll("*")]
          .filter((el) => el.matches("[data-version]:not([hidden])"))
          .map((el) => el.getAttribute("data-version")),
      ]),
    );

test("the UHMWPE page works with the controls on, has no accessibility fault and fits the screen", async ({ page }) => {
  const problems = await watch(page);
  await gotoReady(page, UHMWPE);
  await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("UHMWPE backpacks");
  expect((await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect(problems).toEqual([]);
});

test("the UHMWPE page lists what its filter link shows, and each page links to the other", {
  tag: "@once",
}, async ({ page, browser, baseURL }) => {
  await page.goto("/backpacks?fabric=uhmwpe");
  // A list split into pages takes a shared filter as it loads.
  if (await paged(page.request, "/backpacks")) await expect(page.locator("[data-count]")).toHaveText(/ of /);
  else await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  const filtered = await shown(page);
  expect(filtered.length).toBeGreaterThan(0);
  await page.getByRole("link", { name: "UHMWPE backpacks", exact: true }).click();
  await expect(page).toHaveURL(UHMWPE);

  const noScripts = await browser.newContext({ baseURL: baseURL ?? "", javaScriptEnabled: false });
  const plain = await noScripts.newPage();
  await plain.goto(UHMWPE);
  expect(await shown(plain)).toEqual(filtered);
  await plain.getByRole("link", { name: "all backpacks", exact: true }).click();
  await expect(plain).toHaveURL("/backpacks");
  await noScripts.close();
});

test("old maker and sort bookmarks open the UHMWPE controls at the requested field", async ({ page }) => {
  for (const [address, id] of [
    ["/uhmwpe-backpacks", "cj-filter-maker"],
    ["/uhmwpe-backpacks/", "cj-sort"],
  ] as const) {
    await page.goto(`${address}#${id}`);
    await expect(page).toHaveURL(`${UHMWPE}#${id}`);
    await expect(page.locator("[data-facets-open]")).toHaveAttribute("aria-expanded", "true");
    const field = page.locator(`#${id}`);
    await expect(field).toBeInViewport();
    if (id === "cj-filter-maker") {
      await expect(field.locator("legend")).toHaveText("Maker");
      await expect(field.locator("button:visible").first()).toBeInViewport();
    } else await expect(field).toHaveValue("weight-asc");
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("old control bookmarks reach the full UHMWPE list", async ({ page }) => {
    for (const id of ["cj-filter-maker", "cj-sort"]) {
      await page.goto(`/uhmwpe-backpacks#${id}`);
      await expect(page).toHaveURL(`${UHMWPE}#${id}`);
      await expect(page.locator(":target")).toBeInViewport();
      await expect(page.locator("#packs .card").first()).toBeInViewport();
    }
  });
});

test("the scale note hides with no matching backpacks and returns with the full list", async ({ page }) => {
  await page.goto(`${UHMWPE}?volume=998-999`);
  const note = page.getByText("The front and side drawings share one height scale", { exact: false });
  const cards = page.locator("#packs .card:visible");
  await expect(note).toBeVisible();
  const total = await cards.count();
  expect(total).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect(cards).toHaveCount(0);
  await expect(note).toBeHidden();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(cards).toHaveCount(total);
  await expect(note).toBeVisible();
});
