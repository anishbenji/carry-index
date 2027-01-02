import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { drawingViews, LIST_VIEW_WIDTH, PAGE_PAIR_WIDTH, PAGE_VIEW_WIDTH } from "../apps/web/src/drawing-scale.ts";
import { openingKey } from "../apps/web/src/drawing-sets.ts";
import type { View } from "../apps/web/src/drawings.ts";
import { formatCm } from "../apps/web/src/listing-view.ts";
import { modelSummary } from "../apps/web/src/view.ts";
import { bodyShare, DRAWINGS, MEASURES } from "../apps/web/test/drawing-tables.ts";
import { APPROVED_TYPE_PATHS } from "../packages/deploy/test/approved-lists.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import {
  drawingAt,
  drawnIsoHeight,
  exportedDrawingSets,
  exportedListing,
  exportedModels,
  heightLineShare,
  isFrontAlone,
  isState,
  listScale,
  recordedViews,
  setDrawings,
  setPanel,
  sizeDrawn,
  sizeOfSet,
} from "./drawing-catalogue.ts";
import { LABELS, viewsInRow } from "./drawing-row.ts";
import { backpackCards } from "./drawing-scroll.ts";
import { setPath, showSet } from "./drawing-set-page.ts";
import { inParts } from "./parts.ts";
import { cardPages } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";
const MODELS = exportedModels();
let SETS: ReturnType<typeof exportedDrawingSets>;
const scaledCount = (slug: string) => drawingViews(SETS[slug]).length;
const LISTED_MODELS = exportedListing();
const LISTED = LISTED_MODELS.map((model) => model.slug);
const listedModel = (slug: string): PublicModel => {
  const model = LISTED_MODELS.find((m) => m.slug === slug);
  if (!model) throw new Error(`Missing model ${slug}`);
  return model;
};
const BACKPACKS = MODELS.filter(isBackpack);
/** The set a bag's card shows on the page listing `models`: a fabric's page can open it on another version than `/backpacks`. */
const openingSet = (models: readonly PublicModel[], slug: string): string => {
  const model = models.find((m) => m.slug === slug);
  if (!model) throw new Error(`Missing model ${slug}`);
  return openingKey(model);
};
// Loaded here, not with the file: Playwright loads every file just to list the tests.
test.beforeAll(() => {
  test.setTimeout(120_000);
  SETS = exportedDrawingSets();
});
const openingSize = (models: readonly PublicModel[], slug: string): { height: number; width: number } => {
  const model = models.find((m) => m.slug === slug);
  const size = model && modelSummary(model).versions[0].dimensionsMm;
  if (!size) throw new Error(`Missing size for ${slug}`);
  return sizeDrawn(slug, size);
};
type PublicSize = PublicModel["builds"][number]["dimensionsMm"] | undefined;
interface DrawingGeometry {
  src: string | null;
  width: number;
  height: number;
  rectWidth: number;
  rectHeight: number;
}

