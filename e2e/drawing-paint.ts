import type { Locator, Page } from "@playwright/test";
import { expect } from "@playwright/test";

/** Element screenshots lose Chromium's forced-colour paint even while its media query stays true. */
export async function drawingPaint(page: Page, image: Locator): Promise<void> {
  await image.scrollIntoViewIfNeeded();
  await image.evaluate((el: HTMLImageElement) => el.decode());
  const box = await image.boundingBox();
  if (!box) throw new Error("Missing painted drawing");
  const background = await page.locator("body").evaluate((el) => getComputedStyle(el).backgroundColor);
  const canvas = background
    .match(/[\d.]+/g)
    ?.slice(0, 3)
    .map(Number);
  if (canvas?.length !== 3) throw new Error("Missing contrast Canvas colour");
  const png = await page.screenshot({ clip: box, animations: "disabled" });
  const paint = await page.evaluate(
    async ({ bytes, canvas }) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const raster = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = raster.getContext("2d");
      if (!context) throw new Error("Missing raster context");
      context.drawImage(bitmap, 0, 0);
      const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height);
      const pixel = (x: number, y: number) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 3)];
      const corners = [
        [1, 1],
        [width - 2, 1],
        [1, height - 2],
        [width - 2, height - 2],
      ].map(([x = 0, y = 0]) => pixel(x, y));
      const dark = (canvas[0] ?? 0) < 128;
      let ink = 0;
      for (let i = 0; i < data.length; i += 4) {
        const rgb = [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
        if (dark ? Math.min(...rgb) > 100 : Math.max(...rgb) < 140) ink++;
      }
      bitmap.close();
      return { corners, ink: ink / (width * height) };
    },
    { bytes: [...png], canvas },
  );
  const matches = paint.corners.filter((rgb) => rgb.every((value, i) => Math.abs(value - (canvas[i] ?? 0)) <= 2));
  expect(matches.length, `painted background must be ${background}`).toBeGreaterThanOrEqual(2);
  expect(paint.ink, "contrasting drawing lines must be painted").toBeGreaterThan(0.002);
  expect(paint.ink, "drawing must not be an opaque opposite-colour tile").toBeLessThan(0.6);
}

export async function paintedPixel(page: Page, x: number, y: number): Promise<string> {
  const png = await page.screenshot({ clip: { x, y, width: 1, height: 1 }, animations: "disabled" });
  return page.evaluate(
    async (bytes) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      const canvas = new OffscreenCanvas(1, 1);
      const context = canvas.getContext("2d");
      if (!context) throw Error("Missing pixel context");
      context.drawImage(bitmap, 0, 0);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      bitmap.close();
      return `rgb(${r}, ${g}, ${b})`;
    },
    [...png],
  );
}
