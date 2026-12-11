import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady, watch } from "./ready.ts";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];
const SHARED = "/bags?volume=10-19,20-24&sort=weight-asc";

const rows = (page: Page) => page.locator(".dir [data-model]:visible");
const apply = (page: Page) => page.getByRole("button", { name: "Apply shared filters and sort" });
const toggle = (page: Page) => page.getByRole("button", { name: "Filter and sort", exact: true });
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** The litres of the rows shown. */
const litres = (page: Page) =>
  rows(page).evaluateAll((found) =>
    found
      .flatMap((row) => [...row.querySelectorAll("[data-vol]"), row])
      .filter(
        (el): el is HTMLElement =>
          el instanceof HTMLElement && el.dataset.vol !== undefined && el.offsetParent !== null,
      )
      .map((el) => Number(el.dataset.vol)),
  );

for (const [name, path] of [
  ["closed", "/bags"],
  ["open", "/bags"],
  ["with a shared link", SHARED],
] as const) {
  test(`${name}: no accessibility violation, sideways scroll or blocked script`, async ({ page }) => {
    const problems = await watch(page);
    await gotoReady(page, path);
    if (name === "open") await toggle(page).click();
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations.map(({ id }) => id)).toEqual([]);
    expect(await overflow(page)).toBe(0);
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await overflow(page)).toBe(0);
    expect(problems).toEqual([]);
  });
}

test("nothing moves as the page loads, with or without a shared link", async ({ page }) => {
  for (const path of ["/bags", SHARED]) {
    await page.goto(path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    const moved = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let sum = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) sum += (entry as PerformanceEntry & { value: number }).value;
          }).observe({ type: "layout-shift", buffered: true });
          setTimeout(() => resolve(sum), 300);
        }),
    );
    expect(moved, path).toBe(0);
  }
});

test("a shared link waits for its button, pressed by click", async ({ page }) => {
  await gotoReady(page, SHARED);
  const all = await rows(page).count();
  await expect(toggle(page)).toBeHidden();
  await apply(page).click();
  await expect(toggle(page)).toBeFocused();
  await expect(apply(page)).toBeHidden();
  const shown = await rows(page).count();
  expect(shown).toBeLessThan(all);
  expect((await litres(page)).every((l) => l >= 10 && l < 25)).toBe(true);
  await expect(page.locator("[data-count]")).toHaveText(`${shown} of ${all} bags · Weight: lightest first`);
  expect(new URL(page.url()).search).toBe("?volume=10-19,20-24&sort=weight-asc");
});

test("a shared link's button works from the keyboard and keeps the reader's place", async ({ page }) => {
  await gotoReady(page, "/bags?style=travel-pack#bag-ula-dragonfly-36l");
  const row = page.locator("#bag-ula-dragonfly-36l");
  await expect(row).toBeInViewport();
  await apply(page).focus();
  const top = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  await expect(toggle(page)).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(top);
  await expect(row).toBeVisible();
});

test("applying shared filters keeps an on-screen bag in view", async ({ page }) => {
  await gotoReady(page, "/bags?sort=weight-desc#bag-aer-city-pack-2");
  const row = page.locator("#bag-aer-city-pack-2");
  const button = apply(page);
  await button.focus();
  const height = await row.evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom + scrollY) + 1);
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height });
  await page.evaluate(() => scrollTo(0, 0));
  await expect(button).toBeInViewport();
  await expect(row).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(toggle(page)).toBeFocused();
  await expect(row).toBeInViewport();
});

test("links the bag an address names when the filters leave it out", async ({ page }) => {
  await gotoReady(page, "/bags?volume=0-19#bag-ula-dragonfly-36l");
  await apply(page).click();
  const link = page.locator(".dir-count").getByRole("link", { name: /Dragonfly/ });
  await expect(link).toHaveAttribute("href", /\/bags\/ula-dragonfly-36l$/);
  await page.getByRole("link", { name: "Show all" }).click();
  await expect(page).toHaveURL(/\/bags$/);
});

test("filters by key, says how many show, and the address brings the choice back", async ({ page }) => {
  await gotoReady(page, "/bags");
  const all = await rows(page).count();
  await toggle(page).focus();
  await page.keyboard.press("Enter");
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  const pill = page.getByRole("group", { name: "Style" }).getByRole("button", { name: /^Travel pack \(\d+\)$/ });
  await pill.focus();
  await page.keyboard.press("Space");
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  const shown = await rows(page).count();
  expect(shown).toBeLessThan(all);
  await expect(page.locator("[data-count]")).toHaveText(`${shown} of ${all} bags`);
  await page.reload();
  await apply(page).click();
  await expect(rows(page)).toHaveCount(shown);
});

