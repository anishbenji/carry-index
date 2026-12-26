import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { DRAWING_PAIR_WIDTH, drawingScales } from "../apps/web/src/drawing-scale.ts";
import { openingKey } from "../apps/web/src/drawing-sets.ts";
import type { View } from "../apps/web/src/drawings.ts";
import { BODY_BOXES, BODY_CENTRES, DRAWINGS, SCALED_VIEWS } from "../apps/web/src/drawings.ts";
import { formatCm } from "../apps/web/src/listing-view.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import {
  drawingAt,
  exportedDrawingSets,
  exportedListing,
  exportedModels,
  framedShare,
  listingFitIsoShare,
  recordedViews,
  setDrawings,
  setPanel,
} from "./drawing-catalogue.ts";
import { backpackCards } from "./drawing-scroll.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { cardPages } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";
const MODELS = exportedModels();
let SETS: ReturnType<typeof exportedDrawingSets>;
const scaledCount = (slug: string) =>
  Object.keys(SETS[slug] ?? {}).filter((view) => view !== "packed" && view !== "open").length;
const LISTED_MODELS = exportedListing();
const LISTED = LISTED_MODELS.map((model) => model.slug);
const listedModel = (slug: string): PublicModel => {
  const model = LISTED_MODELS.find((m) => m.slug === slug);
  if (!model) throw new Error(`Missing model ${slug}`);
  return model;
};
// The listings show backpacks only, and the build works their scale out over them alone (site.ts, static-site.ts).
const BACKPACKS = MODELS.filter(isBackpack);
let BAND_SCALE: ReturnType<typeof drawingScales>[string] | undefined;
// Loaded here, not with the file: Playwright loads every file just to list the tests.
test.beforeAll(() => {
  test.setTimeout(120_000);
  SETS = exportedDrawingSets();
  BAND_SCALE = drawingScales(BACKPACKS, SETS)["backpack:0"];
});
const openingHeight = (models: readonly PublicModel[], slug: string): number => {
  const model = models.find((m) => m.slug === slug);
  const height = model && modelSummary(model).versions[0].dimensionsMm?.height;
  if (!height) throw new Error(`Missing height for ${slug}`);
  return height;
};
interface DrawingGeometry {
  src: string | null;
  width: number;
  height: number;
  rectWidth: number;
  rectHeight: number;
}

test("both listings show every exported view at the same scale", { tag: "@once" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const measurements: Record<string, DrawingGeometry[]>[] = [];
  for (const path of ["/backpacks", LISTING]) {
    const drawn: Record<string, DrawingGeometry[]> = {};
    for (const address of await cardPages(page.request, path)) {
      await page.goto(address);
      const cards = page.locator("li.card");
      await cards.locator(".draw img").evaluateAll(async (images) => {
        await document.fonts.ready;
        for (const image of images) {
          const img = image as HTMLImageElement;
          img.loading = "eager";
          await img.decode();
        }
      });
      Object.assign(
        drawn,
        await cards.evaluateAll(
          (cards) =>
            Object.fromEntries(
              cards.map((card) => [
                card.getAttribute("data-model"),
                [...card.querySelectorAll(".draw img")].map((img) => ({
                  src: img.getAttribute("src"),
                  width: parseFloat(getComputedStyle(img).width) * parseFloat(getComputedStyle(img).zoom),
                  height: parseFloat(getComputedStyle(img).height) * parseFloat(getComputedStyle(img).zoom),
                  rectWidth: img.getBoundingClientRect().width,
                  rectHeight: img.getBoundingClientRect().height,
                })),
              ]),
            ) as Record<string, DrawingGeometry[]>,
        ),
      );
    }
    // /backpacks lists every drawn backpack; the UHMWPE listing the catalogue's UHMWPE section, whatever cards it renders.
    const expected = (path === "/backpacks" ? BACKPACKS.map((model) => model.slug) : LISTED).filter(
      (slug) => slug in SETS,
    );
    expect(expected.length, path).toBeGreaterThan(0);
    if (path === LISTING) expect(new Set(Object.keys(drawn)), path).toEqual(new Set(LISTED));
    for (const slug of expected) expect(drawn[slug], `${path}: ${slug}`).toHaveLength(scaledCount(slug));
    measurements.push(drawn);
  }
  const [all, listed] = measurements;
  if (!all || !listed) throw new Error("Missing listing measurements");
  const first = Object.fromEntries(Object.entries(all).filter(([slug]) => slug in listed));
  const second = listed;
  expect(new Set(Object.keys(first))).toEqual(new Set(Object.keys(second)));
  // A bag can open on a taller version on one listing than on the other, so its sizes differ. Each must then be its own
  // height at the scale measured from the other bags; a bag that opens on the same height must match exactly.
  const sameHeight = (slug: string) =>
    !(slug in SETS) || openingHeight(BACKPACKS, slug) === openingHeight(LISTED_MODELS, slug);
  const used = (values: typeof first) =>
    Object.fromEntries(
      Object.entries(values)
        .filter(([slug]) => sameHeight(slug))
        .map(([slug, views]) => [slug, views.map(({ src, width, height }) => ({ src, width, height }))]),
    );
  expect(Object.keys(used(first)).length).toBeGreaterThan(0);
  expect(used(first)).toEqual(used(second));
  const sides = Object.keys(used(first)).flatMap((slug) => {
    const side = SETS[slug]?.side;
    const px = first[slug]?.find(({ src }) => src === side?.src)?.height;
    return side && px ? [{ px, mm: openingHeight(BACKPACKS, slug) * (side.scale ?? 1) }] : [];
  });
  const pxPerMm = sides.reduce((sum, { px }) => sum + px, 0) / sides.reduce((sum, { mm }) => sum + mm, 0);
  const ownScale = (models: readonly PublicModel[], slug: string, views: readonly DrawingGeometry[] = []) => {
    const iso = SETS[slug]?.iso?.src;
    const mean =
      views.reduce((sum, { src, height }) => sum + (src === iso ? 0 : height * framedShare(drawingAt(slug, src))), 0) /
      (views.length - 1);
    for (const { src, width, height } of views) {
      const drawing = drawingAt(slug, src);
      const scale = drawing.scale ?? 1;
      // The page rounds the version's height, then the view's, and takes the width up to a whole pixel. The ¾ is as tall
      // as the other views' mean, each in its committed frame and rounded once in it and once trimmed: 1.17 px at most,
      // measured 26 Dec 2026.
      const [tall, slack] =
        src === iso
          ? [mean / framedShare(drawing), 1.5]
          : [openingHeight(models, slug) * scale * pxPerMm, (scale + 1) / 2];
      expect(Math.abs(height - tall), `${slug}: ${src} height`).toBeLessThanOrEqual(slack);
      expect(width, `${slug}: ${src} width`).toBe(Math.ceil((height * drawing.width) / drawing.height - 1e-9));
    }
  };
  for (const slug of Object.keys(first).filter((slug) => !sameHeight(slug))) {
    ownScale(BACKPACKS, slug, first[slug]);
    ownScale(LISTED_MODELS, slug, second[slug]);
  }
  for (const [slug, views] of Object.entries(first)) {
    expect(
      views.map((view) => view.src),
      `${slug}: the same views`,
    ).toEqual(second[slug]?.map((view) => view.src));
    for (const [index, view] of views.entries()) {
      const other = second[slug]?.[index];
      if (!other) throw new Error("Missing matching view");
      const [wider, taller] = [view.width / other.width, view.height / other.height];
      expect(Math.abs(view.rectWidth - other.rectWidth * wider), `${slug}: rendered width`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(view.rectHeight - other.rectHeight * taller), `${slug}: rendered height`).toBeLessThanOrEqual(
        0.01,
      );
    }
  }
});

