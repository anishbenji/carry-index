import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { bagLayout } from "../apps/web/src/drawing-scale.ts";
import { BODY_BOXES, BODY_CENTRES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { curlyQuotes } from "../apps/web/src/markdown.ts";
import {
  approvedViews,
  bagOfSet,
  drawingFrames,
  exportedDrawingSets,
  exportedModels,
  framedShare,
  recordedViews,
  setDrawings,
  setPanel,
} from "./drawing-catalogue.ts";
import { drawingPaint, paintedPixel } from "./drawing-paint.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { PHOTO_PAGE, syntheticGallery } from "./photos-fixture.ts";
import { gotoReady, oneColumn, watch } from "./ready.ts";
import { sizeOfSet, TILTED, tiltedLines } from "./tilted-lines.ts";

const KEY_BREAKPOINTS = new Set([320, 390, 1280]);

async function openAtWidth(page: Page, path: string, width: number, height = 900) {
  await page.setViewportSize({ width, height });
  if (KEY_BREAKPOINTS.has(width)) {
    await gotoReady(page, path);
  } else {
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
}

async function observeGalleryShifts(page: Page) {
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
}

test("gallery keeps its space and captions, opens ordered slides and restores keyboard focus", async ({ page }) => {
  const problems = await watch(page);
  await observeGalleryShifts(page);
  await syntheticGallery(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoReady(page, PHOTO_PAGE);
  const media = page.locator(".media");
  expect(await page.evaluate(() => Number(document.documentElement.dataset.galleryCls ?? 0))).toBe(0);
  const height = await media.evaluate((el) => el.getBoundingClientRect().height);
  if (oneColumn(page)) {
    await page.getByRole("checkbox", { name: /Back & ¾ views/ }).check();
    expect(await media.evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(height, 1);
  }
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
  await expect(page.locator(".media li a[data-viewer]").last()).toBeFocused();
  await opening.click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(opening).toBeFocused();
  expect(problems).toEqual([]);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("320–430 px drawing pairs and their dimension lines fit, with no switch height change", {
  tag: "@phone-light",
}, async ({ page }) => {
  for (const path of ["/bags/ula-cicada-22l", "/bags/tortuga-superlite-backpack", "/bags/ula-dragonfly-30l"]) {
    for (const width of [320, 349, 350, 379, 380, 390, 409, 410, 430]) {
      await openAtWidth(page, path, width);
      const draw = page.locator("div.card .draw");
      const toggle = page.getByRole("checkbox", { name: /Back & ¾ views/ });
      await toggle.setChecked(false);
      const before = await draw.boundingBox();
      for (const checked of [false, true]) {
        await toggle.setChecked(checked);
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

test(
  "photos remain plain links without script and all photos are available",
  { tag: "@once" },
  async ({ browser }, testInfo) => {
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
  },
);

/** The least room a live bag may leave beside either end of a width or depth line (`bagLayout` counts some). */
const LINE_ROOM = 3;

async function checkLabelClearance(draw: Locator, key: string, context: string) {
  const clearances = await draw.evaluate((el) => {
    const panel = el.getBoundingClientRect();
    const caption = el.querySelector(".fig-cap");
    if (!caption) throw new Error("Missing drawing caption");
    const bar = caption.getBoundingClientRect().top;
    return [...el.querySelectorAll(".dviews .vlab, .dviews .dim")]
      .filter((part) => part.checkVisibility())
      .map((part) => {
        const b = part.getBoundingClientRect();
        const bottom = Math.min(bar, part.closest(".dviews")?.getBoundingClientRect().bottom ?? bar);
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
      expect(part[edge], `${context} ${part.text} ${edge}`).toBeGreaterThanOrEqual(8);
    }
  }
  // A width or depth line is drawn to scale and can be wider than its `.dw`; a height line is its `.dh`, checked above.
  const views = await draw.evaluate((el) => {
    const panel = el.getBoundingClientRect();
    const shown = (part: Element) => part.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    return [...el.querySelectorAll(".dviews .vw")].flatMap((view) => {
      const image = view.querySelector("img");
      if (!image || !shown(image)) return [];
      const lines = [...view.querySelectorAll(".dw span svg")].filter(shown).map((svg) => {
        const line = svg.getBoundingClientRect();
        return { width: line.width, left: line.left - panel.left, right: panel.right - line.right };
      });
      return [{ name: /-sketch-(\w+)\.svg/.exec(image.src)?.[1], lines }];
    });
  });
  const sized = bagOfSet(key).builds.every((build) => build.dimensionsMm);
  expect(sized, `${context}: a published width and depth`).toBe(true);
  expect(views.length, context).toBeGreaterThan(0);
  for (const { name, lines } of views) {
    // No published length fits the ¾ view, and a tilted bag's height line is drawn like its width line.
    const expected = name === "iso" ? 0 : name && TILTED[key]?.[name] ? 2 : 1;
    expect(lines, `${context} ${name}: lines drawn`).toHaveLength(expected);
    for (const line of lines) {
      expect(line.width, `${context} ${name} line`).toBeGreaterThan(0);
      for (const edge of ["left", "right"] as const) {
        expect(line[edge], `${context} ${name} line ${edge}`).toBeGreaterThanOrEqual(LINE_ROOM);
      }
    }
  }
}

for (const slug of ["ula-cicada-22l", "tortuga-superlite-backpack", "ula-dragonfly-30l"]) {
  test(`the narrower gallery drawing panel fits ${slug} on phones`, { tag: "@phone-light" }, async ({ page }) => {
    await syntheticGallery(page, slug);
    for (const width of [320, 350, 380, 390, 410, 430]) {
      await openAtWidth(page, PHOTO_PAGE, width);
      const draw = page.locator(".media .draw");
      const switchViews = page.getByRole("checkbox", { name: /Back & ¾ views/ });
      await switchViews.check();
      await expect
        .poll(() =>
          draw.locator("img").evaluateAll((all) => all.every((el) => (el as HTMLImageElement).naturalWidth > 0)),
        )
        .toBe(true);
      await switchViews.uncheck();
      const initial = await draw.boundingBox();
      for (const checked of [false, true]) {
        await switchViews.setChecked(checked);
        await checkLabelClearance(draw, slug, `${slug} ${width} ${checked}`);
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
          expect(part.right, `${slug} ${width} ${checked}`).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });
}

test("long gallery descriptions keep the photo and current credit inside the viewer", { tag: "@phone-light" }, async ({
  page,
}) => {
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

test("photo-free desktop sketches stay at the top of their column", { tag: "@once" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const bag = exportedModels().find(
    (model) =>
      model.category === "backpack" &&
      !model.photos?.length &&
      !setPanel(model.slug) &&
      approvedViews(model.slug).length === 4,
  );
  if (!bag) throw new Error("No backpack has four approved drawings and no photos");
  await gotoReady(page, `/bags/${bag.slug}`);
  await expect(page.locator(".media-col"), `${bag.slug} has no photos`).toHaveCount(0);
  const draw = page.locator("div.card .draw");
  const panel = await draw.boundingBox();
  const views = await draw.locator(".v-fs").boundingBox();
  const back = await draw.locator(".v-bi").boundingBox();
  // The four views share the first caption; each open view, or else the packed one, has its own below them.
  const count = (view: string) => bag.drawings.filter((drawing) => drawing.view === view).length;
  const captions = draw.locator(".fig-cap");
  await expect(captions, `${bag.slug}'s captions`).toHaveCount(1 + (count("open") || count("packed")));
  const caption = await captions.first().boundingBox();
  expect(views?.y).toBeLessThanOrEqual((panel?.y ?? 0) + 2);
  expect(back?.y).toBeLessThanOrEqual((panel?.y ?? 0) + 300);
  expect(caption?.y).toBeLessThanOrEqual((back?.y ?? 0) + 300);
});

test("trimmed phone photos select their painted resolution at DPR 3", { tag: "@phone-light" }, async ({ browser }) => {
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

// Each group starts at a width that opens the page; the widths after it only resize it. Separate tests share the
// workers, so none nears its time limit as bags are added; the number of thirds is fixed
// because e2e/once.json lists every title.
const DRAWN = Object.entries(DRAWINGS);
const THIRDS = [0, 1, 2];
const LABEL_WIDTHS = [[320, 360, 380], [390, 430], [1280]];
for (const { widths, third } of LABEL_WIDTHS.flatMap((widths) => THIRDS.map((third) => ({ widths, third })))) {
  const title = `every live bag keeps labels and dimensions eight pixels inside the drawing area at ${widths.join(", ")}px`;
  test(`${title}, third ${third + 1}`, { tag: "@once" }, async ({ page }) => {
    test.setTimeout(120_000);
    for (const [key, code] of DRAWN.filter((_, index) => index % THIRDS.length === third)) {
      const noSide = BODY_CENTRES[code]?.side === null;
      const measured = BODY_BOXES[code]?.back ? "back" : noSide ? "front" : "side";
      const body = BODY_BOXES[code]?.[measured];
      if (!body) throw Error(`${key}: no body box`);
      const { whole, trim } = drawingFrames(code, measured);
      const { slug } = bagOfSet(key);
      const recorded = recordedViews(key);
      const scaled = recorded.length;
      const unscaled = setDrawings(key).length - scaled;
      const set = exportedDrawingSets()[key];
      const { wide } = bagLayout(set, true);
      // A wide bag's back stands beside its side, so its second pair is the ¾ alone (D395), as for a bag without a back.
      const behind = recorded.filter((view) => view === "iso" || (view === "back" && !wide));
      const second = behind.length;
      const switchName = second > 1 ? /^Back & ¾ views/ : behind[0] === "back" ? /^Back view/ : /^¾ view/;
      for (const width of widths) {
        await openAtWidth(page, setPath(key), width);
        const draw = await showSet(page, key);
        const switched = oneColumn(page) && second > 0;
        const first = switched ? scaled - second : scaled;
        const context = `${key} ${width}`;
        await expect(page.locator("div.card .vsw:visible"), context).toHaveCount(switched ? 1 : 0);
        const scales: number[] = [];
        const heights: number[] = [];
        const rulers: number[] = [];
        const captions: number[] = [];
        for (const checked of switched ? [false, true] : [false]) {
          if (switched) await page.getByRole("checkbox", { name: switchName }).setChecked(checked);
          const images = draw.locator(".dviews img:visible");
          await expect(page.locator("div.card :is(.draw,.unscaled-panel) img:visible"), context).toHaveCount(
            (checked ? second : first) + unscaled,
          );
          await images.evaluateAll((els) => Promise.all(els.map((el) => (el as HTMLImageElement).decode())));
          await checkLabelClearance(draw, key, `${context} ${checked}`);
          const cropped = await images.evaluateAll((els) =>
            els.flatMap((img) =>
              getComputedStyle(img).objectFit === "contain"
                ? []
                : /-sketch-(\w+)\.svg/.exec((img as HTMLImageElement).src)?.[1],
            ),
          );
          expect(cropped, `${context}: no view is cut`).toEqual([]);
          rulers.push(
            ...(await draw
              .locator(".dviews .dh:visible > span")
              .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height))),
          );
          heights.push(await draw.evaluate((el) => el.getBoundingClientRect().height));
          captions.push(
            await draw.evaluate(
              (el) => (el.querySelector(".fig-cap")?.getBoundingClientRect().top ?? 0) - el.getBoundingClientRect().top,
            ),
          );
          scales.push(
            ...(await images.evaluateAll((els) =>
              els.map((img) => img.getBoundingClientRect().width / Number(img.getAttribute("width"))),
            )),
          );
        }
        if (wide && switched) await page.getByRole("checkbox", { name: /^¾ view/ }).setChecked(false);
        if (switched) {
          expect(heights[1], context).toBe(heights[0]);
          expect(captions[1], context).toBe(captions[0]);
        }
        expect(scales, context).toHaveLength(scaled);
        const measured = recorded.includes("iso") ? scales.slice(0, -1) : scales;
        expect(Math.max(...measured) / Math.min(...measured) - 1, context).toBeLessThan(0.015);
        if (!recorded.includes("back")) {
          expect(rulers, `${context}: one height line`).toHaveLength(1);
          if (!recorded.includes("iso")) continue;
          const iso = await draw.locator(".v-bi").evaluate((pair) => {
            const image = pair.querySelector("img")?.getBoundingClientRect();
            const label = pair.querySelector(".vlab")?.getBoundingClientRect();
            const panel = pair.closest(".draw")?.getBoundingClientRect();
            if (!image || !label || !panel) throw Error("Missing ¾ view");
            return { height: image.height, gap: label.top - image.bottom, right: panel.right - image.right };
          });
          expect(iso.gap, `${context}: ¾ label clear of its drawing`).toBeGreaterThanOrEqual(0);
          if (wide) continue;
          if (width < 900) expect(iso.right, context).toBeGreaterThanOrEqual(8);
          // As tall as the front with a back row's gap, width line and label under it: 28 px, each in its committed frame.
          if (switched) await page.getByRole("checkbox", { name: /^¾ view/ }).setChecked(false);
          const front = await draw.locator(".v-fs img").first().boundingBox();
          const target = (front?.height ?? 0) * framedShare(set?.front) + 28 * (scales[0] ?? 0);
          const height = iso.height * framedShare(set?.iso);
          expect(Math.abs(height - target), `${context}: ¾ beside the front`).toBeLessThanOrEqual(2);
          continue;
        }
        // Bounds of a turned line hold more than the line, so true-length-lines.spec.ts measures a tilted bag's.
        if (BODY_BOXES[code]?.back?.[3] !== undefined) {
          expect(wide, `${context}: no ¾ view beside the back`).toBe(true);
          await expect(draw.locator(".tilt-line .dim:visible"), context).toHaveCount(4);
          const turned = await page.evaluate(tiltedLines, {
            bodies: { [slug]: TILTED[key] ?? {} },
            sizes: { [slug]: sizeOfSet(key) },
          });
          expect(
            turned.map(({ view, inked, touching }) => ({ view, inked, touching })),
            `${context}: size labels clear of the bag`,
          ).toEqual(["front", "back"].map((view) => ({ view, inked: 0, touching: 0 })));
          continue;
        }
        const back = draw.locator(wide ? ".v-fs > .vw:has(.dh) ~ .vw:has(.dh)" : ".v-bi");
        expect(await back.locator(".dim:visible").count(), context).toBe(2);
        expect(rulers.length, context).toBeGreaterThanOrEqual(2);
        expect(new Set(rulers).size, `${context}: every height line one length`).toBe(1);
        const result = await back.evaluate(
          (pair, base) => {
            const images = [...pair.querySelectorAll("img")].map((img) => img.getBoundingClientRect());
            const labels = [...pair.querySelectorAll(".dim, .vlab")].filter((el) => el.checkVisibility());
            const own = pair.matches(".vw") ? ":scope" : ".vw:first-of-type";
            const ruler = pair.querySelector(`${own} .dh > span`)?.getBoundingClientRect();
            const image = images[0];
            const width = pair.querySelector(`${own} .dw`)?.getBoundingClientRect();
            if (!ruler || !image || !width) throw Error("Missing back dimensions");
            const iso = images[1] ?? image;
            const style = getComputedStyle(pair);
            const zoom = image.width / Number(pair.querySelector("img")?.getAttribute("width"));
            const pads = [...pair.querySelectorAll(".pad")].map((pad) => pad.getBoundingClientRect().width);
            const room =
              pair.getBoundingClientRect().width -
              image.width -
              pads.reduce((sum, pad) => sum + pad, 0) -
              (parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) + parseFloat(style.columnGap)) * zoom;
            return {
              back: image.height,
              zoom,
              room: (room * iso.height) / iso.width,
              iso: iso.height,
              right: (pair.closest(".draw")?.getBoundingClientRect().right ?? 0) - iso.right,
              end: ruler.bottom - (image.top + base * image.height),
              overlaps: labels
                .filter((label) => {
                  const r = label.getBoundingClientRect();
                  return images.some(
                    (i) => r.left < i.right && r.right > i.left && r.top < i.bottom && r.bottom > i.top,
                  );
                })
                .map((label) => label.textContent),
            };
          },
          (body[1] - (trim[1] - whole[1])) / trim[3],
        );
        expect(result.overlaps, context).toEqual([]);
        expect(Math.abs(result.end), context).toBeLessThanOrEqual(1);
        if (!wide) {
          // The two-row ¾ stands as tall as the back's body with 28 px for the gap, width line and label under it, and
          // what a long strap takes, each in its committed frame; or as its share of the row allows.
          const framed = result.back * framedShare(set?.back);
          const hang = (framed / result.zoom) * (set?.back?.framed?.drop ?? 0);
          const under = 28 - hang + (hang > 14.8 ? Math.ceil(hang - 10) : 0);
          // The page draws a ¾ by its width, a whole number of px rounded up (`viewSize`), and its height follows.
          const px = result.zoom * ((set?.iso?.height ?? 1) / (set?.iso?.width ?? 1));
          const tall = Math.ceil((framed + under * result.zoom) / framedShare(set?.iso) / px) * px;
          if (recorded.includes("iso"))
            expect(Math.abs(result.iso - Math.min(tall, result.room)), context).toBeLessThanOrEqual(2);
          if (width < 900) expect(result.right, context).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });
}

test("a ¾ too wide for its desktop row yields, so the back's labels stay inside the drawing area", {
  tag: "@once",
}, async ({ page }) => {
  const sized = new Set(
    exportedModels().flatMap(({ slug, builds }) => (builds.every((build) => build.dimensionsMm) ? slug : [])),
  );
  const slug = Object.entries(exportedDrawingSets()).find(
    ([slug, set]) =>
      sized.has(slug) && !setPanel(slug) && set.back && !set.back.tilt && set.iso && !bagLayout(set, true).wide,
  )?.[0];
  if (!slug) throw new Error("No two-row bag with published dimensions has a back and a ¾");
  await openAtWidth(page, `/bags/${slug}`, 1280);
  const draw = page.locator("div.card .draw");
  const right = await draw.locator(".v-bi .vw:last-of-type img").evaluate((img: HTMLImageElement) => {
    img.width *= 2;
    img.height *= 2;
    return (img.closest(".draw")?.getBoundingClientRect().right ?? 0) - img.getBoundingClientRect().right;
  });
  expect(right, slug).toBeGreaterThanOrEqual(8);
  await checkLabelClearance(draw, slug, slug);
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

test("non-bag pages carry no gallery or viewer CSS", { tag: "@once" }, async ({ page }) => {
  for (const path of ["/bags", "/backpacks/uhmwpe", "/about", "/fabrics/ultra"]) {
    await gotoReady(page, path);
    const css = await page.locator("style").allTextContents();
    expect(css.join(""), path).not.toMatch(/\.viewer|\.media-col|\.photo-caption/);
  }
});

test("contrast themes preserve photos in the strip, grid and viewer", { tag: "@desktop" }, async ({ page }) => {
  await syntheticGallery(page);
  await page.emulateMedia({ forcedColors: "active" });
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoReady(page, PHOTO_PAGE);
    for (const theme of ["light", "dark"]) {
      await page.evaluate((theme) => {
        document.documentElement.dataset.theme = theme;
      }, theme);
      const image = page.locator(".media li img").first();
      expect(await image.evaluate((el) => getComputedStyle(el).mixBlendMode)).toBe("normal");
      await page.locator(".media li a[data-viewer]").first().click();
      expect(
        await page.locator(".viewer li:not([inert]) img").evaluate((el) => getComputedStyle(el).mixBlendMode),
      ).toBe("normal");
      await page.getByRole("button", { name: "Close", exact: true }).click();
      // Closing leaves the viewer's history entry a moment later; a page load before then is cancelled.
      await expect.poll(() => page.evaluate(() => window.navigation.canGoForward)).toBe(true);
    }
  }
});

test("viewer drawings follow the contrast palette despite either saved site theme", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await gotoReady(page, "/bags/ula-cicada-22l");
  for (const theme of ["light", "dark"]) {
    await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme;
    }, theme);
    await page.locator(".v-fs a[data-viewer]").first().click();
    await drawingPaint(page, page.locator(".viewer li:not([inert]) img"));
    await page.getByRole("button", { name: "Close", exact: true }).click();
  }
});

test("the viewer shows a drawing trimmed to its ink whole, unmoved and larger", { tag: "@light" }, async ({ page }) => {
  await gotoReady(page, "/bags/ula-cicada-22l");
  if (oneColumn(page)) await page.getByRole("checkbox", { name: /Back & ¾ views/ }).check();
  const back = page.locator(".v-bi a[data-viewer]").first();
  const small = await back.locator("img").boundingBox();
  await back.click();
  const image = page.locator(".viewer li:not([inert]) img");
  await expect(image).toBeInViewport({ ratio: 1 });
  const { trim } = drawingFrames(DRAWINGS["ula-cicada-22l"] as string, "back");
  const large = await image.evaluate(async (el: HTMLImageElement) => {
    await el.decode();
    const { translate, objectFit } = getComputedStyle(el);
    const { width, height } = el.getBoundingClientRect();
    return { translate, objectFit, width, height };
  });
  expect(large.translate).toBe("none");
  if (large.objectFit !== "contain") expect(large.width / large.height).toBeCloseTo(trim[2] / trim[3], 1);
  expect(large.height).toBeGreaterThan(small?.height ?? Number.POSITIVE_INFINITY);
});

const CAPTION_PARTS = 4;
for (let part = 1; part <= CAPTION_PARTS; part++) {
  test(`every live bag captions drawings by view without repeating its name (part ${part} of ${CAPTION_PARTS})`, {
    tag: "@once",
  }, async ({ page }) => {
    const bags = DRAWN.filter((_, index) => index % CAPTION_PARTS === part - 1);
    expect(bags.length).toBeGreaterThan(0);
    for (const [key] of bags) {
      await gotoReady(page, setPath(key));
      const draw = await showSet(page, key);
      const panel = setPanel(key);
      const named = panel ? `${panel.name} · ` : "";
      const name = (await page.locator("h1").textContent())?.trim();
      if (!name) throw new Error("Missing bag name");
      const opening = draw.locator("a[data-viewer]").first();
      await expect(opening.locator("img")).toHaveAttribute(
        "alt",
        new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      );
      const selected = page.locator(".bsw input:checked");
      const version = (await selected.count()) ? await selected.inputValue() : "1";
      const catalogue = bagOfSet(key).photos ?? [];
      const tiles = await page.locator(`.photos li[data-bp~="${version}"]`).evaluateAll((tiles) =>
        tiles.map((tile) => ({
          path: tile.querySelector("a")?.getAttribute("href"),
          caption: tile.querySelector("a")?.getAttribute("data-caption"),
          alt: tile.querySelector("img")?.alt,
          credit: tile.querySelector("[data-photo-credit]")?.textContent,
        })),
      );
      const photos = tiles.map((tile) => {
        const photo = catalogue.find((p) => p.paths.webp_large === tile.path);
        if (!photo || !tile.credit) throw new Error("Missing photo or credit");
        const caption = curlyQuotes(photo.viewer_caption);
        expect(tile.alt).toBe(curlyQuotes(photo.alt));
        expect(tile.caption).toBe(caption === tile.alt ? null : caption);
        return `${caption} · ${tile.credit}`;
      });
      await opening.click();
      await page.getByRole("dialog").waitFor();
      const captions = await page.locator(".viewer figcaption").allTextContents();
      const names: Record<string, string> = { front: "Front", side: "Side", back: "Back", iso: "¾" };
      const views = recordedViews(key).map((view) => names[view] ?? view);
      if (setDrawings(key).some((d) => d.view === "packed")) views.push("Packed");
      for (const drawing of setDrawings(key)) {
        if (drawing.view === "open" && drawing.label) views.push(drawing.label);
      }
      const expected = views.map((view) => named + view);
      expect(captions, key).toHaveLength(expected.length + photos.length);
      const drawings = captions.slice(0, expected.length);
      expect(drawings, key).toEqual(expected);
      for (const caption of drawings) expect(caption, key).not.toContain(name);
      expect(captions.slice(expected.length), key).toEqual(photos);
      await expect(page.locator(".viewer [role=status]")).toHaveText(
        `1 of ${expected.length + photos.length}: ${named}Front`,
      );
    }
  });
}

test("phone strip has no vertical scroll and contains its 44px drawing switch", { tag: "@phone-light" }, async ({
  page,
}) => {
  await syntheticGallery(page);
  for (const width of [320, 390, 430]) {
    await openAtWidth(page, PHOTO_PAGE, width);
    const bounds = await page.locator(".media").evaluate((el) => {
      const box = el.getBoundingClientRect();
      const input = el.querySelector(".vsw input")?.getBoundingClientRect();
      if (!input) throw new Error("Missing drawing switch");
      return {
        height: el.clientHeight,
        scroll: el.scrollHeight,
        bottom: box.bottom - input.bottom,
        left: input.left - box.left,
        right: box.right - input.right,
        width: input.width,
        targetHeight: input.height,
      };
    });
    expect(bounds.scroll).toBe(bounds.height);
    expect(bounds.bottom).toBeGreaterThanOrEqual(0);
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeGreaterThanOrEqual(0);
    expect(bounds.width).toBeGreaterThanOrEqual(43);
    expect(bounds.targetHeight).toBeGreaterThanOrEqual(43);
  }
});

test("a photo without a caption leaves no strip below it, and switching moves nothing", { tag: "@once" }, async ({
  page,
}) => {
  for (const labels of [[""], ["", "Light, Heavy · 36L shown"]]) {
    await syntheticGallery(page, "aer-city-pack-2", undefined, { labels, count: 4 });
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, PHOTO_PAGE);
      const tiles = await page.locator(".photos li").evaluateAll((all) =>
        all.map((tile) => {
          const box = tile.getBoundingClientRect();
          const image = tile.querySelector("img")?.getBoundingClientRect();
          const caption = [...tile.querySelectorAll(".photo-caption, .photo-caption > span")].filter((el) =>
            el.checkVisibility(),
          );
          if (!image) throw new Error("Missing photo");
          return {
            above: image.top - box.top,
            below: box.bottom - image.bottom,
            caption: caption.at(-1)?.textContent ?? null,
          };
        }),
      );
      expect(tiles).toHaveLength(4);
      for (const [i, tile] of tiles.entries()) {
        const context = `${labels.length} label(s), ${width}px, photo ${i + 1}`;
        const captioned = labels[i % labels.length] !== "";
        expect(tile.caption, context).toBe(captioned ? "36L shown" : null);
        expect(Math.abs(tile.above), context).toBeLessThanOrEqual(1);
        if (captioned || (width === 1280 && labels.length > 1)) expect(tile.below, context).toBeGreaterThan(30);
        else expect(Math.abs(tile.below), context).toBeLessThanOrEqual(1);
      }
      const below = () => page.locator(".gallery-credit").evaluate((el) => el.getBoundingClientRect().top + scrollY);
      const place = await below();
      await page.locator(".media").evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: "instant" }));
      expect(await below()).toBeCloseTo(place, 1);
      await page.locator(".media").evaluate((el) => el.scrollTo({ left: 0, behavior: "instant" }));
      if (oneColumn(page)) await page.getByRole("checkbox", { name: /Back & ¾ views/ }).check();
      expect(await below()).toBeCloseTo(place, 1);
    }
  }
});

test("fallback labels fit at normal and 200 percent text without ellipsis", { tag: "@phone-light" }, async ({
  page,
  context,
}) => {
  await syntheticGallery(
    page,
    "ula-cicada-22l",
    { left: 200, right: 210 },
    {
      withoutHas: true,
      labels: ["Muse EWP", "Light, Heavy · 36L shown"],
    },
  );
  const session = await context.newCDPSession(page);
  for (const size of [16, 32]) {
    await session.send("Page.setFontSizes", { fontSizes: { standard: size, fixed: size } });
    for (const width of [320, 390, 430]) {
      await openAtWidth(page, PHOTO_PAGE, width);
      const links = page.locator(".photos li > a");
      expect(await links.count()).toBeGreaterThan(0);
      for (const link of await links.all()) {
        const bounds = await link.evaluate((a) => ({
          link: a.getBoundingClientRect(),
          image: a.querySelector("img")?.getBoundingClientRect(),
          caption: a.querySelector(".photo-caption")?.getBoundingClientRect(),
        }));
        expect(bounds.link.top).toBe(bounds.image?.top);
        expect(bounds.image?.bottom).toBe(bounds.caption?.top);
        expect(bounds.link.bottom).toBe(bounds.caption?.bottom);
      }
      const labels = await page.locator(".photo-caption").evaluateAll((els) =>
        els.map((el) => ({
          width: el.clientWidth,
          scroll: el.scrollWidth,
          height: el.clientHeight,
          scrollHeight: el.scrollHeight,
          ellipsis: getComputedStyle(el).textOverflow,
        })),
      );
      for (const label of labels) {
        expect(label.scroll).toBeLessThanOrEqual(label.width);
        expect(label.scrollHeight).toBeLessThanOrEqual(label.height);
        expect(label.ellipsis).not.toBe("ellipsis");
      }
    }
  }
});

test("gallery tab stops follow scrolling and unsupported selectors hide the dead All photos button", {
  tag: "@once",
}, async ({ page }) => {
  await syntheticGallery(page, "aer-city-pack-2", undefined, { withoutHas: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoReady(page, PHOTO_PAGE);
  await expect(page.locator(".media")).not.toHaveAttribute("tabindex");
  await expect(page.locator(".media li:visible")).toHaveCount(8);
  await expect(page.locator(".morep")).not.toBeVisible();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.locator(".media")).toHaveAttribute("tabindex", "0");
});

test("four quick viewer arrows reach slide five and End announces only its destination", { tag: "@light" }, async ({
  page,
}) => {
  await syntheticGallery(page);
  await gotoReady(page, PHOTO_PAGE);
  await page.locator(".v-fs a[data-viewer]").first().click();
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator(".viewer-count")).toHaveText("5 of 12");
  await page.evaluate(() => {
    const status = document.querySelector(".viewer [role=status]");
    if (!status) throw Error("Missing status");
    (window as Window & { announcements?: string[] }).announcements = [];
    new MutationObserver(() => {
      (window as Window & { announcements?: string[] }).announcements?.push(status.textContent ?? "");
    }).observe(status, { childList: true });
  });
  await page.keyboard.press("End");
  await expect(page.locator(".viewer-count")).toHaveText("12 of 12");
  const messages = await page.evaluate(() => (window as Window & { announcements?: string[] }).announcements);
  expect(messages).toHaveLength(1);
  expect(messages?.[0]).toContain("12 of 12");
});

const photoLink = (page: Page, n: number) => page.locator(".photos a[data-viewer]").nth(n - 1);
const held = (page: Page) =>
  page.evaluate(() => ({ url: location.href, state: history.state, y: scrollY, length: history.length }));

test("Back closes only the viewer, and after any close one Back returns to the same place in the list", {
  tag: "@light",
}, async ({ page }) => {
  const problems = await watch(page);
  await syntheticGallery(page, "aer-city-pack-2", undefined, { splitVersions: true });
  await gotoReady(page, "/bags");
  const card = page.locator(`a[href="${PHOTO_PAGE}"]`).first();
  await card.scrollIntoViewIfNeeded();
  const listed = await page.evaluate(() => scrollY);
  await card.click();
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  await page.getByRole("radio", { name: "Heavy", exact: true }).check();
  const opening = page.locator(".photos li:visible a[data-viewer]").first();
  await opening.scrollIntoViewIfNeeded();
  const before = await held(page);
  const dialog = page.getByRole("dialog");

  await opening.click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).not.toBeVisible();
  await expect(opening).toBeFocused();
  await expect.poll(() => held(page)).toEqual({ ...before, length: before.length + 1 });
  await expect(page.getByRole("radio", { name: "Heavy", exact: true })).toBeChecked();

  await page.goForward();
  await expect(dialog).not.toBeVisible();
  await expect.poll(() => held(page)).toEqual({ ...before, length: before.length + 1 });
  await page.goBack();

  for (const close of ["Close", "Escape", "Close"]) {
    await opening.click();
    await expect(dialog).toBeVisible();
    const closed = page.evaluate(() => new Promise((done) => addEventListener("popstate", done, { once: true })));
    if (close === "Escape") await page.keyboard.press("Escape");
    else await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await closed;
    await expect(dialog).not.toBeVisible();
    await expect.poll(() => held(page)).toEqual({ ...before, length: before.length + 1 });
  }
  await page.goBack();
  await expect(page).toHaveURL(/\/bags$/);
  await expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - listed)).toBeLessThanOrEqual(2);
  expect(problems).toEqual([]);
});

test("closing returns to the last photo viewed, and the photo that was opened leaves the page still", {
  tag: "@light",
}, async ({ page }) => {
  await syntheticGallery(page);
  await gotoReady(page, PHOTO_PAGE);
  const dialog = page.getByRole("dialog");
  const places = () => page.evaluate(() => ({ y: scrollY, strip: document.querySelector(".media")?.scrollLeft }));
  const opening = photoLink(page, 1);
  await opening.scrollIntoViewIfNeeded();
  const still = await places();
  await opening.click();
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(opening).toBeFocused();
  expect(await places()).toEqual(still);

  for (const back of [true, false]) {
    await opening.click();
    await page.keyboard.press("End");
    await expect(dialog.locator(".viewer-count")).toHaveText("12 of 12");
    if (back) await page.goBack();
    else await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(photoLink(page, 8)).toBeFocused();
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await expect(photoLink(page, 8)).toBeInViewport({ ratio: 0.9 });
    await opening.scrollIntoViewIfNeeded();
  }

  await opening.click();
  await page.keyboard.press("Home");
  for (const n of [2, 3, 4]) {
    await page.keyboard.press("ArrowRight");
    await expect(dialog.locator(".viewer-count")).toHaveText(`${n} of 12`);
  }
  await page.goBack();
  const drawing = page.locator(".draw a[data-viewer]").nth(3);
  await expect(drawing).toBeFocused();
  await expect(drawing).toBeInViewport({ ratio: 0.9 });
});

test("version pills filter photos, credits and viewer, including a shared photo and an empty version", {
  tag: "@once",
}, async ({ page }) => {
  const model = await syntheticGallery(page, "aer-city-pack-2", undefined, { splitVersions: true });
  const requested: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/photos/")) requested.push(r.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoReady(page, PHOTO_PAGE);
  const visible = page.locator(".photos li:visible");
  await expect(visible).toHaveCount(4);
  expect(await page.locator(".gallery-credit > [data-bp]:visible > a").allTextContents()).toEqual([
    "Synthetic source 1",
    "Synthetic source 3",
    "Synthetic source 4",
    "Synthetic source 5",
  ]);
  await expect(page.locator(".gallery-credit")).toHaveText(
    "Photos: Synthetic source 1; Synthetic source 3; Synthetic source 4; Synthetic source 5",
    { useInnerText: true },
  );
  const creditGap = await page.locator(".gallery-credit").evaluate((el) => {
    const links = [...el.querySelectorAll("a")].filter((link) => link.checkVisibility());
    const first = links[0];
    const next = links[1];
    const separator = first?.parentElement?.querySelector("span");
    if (!first || !next || !separator) throw new Error("Missing credit separator");
    const range = document.createRange();
    range.selectNodeContents(separator);
    return (
      next.getBoundingClientRect().left - first.getBoundingClientRect().right - range.getBoundingClientRect().width
    );
  });
  expect(creditGap).toBeLessThanOrEqual(1);
  await expect(page.locator(".photo-label:visible")).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "All photos", exact: true })).toBeVisible();
  expect(requested.some((url) => /sample-(2|6|7|8)-/.test(url))).toBe(false);
  await page.getByRole("checkbox", { name: "All photos", exact: true }).check();
  await expect(visible).toHaveCount(6);
  await expect(page.locator(".gallery-credit")).toHaveText(
    "Photos: Synthetic source 1; Synthetic source 3; Synthetic source 4; Synthetic source 5; Synthetic source 7; Synthetic source 8",
    { useInnerText: true },
  );
  const place = await page
    .locator(".media-col")
    .evaluate((el) => ({ y: scrollY, height: el.getBoundingClientRect().height }));
  await page.getByRole("radio", { name: "Heavy", exact: true }).check();
  expect(Math.abs((await page.evaluate(() => scrollY)) - place.y)).toBeLessThanOrEqual(place.height);
  await expect(visible).toHaveCount(3);
  await expect(page.locator(".morep")).not.toBeVisible();
  await expect(visible.locator("img").first()).toHaveAttribute("alt", /Synthetic/);
  const heavy = await visible.locator("img").evaluateAll((els) => els.map((el) => el.getAttribute("alt")));
  expect(heavy).toEqual(["Synthetic pack, view 2", "Synthetic pack, view 3", "Synthetic pack, view 6"]);
  const credits = await page.locator(".gallery-credit > [data-bp]:visible > a").allTextContents();
  expect(credits).toEqual(["Synthetic source 2", "Synthetic source 3", "Synthetic source 6"]);
  await expect(page.locator(".gallery-credit")).toHaveText(
    "Photos: Synthetic source 2; Synthetic source 3; Synthetic source 6",
    { useInnerText: true },
  );
  // Closing leaves the viewer's history entry a moment later; opening it or another address before then is undone.
  const viewerLeft = () => expect.poll(() => page.evaluate(() => window.navigation.canGoForward)).toBe(true);
  await visible.locator("a[data-viewer]").first().click();
  await expect(page.locator(".viewer-count")).toHaveText("5 of 7");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await viewerLeft();
  await page.getByRole("radio", { name: "Empty", exact: true }).check();
  await expect(visible).toHaveCount(0);
  await expect(page.locator(".gallery-credit")).not.toBeVisible();
  await expect(page.locator(".morep")).not.toBeVisible();
  expect(await page.locator(".media").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.locator(".media .draw").evaluate((el) => el.getBoundingClientRect().width)).toBeCloseTo(
    await page.locator(".media").evaluate((el) => el.clientWidth),
    0,
  );
  await page.locator(".v-fs a[data-viewer]").first().click();
  await expect(page.locator(".viewer-count")).toHaveText("1 of 4");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await viewerLeft();
  await page.goto(`${PHOTO_PAGE}#v-${model.builds.find((b) => b.shortName === "Heavy")?.slug}`);
  await expect(page.getByRole("radio", { name: "Heavy", exact: true })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("radio", { name: "Heavy", exact: true })).toBeChecked();
  await page.goto("/about");
  await page.goBack();
  await expect(page.getByRole("radio", { name: "Heavy", exact: true })).toBeChecked();
  await page.setViewportSize({ width: 320, height: 900 });
  await page.getByRole("radio", { name: "Light", exact: true }).check();
  await page.locator(".media").evaluate((el) => el.scrollTo({ left: 500, behavior: "instant" }));
  await page.getByRole("radio", { name: "Heavy", exact: true }).check();
  await expect.poll(() => page.locator(".media").evaluate((el) => el.scrollLeft)).toBe(0);
  await page.getByRole("radio", { name: "Light", exact: true }).check();
  const first = page.locator(".photos li:visible a[data-viewer]").first();
  await first.focus();
  await page.getByRole("radio", { name: "Heavy", exact: true }).evaluate((el: HTMLInputElement) => {
    el.checked = true;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.getByRole("radio", { name: "Heavy", exact: true })).toBeFocused();
});

test("a version picked while the photo strip is still moving starts at its first photo", {
  tag: "@phone-light",
}, async ({ page }) => {
  await syntheticGallery(page, "aer-city-pack-2", undefined, { splitVersions: true });
  await page.setViewportSize({ width: 320, height: 900 });
  await gotoReady(page, PHOTO_PAGE);
  await page.getByRole("radio", { name: "Light", exact: true }).check();
  const heavy = page.getByRole("radio", { name: "Heavy", exact: true });
  const { tapped, rested } = await heavy.evaluate(async (el: HTMLInputElement) => {
    const strip = document.querySelector(".media") as HTMLElement;
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    strip.scrollTo({ left: 500, behavior: "smooth" });
    for (let i = 0; i < 120 && strip.scrollLeft < 20; i++) await frame();
    // Yield between animation frames; clicking inside rAF cancels the smooth scroll.
    await new Promise((resolve) => setTimeout(resolve));
    const tapped = strip.scrollLeft;
    el.click();
    for (let i = 0; i < 30; i++) await frame();
    return { tapped, rested: strip.scrollLeft };
  });
  expect(tapped, "the strip is still moving").toBeGreaterThanOrEqual(20);
  expect(tapped, "the strip is still moving").toBeLessThan(400);
  expect(rested).toBe(0);
});

test("version filtering works with native radios and no script", { tag: "@once" }, async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1280, height: 900 } });
  try {
    const page = await context.newPage();
    await syntheticGallery(page, "aer-city-pack-2", undefined, { splitVersions: true });
    await page.goto(PHOTO_PAGE);
    await expect(page.locator(".photos li:visible")).toHaveCount(4);
    await page.getByRole("radio", { name: "Heavy", exact: true }).check();
    await expect(page.locator(".photos li:visible")).toHaveCount(3);
    await expect(page.locator(".morep")).not.toBeVisible();
    await page.getByRole("radio", { name: "Empty", exact: true }).check();
    await expect(page.locator(".photos li:visible")).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test("version links select their native radio before delayed controls and fetch only that version", {
  tag: "@light",
}, async ({ page }) => {
  const model = await syntheticGallery(page, "aer-city-pack-2", undefined, { splitVersions: true });
  const heavy = model.builds.find((build) => build.shortName === "Heavy");
  if (!heavy) throw Error("Missing Heavy");
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/assets/bag-controls-*.js", async (route) => {
    await gate;
    await route.continue();
  });
  const fetched: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/photos/")) fetched.push(r.url());
  });
  try {
    await page.goto(`${PHOTO_PAGE}#v-${heavy.slug}`);
    await expect(page.getByRole("radio", { name: "Heavy", exact: true })).toBeChecked();
    await page.locator(".media").scrollIntoViewIfNeeded();
    await page
      .locator(".photos li:visible img")
      .first()
      .evaluate((img: HTMLImageElement) => img.decode());
    expect(fetched.some((url) => /sample-(1|4|5|7|8)-/.test(url))).toBe(false);
  } finally {
    release();
  }
});

test("desktop photo grids leave plain page background after an odd last photo", { tag: "@desktop" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  for (const count of [1, 2, 3, 4, 5]) {
    await syntheticGallery(page, "aer-city-pack-2", undefined, { count });
    await gotoReady(page, PHOTO_PAGE);
    if (count > 4) await page.getByRole("checkbox", { name: "All photos", exact: true }).check();
    const photos = page.locator(".photos li:visible");
    await expect(photos).toHaveCount(count);
    if (count % 2) {
      await photos.last().scrollIntoViewIfNeeded();
      const last = await photos.last().boundingBox();
      const grid = await page.locator(".photos").boundingBox();
      if (!last || !grid) throw Error("Missing photo grid");
      const background = await page.locator(".sheet").evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await paintedPixel(page, grid.x + grid.width * 0.75, last.y + last.height / 2), `${count} photos`).toBe(
        background,
      );
    }
  }
});

test("enlarged text keeps the selected strip height when its drawing view switches", { tag: "@phone-light" }, async ({
  page,
  context,
}) => {
  await syntheticGallery(page, "ula-dragonfly-30l");
  const session = await context.newCDPSession(page);
  await session.send("Page.setFontSizes", { fontSizes: { standard: 32, fixed: 32 } });
  for (const width of [320, 390, 430]) {
    await openAtWidth(page, PHOTO_PAGE, width, 1000);
    const toggle = page.getByRole("checkbox", { name: /Back & ¾ views/ });
    await toggle.setChecked(false);
    const before = await page.locator(".media").evaluate((el) => el.getBoundingClientRect().height);
    await toggle.check();
    expect(await page.locator(".media").evaluate((el) => el.getBoundingClientRect().height)).toBeCloseTo(before, 1);
  }
});

test("viewer settles horizontal scrolling and arrows when scrollend is unavailable", { tag: "@light" }, async ({
  page,
}) => {
  await page.addInitScript(() => {
    for (let proto = HTMLElement.prototype; proto; proto = Object.getPrototypeOf(proto)) {
      Reflect.deleteProperty(proto, "onscrollend");
    }
    document.addEventListener("scrollend", (event) => event.stopImmediatePropagation(), true);
  });
  await syntheticGallery(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await gotoReady(page, PHOTO_PAGE);
  await page.locator(".draw a[data-viewer]:visible").first().click();
  const dialog = page.getByRole("dialog");
  const strip = dialog.locator("ul");
  expect(await strip.evaluate((el) => "onscrollend" in el)).toBe(false);
  await strip.hover();
  const width = await strip.evaluate((el) => el.clientWidth);
  await page.mouse.wheel(width, 0);
  await expect(dialog.locator(".viewer-count")).toHaveText("2 of 12");
  await expect(dialog.getByRole("status")).toHaveText("2 of 12: Side");
  await expect(dialog.locator("li:not([inert]) figcaption")).toHaveText("Side");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.locator(".viewer-count")).toHaveText("3 of 12");
  await expect(dialog.getByRole("status")).toHaveText("3 of 12: Back");
  await expect(dialog.locator("li:not([inert]) figcaption")).toHaveText("Back");
});

test("the Superlite Daily gallery keeps the same drawing scale when the pair changes", { tag: "@phone-light" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 412, height: 915 });
  await syntheticGallery(page, "tortuga-superlite-daily");
  await gotoReady(page, PHOTO_PAGE);
  const draw = page.locator(".media .draw");
  const scales: number[] = [];
  for (const checked of [false, true]) {
    await draw.locator(".vsw input").setChecked(checked);
    scales.push(
      ...(await draw
        .locator("img:visible")
        .evaluateAll((images) =>
          images.map((img) => img.getBoundingClientRect().width / Number(img.getAttribute("width"))),
        )),
    );
  }
  expect(scales).toHaveLength(4);
  expect(Math.max(...scales) / Math.min(...scales) - 1).toBeLessThan(0.015);
});

