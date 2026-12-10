import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { loadDrawings } from "../apps/web/build/drawings.ts";
import type { View } from "../apps/web/src/drawings.ts";
import { BODY_BOXES, DRAWINGS, SCALED_VIEWS } from "../apps/web/src/drawings.ts";

/**
 * The drawings' body corrections as rendered (brief 36), in every project: on each listing card and each bag page, the
 * front view's body base sits on the side view's base line within half a pixel, measured where both are drawn on the
 * page when they share a row (an image's body base: its drawn top plus the box's bottom share of its drawn height). The
 * back view, in the card's other pair, is compared with the side view by how far its base stands above the bottom of its
 * own layout box, as is a front view on a row of its own. Each corrected view's body (`SCALED_VIEWS`) is drawn the
 * side view's height within 1.5 %. The ¾ views carry no box and are not checked. Before any comparison, each card and
 * bag page must draw exactly the boxed views the build gives that model, so a page that stops drawing one fails here
 * rather than being skipped.
 * On the listing, each card's side view also stands beside its front, at the first build's published height to the
 * listing's one scale.
 */

const LISTING = "/uhmwpe-backpacks";
const REPO = fileURLToPath(new URL("../", import.meta.url));

/**
 * The models the catalogue export gives the build, each with its approved drawings: the exporter run as the build runs
 * it, into a fresh temporary folder that is removed afterwards.
 */
