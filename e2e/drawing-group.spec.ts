import { expect, test } from "@playwright/test";
import { openingKey } from "../apps/web/src/drawing-sets.ts";
import { bagOfSet, drawnIsoHeight, exportedDrawingSets, isFrontAlone, recordedViews } from "./drawing-catalogue.ts";
import { cardPages, gotoReady } from "./ready.ts";

for (const width of [1280, 390])
  test(`at ${width}px the scaled group and final perspective stay visually distinct`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
    // It reads every backpack's drawings, a page of cards at a time.
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    for (const address of await cardPages(page.request, "/backpacks")) {
      await gotoReady(page, address);
      for (const card of await page.locator("li.card").all()) {
        await card.scrollIntoViewIfNeeded();
        const slug = (await card.getAttribute("data-model")) ?? "";
        // A card draws the set its bag opens on, which for some bags is one version's.
        const key = openingKey(bagOfSet(slug));
        const alone = isFrontAlone(key);
        const recorded = recordedViews(key);
        const noSide = !recorded.includes("side");
        const hasIso = recorded.includes("iso");
        const values = await card.evaluate(async (card, noSide) => {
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
          // A view alone stands for all four here: it has no gap to another, and none is checked for it below.
          const [front, side = front] = views;
          const back = views.at(-2) ?? front;
          const iso = views.at(-1);
          if (!front || !side || !back || !iso) throw Error("Missing approved view");
          const caption = card.querySelector(".fig-cap > span")?.getBoundingClientRect();
          const labels = [...card.querySelectorAll(".drawing-strip .vlab")].map((label) =>
            label.getBoundingClientRect(),
          );
          if (!card.querySelector(noSide ? ".view-front .dw" : ".view-side .dw"))
            throw Error("Missing depth or width rule");
          // A row of the desktop card holds a pair of views, or one where the pair is too wide for it.
          const beside = iso.left >= back.right && iso.top < back.bottom;
          const paired = side.left >= front.right && side.top < front.bottom;
          const row = card.querySelector(".drawing-strip .dviews") as Element;
          const gap = !noSide && paired ? side.left - front.right : Number.parseFloat(getComputedStyle(row).columnGap);
          return {
            beside,
            srcs: images.map((image) => image.getAttribute("src")),
            order: [...card.querySelectorAll(".drawing-strip .vlab")].map((label) => label.textContent),
            extraGap: beside
              ? iso.left - back.right - gap
              : iso.top - Math.max(...views.slice(0, -1).map((view) => view.bottom)),
            captionGap: (caption?.top ?? Infinity) - Math.max(...labels.map((label) => label.bottom)),
            inkHeights,
            fits: boxes.every((box, i) => box.width <= (views[i]?.width ?? 0) + 0.5),
          };
        }, noSide);
        const names: Record<string, string> = { front: "Front", side: "Side", back: "Back", iso: "¾" };
        expect(values.order).toEqual(recorded.map((view) => names[view]));
        expect(values.order.length, `${slug}: views`).toBeGreaterThanOrEqual(alone ? 1 : 2);
        const drawn = exportedDrawingSets()[key];
        expect(values.srcs, slug).toEqual(recorded.map((view) => drawn?.[view as "front"]?.src));
        if (width === 390 && !alone) expect(values.beside, `${slug}: one row on a phone`).toBe(true);
        // Three views leave the ¾ a desktop row of its own.
        if (hasIso && recorded.length === 3 && width === 1280) expect(values.beside, slug).toBe(false);
        if (hasIso && !values.beside) {
          // The ¾ occupies a separate row with the strip's 1.5rem gap.
          expect(values.extraGap, slug).toBeCloseTo(24, 0);
        } else if (hasIso) {
          expect(values.extraGap, slug).toBeGreaterThanOrEqual(6);
          expect(values.extraGap, slug).toBeLessThanOrEqual(12);
        }
        expect(values.captionGap).toBeGreaterThanOrEqual(0);
        expect(values.captionGap).toBeLessThanOrEqual(12);
        expect(values.fits).toBe(true);
        if (!hasIso) continue;
        const inked = values.inkHeights.map((height, i) => ({ src: values.srcs[i] ?? null, height }));
        const share = (inked.at(-1)?.height ?? 0) / drawnIsoHeight(key, inked, width === 390);
        expect(share, slug).toBeGreaterThanOrEqual(0.95);
        expect(share, slug).toBeLessThanOrEqual(1.05);
      }
    }
  });