function boxedViews(slug: string, views: readonly View[]): View[] {
  const code = DRAWINGS[slug];
  const set = SETS[slug];
  if (!code || !set) return [];
  return views.filter((view) => set[view] && BODY_BOXES[code]?.[view]).sort();
}

const drawn = (measured: readonly Measured[]): View[] => measured.map((m) => m.view).sort();

interface Measured {
  view: "front" | "side" | "back" | "iso";
  body: number;
  base: number;
  top: number;
  bottom: number;
  /** Where the middle of its body stands across the page. */
  middle: number;
  /** The view's own height line. */
  line: { base: number; length: number } | undefined;
  /** From the lowest ink of the view's row to its width line, on the screen. */
  gap: number | undefined;
}

/** Where each view's measured body stands in the drawing the page serves, which is trimmed to its ink. */
function servedBoxes(
  slug: string,
): Partial<Record<string, { top: number; bottom: number; height: number; middle: number }>> {
  return Object.fromEntries(
    boxedViews(slug, ["front", "side", "back"]).map((view) => {
      const drawing = SETS[slug]?.[view];
      const [top, bottom] = BODY_BOXES[DRAWINGS[slug] ?? ""]?.[view as "front" | "side" | "back"] ?? [0, 0];
      if (!drawing) throw new Error(`${slug}: no ${view} drawing`);
      const foot = drawing.height - (drawing.below ?? 0);
      const middle = (drawing.middle ?? drawing.width / 2) / drawing.width;
      return [view, { top: foot - (bottom - top), bottom: foot, height: drawing.height, middle }];
    }),
  );
}

async function measure(scope: Locator, slug: string): Promise<Measured[]> {
  const page = scope.page();
  await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>("img")];
    for (const img of imgs) img.loading = "eager";
    await Promise.all(imgs.map((img) => img.decode().catch(() => undefined)));
    await document.fonts.ready;
  });
  const read = await scope.locator("img").evaluateAll((els, boxes) => {
    const out = [];
    const shown = (el: Element | null | undefined) => (el?.checkVisibility({ visibilityProperty: true }) ? el : null);
    for (const el of els as HTMLImageElement[]) {
      if (!el.checkVisibility()) continue;
      const view = /-sketch-(front|side|back|iso)\.svg\?v=[0-9a-f]{6}$/.exec(el.getAttribute("src") ?? "")?.[1];
      const box = boxes[view ?? ""];
      if (!box) continue;
      const drawn = el.getBoundingClientRect();
      const vw = el.closest(".vw");
      const line = shown(vw?.querySelector(".im:not(.tilted) > .dh > span"))?.getBoundingClientRect();
      const width = shown(vw?.querySelector(":scope > .dw"));
      // The images beside it, for a page that stacks its rows and for a strip that holds them all in one. The ¾ stands
      // on its own label.
      const row = [...(vw?.closest(".draw")?.querySelectorAll('.dviews img:not([src*="-sketch-iso."])') ?? [])]
        .map((img) => img.getBoundingClientRect())
        .filter((img) => img.width && img.top < drawn.bottom && drawn.top < img.bottom);
      const lowest = Math.max(...row.map((img) => img.bottom));
      out.push({
        view,
        body: ((box.bottom - box.top) / box.height) * drawn.height,
        base: drawn.top + (box.bottom / box.height) * drawn.height + scrollY,
        top: drawn.top + scrollY,
        bottom: drawn.bottom + scrollY,
        middle: drawn.left + box.middle * drawn.width,
        line: line && { base: line.bottom + scrollY, length: line.height },
        gap: width ? width.getBoundingClientRect().top - lowest : undefined,
      });
    }
    return out;
  }, servedBoxes(slug));
  return read as Measured[];
}