test("the list stands alone when its script fails or scripts are off", async ({ page, browser, baseURL }) => {
  await page.route(/\/assets\/bags-/, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (request) => /\/assets\/bags-/.test(request.url()));
  await page.goto(SHARED);
  await failed;
  await expect(rows(page).first()).toBeVisible();
  await expect(page.locator("[data-facets]")).toBeHidden();
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  const plain = await context.newPage();
  await plain.goto(SHARED);
  await expect(rows(plain)).toHaveCount(await rows(page).count());
  await context.close();
});

test("a version's link lands on its row of the bag's page", async ({ page }) => {
  await page.goto("/bags");
  const link = page.locator(".dir li ul a").first();
  await link.click();
  await expect(page.locator(":target")).toBeInViewport();
});

test("every bag in the list has a page", async ({ page, request }) => {
  await page.goto("/bags");
  const hrefs = await page
    .locator(".dir a")
    .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).pathname));
  for (const path of new Set(hrefs)) expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);
});

test("a short address redirects to its section for now and keeps the filters", async ({ page, request }) => {
  for (const path of ["/backpacks", "/backpacks/"]) {
    const response = await request.get(`${path}?style=travel-pack`, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe("/bags?style=travel-pack#backpacks");
  }
  await page.goto("/backpacks?style=travel-pack");
  expect(new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash).toBe(
    "/bags?style=travel-pack#backpacks",
  );
  await expect(apply(page)).toBeVisible();
  await expect(page.locator("#backpacks")).toBeInViewport();
});

test("volume fields apply on Enter, retain focus, validate and clear with a preset", async ({ page }) => {
  const problems = await watch(page);
  await gotoReady(page, "/bags");
  await toggle(page).click();
  const from = page.getByRole("spinbutton", { name: "From", exact: true });
  const to = page.getByRole("spinbutton", { name: "To", exact: true });
  const all = await rows(page).count();
  const volume = page.getByRole("group", { name: "Volume (L)", exact: true });
  const presets = await volume.getByRole("button").count();
  await from.fill("18");
  await expect(rows(page)).toHaveCount(all);
  await to.fill("26");
  await to.press("Enter");
  await expect(to).toBeFocused();
  expect(new URL(page.url()).search).toBe("?volume=18-26");
  expect((await litres(page)).every((l) => l >= 18 && l < 27)).toBe(true);
  const shown = await rows(page).count();
  await expect(page.locator("[data-count]")).toHaveText(`${shown} of ${all} bags`);
  await from.fill("30");
  await from.press("Enter");
  await expect(from).toHaveAttribute("aria-invalid", "true");
  await expect(to).toHaveAttribute("aria-describedby", "volume-error");
  await expect(page.locator("#volume-error")).toHaveText("From must be no greater than To.");
  await expect(rows(page)).toHaveCount(shown);
  expect(new URL(page.url()).search).toBe("?volume=18-26");
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations.map(({ id }) => id)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await overflow(page)).toBe(0);
  const pill = volume.getByRole("button", { name: /^20–24/ });
  await pill.focus();
  await page.keyboard.press("Space");
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("");
  await expect(from).not.toHaveAttribute("aria-invalid");
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(volume.getByRole("button")).toHaveCount(presets);
  await page.getByRole("button", { name: "Imperial", exact: true }).click();
  await expect(volume).toBeVisible();
  await expect(pill).toHaveText(/20–24.*L/);
  await from.fill("999");
  await to.fill("999");
  await to.press("Enter");
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("[data-count]")).toHaveText(`0 of ${all} bags`);
  await page.getByRole("link", { name: "Show all", exact: true }).click();
  await expect(rows(page)).toHaveCount(all);
  expect(problems).toEqual([]);
});

test("single old and custom shared volume links fill fields; multiple ranges keep separate pills", async ({ page }) => {
  for (const range of ["18-26", "18-", "35-39", "50-"]) {
    await gotoReady(page, `/bags?volume=${range}`);
    await apply(page).click();
    const [from = "", to = ""] = range.split("-");
    await expect(page.getByLabel("From", { exact: true })).toHaveValue(from);
    await expect(page.getByLabel("To", { exact: true })).toHaveValue(to);
    expect(new URL(page.url()).search).toBe(`?volume=${range}`);
  }
  await gotoReady(page, "/bags?volume=10-19,25-29");
  await apply(page).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("");
  await expect(page.locator('[data-volume-group] [aria-pressed="true"]')).toHaveCount(2);
  expect((await litres(page)).every((l) => (l >= 10 && l < 20) || (l >= 25 && l < 30))).toBe(true);
});
