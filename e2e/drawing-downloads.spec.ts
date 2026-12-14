import { expect, test } from "@playwright/test";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import { exportedDrawingSets } from "./drawing-catalogue.ts";
import { measureDrawingLoads, slowDrawingConnection } from "./drawing-scroll.ts";
import { gotoReady } from "./ready.ts";

const sets = exportedDrawingSets();
// Measured full-scroll drawing payload plus 5%; update only with a fresh comparison.
const DRAWING_BYTE_CEILING = { decoded: 2_613_681, transferred: 906_846 };

for (const path of ["/backpacks", "/uhmwpe-backpacks"] as const) {
  test(
    `slow 4G lazy drawings stay ready, stable and within their byte budget on ${path}`,
    { tag: "@light" },
    async ({ page }, info) => {
      test.setTimeout(180000);
      await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
      await slowDrawingConnection(page, { cpuThrottle: 1 });
      const requested = new Set<string>();
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname.startsWith("/drawings/")) requested.add(url.pathname + url.search);
      });
      await gotoReady(page, path);
      await page.locator("li.card .draw img").evaluateAll(async (images) => {
        await document.fonts.ready;
        await Promise.all(
          images
            .filter((el) => {
              const image = el as HTMLImageElement;
              const box = image.getBoundingClientRect();
              return (
                box.width > 0 &&
                box.top < innerHeight &&
                box.bottom > 0 &&
                (image.loading === "eager" || (box.left < innerWidth && box.right > 0))
              );
            })
            .map((image) => (image as HTMLImageElement).decode()),
        );
      });
      const toBottom = path === "/backpacks" && info.project.name === "desktop-light";
      const metrics = await measureDrawingLoads(page, requested, { toBottom });
      await info.attach("drawing-downloads", {
        body: JSON.stringify(metrics),
        contentType: "application/json",
      });
      const slugs = await page
        .locator("li.card")
        .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-model") ?? ""));
      const expected = slugs.flatMap((slug) => drawingViews(sets[slug]).map(([, drawing]) => drawing.src));
      expect([...metrics.requests].sort((a, b) => a.localeCompare(b))).toEqual(
        expected.sort((a, b) => a.localeCompare(b)),
      );
      expect(metrics.lateRequests).toEqual([]);
      expect(metrics.slowCards).toEqual([]);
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
