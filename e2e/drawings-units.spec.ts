import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { cleanDrawing, compactDrawing, gridDrawing, viewBoxSize } from "../apps/web/build/drawings.ts";
import { DRAWINGS, drawingFile, EXTRA_VIEWS, VIEWS } from "../apps/web/src/drawings.ts";
import { UNITS_KEY } from "../apps/web/src/scripts/prefs.ts";
import { formatImperial, parseCanonicalValue, parseUnit } from "../apps/web/src/scripts/units.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const LISTING = "/uhmwpe-backpacks";
const BAG = "/bags/aer-travel-pack-4-28l";
const MULTI_BAG = "/bags/ula-dragonfly-30l";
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

const labels = (page: Page) =>
  page.locator("[data-unit][data-v]").evaluateAll((els) =>
    els.map((el) => ({
      unit: el.getAttribute("data-unit"),
      v: el.getAttribute("data-v"),
      i: el.getAttribute("data-i"),
      text: el.textContent,
    })),
  );

test("a metric page load writes no unit label, and imperial still converts every label, each once", {
  tag: "@once",
}, async ({ page }) => {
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
  expect(await settled(page), "listing, imperial").toBe(metric.length);
  const imperial = await labels(page);
  expect(imperial.length).toBe(metric.length);
  for (const [i, label] of imperial.entries()) {
    const unit = parseUnit(label.unit ?? undefined);
    const value = parseCanonicalValue(label.v ?? undefined);
    if (!unit || value === null || !label.i) throw new Error(`label ${i} has no unit, value or imperial text`);
    expect(label.text, `${label.unit}:${label.v}`).toBe(label.i);
    if (unit === "gpl") expect(label.i, `gpl:${label.v}`).toBe(formatImperial("gpl", Number(label.v)));
    if (unit === "g") {
      expect(label.i, `g:${label.v}`).toMatch(
        /^(?:\d+\u202flb )?\d+(?:\.\d+)?\u202f(?:oz|lb|g)(?: \(\d+\.\d{2}\u202flb\))?$/,
      );
    }
    if (unit === "mm") expect(label.i, `mm:${label.v}`).toMatch(/^\d+(?:\.\d{1,2})?\u202fin$/);
  }
  await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
});

test("in imperial the built pages show the makers' own pounds, ounces and inches", { tag: "@once" }, async ({
  page,
}) => {
  await page.goto(LISTING);
  await page.evaluate((key) => localStorage.setItem(key, "imperial"), UNITS_KEY);
  await page.goto(BAG);
  await settled(page);
  await expect(page.locator('.specs [data-unit="g"]').first()).toHaveText("3.28 lb");
  await page.goto(MULTI_BAG);
  await settled(page);
  await expect(page.locator('.table-wrap [data-unit="g"]').first()).toHaveText("1.71 lb");
  await page.goto(LISTING);
  await settled(page);
  const tp4 = page.locator('#bag-aer-travel-pack-4-28l .specs [data-unit="mm"]').first();
  await expect(tp4).toHaveText("19.25 in");
  await expect(page.locator('#table tr[data-model="aer-travel-pack-4-28l"] [data-unit="g"]')).toHaveText("3.28 lb");
  await expect(page.locator('.card .specs [data-unit="g"]', { hasText: "27.4 oz" }).first()).toHaveText(
    "27.4 oz (1.71 lb)",
  );
  await expect(page.locator(".gl-rank .u-i", { hasText: "(520 g each)" }).first()).toBeVisible();
  await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
});