test("an unlisted photo returns 404 and reaches the console check", { tag: "@once" }, async ({ page }) => {
  const problems = await watch(page);
  await gotoReady(page, "/bags/aer-city-pack-2");
  expect(problems).toEqual([]);
  const missing = "/photos/example-maker/missing-abcd1234-640.avif";
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === missing);
  await page.evaluate((src) => {
    document.body.appendChild(new Image()).src = src;
  }, missing);
  expect((await response).status()).toBe(404);
  await expect.poll(() => problems).toContainEqual(expect.stringContaining("404"));
});

for (const extra of ["open", "packed"] as const) {
  for (const count of [0, 10]) {
    test(`the ${extra} drawing stays in the viewer with ${count} photos`, async ({ page }) => {
      const closeViewer = async () => {
        const closed = page.evaluate(
          () => new Promise<void>((done) => addEventListener("popstate", () => done(), { once: true })),
        );
        await page.keyboard.press("Escape");
        await closed;
      };
      await observeGalleryShifts(page);
      await syntheticGallery(page, "aer-city-pack-2", undefined, { extra, count, splitVersions: !!count });
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const width of oneColumn(page) ? [320, 390] : [1280]) {
        await page.setViewportSize({ width, height: 800 });
        await gotoReady(page, PHOTO_PAGE);
        const link = page.locator(".unscaled-panel a[data-viewer]").last();
        const media = page.locator(".media");
        if (count) {
          const panel = media.locator(".unscaled-panel");
          await expect(panel).toHaveCSS("background-image", /repeating-linear-gradient/);
          await expect(panel).toHaveCSS(width < 900 ? "border-left-width" : "border-bottom-width", "1px");
        }
        if (count && width < 900) {
          const geometry = await media.evaluate((el) => {
            const photo = el.querySelector("li:not([hidden]) img");
            if (!photo) throw Error("missing photo");
            return [
              el.scrollHeight - el.clientHeight,
              document.documentElement.scrollWidth - innerWidth,
              el.clientHeight - photo.getBoundingClientRect().height,
            ];
          });
          expect(geometry.slice(0, 2)).toEqual([0, 0]);
          expect(Math.abs(geometry[2] ?? Infinity)).toBeLessThanOrEqual(1);
          await media.scrollIntoViewIfNeeded();
          await media.hover();
          const top = await page.evaluate(() => scrollY);
          const room = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY);
          expect(room, "the page has room to scroll").toBeGreaterThan(0);
          await page.mouse.wheel(0, 100);
          await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(top);
        }
        expect(await page.evaluate(() => Number(document.documentElement.dataset.galleryCls ?? 0))).toBe(0);
        await link.click();
        await expect(page.locator(".viewer [role=status]")).toContainText(
          `5 of ${count ? 13 : 5}: ${extra === "open" ? "Tech compartment" : "Packed"}`,
        );
        await closeViewer();
        if (count) {
          await page.getByRole("radio", { name: "Empty", exact: true }).check();
          await expect(media).toHaveCSS("display", "block");
          const gap = await media.evaluate(
            (el) =>
              (el.querySelector(".unscaled-panel")?.getBoundingClientRect().top ?? 0) -
              (el.querySelector(".draw")?.getBoundingClientRect().bottom ?? 0),
          );
          expect(gap).toBe(0);
          await link.click();
          await expect(page.locator(".viewer [role=status]")).toContainText("5 of 5");
          await closeViewer();
        }
      }
    });
  }
}

