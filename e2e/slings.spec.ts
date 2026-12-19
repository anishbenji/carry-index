import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { watch } from "./ready.ts";

const shared = "/slings?type=sling&style=sacoche&sort=weight-desc#type=crossbody";
const normalized = "/slings?type=crossbody&style=sacoche&sort=weight-desc";

test("Type applies the whole shared selection, including on reload and Back", async ({ page }) => {
  const errors = await watch(page);
  await page.goto(shared);
  await expect(page).toHaveURL(normalized);
  const cards = page.locator(".cards .card:visible");
  await expect(cards).toHaveCount(1);
  await expect(cards).toHaveAttribute("data-weight-g", "227");
  await expect(page.locator("[data-count]")).toContainText("1 of 7 bags");
  await expect(page.locator(".chart .dot.dimmed")).toHaveCount(7);
  await expect(page.locator("#table tr[data-model]:visible")).toHaveCount(1);
  await expect(page.locator("#table table")).toHaveAttribute("data-mark-filtered", "");
  await page.locator("#table").scrollIntoViewIfNeeded();
  await expect(page.locator("#table [data-controls=listing][data-ready]").first()).toBeVisible();
  await expect(page.locator("#table tr[data-model]:visible .mk")).toHaveCount(0);
  await page.reload();
  await expect(cards).toHaveCount(1);
  await page.getByRole("link", { name: "Show all", exact: true }).click();
  await expect(cards).toHaveCount(7);
  await page.goBack();
  await expect(page).toHaveURL(normalized);
  await expect(cards).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("direct Type links, keyboard reset and ordinary anchors", async ({ page }) => {
  await page.goto("/slings?type=sling#packs");
  await expect(page.locator(".cards .card:visible")).toHaveCount(6);
  await expect(page).toHaveURL("/slings?type=sling#packs");
  await expect(page.locator("[data-count]")).toHaveText("6 of 7 bags");
  await expect(page.locator("#packs")).toBeInViewport();
  expect(await page.locator("#packs").evaluate((el) => Math.abs(el.getBoundingClientRect().top))).toBeLessThanOrEqual(
    1,
  );
  await page.getByRole("button", { name: "Filter and sort", exact: true }).click();
  const type = page.getByLabel("Type", { exact: true });
  await expect(type).toHaveValue("sling");
  await type.press("a");
  await expect(page.locator(".cards .card:visible")).toHaveCount(7);
  await expect(page).toHaveURL("/slings#packs");
  await type.selectOption("crossbody");
  await expect(page).toHaveURL("/slings?type=crossbody#packs");
  await expect(page.locator(".cards .card:visible")).toHaveCount(1);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations).toEqual([]);
});

test("sort alone waits for Apply and the two six-litre labels stay separate", async ({ page }) => {
  await page.goto("/slings?sort=weight-desc");
  const first = page.locator(".card").first();
  await expect(first).toHaveAttribute("data-weight-g", "227");
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect(first).toHaveAttribute("data-weight-g", "550");
  await page.emulateMedia({ forcedColors: "active" });
  const labels = page.locator('.chart .lbl:is([data-m="aer-day-sling-4-max"],[data-m="rework-toshi-sling-6l-v2"])');
  await expect(labels).toHaveCount(2);
  for (const units of ["Metric", "Imperial"]) {
    await page.getByRole("button", { name: units, exact: true }).click();
    await labels.first().scrollIntoViewIfNeeded();
    const [a, b] = await labels.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON()));
    expect(a.bottom <= b.top || b.bottom <= a.top).toBe(true);
  }
});

test("both aliases carry the query through a temporary redirect", async ({ page, request }) => {
  const slash = await request.get("/slings/?sort=weight-desc", { maxRedirects: 0 });
  expect(slash.status()).toBe(307);
  expect(slash.headers().location).toMatch(/\/slings\?sort=weight-desc$/);
  for (const path of ["/crossbodies", "/crossbodies/"]) {
    const response = await request.get(`${path}?sort=weight-desc`, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toMatch(/\/slings\?sort=weight-desc#type=crossbody$/);
    await page.goto(`${path}?sort=weight-desc`);
    await expect(page).toHaveURL("/slings?type=crossbody&sort=weight-desc");
  }
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("all seven cards and the comparison remain available", async ({ page }) => {
    await page.goto(shared);
    await expect(page.locator(".cards .card:visible")).toHaveCount(7);
    await expect(page.locator("#table tr[data-model]:visible")).toHaveCount(7);
    await expect(page.locator("[data-facets]")).toBeHidden();
  });
});

test("each card paints its four views with rulers and a reachable final view", async ({ page }) => {
  await page.goto("/slings");
  const strips = page.locator(".drawing-strip");
  await expect(strips).toHaveCount(7);
  for (const strip of await strips.all()) {
    await strip.scrollIntoViewIfNeeded();
    await expect(strip.locator(".dh:visible").first()).toBeVisible();
    await expect(strip.locator(".dw")).toHaveCount(3);
    const views = strip.locator("img");
    await expect(views).toHaveCount(4);
    for (const image of await views.all()) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(async (el) => {
        if (el instanceof HTMLImageElement) await el.decode();
      });
      await expect(image).toBeInViewport();
      expect(await image.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(100);
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

for (const { width, hash } of [320, 390, 1280].flatMap((width) =>
  ["#map", "#%6dap"].map((hash) => ({ width, hash })),
)) {
  test(`shared Type keeps ${hash} in place at ${width}px when controls arrive after paint`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const gate = Promise.withResolvers<void>();
    await page.route("**/listing-controls-*.js", async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.goto(`/slings?type=sling${hash}`, { waitUntil: "domcontentloaded" });
    const section = page.locator("#map");
    await expect(section).toBeInViewport();
    const before = await section.evaluate(async (el) => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      let shift = 0;
      const record = (entries: PerformanceEntry[]) => {
        for (const entry of entries) shift += (entry as PerformanceEntry & { value: number }).value;
      };
      const observer = new PerformanceObserver((list) => record(list.getEntries()));
      observer.observe({ type: "layout-shift" });
      Object.assign(window, {
        readShift: () => {
          record(observer.takeRecords());
          return shift;
        },
      });
      return el.getBoundingClientRect().top;
    });
    gate.resolve();
    await expect(page.locator(".cards .card:visible")).toHaveCount(6);
    await expect(page).toHaveURL(`/slings?type=sling${hash}`);
    const after = await section.evaluate(async (el) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {
        top: el.getBoundingClientRect().top,
        shift: (window as unknown as { readShift: () => number }).readShift(),
      };
    });
    expect.soft(Math.abs(after.top - before)).toBeLessThanOrEqual(1);
    expect(after.shift).toBe(0);
    await expect(section).toBeInViewport();
  });
}