test("both listings show every exported view at its class's scale", { tag: "@once" }, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const measurements: Record<string, DrawingGeometry[]>[] = [];
  for (const path of ["/backpacks", LISTING]) {
    const drawn: Record<string, DrawingGeometry[]> = {};
    for (const address of await cardPages(page.request, path)) {
      await page.goto(address);
      const cards = page.locator("li.card");
      await cards.locator(".draw img").evaluateAll(async (images) => {
        await document.fonts.ready;
        await Promise.all(
          (images as HTMLImageElement[]).map((img) => {
            img.loading = "eager";
            return img.decode();
          }),
        );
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
    const models = path === "/backpacks" ? BACKPACKS : LISTED_MODELS;
    const expected = models.map(({ slug }) => slug).filter((slug) => openingSet(models, slug) in SETS);
    expect(expected.length, path).toBeGreaterThan(0);
    if (path === LISTING) expect(new Set(Object.keys(drawn)), path).toEqual(new Set(LISTED));
    for (const slug of expected)
      expect(drawn[slug], `${path}: ${slug}`).toHaveLength(scaledCount(openingSet(models, slug)));
    measurements.push(drawn);
  }
  const [all, listed] = measurements;
  if (!all || !listed) throw new Error("Missing listing measurements");
  const first = Object.fromEntries(Object.entries(all).filter(([slug]) => slug in listed));
  const second = listed;
  expect(new Set(Object.keys(first))).toEqual(new Set(Object.keys(second)));
  // A bag that opens on versions with drawings of their own shows other pictures on each listing.
  const sameSet = (slug: string) => openingSet(BACKPACKS, slug) === openingSet(LISTED_MODELS, slug);
  // A bag can open on a taller version on one listing than on the other, so its sizes differ. A bag that opens on the
  // same size must match exactly, and every bag is drawn at its own size at its class's scale.
  const sameSize = (slug: string) => {
    if (!(openingSet(LISTED_MODELS, slug) in SETS)) return true;
    const [one, other] = [openingSize(BACKPACKS, slug), openingSize(LISTED_MODELS, slug)];
    return one.height === other.height && one.width === other.width;
  };
  const used = (values: typeof first) =>
    Object.fromEntries(
      Object.entries(values)
        .filter(([slug]) => sameSet(slug) && sameSize(slug))
        .map(([slug, views]) => [slug, views.map(({ src, width, height }) => ({ src, width, height }))]),
    );
  expect(Object.keys(used(first)).length).toBeGreaterThan(0);
  expect(used(first)).toEqual(used(second));
  const ownScale = (models: readonly PublicModel[], slug: string, views: readonly DrawingGeometry[] = []) => {
    if (!views.length) return;
    const size = openingSize(models, slug);
    const key = openingSet(models, slug);
    const iso = SETS[key]?.iso?.src;
    for (const { src, width, height } of views) {
      const drawing = drawingAt(key, src);
      const scale = drawing.scale ?? 1;
      // The page rounds the version's body, then the view's height, and takes the width up to a whole pixel.
      const [tall, slack] =
        src === iso
          ? [drawnIsoHeight(key, views, false), 1]
          : [(size.height / heightLineShare(key, size)) * scale * listScale(key), (scale + 1) / 2];
      expect(Math.abs(height - tall), `${slug}: ${src} height`).toBeLessThanOrEqual(slack);
      expect(width, `${slug}: ${src} width`).toBe(Math.ceil((height * drawing.width) / drawing.height - 1e-9));
    }
  };
  for (const slug of Object.keys(first)) {
    ownScale(BACKPACKS, slug, first[slug]);
    ownScale(LISTED_MODELS, slug, second[slug]);
  }
  for (const [slug, views] of Object.entries(first)) {
    if (!sameSet(slug)) continue;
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

test("every line and label on a list can be seen whole inside its card's drawing panel", { tag: "@once" }, async ({
  page,
}) => {
  // On a desktop the panel shows every row at once. On a phone its views stand in one row, each scrolled to in turn.
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/backpacks", ...APPROVED_TYPE_PATHS]) {
      const measured = { line: 0, label: 0 };
      for (const address of await cardPages(page.request, path)) {
        await page.goto(address);
        const parts = await page.locator("li.card .draw .vw").evaluateAll(
          (views, LABELS) =>
            views.flatMap((view) => {
              const strip = view.closest(".drawing-strip") as HTMLElement;
              const scrolls = getComputedStyle(strip).overflowX !== "visible";
              if (scrolls) view.scrollIntoView({ behavior: "instant", block: "nearest", inline: "start" });
              const shown = (scrolls ? strip : (view.closest(".draw") as HTMLElement)).getBoundingClientRect();
              return [...view.querySelectorAll(`.dw span svg, ${LABELS}`)]
                .filter((part) => part.checkVisibility())
                .map((part) => {
                  const box = part.getBoundingClientRect();
                  return {
                    at: `${view.closest<HTMLElement>("li.card")?.dataset.model} ${view.className}`,
                    kind: part.matches("svg") ? ("line" as const) : ("label" as const),
                    room: Math.min(box.left - shown.left, shown.right - box.right),
                  };
                });
            }),
          LABELS,
        );
        for (const { kind } of parts) measured[kind]++;
        expect(
          parts.filter(({ room }) => room < 4.5),
          `${address} at ${width} px: lines and labels at the panel's edge`,
        ).toEqual([]);
      }
      expect(Math.min(measured.line, measured.label), `${path} at ${width} px: both measured`).toBeGreaterThan(0);
    }
  }
});

function boxedViews(slug: string, views: readonly View[]): View[] {
  const code = DRAWINGS[slug];
  const set = SETS[slug];
  if (!code || !set) return [];
  return views.filter((view) => view !== "iso" && set[view] && MEASURES[code]?.[view]).sort();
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
  /** How far its whole row can still move either way inside the panel. */
  room: { left: number; right: number };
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
      const body = MEASURES[DRAWINGS[slug] ?? ""]?.[view as "front" | "side" | "back"];
      const { top, bottom } = body ?? { top: 0, bottom: 0 };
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
      const line = shown(vw?.querySelector(".im > .dh > span"))?.getBoundingClientRect();
      const width = shown(vw?.querySelector(":scope > .dw"));
      // The images beside it, for a page that stacks its rows and for a strip that holds them all in one. The ¾ stands
      // on its own label.
      const row = [...(vw?.closest(".draw")?.querySelectorAll('.dviews img:not([src*="-sketch-iso."])') ?? [])]
        .map((img) => img.getBoundingClientRect())
        .filter((img) => img.width && img.top < drawn.bottom && drawn.top < img.bottom);
      const lowest = Math.max(...row.map((img) => img.bottom));
      const track = el.closest(".dviews");
      const inside = track?.getBoundingClientRect();
      const { paddingLeft, paddingRight } = track ? getComputedStyle(track) : { paddingLeft: "0", paddingRight: "0" };
      // The views and the width lines under them, which can be longer than the drawing.
      const parts = [...(track?.querySelectorAll(".drawing-space, .dw > span") ?? [])]
        .filter((part) => part.checkVisibility())
        .map((part) => part.getBoundingClientRect());
      out.push({
        view,
        body: ((box.bottom - box.top) / box.height) * drawn.height,
        base: drawn.top + (box.bottom / box.height) * drawn.height + scrollY,
        top: drawn.top + scrollY,
        bottom: drawn.bottom + scrollY,
        middle: drawn.left + box.middle * drawn.width,
        line: line && { base: line.bottom + scrollY, length: line.height },
        room: {
          left: Math.min(...parts.map((part) => part.left)) - (inside?.left ?? 0) - Number.parseFloat(paddingLeft),
          right: (inside?.right ?? 0) - Number.parseFloat(paddingRight) - Math.max(...parts.map((part) => part.right)),
        },
        gap: width ? width.getBoundingClientRect().top - lowest : undefined,
      });
    }
    return out;
  }, servedBoxes(slug));
  return read as Measured[];
}

