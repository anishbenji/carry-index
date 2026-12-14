import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import { exportedDrawingSets } from "./drawing-catalogue.ts";
import { scrollDrawings, slowDrawingConnection } from "./drawing-scroll.ts";
import { gotoReady } from "./ready.ts";

const sets = exportedDrawingSets();
// Measured full-scroll drawing payload plus 5%; update only with a fresh comparison.
const DRAWING_BYTE_CEILING = { decoded: 2_613_681, transferred: 906_846 };

async function scrollFresh(page: Page, path: string, toBottom: boolean) {
  await page.goto("about:blank");
  await gotoReady(page, path);
  await page.locator("li.card .draw img").evaluateAll(async (images) => {
    await document.fonts.ready;
    await Promise.all(
      images
        .filter((image) => {
          const box = image.getBoundingClientRect();
          return box.width > 0 && box.top < innerHeight && box.bottom > 0 && box.left < innerWidth && box.right > 0;
        })
        .map((image) => (image as HTMLImageElement).decode()),
    );
  });
  return scrollDrawings(page, { toBottom });
}

for (const path of ["/backpacks", "/uhmwpe-backpacks"] as const) {
  test(`slow 4G lazy drawings stay ready, stable and within their byte budget on ${path}`, async ({ page }, info) => {
    test.setTimeout(420000);
    await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
    await slowDrawingConnection(page);
    // A busy machine can blank one drawing by chance: after a run with blanks, run up to twice more.
    const misses: string[][] = [];
    const toBottom = path === "/backpacks" && info.project.name === "desktop-light";
    for (let run = 1; run === 1 || (run <= 3 && misses.length > 0); run++) {
      const metrics = await scrollFresh(page, path, toBottom);
      await info.attach(`drawing-downloads-${run}`, {
        body: JSON.stringify(metrics),
        contentType: "application/json",
      });
      if (metrics.blank.length > 0) {
        misses.push(metrics.blank);
        info.annotations.push({ type: "blank drawing", description: `run ${run}: ${metrics.blank.join(", ")}` });
      }
      console.log(
        `drawing-downloads ${info.project.name} ${path}: run=${run} blank=${metrics.blank.length} misses=${misses.length}`,
      );
      const slugs = await page
        .locator("li.card")
        .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-model") ?? ""));
      const expected = slugs.flatMap((slug) => drawingViews(sets[slug]).map(([, drawing]) => drawing.src));
      expect([...metrics.requests].sort((a, b) => a.localeCompare(b))).toEqual(
        expected.sort((a, b) => a.localeCompare(b)),
      );
      expect(metrics.cls).toBe(0);
      expect(metrics.decodedBytes).toBeGreaterThan(0);
      expect(metrics.decodedBytes).toBeLessThanOrEqual(DRAWING_BYTE_CEILING.decoded);
      expect(metrics.encodedBytes).toBeGreaterThan(0);
      expect(metrics.encodedBytes).toBeLessThanOrEqual(DRAWING_BYTE_CEILING.transferred);
      expect(
        misses.length,
        `drawings were blank in view in ${misses.length} runs: ${JSON.stringify(misses)}`,
      ).toBeLessThan(2);
    }
  });
}
