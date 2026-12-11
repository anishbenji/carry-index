import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { PHOTO_PAGE, syntheticGallery } from "./photos-fixture.ts";
import { gotoReady, watch } from "./ready.ts";

test("gallery keeps its space and captions, opens ordered slides and restores keyboard focus", async ({ page }) => {
  const problems = await watch(page);
  await page.addInitScript(() => {
    let cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) cls += shift.value;
      }
      document.documentElement.dataset.galleryCls = String(cls);
    }).observe({ type: "layout-shift", buffered: true });
  });
  await syntheticGallery(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoReady(page, PHOTO_PAGE);
  const media = page.locator(".media");
  expect(await page.evaluate(() => Number(document.documentElement.dataset.galleryCls ?? 0))).toBe(0);
  const height = await media.evaluate((el) => el.getBoundingClientRect().height);
  await page.getByRole("checkbox", { name: /Back & ¾ views/ }).check();
  expect(await media.evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(height, 1);
  const opening = page.locator(".media li a[data-viewer]").first();
  await opening.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.locator("ul").evaluate((el) => getComputedStyle(el).scrollBehavior)).toBe("auto");
  const viewerBox = await dialog.boundingBox();
  expect(viewerBox?.x).toBe(0);
  expect(viewerBox?.y).toBe(0);
  expect(viewerBox?.width).toBe(page.viewportSize()?.width);
  expect(viewerBox?.height).toBe(page.viewportSize()?.height);
  await expect(dialog.getByRole("status")).toContainText("5 of 12");
  await expect(dialog.locator("li:not([inert]) a")).toHaveAttribute("href", "https://example.org/review");
  await dialog.locator("li:not([inert]) a").focus();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("status")).toContainText("6 of 12");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("status")).toContainText("7 of 12");
  await page.keyboard.press("Home");
  await expect(dialog.getByRole("status")).toContainText("1 of 12");
  await page.keyboard.press("End");
  await expect(dialog.getByRole("status")).toContainText("12 of 12");
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(opening).toBeFocused();
  await opening.click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(opening).toBeFocused();
  expect(problems).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("320–430 px drawing pairs and their dimension lines fit, with no switch height change", async ({ page }) => {
  for (const path of ["/bags/ula-cicada-22l", "/bags/tortuga-superlite-backpack", "/bags/ula-dragonfly-30l"]) {
    for (const width of [320, 349, 350, 379, 380, 390, 409, 410, 430]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, path);
      const draw = page.locator("div.card .draw");
      const before = await draw.boundingBox();
      for (const checked of [false, true]) {
        await page.getByRole("checkbox", { name: /Back & ¾ views/ }).setChecked(checked);
        const box = await draw.boundingBox();
        expect(box?.height).toBeCloseTo(before?.height ?? 0, 1);
        const bounds = await draw.locator(".dviews:visible img, .dviews:visible .dim").evaluateAll((els) =>
          els.map((el) => {
            const b = el.getBoundingClientRect();
            return { left: b.left, right: b.right };
          }),
        );
        for (const b of bounds) {
          expect(b.left).toBeGreaterThanOrEqual((box?.x ?? 0) - 1);
          expect(b.right).toBeLessThanOrEqual((box?.x ?? 0) + (box?.width ?? 0) + 1);
        }
      }
    }
  }
});

test("photos remain plain links without script and all photos are available", async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 1280, height: 900 },
    colorScheme: testInfo.project.use.colorScheme ?? "light",
  });
  const page = await context.newPage();
  await syntheticGallery(page);
  await page.goto(PHOTO_PAGE);
  await expect(page.locator(".media li:visible")).toHaveCount(4);
  await page.getByRole("checkbox", { name: "All photos", exact: true }).check();
  await expect(page.locator(".media li:visible")).toHaveCount(8);
  await page.locator(".media li a[data-viewer]").first().click();
  await expect(page).toHaveURL(/\/photos\//);
  await context.close();
});

for (const slug of ["ula-cicada-22l", "tortuga-superlite-backpack", "ula-dragonfly-30l"]) {
  test(`the narrower gallery drawing panel fits ${slug} on phones`, async ({ page }) => {
    await syntheticGallery(page, slug);
    for (const width of [320, 350, 380, 390, 410, 430]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, PHOTO_PAGE);
      const draw = page.locator(".media .draw");
      const initial = await draw.boundingBox();
      for (const checked of [false, true]) {
        await page.getByRole("checkbox", { name: /Back & ¾ views/ }).setChecked(checked);
        const bounds = await draw.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return {
            height: box.height,
            parts: [...el.querySelectorAll(".dviews img, .dviews .dim")]
              .filter((part) => part.checkVisibility())
              .map((part) => {
                const b = part.getBoundingClientRect();
                return { left: b.left - box.left, right: box.right - b.right };
              }),
          };
        });
        expect(bounds.height).toBeCloseTo(initial?.height ?? 0, 1);
        for (const part of bounds.parts) {
          expect(part.left).toBeGreaterThanOrEqual(-1);
          expect(part.right).toBeGreaterThanOrEqual(-1);
        }
      }
    }
  });
}

test("long gallery descriptions keep the photo and current credit inside the viewer", async ({ page }) => {
  await syntheticGallery(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoReady(page, PHOTO_PAGE);
  const opening = page.locator(".media li a[data-viewer]").first();
  await opening.evaluate((el) => {
    (el as HTMLElement).dataset.caption = "Synthetic pack and its pockets. ".repeat(14).trim();
  });
  await opening.click();
  const strip = await page.locator(".viewer ul").boundingBox();
  const current = page.locator(".viewer li:not([inert])");
  for (const element of [current.locator("img"), current.locator("figcaption")]) {
    const bounds = await element.boundingBox();
    expect(bounds?.y).toBeGreaterThanOrEqual(strip?.y ?? 0);
    expect((bounds?.y ?? 0) + (bounds?.height ?? 0)).toBeLessThanOrEqual((strip?.y ?? 0) + (strip?.height ?? 0) + 1);
  }
});

test("photo-free desktop sketches stay at the top of their column", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoReady(page, "/bags/ula-cicada-22l");
  const draw = page.locator("div.card .draw");
  const panel = await draw.boundingBox();
  const views = await draw.locator(".v-fs").boundingBox();
  const caption = await draw.locator(".fig-cap").boundingBox();
  expect(views?.y).toBeLessThanOrEqual((panel?.y ?? 0) + 2);
  expect(caption?.y).toBeLessThanOrEqual((panel?.y ?? 0) + 300);
});