const reference = (code: string) => (MEASURES[code]?.none?.includes("side") ? "front" : "side");
const sameRow = (a: Measured, b: Measured) => a.top < b.bottom && b.top < a.bottom;

/** `size` is the one the set `key` is drawn at. Its depth is the upright line of a back that lies down. */
function check(views: Measured[], code: string, where: string, key: string, size: PublicSize): number {
  const share = heightLineShare(key, size);
  for (const m of views) {
    const label = `${where} ${code} ${m.view}`;
    if (m.line) {
      const lying = m.view === "back" && MEASURES[code]?.back?.upright !== undefined;
      const deep = lying && size ? size.depth / sizeDrawn(key, size).height : 1;
      const line = (share * deep) / bodyShare(code, m.view);
      expect(Math.abs(m.line.base - m.base), `${label}: its height line on its body's base`).toBeLessThanOrEqual(1);
      // The line and the body are each rounded to a whole pixel, and a squat body's half pixel counts for more.
      expect(
        Math.abs(m.line.length - m.body * line),
        `${label}: its height line at the height it is drawn at`,
      ).toBeLessThanOrEqual(line === 1 ? 1 : 1.5);
    }
    if (m.gap !== undefined)
      expect(Math.abs(m.gap - 10), `${label}: ${m.gap} px from its row's ink to its width line`).toBeLessThanOrEqual(1);
  }
  const side = views.find((m) => m.view === reference(code));
  if (!side) return 0;
  let placed = 0;
  for (const m of views) {
    if (m === side) continue;
    const label = `${where} ${code} ${m.view}`;
    if (sameRow(m, side)) {
      expect(Math.abs(m.base - side.base), `${label}: body base against the side view's`).toBeLessThanOrEqual(1);
      placed++;
    }
    // Each view's height is rounded to a whole pixel before its zoom.
    expect(Math.abs(m.body - side.body * bodyShare(code, m.view)), `${label}: body height`).toBeLessThanOrEqual(1);
  }
  return placed;
}