const reference = (code: string) => (BODY_CENTRES[code]?.side === null ? "front" : "side");
/** A view with its lines along its own axes, which e2e/true-length-lines.spec.ts checks, so it shares no level base. */
const tilted = (code: string, view: View) => BODY_BOXES[code]?.[view]?.[3] !== undefined;
const sameRow = (a: Measured, b: Measured) => a.top < b.bottom && b.top < a.bottom;

function check(pair: Measured[], other: Measured[], code: string, where: string): number {
  for (const m of [...pair, ...other]) {
    if (tilted(code, m.view)) continue;
    const label = `${where} ${code} ${m.view}`;
    if (m.line) {
      expect(Math.abs(m.line.base - m.base), `${label}: its height line on its body's base`).toBeLessThanOrEqual(1);
      expect(Math.abs(m.line.length - m.body), `${label}: its height line as tall as its body`).toBeLessThanOrEqual(1);
    }
    if (m.gap !== undefined)
      expect(Math.abs(m.gap - 10), `${label}: ${m.gap} px from its row's ink to its width line`).toBeLessThanOrEqual(1);
  }
  const side = pair.find((m) => m.view === reference(code));
  if (!side) return 0;
  let placed = 0;
  for (const m of [...pair, ...other]) {
    if (m === side) continue;
    const label = `${where} ${code} ${m.view}: body base against the side view's`;
    if (!tilted(code, m.view) && !tilted(code, side.view) && pair.includes(m) && sameRow(m, side)) {
      expect(Math.abs(m.base - side.base), `${label}, on the page`).toBeLessThanOrEqual(1);
      placed++;
    }
    if (SCALED_VIEWS[code]?.includes(m.view)) {
      expect(Math.abs(m.body / side.body - 1), `${where} ${code} ${m.view}: body height`).toBeLessThan(0.015);
    }
  }
  return placed;
}

/**
 * The width line of a back alone in its row, against the ink the browser paints: 10 px under it, all of which shows,
 * with room beside both ends.
 */
async function checkLoneBack(draw: Locator, where: string): Promise<void> {
  const view = draw.locator(".v-fs > .vw ~ .vw");
  const src = await view.locator("img").getAttribute("src");
  if (!src) throw Error(`${where}: no back drawing`);
  // Measured on a blank page: the site's own policy blocks parsing a file into its page.
  const sheet = await draw.page().context().newPage();
  await sheet.setContent(await (await draw.page().request.get(src)).text());
  const ink = await sheet.locator("svg").evaluate((el) => {
    const frame = el.getBoundingClientRect();
    const px = frame.width / (el as unknown as SVGSVGElement).viewBox.baseVal.width;
    // A shape's box leaves its stroke out, half of which is outside it.
    const feet = [...el.querySelectorAll("path, line, rect, circle, ellipse, polyline, polygon")].map((shape) => {
      const { stroke, strokeWidth } = getComputedStyle(shape);
      return shape.getBoundingClientRect().bottom + (stroke === "none" ? 0 : (Number.parseFloat(strokeWidth) / 2) * px);
    });
    return (Math.max(...feet) - frame.top) / frame.height;
  });
  await sheet.close();
  const back = await view.evaluate((vw, ink) => {
    const [img, width] = ["img", ".dw span svg"].map((selector) => vw.querySelector(selector));
    const panel = vw.closest(".draw")?.getBoundingClientRect();
    if (!img || !width || !panel) throw Error("Missing the back or its width line");
    const box = img.getBoundingClientRect();
    const line = width.getBoundingClientRect();
    return {
      gap: line.top - box.top - ink * box.height,
      shown: box.height - ink * box.height,
      beside: Math.min(line.left - panel.left, panel.right - line.right),
    };
  }, ink);
  expect(back.shown, `${where}: the back's box holds the whole bag`).toBeGreaterThanOrEqual(0);
  expect(back.beside, `${where}: room beside the width line's ends`).toBeGreaterThanOrEqual(3);
  expect(back.gap, `${where}: the back's width line 10 px under the bag`).toBeGreaterThanOrEqual(8);
  expect(back.gap, `${where}: the back's width line 10 px under the bag`).toBeLessThanOrEqual(12);
}

