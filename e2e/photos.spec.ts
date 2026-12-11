import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { DRAWINGS } from "../apps/web/src/drawings.ts";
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
  await expect(dialog.locator(".viewer-count")).toHaveText("5 of 12");
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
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

test("trimmed phone photos select their painted resolution at DPR 3", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 600, height: 900 }, deviceScaleFactor: 3 });
  try {
    const page = await context.newPage();
    await syntheticGallery(page, "aer-city-pack-2", { left: 350, right: 349 });
    await gotoReady(page, PHOTO_PAGE);
    const image = page.locator(".media li img").first();
    await image.evaluate((el: HTMLImageElement) => el.decode());
    expect(await image.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(/1000\.(avif|webp)$/);
  } finally {
    await context.close();
  }
});

test("every live bag keeps labels and dimensions eight pixels inside the drawing area", async ({ page }) => {
  test.setTimeout(120_000);
  const slugs = Object.keys(DRAWINGS);
  expect(slugs).toHaveLength(18);
  for (const slug of slugs) {
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, `/bags/${slug}`);
      for (const checked of [false, true]) {
        await page.getByRole("checkbox", { name: /Back & ¾ views/ }).setChecked(checked);
        const clearances = await page.locator("div.card .draw").evaluate((el) => {
          const panel = el.getBoundingClientRect();
          const caption = el.querySelector(".fig-cap");
          if (!caption) throw new Error("Missing drawing caption");
          const bottom = caption.getBoundingClientRect().top;
          return [...el.querySelectorAll(".dviews .vlab, .dviews .dim")]
            .filter((part) => part.checkVisibility())
            .map((part) => {
              const b = part.getBoundingClientRect();
              return {
                text: part.textContent,
                left: b.left - panel.left,
                right: panel.right - b.right,
                top: b.top - panel.top,
                bottom: bottom - b.bottom,
              };
            });
        });
        expect(clearances.length).toBeGreaterThan(0);
        for (const part of clearances) {
          for (const edge of ["left", "right", "top", "bottom"] as const) {
            expect(part[edge], `${slug} ${width} ${checked} ${part.text} ${edge}`).toBeGreaterThanOrEqual(8);
          }
        }
      }
    }
  }
});

test("maximum captions reflow at 200 percent text with reachable credits", async ({ page, context }) => {
  await syntheticGallery(page);
  await page.setViewportSize({ width: 320, height: 640 });
  const session = await context.newCDPSession(page);
  await session.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 26 } });
  await gotoReady(page, PHOTO_PAGE);
  expect(await page.locator("html").evaluate((el) => getComputedStyle(el).fontSize)).toBe("32px");
  const caption = "Synthetic pack pocket. ".repeat(22).slice(0, 483);
  const opening = page.locator(".media li a[data-viewer]").first();
  await opening.evaluate((el, text) => {
    (el as HTMLElement).dataset.caption = text;
  }, caption);
  await opening.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".viewer-count")).toHaveText("5 of 12");
  await expect(dialog.getByRole("status")).toContainText(caption);
  await expect(dialog.getByRole("status")).toHaveClass("sr-only");
  const current = dialog.locator("li:not([inert])");
  const strip = await dialog.locator("ul").boundingBox();
  if (!strip) throw new Error("Missing viewer strip");
  for (const element of [current.locator("img"), current.locator("figcaption")]) {
    const bounds = await element.boundingBox();
    if (!bounds) throw new Error("Missing current image or caption");
    expect(bounds.height).toBeGreaterThan(0);
    expect(bounds.y).toBeGreaterThanOrEqual(strip.y);
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(strip.y + strip.height + 1);
  }
  const credit = current.getByRole("link");
  await credit.focus();
  await expect(credit).toBeInViewport();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("non-bag pages carry no gallery or viewer CSS", async ({ page }) => {
  for (const path of ["/bags", "/uhmwpe-backpacks", "/about", "/fabrics/ultra"]) {
    await gotoReady(page, path);
    const css = await page.locator("style").allTextContents();
    expect(css.join(""), path).not.toMatch(/\.viewer|\.media-col|\.photo-caption/);
  }
});