/**
 * The width line of a back alone in its row, against the ink the browser paints: 10 px under it, all of which shows,
 * with room beside both ends.
 */
async function checkLoneBack(draw: Locator, where: string): Promise<void> {
  const view = draw.locator(".view-back");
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

/** The build places a page's rows in the width of a pair, which leaves this much of the panel free on either side. */
const PAGE_ROOM = (PAGE_VIEW_WIDTH - PAGE_PAIR_WIDTH) / 2;

/** The furthest a back may stand off its front on a bag's page where neither row has room to move nearer, in px. */
const FULL_ROW_OFF = 35;

/**
 * On a desktop, which shows every row at once, a back that starts a row stands under the front, to `most` px. On a bag's
 * page, where two wide rows can fill the panel, it may stand up to `FULL_ROW_OFF` off it once neither row has room to
 * move nearer (`beside`, the px a full row still leaves).
 */
function checkUnder(views: Measured[], code: string, where: string, most = 1.5, beside?: number): void {
  const [front, side, back] = ["front", "side", "back"].map((view) => views.find((m) => m.view === view));
  if (!front || !back || sameRow(front, back) || (side && sameRow(side, back))) return;
  const off = Math.abs(back.middle - front.middle);
  const [left, right] = back.middle > front.middle ? [back, front] : [front, back];
  const full = beside !== undefined && Math.max(left.room.left, right.room.right) - beside <= most;
  expect(off, `${where} ${code}: the back under the front`).toBeLessThanOrEqual(full ? FULL_ROW_OFF : most);
}

async function checkDrawing(draw: Locator, slug: string, code: string, where: string): Promise<number> {
  const views = await measure(draw.locator(".drawing-strip"), slug);
  expect(drawn(views), `${where} ${code}: the boxed views drawn`).toEqual(boxedViews(slug, ["front", "side", "back"]));
  const placed = check(views, code, where, slug, sizeOfSet(slug).mm);
  if ((draw.page().viewportSize()?.width ?? 0) >= 900) checkUnder(views, code, where, 1.5, PAGE_ROOM);
  const gaps = await draw.locator(".vw").evaluateAll((views) =>
    views.map((view) => {
      const img = view.querySelector("img");
      const label = view.querySelector(".vlab");
      return img && label ? label.getBoundingClientRect().top - img.getBoundingClientRect().bottom : 0;
    }),
  );
  for (const gap of gaps) expect(gap, `${where} ${code}: an image clears its label`).toBeGreaterThanOrEqual(-0.5);
  if (isState(slug)) {
    await expect(draw.locator(".dim"), `${where} ${code}: no size line`).toHaveCount(0);
    return placed;
  }
  const back = views.find((m) => m.view === "back");
  if (!back) return placed;
  expect(back.line, `${where} ${code}: the back's height line`).toBeDefined();
  if (!views.some((m) => m !== back && sameRow(m, back))) await checkLoneBack(draw, `${where} ${code}`);
  return placed;
}

async function cards(page: Page): Promise<string[]> {
  await page.goto(LISTING);
  return page.locator("li.card").evaluateAll((els) => els.map((e) => e.getAttribute("data-model") ?? ""));
}

/** The zoom a list card's views share. On a phone they also stand in one row. */
async function factor(draw: Locator, where: string, oneRow: boolean): Promise<number> {
  const views = await draw.locator(".drawing-strip .vw").evaluateAll((els) =>
    els.map((view) => {
      const { top, bottom } = view.getBoundingClientRect();
      // Its kept space is drawn at the ¾'s size on a phone's row, where its attributes are the desktop's.
      const box = [...view.querySelectorAll(".drawing-space")].find((el) => el.checkVisibility());
      return { top, bottom, factor: (box?.getBoundingClientRect().width ?? 0) / Number(box?.getAttribute("width")) };
    }),
  );
  const [front] = views;
  if (!front) throw new Error(`${where}: no views`);
  for (const view of views) {
    if (oneRow)
      expect(view.top < front.bottom && front.top < view.bottom, `${where}: every view in one row`).toBe(true);
    expect(view.factor, `${where}: every view at one factor`).toBeCloseTo(front.factor, 2);
  }
  return Math.round(front.factor * 100) / 100;
}

test("each illustrated listing card draws its views in order, bodies on one line, to its class's scale", {
  tag: "@once",
}, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let placed = 0;
  let scaled = 0;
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
    expect(await images.evaluateAll((els) => els.map((el) => el.getAttribute("src")))).toEqual(
      [set?.front, set?.side, set?.back, set?.iso].flatMap((view) => (view ? [view.src] : [])),
    );
    for (const image of await images.all()) {
      await expect(image).toHaveAttribute("alt", "");
      await expect(image).toHaveAttribute("width", /^[1-9]\d*$/);
      await expect(image).toHaveAttribute("height", /^[1-9]\d*$/);
    }
    const build = modelSummary(model).versions[0];
    const mm = build.dimensionsMm && sizeDrawn(key, build.dimensionsMm).height;
    const views = await measure(draw.locator(".drawing-strip"), key);
    expect(drawn(views), `card ${code}: the boxed views drawn`).toEqual(boxedViews(key, ["front", "side", "back"]));
    placed += check(views, code, "card", key, build.dimensionsMm);
    const ruler = draw.locator(".dh > span svg").first();
    if (mm && (await ruler.count())) {
      const height = await ruler.evaluate((el) => el.getBoundingClientRect().height);
      expect(Math.abs(height - mm * listScale(key)), `${slug}: height line to scale`).toBeLessThanOrEqual(1);
      scaled++;
    }
    expect(await factor(draw, `card ${code}`, false)).toBe(1);
    // A bag with several sets names the one drawn in place of "Sketch".
    const several = model.drawings.some(({ version, expanded }) => version || expanded);
    await expect(draw.locator(".fig-cap > span").first(), slug).toHaveText(
      new RegExp(`^${several ? "(?!Sketch\\b).+" : "Sketch"}${mm ? " · to scale, (5|10)\\scm grid" : ""}$`),
    );
    if (mm)
      await expect(draw.locator('.dh [data-i$="in"]').first()).toHaveText(formatCm(mm, build.converted.dimensions));
  }
  expect(placed).toBeGreaterThan(0);
  expect(scaled).toBeGreaterThan(1);
});