test("in imperial every capacity on the listing and a bag page reads in litres", { tag: "@once" }, async ({ page }) => {
  await page.goto(LISTING);
  await page.evaluate((key) => localStorage.setItem(key, "imperial"), UNITS_KEY);
  for (const path of [LISTING, BAG, MULTI_BAG]) {
    await page.goto(path);
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.dataset.units), path).toBe("imperial");
    await expect(page.locator('[data-unit="g"]').first()).toHaveText(/\s(?:oz|lb)\)?$/);
    const volumes = await page.locator(".litres").allTextContents();
    const minVolumes = path === LISTING ? 20 : path === MULTI_BAG ? 4 : 2;
    expect(volumes.length, path).toBeGreaterThanOrEqual(minVolumes);
    for (const v of volumes) expect(v, path).toMatch(/^\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?\u202fL$/);
    expect(await page.locator('[data-unit="l"]').count(), path).toBe(0);
    expect(await page.locator("body").textContent(), path).not.toMatch(/\bcu\.?\s*in\b|in³|cubic inch/i);
  }
  await page.goto(BAG);
  await settled(page);
  await expect(page.locator(".bag-hero .lede")).toContainText(/\d\sL\s*$/);
  await page.goto(LISTING);
  await settled(page);
  await expect(page.locator(".hero-facts .chip").first()).toHaveText(/^\d+(?:\.\d+)?–\d+(?:\.\d+)?\sL$/);
  await expect(page.locator(".site-footer .foot-i")).toHaveText("litres, pounds");
  await expect(page.locator(".site-footer .foot-i")).toBeVisible();
  await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
});

const nudged = (svg: string, x: number, y = x): string =>
  svg.replace(/(<svg\b[^>]*>)/, `$1<g transform="translate(${x} ${y})">`).replace(/<\/svg>\s*$/, "</g></svg>");

// Cap canvases at 2000x2000 (4 Mpx) while tiling at 2x scale so pixel-diff bounds stay valid.
const TILE = 2000;

function tilesFor(width: number, height: number) {
  const full = { width: Math.ceil(width * 2), height: Math.ceil(height * 2) };
  const tiles: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (let y = 0; y < full.height; y += TILE) {
    for (let x = 0; x < full.width; x += TILE) {
      tiles.push({ x, y, width: Math.min(TILE, full.width - x), height: Math.min(TILE, full.height - y) });
    }
  }
  return { full, tiles };
}

async function comparePairs(page: Page, svgs: string[], pairs: Array<[number, number]>, width: number, height: number) {
  const { full, tiles } = tilesFor(width, height);
  return page.evaluate(
    async ({ svgs, pairs, full, tiles }) => {
      const images: HTMLImageElement[] = [];
      for (const svg of svgs) {
        const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
        const img = new Image();
        img.src = url;
        await img.decode();
        URL.revokeObjectURL(url);
        images.push(img);
      }
      const canvases = images.map(() => document.createElement("canvas"));
      let canvas = { width: 0, height: 0 };
      let inked = 0;
      const diffs = pairs.map(() => ({ pixels: 0, worst: 0 }));
      for (const tile of tiles) {
        const data = images.map((img, n) => {
          const c = canvases[n] as HTMLCanvasElement;
          c.width = tile.width;
          c.height = tile.height;
          canvas = { width: Math.max(canvas.width, c.width), height: Math.max(canvas.height, c.height) };
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("no 2d context");
          ctx.drawImage(img, -tile.x, -tile.y, full.width, full.height);
          const raw = ctx.getImageData(0, 0, tile.width, tile.height).data;
          return new Uint32Array(raw.buffer, raw.byteOffset, raw.byteLength >>> 2);
        });
        const base = data[0] ?? new Uint32Array();
        for (let i = 0; i < base.length; i++) if (base[i] !== 0) inked++;
        for (let p = 0; p < pairs.length; p++) {
          const [aIdx, bIdx] = pairs[p] as [number, number];
          const a = data[aIdx] as Uint32Array;
          const b = data[bIdx] as Uint32Array;
          const total = diffs[p] as { pixels: number; worst: number };
          for (let i = 0; i < a.length; i++) {
            const av = a[i] as number;
            const bv = b[i] as number;
            if (av === bv) continue;
            total.pixels++;
            let d = Math.abs((av & 255) - (bv & 255));
            const g = Math.abs(((av >>> 8) & 255) - ((bv >>> 8) & 255));
            if (g > d) d = g;
            const r = Math.abs(((av >>> 16) & 255) - ((bv >>> 16) & 255));
            if (r > d) d = r;
            const al = Math.abs((av >>> 24) - (bv >>> 24));
            if (al > d) d = al;
            if (d > total.worst) total.worst = d;
          }
        }
      }
      return { canvas, inked, diffs };
    },
    { svgs, pairs, full, tiles },
  );
}