/** Bags whose rows fill the panel, so their back cannot come all the way under the front, and the px it stays off it. */
const CROWDED: Partial<Record<string, number>> = { "alpaka-flight-pouch": 13, "aer-street-sling": 18 };

/** The same on a list, whose panel is narrower, in the drawings' own px before their zoom. */
const LIST_CROWDED: typeof CROWDED = { "alpaka-flight-pouch": 36 };

/** On a desktop, which shows every row at once, a back that starts a row stands under the front. */
function checkUnder(views: Measured[], code: string, where: string, most = 1.5): void {
  const [front, side, back] = ["front", "side", "back"].map((view) =>
    views.find((m) => m.view === view && !tilted(code, m.view)),
  );
  if (!front || !back || sameRow(front, back) || (side && sameRow(side, back))) return;
  const off = Math.abs(front.middle - back.middle);
  expect(off, `${where} ${code}: the back under the front`).toBeLessThanOrEqual(most);
}

async function checkDrawing(draw: Locator, slug: string, code: string, where: string): Promise<number> {
  // A wide bag's first pair holds its front on one row and its side and back on the next (D395).
  const wide = await draw.evaluate((el) => el.classList.contains("wide-bag"));
  const frontSide = await measure(draw.locator(".v-fs"), slug);
  expect(drawn(frontSide), `${where} ${code}: the boxed front and side views drawn`).toEqual(
    boxedViews(slug, wide ? ["front", "side", "back"] : ["front", "side"]),
  );
  const toggle = draw.locator(".vsw input");
  if (!wide && (await toggle.isVisible())) await toggle.check();
  const back = wide ? [] : (await measure(draw.locator(".v-bi"), slug)).filter((m) => m.view === "back");
  if (!wide) expect(drawn(back), `${where} ${code}: the boxed back view drawn`).toEqual(boxedViews(slug, ["back"]));
  const placed = check(frontSide, back, code, where);
  if ((draw.page().viewportSize()?.width ?? 0) >= 900) checkUnder([...frontSide, ...back], code, where, CROWDED[slug]);
  const gaps = await draw.locator(".v-bi .vw").evaluateAll((views) =>
    views.map((view) => {
      const img = view.querySelector("img");
      const label = view.querySelector(".vlab");
      return img && label ? label.getBoundingClientRect().top - img.getBoundingClientRect().bottom : 0;
    }),
  );
  for (const gap of gaps) expect(gap, `${where} ${code} back/3-4 image clears its label`).toBeGreaterThanOrEqual(-0.5);
  if (tilted(code, "back") || !recordedViews(slug).includes("back")) return placed;
  if (wide && !SETS[slug]?.side) await checkLoneBack(draw, `${where} ${code}`);
  const measured = [...frontSide, ...back].find((m) => m.view === "back");
  if (measured) expect(measured.line, `${where} ${code}: the back's height line`).toBeDefined();
  return placed;
}

async function cards(page: Page): Promise<string[]> {
  await page.goto(LISTING);
  return page.locator("li.card").evaluateAll((els) => els.map((e) => e.getAttribute("data-model") ?? ""));
}

async function beside(draw: Locator, where: string): Promise<number> {
  const views = await draw.locator(".v-fs .vw").evaluateAll((els) =>
    els.map((view) => {
      const { top, bottom } = view.getBoundingClientRect();
      const img = view.querySelector("img");
      return { top, bottom, factor: (img?.getBoundingClientRect().width ?? 0) / Number(img?.getAttribute("width")) };
    }),
  );
  const [front, side] = views;
  expect(views, `${where}: front and side`).toHaveLength(2);
  if (!front || !side) return 0;
  expect(front.top < side.bottom && side.top < front.bottom, `${where}: side beside front`).toBe(true);
  expect(front.factor, `${where}: front and side at one factor`).toBeCloseTo(side.factor, 2);
  return Math.round(side.factor * 100) / 100;
}

