import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { cleanDrawing, viewBoxSize } from "../apps/web/build/drawings.ts";
import { DRAWINGS, drawingFile, VIEWS } from "../apps/web/src/drawings.ts";
import { UNITS_KEY } from "../apps/web/src/scripts/prefs.ts";
import { formatImperial, parseCanonicalValue, parseUnit } from "../apps/web/src/scripts/units.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const LISTING = "/uhmwpe-backpacks";
const BAG = "/bags/aer-travel-pack-4-28l";
/** The drawing sets mapped when compaction was added (29 Nov 2026); each served view must be smaller. */
const COMPACTED_TODAY = new Set([
  "cicada",
  "cpp2",
  "ct15l",
  "ct15p",
  "ct21l",
  "ct21p",
  "ctb26",
  "dfly",
  "edx",
  "slite",
  "tp4",
  "wlh30",
]);

/**
 * Counts, from before the first byte is parsed, every write to a unit label's text: a label whose children are
 * replaced (what `textContent =` does). The parser only ever adds nodes, so it is never counted.
 */
async function countLabelWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as Window & { __cjLabelWrites?: number };
    w.__cjLabelWrites = 0;
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.removedNodes.length > 0 && (r.target as Element).closest?.("[data-unit]")) {
          w.__cjLabelWrites = (w.__cjLabelWrites ?? 0) + 1;
        }
      }
    }).observe(document, { subtree: true, childList: true });
  });
}

/** Waits until the controls module has run (it reveals the preference controls), then for two more frames. */
async function settled(page: Page): Promise<number> {
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  return page.evaluate(
    () =>
      new Promise<number>((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve((window as Window & { __cjLabelWrites?: number }).__cjLabelWrites ?? 0)),
        ),
      ),
  );
}

/** Every unit label's unit, canonical value and current text. */
const labels = (page: Page) =>
  page
    .locator("[data-unit][data-v]")
    .evaluateAll((els) =>
      els.map((el) => ({ unit: el.getAttribute("data-unit"), v: el.getAttribute("data-v"), text: el.textContent })),
    );

test("a metric page load writes no unit label, and imperial still converts every label, each once", async ({
  page,
}) => {
  await countLabelWrites(page);
  for (const path of [LISTING, BAG]) {
    await page.goto(path);
    expect(await settled(page), `${path}, metric`).toBe(0);
  }

  await page.goto(LISTING);
  await settled(page);
  const metric = await labels(page);
  expect(metric.length).toBeGreaterThan(100);
  await page.evaluate((key) => localStorage.setItem(key, "imperial"), UNITS_KEY);
  await page.reload();
  // The boot snippet converts each label once while the page parses; its later passes and the controls module
  // find nothing left to change.
  expect(await settled(page), "listing, imperial").toBe(metric.length);
  const imperial = await labels(page);
  expect(imperial.length).toBe(metric.length);
  for (const [i, label] of imperial.entries()) {
    const unit = parseUnit(label.unit ?? undefined);
    const value = parseCanonicalValue(label.v ?? undefined);
    if (!unit || value === null) throw new Error(`label ${i} has no unit or value`);
    expect(label.text, `${label.unit}:${label.v}`).toBe(formatImperial(unit, value));
  }
  await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
});

/** The drawing moved right and down by `offset` px (a control: a shift too small to see, or one big enough to). */
const nudged = (svg: string, offset: number): string =>
  svg
    .replace(/(<svg\b[^>]*>)/, `$1<g transform="translate(${offset} ${offset})">`)
    .replace(/<\/svg>\s*$/, "</g></svg>");

/** The raster caps: no canvas side over 2,048 px and no canvas over 4 Mpx, whatever a drawing's viewBox says. */
const MAX_SIDE = 2048;
const MAX_PIXELS = 4_000_000;

/** The canvas size for a viewBox: twice its size, scaled down (keeping the aspect ratio) to fit both caps. */
function rasterSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(2, MAX_SIDE / Math.max(width, height), Math.sqrt(MAX_PIXELS / (width * height)));
  return { width: Math.max(1, Math.floor(width * scale)), height: Math.max(1, Math.floor(height * scale)) };
}

/**
 * Draws each SVG on a canvas of the given size (the cap is applied before any canvas exists, the same for the
 * reference, the served file and the controls) and compares each with the first. Returns the canvas size used.
 */