async function compareRasters(page: Page, svgs: string[], width: number, height: number) {
  const { canvas, inked, diffs } = await comparePairs(
    page,
    svgs,
    [
      [0, 1],
      [0, 2],
      [0, 3],
    ],
    width,
    height,
  );
  const [served, tiny, visible] = diffs;
  return { canvas, inked, served, tiny, visible };
}

test("the pixel comparison caps each canvas at 4 Mpx before drawing, even for a 4,000 x 6,000 viewBox", {
  tag: "@once",
}, async ({ page }) => {
  const { full, tiles } = tilesFor(4000, 6000);
  expect(full).toEqual({ width: 8000, height: 12000 });
  for (const tile of tiles) {
    expect(Math.max(tile.width, tile.height)).toBeLessThanOrEqual(TILE);
    expect(tile.width * tile.height).toBeLessThanOrEqual(4_000_000);
  }
  expect(tiles.reduce((sum, t) => sum + t.width * t.height, 0)).toBe(full.width * full.height);
  expect(tilesFor(1050, 1050).tiles).toHaveLength(4);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1050 1050"><path fill="#111" d="M0 0H1050V1050Z"/></svg>`;
  await page.setContent("<!doctype html><title>cap</title>");
  const result = await compareRasters(page, [svg, svg, nudged(svg, 0.003), nudged(svg, 0.5)], 1050, 1050);
  expect(result.canvas).toEqual({ width: TILE, height: TILE });
  expect(result.served).toEqual({ pixels: 0, worst: 0 });
  expect(result.inked).toBeGreaterThan(0);
});

async function roundingDifference(page: Page, before: string, after: string, width: number, height: number) {
  const result = await compareRasters(
    page,
    [before, after, nudged(before, 1 / 6, 1 / 6), nudged(before, 1 / 6, -1 / 6)],
    width,
    height,
  );
  const [downRight, upRight] = [result.tiny ?? { pixels: 0, worst: 0 }, result.visible ?? { pixels: 0, worst: 0 }];
  return {
    served: result.served ?? { pixels: 0, worst: 0 },
    downRight,
    upRight,
    limit: {
      pixels: Math.max(downRight.pixels, upRight.pixels),
      worst: Math.max(downRight.worst, upRight.worst),
    },
  };
}