test("each illustrated listing card draws its side view beside the front, to the listing's one scale", {
  tag: "@once",
}, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let placed = 0;
  const scaled: [px: number, mm: number, slug: string][] = [];
  for (const slug of await cards(page)) {
    // This listing holds only a bag's UHMWPE versions, so the card opens on the first of those, and draws its set.
    const model = listedModel(slug);
    const key = openingKey(model);
    const code = DRAWINGS[key];
    if (!code) continue;
    const set = SETS[key];
    expect(set, `${key}: a drawing code with no drawing set`).toBeTruthy();
    const draw = page.locator(`#bag-${slug} .draw`);
    const images = draw.locator("img");
    await expect(images).toHaveCount(scaledCount(key));
    const pair = draw.locator(".v-fs img");
    await expect(pair.first()).toHaveAttribute("src", set?.front.src ?? "");
    await expect(pair.nth(1)).toHaveAttribute("src", (set?.side ?? set?.back)?.src ?? "");
    for (const image of await images.all()) {
      await expect(image).toHaveAttribute("alt", "");
      await expect(image).toHaveAttribute("width", /^[1-9]\d*$/);
      await expect(image).toHaveAttribute("height", /^[1-9]\d*$/);
    }
    const frontSide = await measure(draw.locator(".v-fs"), key);
    expect(drawn(frontSide), `card ${code}: the boxed front and side views drawn`).toEqual(
      boxedViews(key, reference(code) === "side" ? ["front", "side"] : ["front", "back"]),
    );
    const back = (await measure(draw.locator(".v-bi"), key)).filter((view) => view.view === "back");
    expect(drawn(back), `card ${code}: the boxed back view drawn`).toEqual(
      boxedViews(key, reference(code) === "side" ? ["back"] : []),
    );
    placed += check(frontSide, back, code, "card");
    const sideBody = frontSide.find((view) => view.view === reference(code))?.body ?? 0;
    const ruler = draw.locator(".dh > span svg").first();
    if (await ruler.count()) {
      const rulerHeight = await ruler.evaluate((el) => el.getBoundingClientRect().height);
      expect(Math.abs(rulerHeight - sideBody), `${slug}: height ruler is the side's body`).toBeLessThanOrEqual(1);
    }
    expect(await beside(draw, `card ${code}`)).toBe(1);
    const build = modelSummary(model).versions[0];
    const mm = build.dimensionsMm?.height;
    // A bag with several sets names the one drawn in place of "Sketch".
    const several = model.drawings.some(({ version, expanded }) => version || expanded);
    await expect(draw.locator(".fig-cap > span").first(), slug).toHaveText(
      new RegExp(`^${several ? "(?!Sketch\\b).+" : "Sketch"}${mm ? " · to scale" : ""}$`),
    );
    if (mm) {
      await expect(draw.locator('.dh [data-i$="in"]').first()).toHaveText(formatCm(mm, build.converted.dimensions));
      const drawn = await pair
        .nth(1)
        .evaluate((img) => Number(img.getAttribute("height")) / img.getBoundingClientRect().height);
      scaled.push([sideBody * drawn, mm, slug]);
    }
  }
  expect(placed).toBeGreaterThan(0);
  expect(scaled.length).toBeGreaterThan(1);
  const pxPerMm = scaled.reduce((sum, [px]) => sum + px, 0) / scaled.reduce((sum, [, mm]) => sum + mm, 0);
  for (const [px, mm, slug] of scaled)
    expect(Math.abs(px - mm * pxPerMm), `${slug}: side to scale`).toBeLessThanOrEqual(1);
});

for (const width of [320, 359, 375, 390, 393, 430]) {
  test(`at ${width} px each listing card's side view stays beside its front, every card at one factor`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const factors = new Map<string, number>();
    for (const slug of await cards(page)) {
      const key = openingKey(listedModel(slug));
      const code = DRAWINGS[key];
      if (!code) continue;
      expect(SETS[key], `${key}: a drawing code with no drawing set`).toBeTruthy();
      const draw = page.locator(`#bag-${slug} .draw`);
      check(await measure(draw.locator(".drawing-strip"), key), [], code, `${width} px card`);
      const clearance = await draw.locator(".drawing-strip").evaluate((strip) => {
        const bounds = strip.getBoundingClientRect();
        return {
          height: strip.clientHeight,
          scrollHeight: strip.scrollHeight,
          edges: [...strip.querySelectorAll("img, .vlab, .dim")].map((el) => {
            const box = el.getBoundingClientRect();
            return Math.min(box.top - bounds.top, bounds.bottom - box.bottom);
          }),
        };
      });
      expect(clearance.scrollHeight, `${slug}: no vertical scroll`).toBe(clearance.height);
      for (const edge of clearance.edges)
        expect(edge, `${slug}: drawing and labels clear vertical clip`).toBeGreaterThanOrEqual(-0.5);
      factors.set(slug, await beside(draw, `${width} px card ${code}`));
      if (width === 390 || width === 430) {
        if (!BAND_SCALE) throw new Error("Missing backpack band");
        // 129 px = sheet borders (3) + inner gutters (40) + card borders (2) + drawing padding (24) + strip/gap (60).
        const expected = Math.max(BAND_SCALE.minimumZoom, (width - 129) / DRAWING_PAIR_WIDTH);
        expect(factors.get(slug), `${width}px ${slug}: absolute band factor`).toBe(Math.round(expected * 100) / 100);
      }
    }
    expect(factors.size).toBeGreaterThan(1);
    expect(new Set(factors.values()).size, JSON.stringify([...factors])).toBe(1);
  });
}

