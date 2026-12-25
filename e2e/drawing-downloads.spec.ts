import { expect, test } from "@playwright/test";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import { exportedDrawingSets } from "./drawing-catalogue.ts";
import { measureDrawingLoads, slowDrawingConnection, trackDrawingRequests } from "./drawing-scroll.ts";
import { KEEP_DRAWING } from "./launch.ts";
import { gotoReady } from "./ready.ts";

// The scroll waits a fixed number of frames per step and arrival times are worked out from steps, not the wall clock, so
// waiting for a 60 Hz screen only adds time.
test.use({ launchOptions: { args: ["--disable-frame-rate-limit", "--disable-gpu-vsync", KEEP_DRAWING] } });

// Loaded here, not with the file: Playwright loads every file just to list the tests.
let sets: ReturnType<typeof exportedDrawingSets>;
test.beforeAll(() => {
  test.setTimeout(120_000);
  sets = exportedDrawingSets();
});
// Measured full-scroll drawing payload plus 5%; update only with a fresh comparison.
const DRAWING_BYTE_CEILING = { decoded: 3_415_822, transferred: 931_267 };

for (const path of ["/backpacks", "/backpacks/uhmwpe"] as const) {
  test(
    `slow 4G lazy drawings stay ready, stable and within their byte budget on ${path}`,
    { tag: "@light" },
    async ({ page }, info) => {
      test.setTimeout(180000);
      await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
      await slowDrawingConnection(page);
      const tracker = trackDrawingRequests(page);
      await gotoReady(page, path);
      const decodedAtLoad = new Set(
        await page.locator("[data-facet-list] > .card:first-of-type .draw img").evaluateAll(async (images) => {
          await document.fonts.ready;
          await Promise.all(images.map((image) => (image as HTMLImageElement).decode()));
          await new Promise((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))),
          );
          return images.map((image) => image.getAttribute("src") ?? "");
        }),
      );
      await expect(page.locator("[data-facet-list] > .card:not([data-model])")).toHaveCount(0);
      const toBottom = path === "/backpacks" && info.project.name === "desktop-light";
      const metrics = await measureDrawingLoads(page, tracker, { toBottom, decodedAtLoad });
      await info.attach("drawing-downloads", {
        body: JSON.stringify(metrics),
        contentType: "application/json",
      });
      if (metrics.closest) {
        console.log(
          `drawing-clock ${info.project.name} ${path}: closest=${metrics.closest.src} margin=${metrics.closest.marginSeconds.toFixed(2)}s (req=${metrics.closest.requestStep} show=${metrics.closest.shownStep} arr=${metrics.closest.arrivalSeconds.toFixed(2)}s)`,
        );
      }
      const slugs = await page
        .locator("li.card")
        .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-model") ?? ""));
      const expected = slugs.flatMap((slug) => drawingViews(sets[slug]).map(([, drawing]) => drawing.src));
      const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));
      expect(sorted(metrics.requests)).toEqual(sorted(expected));
      expect(sorted(metrics.judged)).toEqual(sorted(expected));
      expect(metrics.late).toEqual([]);
      expect(metrics.hiddenInView).toEqual([]);
      expect(metrics.brokenImages).toEqual([]);
      expect(metrics.cls).toBe(0);
      expect(metrics.decodedBytes).toBeGreaterThan(0);
      expect(metrics.decodedBytes).toBeLessThanOrEqual(DRAWING_BYTE_CEILING.decoded);
      expect(metrics.encodedBytes).toBeGreaterThan(0);
      expect(metrics.encodedBytes).toBeLessThanOrEqual(DRAWING_BYTE_CEILING.transferred);
    },
  );
}
