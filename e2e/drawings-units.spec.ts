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

/** Every unit label's unit, canonical value, imperial text (written at build time) and current text. */
const labels = (page: Page) =>
  page.locator("[data-unit][data-v]").evaluateAll((els) =>
    els.map((el) => ({
      unit: el.getAttribute("data-unit"),
      v: el.getAttribute("data-v"),
      i: el.getAttribute("data-i"),
      text: el.textContent,
    })),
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
    if (!unit || value === null || !label.i) throw new Error(`label ${i} has no unit, value or imperial text`);
    expect(label.text, `${label.unit}:${label.v}`).toBe(label.i);
    // The imperial text is well formed for its unit: grams per litre are always ours; a weight is ounces, pounds, the
    // maker's ounces with our pounds, or a difference in grams too small for ounces; a size is inches.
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

/**
 * Units rule 1 (docs/units.md): a maker's own imperial figure is shown as printed, not worked out from the metric
 * one. Aer prints the Travel Pack 4 Ultra at 3.28 lb and 19.25 in tall (1480 g and 490 mm alone would read 3.26 lb
 * and 19.3 in); ULA prints the Ultra Dragonfly at 27.4 oz, which the card shows with our pounds.
 */
test("in imperial the built pages show the makers' own pounds, ounces and inches", async ({ page }) => {
  await page.goto(LISTING);
  await page.evaluate((key) => localStorage.setItem(key, "imperial"), UNITS_KEY);
  await page.goto(BAG);
  await settled(page);
  // A one-build bag page has no Versions table (F-6), so its spec grid carries the maker's pounds.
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
  // Db (1.15 lb) and Matador (18 oz) are joint lightest at 520 g: the rank, from the grams, says so in imperial.
  await expect(page.locator(".gl-rank .u-i", { hasText: "(520 g each)" }).first()).toBeVisible();
  await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
});

/**
 * Units rule 5 (docs/units.md, ADR-0052): volume is never switched. In imperial every capacity on the listing (hero
 * facts, cards, comparison table) and on a bag page (hero, spec sheet, builds table) still reads in litres, and no
 * page text names cubic inches.
 */
test("in imperial every capacity on the listing and a bag page reads in litres", async ({ page }) => {
  await page.goto(LISTING);
  await page.evaluate((key) => localStorage.setItem(key, "imperial"), UNITS_KEY);
  for (const path of [LISTING, BAG, MULTI_BAG]) {
    await page.goto(path);
    await settled(page);
    expect(await page.evaluate(() => document.documentElement.dataset.units), path).toBe("imperial");
    // The weights did switch, so the page really is in imperial (`\s` takes the U+202F before a unit).
    await expect(page.locator('[data-unit="g"]').first()).toHaveText(/\s(?:oz|lb)\)?$/);
    const volumes = await page.locator(".litres").allTextContents();
    // One-build bag pages drop the Versions table (hero + spec sheet = 2); multi-build pages keep it (hero + spec + rows >= 4).
    const minVolumes = path === LISTING ? 20 : path === MULTI_BAG ? 4 : 2;
    expect(volumes.length, path).toBeGreaterThanOrEqual(minVolumes);
    // One volume, or a range written with the unit once ("20.5–30 L"), its unit joined by U+202F.
    for (const v of volumes) expect(v, path).toMatch(/^\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?\u202fL$/);
    expect(await page.locator('[data-unit="l"]').count(), path).toBe(0);
    expect(await page.locator("body").textContent(), path).not.toMatch(/\bcu\.?\s*in\b|in³|cubic inch/i);
  }
  await page.goto(BAG);
  await settled(page);
  await expect(page.locator(".bag-hero .lede")).toContainText(/\d\sL\s*$/);
  await page.goto(LISTING);
  await settled(page);
  // The listing's hero gives the volume range as its first fact, in litres.
  await expect(page.locator(".hero-facts .chip").first()).toHaveText(/^\d+(?:\.\d+)?–\d+(?:\.\d+)?\sL$/);
  await expect(page.locator(".site-footer .foot-i")).toHaveText("litres, pounds");
  await expect(page.locator(".site-footer .foot-i")).toBeVisible();
  await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
});

/** The drawing moved by `(x, y)` viewBox units (a control: a shift too small to see, or one big enough to). */
const nudged = (svg: string, x: number, y = x): string =>
  svg.replace(/(<svg\b[^>]*>)/, `$1<g transform="translate(${x} ${y})">`).replace(/<\/svg>\s*$/, "</g></svg>");

/**
 * The raster cap: no canvas over 2,000 x 2,000 px (4 Mpx, 16 MB of pixels), whatever a drawing's viewBox says. The
 * comparison still runs at twice the viewBox size, the scale its bounds were measured at (at any other scale even
 * the 0.003 px control changes by more), so it draws the drawing in tiles of at most that size.
 */
const TILE = 2000;

/** The full raster at 2x and the tiles that cover it, each at most `TILE` a side, at whole-pixel offsets. */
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

/**
 * Draws each SVG at 2x, one tile at a time on canvases no larger than the cap (the reference, the served file and
 * both controls alike), and compares each with the first. Each tile is the full drawing moved by whole pixels, so
 * every pixel is the one a single 2x canvas would hold. Returns the largest canvas it made.
 */