for (const width of [320, 359, 375, 390, 393, 430]) {
  test(`at ${width} px each listing card's views stand in one row, every card at one factor`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const factors = new Map<string, number>();
    for (const slug of await cards(page)) {
      const model = listedModel(slug);
      const key = openingKey(model);
      const code = DRAWINGS[key];
      if (!code) continue;
      expect(SETS[key], `${key}: a drawing code with no drawing set`).toBeTruthy();
      const draw = page.locator(`#bag-${slug} .draw`);
      const size = modelSummary(model).versions[0].dimensionsMm;
      check(await measure(draw.locator(".drawing-strip"), key), code, `${width} px card`, key, size);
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
      factors.set(slug, await factor(draw, `${width} px card ${code}`, true));
      if (width >= 390) {
        // The widest view allowed fills the row, beside the 32 px its height line and its margins keep.
        const row = await draw.locator(".drawing-strip").evaluate((el) => el.getBoundingClientRect().width);
        const expected = Math.min(1, (row - 32) / LIST_VIEW_WIDTH);
        expect(factors.get(slug), `${width}px ${slug}: absolute factor`).toBe(Math.round(expected * 100) / 100);
      }
    }
    expect(factors.size).toBeGreaterThan(1);
    expect(new Set(factors.values()).size, JSON.stringify([...factors])).toBe(1);
  });
}

