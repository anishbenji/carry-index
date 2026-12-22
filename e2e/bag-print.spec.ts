import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";

test("an A4 print of a bag page shows every drawing and photo of its version, none cut off", {
  tag: "@once",
}, async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ media: "print" });
  // A4 upright, then on its side, less the browser's default margins.
  for (const width of [718, 1046]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const { slug, drawings, photos = [], builds } of exportedModels()) {
      const where = `${slug} at ${width} px`;
      await page.goto(`/bags/${slug}`);
      const { chosen, ...printed } = await page.evaluate(() => {
        const shown = (selector: string) =>
          [...document.querySelectorAll<HTMLElement>(selector)].filter((el) =>
            el.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
          );
        const drawn = shown(".card :is(.draw, .unscaled-panel) img");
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
          // Visually hidden text and the skip link are boxes a few pixels wide on purpose.
          return (
            el.clientWidth > 4 &&
            ((overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) ||
              (overflowY !== "visible" && el.scrollHeight > el.clientHeight + 1))
          );
        });
        const wide = document.documentElement.scrollWidth > innerWidth ? ["page wider than the paper"] : [];
        const chosen = document.querySelector<HTMLElement>(".bsw input:checked")?.dataset.version?.slice("v-".length);
        return {
          chosen,
          drawings: drawn.length,
          photos: photographs.length,
          columns: new Set(photographs.map((img) => Math.round(img.getBoundingClientRect().left))).size,
          switches: shown(".vsw, .morep").length,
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
      expect.soft(printed, where).toEqual({
        drawings: drawings.length,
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