async function compareRasters(page: Page, svgs: string[], width: number, height: number) {
  const { full, tiles } = tilesFor(width, height);
  return page.evaluate(
    async ({ svgs, full, tiles }) => {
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
      const totals = images.map(() => ({ pixels: 0, worst: 0 }));
      for (const tile of tiles) {
        const data = images.map((img, n) => {
          const c = canvases[n] as HTMLCanvasElement;
          c.width = tile.width;
          c.height = tile.height;
          canvas = { width: Math.max(canvas.width, c.width), height: Math.max(canvas.height, c.height) };
          const ctx = c.getContext("2d");
          if (!ctx) throw new Error("no 2d context");
          ctx.drawImage(img, -tile.x, -tile.y, full.width, full.height);
          return ctx.getImageData(0, 0, tile.width, tile.height).data;
        });
        const [base = new Uint8ClampedArray()] = data;
        for (let i = 3; i < base.length; i += 4) if (base[i]) inked++;
        for (const [n, other] of data.entries()) {
          const total = totals[n] as { pixels: number; worst: number };
          for (let i = 0; i < base.length; i += 4) {
            let d = 0;
            for (let k = 0; k < 4; k++) d = Math.max(d, Math.abs((base[i + k] ?? 0) - (other[i + k] ?? 0)));
            if (d > 0) total.pixels++;
            total.worst = Math.max(total.worst, d);
          }
        }
      }
      const [, served, tiny, visible] = totals;
      return { canvas, inked, served, tiny, visible };
    },
    { svgs, full, tiles },
  );
}

test("the pixel comparison caps each canvas at 4 Mpx before drawing, even for a 4,000 x 6,000 viewBox", async ({
  page,
}) => {
  const { full, tiles } = tilesFor(4000, 6000);
  expect(full).toEqual({ width: 8000, height: 12000 });
  for (const tile of tiles) {
    expect(Math.max(tile.width, tile.height)).toBeLessThanOrEqual(TILE);
    expect(tile.width * tile.height).toBeLessThanOrEqual(4_000_000);
  }
  expect(tiles.reduce((sum, t) => sum + t.width * t.height, 0)).toBe(full.width * full.height);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4000 6000"><path fill="#111" d="M0 0H4000V6000Z"/></svg>`;
  await page.setContent("<!doctype html><title>cap</title>");
  const result = await compareRasters(page, [svg, svg, nudged(svg, 0.003), nudged(svg, 0.5)], 4000, 6000);
  expect(result.canvas).toEqual({ width: TILE, height: TILE });
  expect(result.served).toEqual({ pixels: 0, worst: 0 });
  expect(result.inked).toBeGreaterThan(0);
});

/**
 * Compares `after` against `before` beside both diagonal moves of a sixth of a unit (down-right and up-right),
 * taking the larger changed-pixel count and larger worst pixel of the two so a long 45° edge is never measured
 * only along its own direction.
 */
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

test("the grid's rounding bound allows a long 45° line and still fails an added block or moved corner", async ({
  page,
}) => {
  await page.setContent("<!doctype html><title>rounding bound</title>");
  // A 45° seam whose edges run parallel to a down-right move; `.2` rounds up and `.8` rounds down, shifting the seam
  // perpendicular to itself, while the integer square beside it stays fixed on the grid so both moves change more pixels.
  const drawing = (d: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#111" d="${d}"/></svg>`;
  const square = "M70 10 80 10 80 20 70 20Z";
  const before = drawing(`M10.2 10.8 90.2 90.8 88.2 92.8 8.2 12.8Z${square}`);
  const gridded = compactDrawing(gridDrawing(before));
  const ok = await roundingDifference(page, before, gridded, 100, 100);
  // Down-right alone runs along the seam and would wrongly reject valid grid rounding.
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

/**
 * Chromium adds each relative step to its current point in single precision, so the served drawings' points land
 * within 0.003 units of the committed ones (the unit test proves them exact in decimal), and anti-aliasing turns that
 * into small changes in edge pixels. So the comparison is against a control: the committed drawing moved by 0.003
 * units. The served drawing must differ from the committed one in no more pixels than that control does, and in any
 * pixel by no more than 32 levels of 255, or than the control's worst pixel where that is higher; a move of 0.5 units
 * must fail both, so the comparison can see a real change.
 *
 * A drawing the build redraws on its grid (`gridDrawing`) is held to that bound against the grid's own drawing, and
 * against the committed one to fewer changed pixels, and no larger a change in any pixel, than the larger of both
 * diagonal moves of a sixth of a unit each way (the most the grid's rounding moves any point). Comparing both
 * diagonals keeps a long 45° edge from being judged only by a move along it, while an added block or moved corner
 * still exceeds the pixel bound.
 */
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
      // The build checks a drawing before it writes it. The same strict check on the served file refuses anything that
      // could draw differently by theme or screen (a style, a media rule, a system colour), so one setup is enough.
      expect(() => cleanDrawing(after), file).not.toThrow();
      expect(cleanDrawing(after), file).toBe(after);
      // A future drawing compaction cannot rewrite ships unchanged; the sets mapped today must be smaller.
      expect(after.length, file).toBeLessThanOrEqual(before.length);
      if (COMPACTED_TODAY.has(code)) expect(after.length, file).toBeLessThan(before.length);
      const { width, height } = viewBoxSize(before);
      // The build serves the grid's form only where that downloads smaller; the served viewBox says which one this is.
      const gridded = viewBoxSize(after).width !== width;
      const source = gridded ? gridDrawing(before) : before;
      // A grid unit is a third of the committed drawing's, so the same move is three times as many of them.
      const unit = gridded ? 3 : 1;
      const result = await compareRasters(
        page,
        [source, after, nudged(source, 0.003 * unit), nudged(source, 0.5 * unit)],
        width,
        height,
      );
      if (gridded) {
        const rounding = await roundingDifference(page, before, after, width, height);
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
