import { expect, test } from "@playwright/test";
import { drawingAt, framedShare, listingFitIsoShare, recordedViews } from "./drawing-catalogue.ts";
import { cardPages, gotoReady } from "./ready.ts";

for (const width of [1280, 390])
  test(`at ${width}px the scaled group and final perspective stay visually distinct`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const address of await cardPages(page.request, "/backpacks")) {
      await gotoReady(page, address);
      for (const card of await page.locator("li.card").all()) {
        await card.scrollIntoViewIfNeeded();
        const slug = (await card.getAttribute("data-model")) ?? "";
        const recorded = recordedViews(slug);
        const noSide = !recorded.includes("side");
        const hasIso = recorded.includes("iso");
        // Three views leave the ¾ a desktop row of its own.
        const isoAlone = hasIso && recorded.length === 3 && width === 1280;
        const values = await card.evaluate(
          async (card, { noSide, isoAlone }) => {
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
            const [front, side] = views;
            const back = views.at(-2);
            const iso = views.at(-1);
            if (!front || !side || !back || !iso) throw Error("Missing approved view");
            const caption = card.querySelector(".fig-cap > span")?.getBoundingClientRect();
            const labels = [...card.querySelectorAll(".drawing-strip .vlab")].map((label) =>
              label.getBoundingClientRect(),
            );
            const index = noSide ? 0 : 1;
            const sideRule = card.querySelector(noSide ? ".view-front .dw" : ".view-side .dw")?.getBoundingClientRect();
            if (!sideRule || !boxes[index] || !inkHeights[index]) throw Error("Missing side drawing or depth rule");
            return {
              index,
              rule: sideRule.bottom - boxes[index].bottom,
              srcs: images.map((image) => image.getAttribute("src")),
              order: [...card.querySelectorAll(".drawing-strip .vlab")].map((label) => label.textContent),
              extraGap: isoAlone
                ? iso.top - Math.max(front.bottom, back.bottom)
                : iso.left - back.right - (side.left - front.right),
              captionGap: (caption?.top ?? Infinity) - Math.max(...labels.map((label) => label.bottom)),
              inkHeights,
              fits: boxes.every((box, i) => box.width <= (views[i]?.width ?? 0) + 0.5),
            };
          },
          { noSide, isoAlone },
        );
        const names: Record<string, string> = { front: "Front", side: "Side", back: "Back", iso: "¾" };
        expect(values.order).toEqual(recorded.map((view) => names[view]));
        if (isoAlone) {
          // The ¾ occupies a separate row with the strip's 1.5rem gap.
          expect(values.extraGap).toBeCloseTo(24, 0);
        } else if (hasIso) {
          expect(values.extraGap).toBeGreaterThanOrEqual(6);
          expect(values.extraGap).toBeLessThanOrEqual(12);
        }
        expect(values.captionGap).toBeGreaterThanOrEqual(0);
        expect(values.captionGap).toBeLessThanOrEqual(12);
        expect(values.fits).toBe(true);
        if (!hasIso) continue;
        const count = recorded.length - 1;
        // The ¾ is sized by the committed frames, which the served drawings are trimmed from.
        const heights = values.inkHeights.map((height, i) => height * framedShare(drawingAt(slug, values.srcs[i])));
        const mean = heights.slice(0, count).reduce((sum, height) => sum + height, 0) / count;
        const fit = listingFitIsoShare(slug);
        const footprint = (heights[values.index] ?? 0) + values.rule;
        const target = fit !== undefined ? mean * fit : width === 390 ? footprint : mean;
        expect((heights[count] ?? 0) / target, slug).toBeGreaterThanOrEqual(0.95);
        expect((heights[count] ?? 0) / target, slug).toBeLessThanOrEqual(1.05);
      }
    }
  });