test("the grid's rounding bound allows a long 45° line and still fails an added block or moved corner", {
  tag: "@once",
}, async ({ page }) => {
  await page.setContent("<!doctype html><title>rounding bound</title>");
  const drawing = (d: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#111" d="${d}"/></svg>`;
  const square = "M70 10 80 10 80 20 70 20Z";
  const before = drawing(`M10.2 10.8 90.2 90.8 88.2 92.8 8.2 12.8Z${square}`);
  const gridded = compactDrawing(gridDrawing(before));
  const ok = await roundingDifference(page, before, gridded, 100, 100);
  expect(ok.served.pixels).toBeGreaterThan(ok.downRight.pixels);
  expect(ok.served.pixels).toBeLessThan(ok.limit.pixels);
  expect(ok.served.worst).toBeLessThanOrEqual(ok.limit.worst);

  const withBlock = gridded.replace('"/>', 'M5 75 15 75 15 85 5 85Z"/>');
  const added = await roundingDifference(page, before, withBlock, 100, 100);
  expect(added.served.worst).toBeGreaterThan(added.limit.worst);

  const shifted = drawing(`M10.2 10.8 90.2 90.8 84 94 8.2 12.8Z${square}`);
  const moved = await roundingDifference(page, before, compactDrawing(gridDrawing(shifted)), 100, 100);
  expect(moved.served.worst).toBeGreaterThan(moved.limit.worst);
});

// Chromium single-precision SVG paths drift up to 0.003 units; compare against a 0.003-unit control and 32/255 delta.
test("the served drawings draw what the build's grid draws, closer than a 0.003 px move, and the committed drawings within the grid's rounding", {
  tag: "@once",
}, async ({ page, request }) => {
  test.setTimeout(120_000);
  const WORST_LEVELS = 32;
  await page.setContent("<!doctype html><title>compare</title>");
  for (const code of Object.values(DRAWINGS)) {
    for (const view of [...VIEWS, ...EXTRA_VIEWS]) {
      const file = drawingFile(code, view);
      const before = cleanDrawing(readFileSync(`${REPO}${file}`, "utf8"));
      const response = await request.get(`/${file}`);
      expect(response.status(), file).toBe(200);
      const after = await response.text();
      expect(() => cleanDrawing(after), file).not.toThrow();
      expect(cleanDrawing(after), file).toBe(after);
      expect(after.length, file).toBeLessThanOrEqual(before.length);
      if (COMPACTED_TODAY.has(code)) expect(after.length, file).toBeLessThan(before.length);
      const { width, height } = viewBoxSize(before);
      const gridded = viewBoxSize(after).width !== width;
      const source = gridded ? gridDrawing(before) : before;
      const unit = gridded ? 3 : 1;
      const svgs = gridded
        ? [
            source,
            after,
            nudged(source, 0.003 * unit),
            nudged(source, 0.5 * unit),
            before,
            nudged(before, 1 / 6, 1 / 6),
            nudged(before, 1 / 6, -1 / 6),
          ]
        : [source, after, nudged(source, 0.003 * unit), nudged(source, 0.5 * unit)];
      const pairs: Array<[number, number]> = gridded
        ? [
            [0, 1],
            [0, 2],
            [0, 3],
            [4, 1],
            [4, 5],
            [4, 6],
          ]
        : [
            [0, 1],
            [0, 2],
            [0, 3],
          ];
      const pass = await comparePairs(page, svgs, pairs, width, height);
      const result = {
        canvas: pass.canvas,
        inked: pass.inked,
        served: pass.diffs[0],
        tiny: pass.diffs[1],
        visible: pass.diffs[2],
      };
      if (gridded) {
        const downRight = pass.diffs[4] ?? { pixels: 0, worst: 0 };
        const upRight = pass.diffs[5] ?? { pixels: 0, worst: 0 };
        const rounding = {
          served: pass.diffs[3] ?? { pixels: 0, worst: 0 },
          downRight,
          upRight,
          limit: {
            pixels: Math.max(downRight.pixels, upRight.pixels),
            worst: Math.max(downRight.worst, upRight.worst),
          },
        };
        const moved = `${file} on the grid: ${JSON.stringify(rounding)}`;
        test.info().annotations.push({ type: "grid pixels", description: moved });
        expect(rounding.served.pixels, moved).toBeLessThan(rounding.limit.pixels);
        expect(rounding.served.worst, moved).toBeLessThanOrEqual(rounding.limit.worst);
      }
      const summary = `${file}: ${JSON.stringify(result)}`;
      test.info().annotations.push({ type: "pixels", description: summary });
      expect(result.inked, summary).toBeGreaterThan(1000);
      expect(result.served?.pixels, summary).toBeLessThanOrEqual(result.tiny?.pixels ?? 0);
      const worst = Math.max(WORST_LEVELS, result.tiny?.worst ?? 0);
      expect(result.served?.worst, summary).toBeLessThanOrEqual(worst);
      expect(result.visible?.worst, summary).toBeGreaterThan(worst);
      expect(result.visible?.pixels, summary).toBeGreaterThan(result.tiny?.pixels ?? 0);
    }
  }
});
