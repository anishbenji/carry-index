import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("the home line-up stays at one scale and switches weight without changing volume or order", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: /^(?:The lightest|Light) backpacks by size, one per maker$/ }),
  ).toBeVisible();
  const drawings = page.locator(".line .up svg");
  await expect(drawings).toHaveCount(9);
  const heights = await drawings.evaluateAll((views) => views.map((view) => view.getBoundingClientRect().height));
  expect(new Set(heights).size).toBe(1);
  expect(heights[0]).toBeGreaterThan(100);
  const tags = page.locator(".line .tag [data-unit]");
  await expect(tags.first()).toHaveText("520 g");
  const volumes = await page.locator(".line .litres").allTextContents();
  const links = await page.locator(".line a").evaluateAll((items) => items.map((item) => item.getAttribute("href")));
  await page.getByRole("button", { name: "Imperial" }).click();
  await expect(tags.first()).toHaveText("1.13 lb");
  expect(await page.locator(".line .litres").allTextContents()).toEqual(volumes);
  expect(await page.locator(".line a").evaluateAll((items) => items.map((item) => item.getAttribute("href")))).toEqual(
    links,
  );
  expect(
    await page
      .locator(".line .dn .tag")
      .first()
      .evaluate((node) => node.getAnimations().length),
  ).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  const axe = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"])
    .analyze();
  expect(axe.violations).toEqual([]);
  await page.getByRole("navigation", { name: "Site" }).getByRole("link", { name: "Learn" }).click();
  await expect(page.getByRole("heading", { name: "Learn" })).toBeVisible();
  await expect(page.locator(".foot-i")).toBeVisible();
  await expect(page.locator(".foot-m")).toBeHidden();
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(3);
});

test.describe("home with scripts off", () => {
  test.use({ javaScriptEnabled: false });

  test("keeps the drawings, links and metric weights", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".line .up svg")).toHaveCount(9);
    await expect(page.locator(".line .tag").first()).toHaveText("520 g");
    await expect(page.getByRole("link", { name: "All bags", exact: true })).toHaveAttribute("href", "/bags");
    await expect(page.getByRole("link", { name: "Fabric guide" })).toHaveAttribute("href", "/fabrics");
    const version = page.locator('.line a[href^="/bags/ctactical-ct21-lite#v-"]');
    await expect(version).toHaveAttribute("href", "/bags/ctactical-ct21-lite#v-ct21-lite-ultra200x");
    await version.click();
    await expect(page.locator("#v-ct21-lite-ultra200x")).toBeVisible();
  });
});

test("the home units switch keeps its pressed mark and focus ring in forced colours", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");
  const metric = page.getByRole("button", { name: "Metric" });
  await expect(metric).toBeVisible();
  await page.keyboard.press("Tab");
  await metric.focus();
  await expect(metric).toBeFocused();
  await expect(metric).toHaveAttribute("aria-pressed", "true");
  await expect(metric).toHaveCSS("forced-color-adjust", "none");
  await expect(metric).toHaveCSS("box-shadow", /inset/);
  await expect(metric).toHaveCSS("outline-width", "2px");
});

test.describe("the Learn footer in a US time zone", () => {
  test.use({ timezoneId: "America/New_York" });

  test("uses the local default until the reader chooses units", async ({ page }) => {
    await page.goto("/learn");
    await expect(page.getByRole("button", { name: /Theme:/ })).toBeVisible();
    await expect(page.locator(".foot-i")).toBeVisible();
    await page.evaluate(() => localStorage.setItem("cj-units", "metric"));
    await page.reload();
    await expect(page.getByRole("button", { name: /Theme:/ })).toBeVisible();
    await expect(page.locator(".foot-m")).toBeVisible();
    await expect(page.locator(".foot-i")).toBeHidden();
  });
});
