import AxeBuilder from "@axe-core/playwright";
import type { Locator } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { formatGrams } from "../apps/web/src/format.ts";
import { bagPath, versionPath } from "../apps/web/src/routes.ts";
import { exportedModels } from "./drawing-catalogue.ts";

async function metricWeight(tag: Locator): Promise<string> {
  const href = await tag.locator("xpath=ancestor::a").getAttribute("href");
  for (const model of exportedModels()) {
    const build = model.builds.find(
      (b) => href === (model.builds.length > 1 ? versionPath(model.slug, b.slug) : bagPath(model.slug)),
    );
    if (build) return formatGrams(build.weightGrams);
  }
  throw new Error(`No exported build for ${href}`);
}

test("the home headline keeps whole words at 1280 px with text at 200%", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  await page.goto("/");
  await page.evaluate(() => document.fonts.load("850 128px Archivo"));
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const split = await page.locator("h1").evaluate((heading) => {
    const node = heading.firstChild as Text;
    const range = document.createRange();
    return [...node.data.matchAll(/\S+/g)].flatMap((word) => {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      return range.getClientRects().length === 1 ? [] : [word[0]];
    });
  });
  expect(split).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1280);
});

for (const [width, text, across] of [
  [320, 16, 3],
  [390, 16, 3],
  [768, 16, 3],
  [1024, 16, 3],
  [1280, 16, 4],
  [320, 32, 1],
  [390, 32, 1],
  [599, 32, 2],
  [1280, 32, 3],
] as const)
  test(`the home counts stand ${across} across at ${width} px with ${text} px text, names whole`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: text } });
    await page.goto("/");
    await page.evaluate(() => document.fonts.load("850 128px Archivo"));
    await page.reload();
    const total = await page.locator(".counts li").count();
    expect(total).toBeGreaterThan(across);
    const { rows, names } = await page.locator(".counts").evaluate((list) => {
      const rows = new Map<number, string[]>();
      for (const item of list.children) {
        const top = Math.round(item.getBoundingClientRect().top);
        rows.set(top, [...(rows.get(top) ?? []), getComputedStyle(item).borderLeftWidth]);
      }
      const names = [...list.querySelectorAll("span")].map((name) => ({
        lines: name.getClientRects().length,
        right: name.getBoundingClientRect().right,
      }));
      return { rows: [...rows.values()], names };
    });
    // A divider stands between two numbers, never at the start of a row. Only the last row may be short.
    const dividers = Array.from({ length: total }, (_, index) => (index % across ? "1px" : "0px"));
    expect(rows).toEqual(
      Array.from({ length: Math.ceil(total / across) }, (_, row) => dividers.slice(row * across, (row + 1) * across)),
    );
    const room = await page.locator(".hero h1").evaluate((h1) => h1.getBoundingClientRect().right);
    for (const { lines, right } of names) {
      expect(lines).toBe(1);
      expect(right).toBeLessThanOrEqual(room);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

// 360 px is the first width with the larger numbers, which need all of it.
for (const width of [320, 346, 359, 360, 390])
  test(`the home counts have room for three digits each at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.load("850 128px Archivo"));
    await page.reload();
    const { room, right, lefts } = await page.locator(".counts").evaluate((list) => {
      for (const number of list.querySelectorAll("b")) number.textContent = "888";
      const ends = [...list.querySelectorAll("b, span")].map((text) => {
        const range = document.createRange();
        range.selectNodeContents(text);
        return range.getBoundingClientRect().right;
      });
      return {
        room: document.querySelector(".hero h1")?.getBoundingClientRect().right,
        right: Math.max(...ends),
        lefts: new Set([...list.children].map((item) => Math.round(item.getBoundingClientRect().left))).size,
      };
    });
    expect(lefts).toBe(3);
    expect(right).toBeLessThanOrEqual(room ?? 0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  });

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
  const tags = page.locator(".line .tag [data-i]");
  await expect(tags.first()).toHaveText(await metricWeight(tags.first()));
  const imperialWeight = (await tags.first().getAttribute("data-i")) ?? "";
  expect(imperialWeight).toMatch(/\d/);
  const volumes = await page.locator(".line .litres").allTextContents();
  const links = await page.locator(".line a").evaluateAll((items) => items.map((item) => item.getAttribute("href")));
  await page.getByRole("button", { name: "Imperial" }).click();
  await expect(tags.first()).toHaveText(imperialWeight);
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
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(12);
});

test.describe("home with scripts off", () => {
  test.use({ javaScriptEnabled: false });

  test("keeps the drawings, links and metric weights", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".line .up svg")).toHaveCount(9);
    const weight = page.locator(".line .tag [data-i]").first();
    await expect(weight).toHaveText(await metricWeight(weight));
    await expect(page.getByRole("link", { name: "Backpacks, lightest first" })).toHaveAttribute("href", "/backpacks");
    await expect(page.getByRole("link", { name: /^\d+ All bags$/ })).toHaveAttribute("href", "/bags");
    await expect(page.getByRole("link", { name: "Fabric guide" })).toHaveAttribute("href", "/fabrics");
    const version = page.locator('.line a[href*="#v-"]').first();
    const href = await version.getAttribute("href");
    expect(href).toMatch(/^\/bags\/[a-z0-9-]+#v-[a-z0-9-]+$/);
    const id = href?.split("#")[1] ?? "";
    await version.click();
    await expect(page.locator(`#${id}`)).toBeVisible();
  });
});

test("the home weights start still, come to rest in place and stay put for reduced motion", async ({ page }) => {
  // How far every weight hangs below its bag at a moment of the page's animations. Read from the box it hangs in, since
  // the captions above can change height between two readings.
  const tops = (ms: number) =>
    page.evaluate((at) => {
      for (const animation of document.getAnimations()) {
        animation.pause();
        animation.currentTime = at;
      }
      return [...document.querySelectorAll(".line .dn")].map(
        (box) =>
          (box.querySelector(".tag")?.getBoundingClientRect().top ?? Number.NaN) - box.getBoundingClientRect().top,
      );
    }, ms);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const rest = await tops(0);
  expect(rest).toHaveLength(9);
  expect(await tops(300)).toEqual(rest);

  // Starts the weights on a loaded page, so none can finish before it is read.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const start = await tops(0);
  start.forEach((top, i) => {
    expect(top).toBeLessThan(rest[i] ?? 0);
  });
  // A first frame painted this late still shows the start.
  expect(await tops(100)).toEqual(start);
  expect(await tops(1000)).toEqual(rest);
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

test("forced colours hide the label when the home drawing ruler lines are absent", async ({ page }) => {
  await page.goto("/");
  const ruler = page.locator(".line .up").first();
  expect(await ruler.evaluate((node) => getComputedStyle(node, "::before").content)).toContain("60 cm");
  await page.emulateMedia({ forcedColors: "active" });
  expect(await ruler.evaluate((node) => getComputedStyle(node, "::before").display)).toBe("none");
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