// One test for every bag's page would pass the 30 s limit on a busy machine, and takes longer with each bag added.
const PAGE_PARTS = 4;
for (let part = 1; part <= PAGE_PARTS; part++) {
  test(`each bag page's front, side and back views stand their bodies on one base line, at one body height (part ${part} of ${PAGE_PARTS})`, async ({
    page,
  }) => {
    let placed = 0;
    const pages = Object.entries(DRAWINGS).filter((_, i) => i % PAGE_PARTS === part - 1);
    for (const [key, code] of pages) {
      await page.goto(setPath(key));
      const draw = await showSet(page, key);
      const panel = setPanel(key);
      const version = panel ? `, ${panel.name}` : "";
      const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const named = await page
        .locator(".spec-sheet :is(.draw,.unscaled-panel):visible img")
        .evaluateAll((els) =>
          els.map((el) => [
            /-sketch-([\w-]+)\.svg\?v=[0-9a-f]{6}$/.exec(el.getAttribute("src") ?? "")?.[1],
            el.getAttribute("alt"),
          ]),
        );
      expect(named.length, `bag page ${code}: drawings`).toBeGreaterThanOrEqual(2);
      for (const [view, alt] of named) {
        const label = view?.startsWith("open")
          ? setDrawings(key).find((drawing) => drawing.file.endsWith(`-sketch-${view}.svg`))?.label
          : `${view === "iso" ? "three-quarter" : view} view`;
        if (!label) throw new Error(`${key}: missing open drawing label`);
        const match = new RegExp(`^Line-art sketch of the (.+)${escaped(`${version}, ${label}`)}$`).exec(alt ?? "");
        expect(match, `bag page ${code} ${view}: alt ${alt}`).not.toBeNull();
        await expect(page.locator(".spec-sheet h3").first()).toContainText(match?.[1] ?? "∅");
      }
      placed += await checkDrawing(draw, key, code, "bag page");
    }
    expect(placed).toBeGreaterThan(0);
  });
}

test("a bag page's width lines stay 10 px under the ink at every phone zoom", { tag: "@phone-light" }, async ({
  page,
}) => {
  // Two rows of two, a wide bag's rows with its back alone, and a gallery with photos: each has its own zoom rule.
  for (const slug of ["aer-travel-pack-4-28l", "thule-aion-duffel-35l", "niid-neo-n2"])
    for (const width of [320, 370, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/bags/${slug}`);
      const draw = page.locator(".spec-sheet .draw");
      const lines = await measure(draw.locator(".v-fs"), slug);
      expect(
        lines.filter(({ gap }) => gap !== undefined),
        `${slug} at ${width} px`,
      ).not.toHaveLength(0);
      await checkDrawing(draw, slug, DRAWINGS[slug] ?? "", `${width} px bag page`);
    }
});

// The lists zoom their drawings and not the text or the gaps beside them, which larger text pulls apart.
for (const width of [390, 1280])
  test(`at ${width} px and 32 px text a list's rows share their bodies' middle, and no name widens a view`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height: 900 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
    let measured = 0;
    for (const path of ["/backpacks", "/slings", "/pouches", "/duffels"])
      for (const address of await cardPages(page.request, path)) {
        await page.goto(address);
        await expect(page.locator("html")).toHaveCSS("font-size", "32px");
        const zoom = await page
          .locator(".drawing-space:visible")
          .first()
          .evaluate((el) => el.getBoundingClientRect().width / Number(el.getAttribute("width")));
        for (const card of await page.locator("li.card:has(.drawing-strip)").all()) {
          const slug = (await card.getAttribute("data-model")) ?? "";
          const label = `${width} px ${address} ${slug}`;
          const views = await measure(card.locator(".draw"), slug);
          checkUnder(views, DRAWINGS[slug] ?? "", label, (LIST_CROWDED[slug] ?? 0) * zoom + 1.5);
          const spare = await card.locator(".vw").evaluateAll((views) =>
            views.map((view) => {
              // A tilted view's lines run beside its image, in the room the build gives them.
              const drawing = view.querySelector(".tilted, .im")?.getBoundingClientRect().width ?? 0;
              return view.getBoundingClientRect().width - drawing;
            }),
          );
          expect(Math.max(...spare), `${label}: a view as wide as its drawing`).toBeLessThanOrEqual(0.5);
          measured++;
        }
      }
    expect(measured).toBeGreaterThan(0);
  });

/** Checks every drawing on the bags' pages at each width, and counts the views their column narrows. */
async function narrowedViews(page: Page, widths: readonly number[], keys = Object.keys(DRAWINGS)) {
  let narrowed = 0;
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const key of keys) {
      const set = SETS[key];
      if (!set) continue;
      await page.goto(setPath(key));
      const draw = await showSet(page, key);
      const shown = () =>
        draw.locator(".dviews img").evaluateAll(async (els) => {
          const out = [];
          for (const el of els as HTMLImageElement[]) {
            el.loading = "eager";
            await el.decode().catch(() => undefined);
            if (!el.checkVisibility({ visibilityProperty: true })) continue;
            const { width, height } = el.getBoundingClientRect();
            // The attribute width at the element's zoom is what the box would be if no column squeezed it.
            const full = Number(el.getAttribute("width")) * el.currentCSSZoom;
            out.push({ src: el.getAttribute("src") ?? "", width, height, full });
          }
          return out;
        });
      const unscaled = page.locator(
        ".spec-sheet .unscaled-panel:visible img:is([src*='-sketch-packed.svg'],[src*='-sketch-open'])",
      );
      const count = setDrawings(key).filter((d) => d.view === "open" || d.view === "packed").length;
      await expect(unscaled).toHaveCount(count);
      for (let i = 0; i < count; i++) await expect(unscaled.nth(i)).toBeVisible();
      const boxes = await shown();
      // On a phone the views switch shows the back and the 3/4 in place of the front and side.
      const toggle = draw.locator(".vsw");
      if (await toggle.count()) {
        await toggle.click();
        await expect(toggle.locator("input")).toBeChecked();
        for (let i = 0; i < count; i++) await expect(unscaled.nth(i)).toBeVisible();
        boxes.push(...(await shown()));
      }
      expect(boxes.length, key).toBe(scaledCount(key));
      for (const box of boxes) {
        const view = /-sketch-(\w+)\.svg\?v=[0-9a-f]{6}$/.exec(box.src)?.[1] ?? "";
        const drawing = set[view as View];
        if (!drawing) throw new Error(`${key}: no ${view} drawing`);
        if (box.width < box.full - 1) narrowed++;
        // object-fit: contain paints the drawing at the smaller of its box's two ratios, centred, so half of what
        // the box has spare in height lifts the drawing's foot off the box's.
        const painted = Math.min(box.height, (box.width * drawing.height) / drawing.width);
        expect((box.height - painted) / 2, `${key} ${view}: drawing's foot above its box's`).toBeLessThanOrEqual(0.5);
      }
    }
  }
  return narrowed;
}

// 380 px is where the Aer City Pack Pro 2 24L's 3/4 lifted under the old CSS; 320 and 390 the Matador 18L Personal Item Travel Pack's.
const DRAWN_WIDTHS = [320, 380, 390];
for (const width of DRAWN_WIDTHS) {
  for (let part = 1; part <= PAGE_PARTS; part++) {
    test(`at ${width} px a bag page's drawing paints its box to the bottom (part ${part} of ${PAGE_PARTS})`, {
      tag: "@phone-light",
    }, async ({ page }) => {
      const keys = Object.keys(DRAWINGS).filter((_, i) => i % PAGE_PARTS === part - 1);
      expect(keys.filter((key) => SETS[key]).length).toBeGreaterThan(0);
      await narrowedViews(page, [width], keys);
    });
  }
}