test("viewer waits for verified styles and follows the image link on a digest mismatch", async ({ page }) => {
  let requests = 0;
  await page.route("**/assets/viewer-*.css", async (route) => {
    requests++;
    await route.fulfill({ contentType: "text/css", body: ".viewer { display: none }" });
  });
  await gotoReady(page, "/bags/ula-dragonfly-30l");
  expect(requests).toBe(0);
  const link = page.locator(".photos a[data-viewer]:visible").first();
  const href = await link.evaluate((a: HTMLAnchorElement) => a.href);
  await link.click();
  await expect(page).toHaveURL(href);
  expect(requests).toBe(1);
});

test("viewer opens only after its first stylesheet request and reuses the sheet", async ({ page }) => {
  const gate = Promise.withResolvers<void>();
  const requested = Promise.withResolvers<void>();
  let requests = 0;
  await page.route("**/assets/viewer-*.css", async (route) => {
    requests++;
    requested.resolve();
    await gate.promise;
    await route.continue();
  });
  await gotoReady(page, "/bags/ula-dragonfly-30l");
  const link = page.locator(".photos a[data-viewer]:visible").first();
  const dialog = page.getByRole("dialog");
  try {
    expect(requests).toBe(0);
    await link.click();
    await requested.promise;
    await expect(dialog).toHaveCount(0);
  } finally {
    gate.resolve();
  }
  await expect(dialog).toHaveCSS("display", "grid");
  await page.keyboard.press("Escape");
  await expect(link).toBeFocused();
  await link.click();
  await expect(dialog).toBeVisible();
  expect(requests).toBe(1);
});

for (const action of ["tap", "Enter", "Back"] as const) {
  test(`pending viewer handles ${action} during the first request`, async ({ page, hasTouch }) => {
    const gate = Promise.withResolvers<void>();
    const requested = Promise.withResolvers<void>();
    await page.route(
      "**/assets/viewer-*.css",
      async (route) => {
        requested.resolve();
        await gate.promise;
        if (action === "Back") await route.abort();
        else await route.continue();
      },
      { times: 1 },
    );
    const path = "/bags/ula-dragonfly-30l";
    if (action === "Back") await page.goto("/about");
    await gotoReady(page, path);
    const photo = page.locator(".photos a[data-viewer]:visible").first();
    const activate = () => (action === "Enter" ? photo.press("Enter") : hasTouch ? photo.tap() : photo.click());
    try {
      await activate();
      await requested.promise;
      if (action === "Back") {
        await page.goBack({ waitUntil: "commit" });
        await expect(page).toHaveURL("/about");
        await page.goForward({ waitUntil: "commit" });
        await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
      }
      await activate();
      await expect(page).toHaveURL(path);
    } finally {
      gate.resolve();
    }
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page).toHaveURL(path);
    await page.keyboard.press("Escape");
    await expect(photo).toBeFocused();
  });
}
