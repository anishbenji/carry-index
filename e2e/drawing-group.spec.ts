import { expect, test } from "@playwright/test";
import { listingFitIsoShare } from "./drawing-catalogue.ts";
import { cardPages, gotoReady, laterCardsIn } from "./ready.ts";

for (const width of [1280, 390])
  test(`at ${width}px the scaled group and final perspective stay visually distinct`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const address of await cardPages(page.request, "/backpacks")) {
      await gotoReady(page, address);
      await laterCardsIn(page);
      for (const card of await page.locator("li.card").all()) {
        await card.scrollIntoViewIfNeeded();
        const values = await card.evaluate(async (card) => {
          const images = [...card.querySelectorAll<HTMLImageElement>(".drawing-strip img")];
          await Promise.all(images.map((img) => img.decode()));
          const boxes = images.map((image) => image.getBoundingClientRect());
          const inkHeights = images.map((image, i) => {
            const box = boxes[i];
            if (!box) throw Error("Missing drawing");
            const canvas = new OffscreenCanvas(Math.ceil((512 * box.width) / box.height), 512);
            const ctx = canvas.getContext("2d");
            if (!ctx) throw Error("No canvas");
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            let top = 512,
              bottom = -1;
            for (let y = 0; y < 512; y++)
              for (let x = 0; x < canvas.width; x++)
                if ((pixels[(y * canvas.width + x) * 4 + 3] ?? 0) > 16) {
                  top = Math.min(top, y);
                  bottom = Math.max(bottom, y);
                }
            return ((bottom - top + 1) / 512) * box.height;
          });
          const views = [...card.querySelectorAll(".drawing-strip .vw")].map((view) => view.getBoundingClientRect());
          const [front, side, back, iso] = views;
          if (!front || !side || !back || !iso) throw Error("Missing approved view");
          const caption = card.querySelector(".fig-cap > span")?.getBoundingClientRect();
          const labels = [...card.querySelectorAll(".drawing-strip .vlab")].map((label) =>
            label.getBoundingClientRect(),
          );
          const sideRule = card.querySelector(".view-side .dw")?.getBoundingClientRect();
          if (!sideRule || !boxes[1] || !inkHeights[1]) throw Error("Missing side drawing or depth rule");
          return {
            sideWithRule: inkHeights[1] + (sideRule.bottom - boxes[1].bottom),
            order: [...card.querySelectorAll(".drawing-strip .vlab")].map((label) => label.textContent),
            extraGap: iso.left - back.right - (side.left - front.right),
            captionGap: (caption?.top ?? Infinity) - Math.max(...labels.map((label) => label.bottom)),
            inkHeights,
            fits: boxes.every((box, i) => box.width <= (views[i]?.width ?? 0) + 0.5),
          };
        });
        expect(values.order).toEqual(["Front", "Side", "Back", "¾"]);
        expect(values.extraGap).toBeGreaterThanOrEqual(6);
        expect(values.extraGap).toBeLessThanOrEqual(12);
        expect(values.captionGap).toBeGreaterThanOrEqual(0);
        expect(values.captionGap).toBeLessThanOrEqual(12);
        const mean = values.inkHeights.slice(0, 3).reduce((sum, height) => sum + height, 0) / 3;
        const fit = listingFitIsoShare((await card.getAttribute("data-model")) ?? "");
        const target = fit !== undefined ? mean * fit : width === 390 ? values.sideWithRule : mean;
        expect((values.inkHeights[3] ?? 0) / target).toBeGreaterThanOrEqual(0.95);
        expect((values.inkHeights[3] ?? 0) / target).toBeLessThanOrEqual(1.05);
        expect(values.fits).toBe(true);
      }
    }
  });
