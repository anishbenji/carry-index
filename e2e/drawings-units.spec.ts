import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { cleanDrawing, compactDrawing, gridDrawing, inRawFrame, viewBoxOf } from "../apps/web/build/drawings.ts";
import type { PreparedRow } from "../apps/web/build/prepared-drawings.ts";
import { PREPARED_ROWS, readRows } from "../apps/web/build/prepared-drawings.ts";
import { DRAWINGS } from "../apps/web/src/drawings.ts";
import { UNITS_KEY } from "../apps/web/src/scripts/prefs.ts";
import { formatImperial, parseUnit } from "../apps/web/src/scripts/units.ts";
import { comparePairs, nudged, TILE, tilesFor } from "../tools/drawings/paint.ts";
import { approvedViews } from "./drawing-catalogue.ts";
import { inParts } from "./parts.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const LISTING = "/backpacks/uhmwpe";
const BAG = "/bags/aer-travel-pack-4-28l";
const MULTI_BAG = "/bags/ula-dragonfly-30l";
async function countLabelWrites(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as Window & { __cjLabelWrites?: number };
    w.__cjLabelWrites = 0;
    new MutationObserver((records) => {
      for (const r of records) {
        if (r.removedNodes.length > 0 && (r.target as Element).closest?.("[data-i]")) {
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
  page.locator("[data-i]").evaluateAll((els) =>
    els.map((el) => ({
      // The lines comparing versions leave the mark off their weights; the checks below hold each one to grams.
      unit: el.matches('[data-g], .ataglance [data-i]:not([data-i$="in"], [data-i$="L/lb"])')
        ? "g"
        : el.matches('[data-i$="in"]')
          ? "mm"
          : el.matches('[data-i$="L/lb"]')
            ? "gpl"
            : null,
      metric: el.getAttribute("data-m"),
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
    const original = metric[i];
    if (!unit || !original?.text || !label.i) throw new Error(`label ${i} has no unit, value or imperial text`);
    expect(label.unit).toBe(original.unit);
    expect(label.metric).toBe(original.text);
    const suffix = { g: "g", mm: "cm", gpl: "g/L" }[unit];
    expect(original.text.endsWith(`\u202f${suffix}`)).toBe(true);
    const digits = original.text.slice(0, -suffix.length - 1).replaceAll("\u202f", "");
    expect(digits, original.text).toMatch(/^\d+(?:\.\d+)?$/);
    const value = Number(digits);
    expect(Number.isFinite(value), original.text).toBe(true);
    expect(label.text, original.text).toBe(label.i);
    if (unit === "gpl") expect(label.i, original.text).toBe(formatImperial("gpl", value));
    if (unit === "g") {
      expect(label.i, original.text).toMatch(
        /^(?:\d+\u202flb )?\d+(?:\.\d+)?\u202f(?:oz|lb|g)(?: \(\d+\.\d{2}\u202flb\))?$/,
      );
    }
    if (unit === "mm") expect(label.i, original.text).toMatch(/^\d+(?:\.\d{1,2})?\u202fin$/);
  }
  await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
});

test("in imperial every capacity on the listing and a bag page reads in litres", { tag: "@once" }, async ({ page }) => {
  await page.goto(LISTING);
  await page.evaluate((key) => localStorage.setItem(key, "imperial"), UNITS_KEY);
  for (const path of [LISTING, BAG, MULTI_BAG]) {
    await page.goto(path);
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.dataset.units), path).toBe("imperial");
    await expect(page.locator("[data-g]").first()).toHaveText(/\s(?:oz|lb)\)?$/);
    const volumes = await page.locator(".litres").allTextContents();
    const minVolumes = path === LISTING ? 20 : path === MULTI_BAG ? 4 : 2;
    expect(volumes.length, path).toBeGreaterThanOrEqual(minVolumes);
    for (const v of volumes) expect(v, path).toMatch(/^\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?\u202fL$/);
    expect(await page.locator(".litres[data-i]").count(), path).toBe(0);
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

/** A served drawing as a page shows it, cut off at its own frame less `narrower` units, in its place in its raw frame. */
function cutAtItsFrame(served: string, { frame, grid }: PreparedRow, narrower = 0): string {
  const [x, y, whole, height] = viewBoxOf(served);
  const width = whole - narrower * grid;
  const own = served
    .replace(/ viewBox="[^"]*"/, ` viewBox="${x} ${y} ${width} ${height}"`)
    .replace("<svg", `<svg x="${x}" y="${y}" width="${width}" height="${height}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${frame.map((n) => n * grid).join(" ")}">${own}</svg>`;
}

// Importing a drawing paints it beside its raw one (`tools/drawings/paint.ts`); this paints what the site serves.
for (const { name, items: sets } of inParts(Object.entries(DRAWINGS)))
  test(`the served drawings are the committed ones, and a browser paints all of each inside its own frame ${name}`, {
    tag: "@once",
  }, async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.setContent("<!doctype html><title>compare</title>");
    expect(sets.length).toBeGreaterThan(0);
    for (const [slug, code] of sets) {
      const rows = readRows(code, readFileSync(`${REPO}drawings/${code}/sketch/${PREPARED_ROWS}`, "utf8"));
      for (const path of approvedViews(slug)) {
        const file = path.slice(1);
        const response = await request.get(path);
        expect(response.status(), file).toBe(200);
        const served = await response.text();
        expect(served, file).toBe(readFileSync(`${REPO}${file}`, "utf8"));
        expect(cleanDrawing(served), file).toBe(served);
        const row = rows[basename(file)];
        if (!row) throw new Error(`${file} has no row`);
        const [, , width, height] = row.frame;
        const { inked, diffs } = await comparePairs(
          page,
          [inRawFrame(served, row), cutAtItsFrame(served, row), cutAtItsFrame(served, row, 2)],
          [
            [0, 1],
            [0, 2],
          ],
          width,
          height,
        );
        const [own, narrower] = diffs;
        expect(inked, file).toBeGreaterThan(1000);
        // Ink cut off turns pixels from black to white; an edge smoothed another way changes them by less than a third.
        expect(own?.worst, file).toBeLessThan(128);
        // The frame ends within two units of the ink, so one that much narrower must fail.
        expect(narrower?.worst, file).toBeGreaterThan(128);
      }
    }
  });