async function compareRasters(page: Page, svgs: string[], size: { width: number; height: number }) {
  return page.evaluate(
    async ({ svgs, size }) => {
      const draw = async (svg: string) => {
        const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no 2d context");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        return {
          data: ctx.getImageData(0, 0, canvas.width, canvas.height).data,
          width: canvas.width,
          height: canvas.height,
        };
      };
      const images: Uint8ClampedArray[] = [];
      let canvas = { width: 0, height: 0 };
      for (const svg of svgs) {
        const drawn = await draw(svg);
        images.push(drawn.data);
        canvas = { width: Math.max(canvas.width, drawn.width), height: Math.max(canvas.height, drawn.height) };
      }
      const [base = new Uint8ClampedArray()] = images;
      let inked = 0;
      for (let i = 3; i < base.length; i += 4) if (base[i]) inked++;
      const compare = (other: Uint8ClampedArray) => {
        let pixels = 0;
        let worst = 0;
        for (let i = 0; i < base.length; i += 4) {
          let d = 0;
          for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs((base[i + k] ?? 0) - (other[i + k] ?? 0)));
          if (d > 0) pixels++;
          worst = Math.max(worst, d);
        }
        return { pixels, worst };
      };
      const [, served, tiny, visible] = images.map((image) => compare(image));
      return { canvas, inked, served, tiny, visible };
    },
    { svgs, size },
  );
}

test("the pixel comparison caps its canvas before drawing, even for a 4,000 x 6,000 viewBox", async ({ page }) => {
  const size = rasterSize(4000, 6000);
  expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(MAX_SIDE);
  expect(size.width * size.height).toBeLessThanOrEqual(MAX_PIXELS);
  expect(Math.abs(size.width / size.height - 4000 / 6000)).toBeLessThan(0.001);
  expect(rasterSize(670, 922)).toEqual({ width: 1340, height: 1844 });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4000 6000"><path fill="#111" d="M0 0H4000V6000Z"/></svg>`;
  await page.setContent("<!doctype html><title>cap</title>");
  const result = await compareRasters(page, [svg, svg, nudged(svg, 0.003), nudged(svg, 0.5)], size);
  expect(result.canvas).toEqual(size);
  expect(result.served).toEqual({ pixels: 0, worst: 0 });
});

/**
 * Chromium adds each relative step to its current point in single precision, so the served drawings' points land
 * within 0.003 px of the committed ones (the unit test proves them exact in decimal), and Skia's anti-aliasing,
 * which samples each pixel on a 4 x 4 grid, can flip one or two of the 16 samples of an edge pixel (16 to 32 levels
 * of 255). So the comparison is against a control: the committed drawing moved by 0.003 px. The served drawing
 * must differ from the committed one in no more pixels than that control does, and by no more than two samples in
 * any pixel; a 0.5 px move must fail both, so the comparison can see a real change.
 */
test("the served drawings draw what the committed drawings draw, closer than a 0.003 px move of them", async ({
  page,
  request,
}) => {
  test.setTimeout(120_000);
  const TWO_SAMPLES = 32;
  await page.setContent("<!doctype html><title>compare</title>");
  for (const code of Object.values(DRAWINGS)) {
    for (const view of VIEWS) {
      const file = drawingFile(code, view);
      const before = cleanDrawing(readFileSync(`${REPO}${file}`, "utf8"));
      const response = await request.get(`/${file}`);
      expect(response.status(), file).toBe(200);
      const after = await response.text();
      // A future drawing compaction cannot rewrite ships unchanged; the sets mapped today must be smaller.
      expect(after.length, file).toBeLessThanOrEqual(before.length);
      if (COMPACTED_TODAY.has(code)) expect(after.length, file).toBeLessThan(before.length);
      const { width, height } = viewBoxSize(before);
      const result = await compareRasters(
        page,
        [before, after, nudged(before, 0.003), nudged(before, 0.5)],
        rasterSize(width, height),
      );
      const summary = `${file}: ${JSON.stringify(result)}`;
      test.info().annotations.push({ type: "pixels", description: summary });
      expect(result.inked, summary).toBeGreaterThan(1000);
      expect(result.served?.pixels, summary).toBeLessThanOrEqual(result.tiny?.pixels ?? 0);
      expect(result.served?.worst, summary).toBeLessThanOrEqual(TWO_SAMPLES);
      expect(result.visible?.worst, summary).toBeGreaterThan(TWO_SAMPLES);
      expect(result.visible?.pixels, summary).toBeGreaterThan(result.tiny?.pixels ?? 0);
    }
  }
});