test("at a phone width some bag page's column narrows a view, so the checks above cover one", {
  tag: "@phone-light",
}, async ({ page }) => {
  for (const key of Object.keys(DRAWINGS)) if (await narrowedViews(page, DRAWN_WIDTHS, [key])) return;
  throw new Error("no bag page narrows a view");
});

for (const path of ["/backpacks", LISTING]) {
  test(
    `the back has its own rules and hanging straps clear the width row on ${path}`,
    { tag: "@light" },
    async ({ page }, info) => {
      const phone = info.project.name.startsWith("phone");
      await page.setViewportSize({ width: phone ? 390 : 1280, height: 900 });
      const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
      let dragonflies = 0;
      for (const address of await cardPages(page.request, path)) {
        await page.goto(address);
        const dragonfly = page.locator("#bag-ula-dragonfly-30l .drawing-strip");
        if ((await dragonfly.count()) > 0) {
          dragonflies++;
          const bodies = await measure(dragonfly, "ula-dragonfly-30l");
          expect(drawn(bodies)).toEqual(["back", "front", "side"]);
          if (phone) {
            expect(spread(bodies.map((m) => m.base))).toBeLessThanOrEqual(1);
            expect(spread(bodies.map((m) => m.base - m.body))).toBeLessThanOrEqual(1);
          }
        }
        for (const strip of await page.locator("li.card .drawing-strip").all()) {
          // A numbered page already has full cards while the first drawing still holds the later images back.
          const slug = await strip.evaluate((el) => el.closest("li")?.dataset.model ?? "");
          const code = DRAWINGS[slug] ?? "";
          const ref = reference(code);
          const recorded = recordedViews(slug);
          const hasIso = recorded.includes("iso");
          // The last view drawn to scale: the back, or the side of a bag without one.
          const last = recorded.includes("back") ? "back" : "side";
          // Each pair's first view has the height line.
          const ruled = ref === "side" && last === "back" ? "back" : "front";
          await expect(strip.locator(`.view-${ref} img`)).toBeVisible();
          const geometry = await strip.evaluate(
            (strip, { ref, last, hasIso }) => {
              const slug = strip.closest("li")?.getAttribute("data-model");
              const rect = (selector: string) => {
                const el = strip.querySelector(selector);
                if (!el) throw Error(`${slug}: missing ${selector}`);
                return el.getBoundingClientRect();
              };
              const images = [...strip.querySelectorAll("img")].map((img) => img.getBoundingClientRect());
              const lines = [...strip.querySelectorAll(".dim")].filter((line) =>
                line.checkVisibility({ visibilityProperty: true }),
              );
              const widths = lines.filter((line) => line.matches(".dw"));
              const side = rect(`.view-${ref} img`);
              return {
                slug,
                widths: widths.map((line) => line.parentElement?.querySelector(".vlab")?.textContent),
                row: widths.map((line) => line.getBoundingClientRect().top),
                heights: lines
                  .filter((line) => line.matches(".dh"))
                  .map((line) => line.closest(".vw")?.querySelector(".vlab")?.textContent),
                room:
                  Math.min(...lines.map((line) => line.getBoundingClientRect().left)) -
                  strip.getBoundingClientRect().left,
                clearance: rect(`.view-${last} .dw`).top - rect(`.view-${last} img`).bottom,
                overlaps: lines
                  .filter((line) => {
                    const box = line.getBoundingClientRect();
                    return images.some(
                      (img) =>
                        box.left < img.right && box.right > img.left && box.top < img.bottom && box.bottom > img.top,
                    );
                  })
                  .map((line) => line.textContent),
                iso: hasIso ? rect(".view-iso img").height : undefined,
                line: rect(`.view-${ref} .dw`).bottom - side.bottom,
                painted: [...strip.querySelectorAll("img")].map((img, i) => ({
                  src: img.getAttribute("src"),
                  height: images[i]?.height ?? 0,
                })),
              };
            },
            { ref, last, hasIso },
          );
          // The pages fit the ¾ to the other views in their committed frames.
          const framed = geometry.painted.map(({ src, height }) => ({
            src,
            height: height * framedShare(drawingAt(slug, src)),
          }));
          const count = recorded.length - (hasIso ? 1 : 0);
          const mean = framed.slice(0, count).reduce((sum, { height }) => sum + height, 0) / count;
          const iso = hasIso ? framed.at(-1)?.height : undefined;
          const footprint =
            (framed.find(({ src }) => src?.includes(`-sketch-${ref}.`))?.height ?? Number.NaN) + geometry.line;
          const label = `${address} ${geometry.slug}`;
          const fit = listingFitIsoShare(geometry.slug ?? "");
          expect(geometry.widths, label).toEqual(
            ["Front", "Side", "Back"].filter((view) => recorded.includes(view.toLowerCase())),
          );
          expect(geometry.heights, label).toEqual(phone || ruled === "front" ? ["Front"] : ["Front", "Back"]);
          expect.soft(geometry.overlaps, label).toEqual([]);
          expect(geometry.clearance, label).toBeGreaterThanOrEqual(0);
          expect(geometry.room, `${label}: every line starts inside the strip`).toBeGreaterThanOrEqual(0);
          const measured = await measure(strip, slug);
          expect(measured.find((m) => m.view === (phone ? "front" : ruled))?.line, label).toBeDefined();
          check(measured, [], code, label);
          if (phone) expect(spread(geometry.row), label).toBeLessThanOrEqual(1);
          // Each drawing is rounded twice: its committed frame to whole px, then its trimmed one. 1.26 px at most,
          // measured 26 Dec 2026.
          if (iso !== undefined)
            expect
              .soft(Math.abs(iso - (phone && fit === undefined ? footprint : mean * (fit ?? 1))), `${label}: ¾`)
              .toBeLessThanOrEqual(1.5);
        }
      }
      expect(dragonflies, path).toBe(1);
    },
  );
}