for (const { name, items: pages } of inParts(Object.entries(DRAWINGS))) {
  test(`each bag page's front, side and back views stand their bodies on one base line, at one body height ${name}`, async ({
    page,
  }) => {
    let placed = 0;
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
      expect(named.length, `bag page ${code}: drawings`).toBe(setDrawings(key).length);
      // One drawing is enough only for a bag recorded as shown by its front alone.
      const least = isFrontAlone(key) ? 1 : 2;
      if (!isState(key)) expect(named.length, `bag page ${code}: drawings`).toBeGreaterThanOrEqual(least);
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
  for (const slug of ["aer-travel-pack-4-28l", "thule-aion-duffel-35l", "niid-neo-n2"])
    for (const width of [320, 370, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/bags/${slug}`);
      const draw = page.locator(".spec-sheet .draw");
      const lines = await measure(draw.locator(".drawing-strip"), slug);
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
    for (const path of ["/backpacks", "/slings", "/pouches", "/duffels", "/messengers"])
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
          // The build rounds in the drawings' own px, which the zoom then enlarges.
          checkUnder(views, DRAWINGS[slug] ?? "", label, 1.5 * zoom);
          const spare = await card.locator(".vw").evaluateAll((views) =>
            views.map((view) => {
              const drawing = view.querySelector(".im")?.getBoundingClientRect().width ?? 0;
              // On a phone's row a view keeps its own room, and one narrower than its size label is as wide as that.
              const own = getComputedStyle(view);
              // With the spacers that put it under the body's middle.
              const parts = innerWidth < 900 ? view.querySelectorAll(".dw > *") : [];
              const label = [...parts].reduce((sum, part) => sum + part.getBoundingClientRect().width, 0);
              const room = Number.parseFloat(own.paddingLeft) + Number.parseFloat(own.paddingRight);
              return view.getBoundingClientRect().width - room - Math.max(drawing, label);
            }),
          );
          expect(Math.max(...spare), `${label}: a view as wide as its drawing`).toBeLessThanOrEqual(0.5);
          measured++;
        }
      }
    expect(measured).toBeGreaterThan(0);
  });

/** Checks that every drawing on the bags' pages fills the height of its box. */
async function checkPainted(page: Page, keys: readonly string[]) {
  for (const key of keys) {
    const set = SETS[key];
    if (!set) continue;
    await page.goto(setPath(key));
    const boxes = await viewsInRow(await showSet(page, key));
    const unscaled = page.locator(
      ".spec-sheet .unscaled-panel:visible img:is([src*='-sketch-packed.svg'],[src*='-sketch-open'])",
    );
    const count = setDrawings(key).filter((d) => d.view === "open" || d.view === "packed").length;
    await expect(unscaled).toHaveCount(count);
    for (let i = 0; i < count; i++) await expect(unscaled.nth(i)).toBeVisible();
    expect(boxes.length, key).toBe(scaledCount(key));
    for (const { view, width, height } of boxes) {
      const drawing = set[view as View];
      if (!drawing) throw new Error(`${key}: no ${view} drawing`);
      // object-fit: contain paints the drawing at the smaller of its box's two ratios, centred, so half of what
      // the box has spare in height lifts the drawing's foot off the box's.
      const painted = Math.min(height, (width * drawing.height) / drawing.width);
      expect((height - painted) / 2, `${key} ${view}: drawing's foot above its box's`).toBeLessThanOrEqual(0.5);
    }
  }
}

// 380 px is where the Aer City Pack Pro 2 24L's 3/4 lifted under the old CSS; 320 and 390 the Matador 18L Personal Item Travel Pack's.
for (const width of [320, 380, 390]) {
  for (const { name, items: keys } of inParts(Object.keys(DRAWINGS))) {
    test(`at ${width} px a bag page's drawing paints its box to the bottom ${name}`, {
      tag: "@phone-light",
    }, async ({ page }) => {
      expect(keys.filter((key) => SETS[key]).length).toBeGreaterThan(0);
      await page.setViewportSize({ width, height: 900 });
      await checkPainted(page, keys);
    });
  }
}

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
          const model = (path === "/backpacks" ? BACKPACKS : LISTED_MODELS).find((each) => each.slug === slug);
          // A list can open on a version with a drawing set of its own.
          const key = model ? openingKey(model) : slug;
          const code = DRAWINGS[key] ?? "";
          const ref = reference(code);
          const recorded = recordedViews(key);
          const hasIso = recorded.includes("iso");
          // The last view drawn to scale: the back, or the side of a bag without one, or the front of a bag without either.
          const last = recorded.includes("back") ? "back" : recorded.includes("side") ? "side" : "front";
          await expect(strip.locator(`.view-${ref} img`)).toBeVisible();
          const geometry = await strip.evaluate(
            (strip, { last, hasIso }) => {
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
                painted: [...strip.querySelectorAll("img")].map((img, i) => ({
                  src: img.getAttribute("src"),
                  height: images[i]?.height ?? 0,
                })),
              };
            },
            { last, hasIso },
          );
          const label = `${address} ${geometry.slug}`;
          const size = model && modelSummary(model).versions[0].dimensionsMm;
          expect(geometry.widths, label).toEqual(
            ["Front", "Side", "Back"].filter((view) => recorded.includes(view.toLowerCase())),
          );
          expect(geometry.heights, label).toEqual(
            ["Front", "Back"].filter((view) => recorded.includes(view.toLowerCase())),
          );
          expect.soft(geometry.overlaps, label).toEqual([]);
          expect(geometry.clearance, label).toBeGreaterThanOrEqual(0);
          expect(geometry.room, `${label}: every line starts inside the strip`).toBeGreaterThanOrEqual(0);
          const measured = await measure(strip, key);
          for (const view of ["front", "back"])
            if (recorded.includes(view)) expect(measured.find((m) => m.view === view)?.line, label).toBeDefined();
          check(measured, code, label, key, size);
          if (phone) expect(spread(geometry.row), label).toBeLessThanOrEqual(1);
          if (geometry.iso !== undefined)
            expect
              .soft(Math.abs(geometry.iso - drawnIsoHeight(key, geometry.painted, phone)), `${label}: ¾`)
              .toBeLessThanOrEqual(1);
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
        expect(card.inside, card.slug).toBe(
          recordedViews(openingSet(path === "/backpacks" ? BACKPACKS : LISTED_MODELS, card.slug)).length,
        );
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