function exportedModels(): Parameters<typeof loadDrawings>[1] {
  const dir = mkdtempSync(join(tmpdir(), "cj-e2e-export-"));
  try {
    const out = join(dir, "catalogue.json");
    const run = spawnSync("bun", [`${REPO}packages/pipeline/src/cli/export.ts`, out], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    if (run.status !== 0) throw new Error("the catalogue export failed (see above)");
    return (JSON.parse(readFileSync(out, "utf8")) as { models: Parameters<typeof loadDrawings>[1] }).models;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The drawing sets the build makes: the catalogue export's approved views, read by the build's own loader. */
const SETS = loadDrawings(REPO, exportedModels()).sets;

/**
 * Which of `views` the build gives `slug` that carry a body box, sorted: the views its card or bag page must draw and
 * this spec measures. None for a model without a drawing set (a refused front or side view), and never a view the
 * catalogue refuses.
 */
function boxedViews(slug: string, views: readonly View[]): View[] {
  const code = DRAWINGS[slug];
  const set = SETS[slug];
  if (!code || !set) return [];
  return views.filter((view) => set[view] && BODY_BOXES[code]?.[view]).sort();
}

/** The views measured, sorted, to compare with `boxedViews`. */
const drawn = (measured: readonly Measured[]): View[] => measured.map((m) => m.view).sort();

interface Measured {
  view: "front" | "side" | "back" | "iso";
  /** The body's height on screen, CSS px. */
  body: number;
  /** How far the body base sits above the bottom of the image's layout box (its place before any shift), CSS px. */
  lift: number;
  /** The body base's position on the page as drawn (shift included), CSS px from the top of the document. */
  base: number;
  /** The image's layout box on the page, top and bottom (to tell whether two images share a row). */
  top: number;
  bottom: number;
}

/**
 * Each visible drawing in `scope` that has a body box, measured from its drawn and layout boxes. Every image in the
 * page is loaded and the fonts are in first, and all of `scope`'s images are read in one pass, so a reflow above (a
 * late image or font) cannot move one image between the readings of two.
 */
async function measure(scope: Locator, code: string): Promise<Measured[]> {
  const page = scope.page();
  await page.evaluate(async () => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>("img")];
    for (const img of imgs) img.loading = "eager";
    await Promise.all(imgs.map((img) => img.decode().catch(() => undefined)));
    await document.fonts.ready;
  });
  const read = await scope.locator("img").evaluateAll((els, boxes) => {
    const out = [];
    for (const el of els as HTMLImageElement[]) {
      if (!el.checkVisibility()) continue;
      // By file, not alt text: a listing card's drawings are illustrations with an empty alt.
      const view = /-sketch-(front|side|back|iso)\.svg$/.exec(el.getAttribute("src") ?? "")?.[1];
      if (view !== "front" && view !== "side" && view !== "back" && view !== "iso") continue;
      const box = boxes[view];
      if (!box) continue;
      const [top, bottom, [, , , height]] = box;
      const drawn = el.getBoundingClientRect();
      // The layout box: where the image sits with its shift (a CSS translate) taken off.
      const shift = el.style.translate;
      el.style.translate = "none";
      const layout = el.getBoundingClientRect();
      el.style.translate = shift;
      const base = drawn.top + (bottom / height) * drawn.height;
      out.push({
        view,
        body: ((bottom - top) / height) * drawn.height,
        lift: layout.bottom - base,
        base: base + scrollY,
        top: layout.top + scrollY,
        bottom: layout.bottom + scrollY,
      });
    }
    return out;
  }, BODY_BOXES[code] ?? {});
  return read as Measured[];
}

/** Two layout boxes share a row when their vertical extents overlap. */
const sameRow = (a: Measured, b: Measured) => a.top < b.bottom && b.top < a.bottom;

/**
 * Checks the views in `pair` (the side view and the views drawn beside it) and `other` (the card's back, in the other
 * pair) against the side view, and returns how many were compared by their position on the page.
 */
function check(pair: Measured[], other: Measured[], code: string, where: string): number {
  const side = pair.find((m) => m.view === "side");
  if (!side) return 0;
  let placed = 0;
  for (const m of [...pair, ...other]) {
    if (m.view === "side") continue;
    const label = `${where} ${code} ${m.view}: body base against the side view's`;
    if (pair.includes(m) && sameRow(m, side)) {
      expect(m.base, `${label}, on the page`).toBeCloseTo(side.base, 0);
      placed++;
    } else {
      expect(m.lift, label).toBeCloseTo(side.lift, 0);
    }
    if (SCALED_VIEWS[code]?.includes(m.view)) {
      expect(Math.abs(m.body / side.body - 1), `${where} ${code} ${m.view}: body height`).toBeLessThan(0.015);
    }
  }
  return placed;
}

/**
 * Checks one drawing panel, its front and side pair and then, by its views switch, its back view, and returns how many
 * views were compared by their position on the page.
 */
async function checkDrawing(draw: Locator, slug: string, code: string, where: string): Promise<number> {
  const frontSide = await measure(draw.locator(".v-fs"), code);
  expect(drawn(frontSide), `${where} ${code}: the boxed front and side views drawn`).toEqual(
    boxedViews(slug, ["front", "side"]),
  );
  const toggle = draw.locator(".vsw input");
  if ((await toggle.count()) > 0) await toggle.check();
  // The back view is compared with the side view's measurement: the switch shows one pair at a time.
  const back = (await measure(draw.locator(".v-bi"), code)).filter((m) => m.view === "back");
  expect(drawn(back), `${where} ${code}: the boxed back view drawn`).toEqual(boxedViews(slug, ["back"]));
  const placed = check(frontSide, back, code, where);
  // A shifted back view's translated bottom must clear the "Back" label beneath it (36 independent, P3).
  const gaps = await draw.locator(".v-bi .vw").evaluateAll((views) =>
    views.map((view) => {
      const img = view.querySelector("img");
      const label = view.querySelector(".vlab");
      return img && label ? label.getBoundingClientRect().top - img.getBoundingClientRect().bottom : 0;
    }),
  );
  for (const gap of gaps) expect(gap, `${where} ${code} back/3-4 image clears its label`).toBeGreaterThanOrEqual(-0.5);
  return placed;
}

async function cards(page: Page): Promise<string[]> {
  await page.goto(LISTING);
  return page.locator("li.card").evaluateAll((els) => els.map((e) => e.getAttribute("data-model") ?? ""));
}

/**
 * Checks that a listing card's front and side views share a row and are drawn at one factor of their `width` (so to
 * one scale; each height follows its drawing's own aspect ratio), and returns that factor.
 */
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

test("each illustrated listing card draws its side view beside the front, to the listing's one scale", async ({
  page,
}) => {
  let placed = 0;
  // Each to-scale card's side view: its drawn height and its first build's published height. The side view carries no
  // body correction, so its height is that published height at the listing's one scale.
  const scaled: [px: number, mm: number, slug: string][] = [];
  for (const slug of await cards(page)) {
    const code = DRAWINGS[slug];
    if (!code) continue;
    expect(SETS[slug], `${slug}: a drawing code with no drawing set`).toBeTruthy();
    const draw = page.locator(`#bag-${slug} .draw`);
    const images = draw.locator("img");
    await expect(images).toHaveCount(2);
    const pair = draw.locator(".v-fs img");
    await expect(pair.first()).toHaveAttribute("src", `/drawings/${code}/sketch/${code}-sketch-front.svg`);
    await expect(pair.nth(1)).toHaveAttribute("src", `/drawings/${code}/sketch/${code}-sketch-side.svg`);
    for (const image of await images.all()) {
      await expect(image).toHaveAttribute("alt", "");
      await expect(image).toHaveAttribute("width", /^[1-9]\d*$/);
      await expect(image).toHaveAttribute("height", /^[1-9]\d*$/);
    }
    const frontSide = await measure(draw.locator(".v-fs"), code);
    expect(drawn(frontSide), `card ${code}: the boxed front and side views drawn`).toEqual(
      boxedViews(slug, ["front", "side"]),
    );
    placed += check(frontSide, [], code, "card");
    expect(await beside(draw, `card ${code}`)).toBe(1);
    if ((await draw.locator(".fig-cap > span").first().textContent()) === "Sketch · to scale") {
      const mm = Number(await draw.locator('.dh [data-unit="mm"]').first().getAttribute("data-v"));
      scaled.push([Number(await pair.nth(1).getAttribute("height")), mm, slug]);
    }
  }
  // At least one front view was compared with its side view where both are drawn, so the check is never vacuous.
  expect(placed).toBeGreaterThan(0);
  expect(scaled.length).toBeGreaterThan(1);
  const pxPerMm = scaled.reduce((sum, [px]) => sum + px, 0) / scaled.reduce((sum, [, mm]) => sum + mm, 0);
  for (const [px, mm, slug] of scaled)
    expect(Math.abs(px - mm * pxPerMm), `${slug}: side to scale`).toBeLessThanOrEqual(1);
});

// On a phone too narrow for the pair at full size, every listing drawing is drawn smaller by one factor. The widths
// include the lower edge of each zoom step (320, 359 and 393 px), where the pair has the least room.
for (const width of [320, 359, 375, 393]) {
  test(`at ${width} px each listing card's side view stays beside its front, every card at one factor`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const factors = new Map<string, number>();
    for (const slug of await cards(page)) {
      const code = DRAWINGS[slug];
      if (!code) continue;
      expect(SETS[slug], `${slug}: a drawing code with no drawing set`).toBeTruthy();
      const draw = page.locator(`#bag-${slug} .draw`);
      check(await measure(draw.locator(".v-fs"), code), [], code, `${width} px card`);
      factors.set(slug, await beside(draw, `${width} px card ${code}`));
    }
    expect(factors.size).toBeGreaterThan(1);
    expect(new Set(factors.values()).size, JSON.stringify([...factors])).toBe(1);
  });
}

test("each bag page's front, side and back views stand their bodies on one base line, at one body height", async ({
  page,
}) => {
  let placed = 0;
  for (const [slug, code] of Object.entries(DRAWINGS)) {
    await page.goto(`/bags/${slug}`);
    // The geometry finds each view by its file; a bag page's drawings are also named, each by its own view.
    const named = await page
      .locator(".spec-sheet .draw img")
      .evaluateAll((els) =>
        els.map((el) => [/-sketch-(\w+)\.svg$/.exec(el.getAttribute("src") ?? "")?.[1], el.getAttribute("alt")]),
      );
    expect(named.length, `bag page ${code}: drawings`).toBeGreaterThanOrEqual(2);
    for (const [view, alt] of named) {
      const words = view === "iso" ? "three-quarter" : view;
      const match = new RegExp(`^Line-art sketch of the (.+), ${words} view$`).exec(alt ?? "");
      expect(match, `bag page ${code} ${view}: alt ${alt}`).not.toBeNull();
      await expect(page.locator(".spec-sheet h3").first()).toContainText(match?.[1] ?? "∅");
    }
    placed += await checkDrawing(page.locator(".spec-sheet .draw"), slug, code, "bag page");
  }
  expect(placed).toBeGreaterThan(0);
});
