import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";
import { printedImages, squareImage } from "./pdf-images.ts";

test("at A4 widths, the print layout of every bag page shows every drawing and photo of the version it opens on", {
  tag: "@once",
}, async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ media: "print" });
  for (const { slug, drawings, photos = [], builds } of exportedModels()) {
    await page.goto(`/bags/${slug}`);
    // A4 upright, then on its side, less the browser's default margins.
    for (const width of [718, 1046]) {
      const where = `${slug} at ${width} px`;
      await page.setViewportSize({ width, height: 1000 });
      const {
        chosen,
        drawings: files,
        ...printed
      } = await page.evaluate(() => {
        const shown = <E extends HTMLElement>(selector: string) =>
          [...document.querySelectorAll<E>(selector)].filter((el) =>
            el.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
          );
        const drawn = shown<HTMLImageElement>(".card :is(.draw, .unscaled-panel) img");
        const photographs = shown(".card .media li img");
        const boxes = [...drawn, ...photographs].map((img) => img.getBoundingClientRect());
        const overlaps = boxes.filter((a, i) =>
          boxes.some(
            (b, j) =>
              j > i &&
              Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
              Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1,
          ),
        ).length;
        const clipped = [...document.querySelectorAll<HTMLElement>("body *")].filter((el) => {
          const { overflowX, overflowY } = getComputedStyle(el);
          // Visually hidden text and the skip link are boxes a few pixels wide on purpose, and the squares behind a row
          // of drawings are cut at its edges.
          return (
            el.clientWidth > 4 &&
            !el.matches(".squares") &&
            ((overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) ||
              (overflowY !== "visible" && el.scrollHeight > el.clientHeight + 1))
          );
        });
        const wide = document.documentElement.scrollWidth > innerWidth ? ["page wider than the paper"] : [];
        const chosen = document.querySelector<HTMLElement>(".bsw input:checked")?.dataset.version?.slice("v-".length);
        return {
          chosen,
          drawings: drawn.map((img) => new URL(img.src).pathname.slice(1)),
          photos: photographs.length,
          columns: new Set(photographs.map((img) => Math.round(img.getBoundingClientRect().left))).size,
          switches: shown(".morep").length,
          overlaps,
          splittable: [...drawn, ...photographs].filter((img) => {
            let el: Element | null = img;
            while (el && getComputedStyle(el).breakInside !== "avoid") el = el.parentElement;
            return !el;
          }).length,
          cut: [...wide, ...clipped.map((el) => `${el.tagName} ${el.className}`)],
        };
      });
      const version = chosen ?? builds[0]?.slug;
      const expected = photos.filter((photo) => photo.versions.some((v) => v.slug === version)).length;
      // A version drawn on its own shows its own set, and every other version the bag's.
      const own = drawings.filter((drawing) => drawing.version === version);
      const set = own.length ? own : drawings.filter((drawing) => !drawing.version);
      expect.soft(files.toSorted(), where).toEqual(set.map(({ file }) => file).toSorted());
      expect.soft(printed, where).toEqual({
        photos: expected,
        columns: Math.min(expected, 3),
        switches: 0,
        overlaps: 0,
        splittable: 0,
        cut: [],
      });
    }
  }
});

test("the space held for the airline bars is not printed, on a bag page and a list card", {
  tag: "@once",
}, async ({ page }) => {
  // Never answered, so the bars stay unloaded, as they are for a reader who prints before scrolling to them.
  await page.route("**/assets/summary-*.json", () => {});
  for (const path of ["/bags/peak-design-travel-backpack-30l", "/slings"]) {
    await page.goto(path);
    const slot = page.locator(".card .af").first();
    const height = () => slot.evaluate((el) => el.getBoundingClientRect().height);
    expect(await height(), `${path} on screen`).toBeGreaterThan(150);
    await page.emulateMedia({ media: "print" });
    await expect(slot).toBeEmpty();
    expect(await height(), `${path} in print`).toBeLessThanOrEqual(2);
    // Room under the sheet would print as a blank last page when the footer ends a page.
    await expect(page.locator("body"), path).toHaveCSS("padding-bottom", "0px");
    await page.emulateMedia({ media: null });
  }
});

const A4 = { format: "A4", margin: { top: "1cm", right: "1cm", bottom: "1cm", left: "1cm" } };

/** Serves every drawing and photo as a square of its own size, and returns the size given to each path. */
async function serveNumberedPictures(page: Page): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  await page.route(/\/(?:drawings|photos)\/[^?]+\.(?:svg|avif|webp)/, async (route) => {
    const { pathname } = new URL(route.request().url());
    const size = sizes.get(pathname) ?? 200 + sizes.size;
    sizes.set(pathname, size);
    await route.fulfill({ contentType: "image/bmp", body: squareImage(size) });
  });
  return sizes;
}

test("a PDF of a sling whose drawings cross a page break draws each one once, none over another", {
  tag: "@once",
}, async ({ page }) => {
  const slug = "alpaka-flight-sling-1l";
  await serveNumberedPictures(page);
  await page.goto(`/bags/${slug}`, { waitUntil: "networkidle" });
  const images = printedImages(await page.pdf(A4));
  expect(new Set(images.map((image) => image.page)).size, "pages with drawings").toBeGreaterThan(1);
  expect(new Set(images.map((image) => image.width)).size, "different drawings").toBe(images.length);
  expect(images).toHaveLength(exportedModels().find((model) => model.slug === slug)?.drawings.length ?? 0);
  const overlaps = images.flatMap((a, i) =>
    images
      .slice(i + 1)
      .filter(
        (b) =>
          a.page === b.page &&
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom) > 1,
      )
      .map((b) => [a, b]),
  );
  expect(overlaps).toEqual([]);
});

// Desktop Chromium with fast responses only: it loads lazy photos when it prints, but prints without those that take
// longer than about two seconds.
for (const [name, version] of [
  ["X-Pac", "matador-x-carryology-edx-backpack"],
  ["ULTRA", "matador-x-carryology-edx-ultra-backpack"],
]) {
  test(`a PDF made before any scrolling holds the photos of the ${name} version of EDX when it is chosen`, {
    tag: "@once",
  }, async ({ page }) => {
    const model = exportedModels().find(({ slug }) => slug === "matador-edx");
    const sizes = await serveNumberedPictures(page);
    const having = (has: (file: string) => boolean) =>
      (model?.photos ?? []).filter(({ paths }) => Object.values(paths).some(has)).map(({ paths }) => paths.webp);
    const chosen = (model?.photos ?? [])
      .filter(({ versions }) => versions.some(({ slug }) => slug === version))
      .map(({ paths }) => paths.webp);
    await page.goto(`/bags/${model?.slug}`);
    const loaded = having((file) => sizes.has(file));
    expect(chosen.filter((photo) => !loaded.includes(photo)).length, "photos not loaded yet").toBeGreaterThan(1);
    // A click from the page itself, because Playwright's would scroll to the control first.
    await page.evaluate(
      (slug) => document.querySelector<HTMLInputElement>(`.bsw input[data-version="v-${slug}"]`)?.click(),
      version,
    );
    const widths = new Set(printedImages(await page.pdf(A4)).map((image) => image.width));
    expect(having((file) => widths.has(sizes.get(file) ?? 0))).toEqual(chosen);
  });
}