for (const path of ["/backpacks", LISTING]) {
  test(`portrait print keeps four drawings inside each card on ${path}`, { tag: "@once" }, async ({ page }) => {
    await page.setViewportSize({ width: 718, height: 1000 });
    const [first] = await backpackCards(page, path);
    if (!first?.back) throw Error("Missing first backpack drawing");
    await page.route(first.back, () => {});
    await page.goto(path);
    await page.locator('[data-controls="prefs"]').first().waitFor();
    if (path === "/backpacks") await expect(page.locator("li.card").nth(1).locator(".draw img").first()).toBeHidden();
    await page.emulateMedia({ media: "print" });
    const printed = () =>
      page.locator("li.card").evaluateAll((cards) =>
        cards.map((card) => {
          const bounds = card.getBoundingClientRect();
          const inside = [...card.querySelectorAll(".draw img")].filter((img) => {
            const r = img.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.height > 0 &&
              r.left >= bounds.left &&
              r.right <= bounds.right &&
              r.top >= bounds.top &&
              r.bottom <= bounds.bottom
            );
          }).length;
          return card.hasAttribute("data-model") ? { inside, slug: card.getAttribute("data-model") ?? "" } : null;
        }),
      );
    const verifyPrint = (cards: Awaited<ReturnType<typeof printed>>) => {
      expect(cards.length).toBeGreaterThan(0);
      for (const card of cards) {
        if (!card) throw Error("missing printed card");
        expect(card.inside, card.slug).toBe(recordedViews(card.slug).length);
      }
    };
    const boxes = await printed();
    expect(boxes.length).toBeGreaterThan(1);
    verifyPrint(boxes);
    for (const address of (await cardPages(page.request, path)).slice(1)) {
      await page.goto(address);
      verifyPrint(await printed());
    }
  });
  for (const units of ["metric", "imperial"]) {
    test(`large phone text keeps ${units} labels on one line and bodies aligned on ${path}`, {
      tag: "@phone-light",
    }, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
      await page.addInitScript((value) => localStorage.setItem("cj-units", value), units);
      await page.goto(path);
      await expect(page.locator("html")).toHaveCSS("font-size", "32px");
      await expect(page.locator(".view-side .dw").first()).toContainText(units === "metric" ? "cm" : "in");
      for (const card of await page.locator("li.card").all()) {
        const slug = (await card.getAttribute("data-model")) ?? "";
        const bodies = await measure(card.locator(".draw"), slug);
        const bases = bodies.map((b) => b.base);
        expect.soft(Math.max(...bases) - Math.min(...bases), slug).toBeLessThanOrEqual(1);
        const wrapped = await card
          .locator(".dw:visible")
          .evaluateAll((labels) =>
            labels
              .filter(
                (label) => label.getBoundingClientRect().height > parseFloat(getComputedStyle(label).lineHeight) + 2,
              )
              .map((label) => label.textContent),
          );
        expect.soft(wrapped, slug).toEqual([]);
      }
    });
  }
}
