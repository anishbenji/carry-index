import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { BODY_BOXES, DRAWINGS, SCALED_VIEWS } from "../apps/web/src/drawings.ts";

/**
 * The drawings' body corrections as rendered (brief 36), in every project: on each listing card and each bag page, the
 * front view's body base sits on the side view's base line within half a pixel, measured where both are drawn on the
 * page when they share a row (an image's body base: its drawn top plus the box's bottom share of its drawn height). The
 * back view, in the card's other pair, is compared with the side view by how far its base stands above the bottom of its
 * own layout box, as is a front view on a row of its own. Each corrected view's body (`SCALED_VIEWS`) is drawn the
 * side view's height within 1.5 %. The ¾ views carry no box and are not checked.
 */

const LISTING = "/uhmwpe-backpacks";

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
      const alt = el.alt;
      const view = /front view$/.test(alt)
        ? "front"
        : /side view$/.test(alt)
          ? "side"
          : /back view$/.test(alt)
            ? "back"
            : "iso";
      const box = boxes[view];
      if (!box) continue;
      const [top, bottom, height] = box;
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

async function cards(page: Page): Promise<string[]> {
  await page.goto(LISTING);
  return page.locator("li.card").evaluateAll((els) => els.map((e) => e.getAttribute("data-model") ?? ""));
}

test("each card's front, side and back views stand their bodies on one base line, at one body height", async ({
  page,
}) => {
  let placed = 0;
  for (const slug of await cards(page)) {
    const code = DRAWINGS[slug];
    if (!code) continue;
    const draw = page.locator(`#bag-${slug} .draw`);
    const frontSide = await measure(draw.locator(".v-fs"), code);
    const toggle = draw.locator(".vsw input");
    if ((await toggle.count()) > 0) await toggle.check();
    // The back view is compared with the side view's measurement: the switch shows one pair at a time.
    const back = (await measure(draw.locator(".v-bi"), code)).filter((m) => m.view === "back");
    placed += check(frontSide, back, code, "card");
    // A shifted back view's translated bottom must clear the "Back" label beneath it (36 independent, P3).
    const gaps = await draw.locator(".v-bi .vw").evaluateAll((views) =>
      views.map((view) => {
        const img = view.querySelector("img");
        const label = view.querySelector(".vlab");
        return img && label ? label.getBoundingClientRect().top - img.getBoundingClientRect().bottom : 0;
      }),
    );
    for (const gap of gaps) expect(gap, `card ${code} back/3-4 image clears its label`).toBeGreaterThanOrEqual(-0.5);
  }
  // At least one front view was compared with its side view where both are drawn, so the check is never vacuous.
  expect(placed).toBeGreaterThan(0);
});

test("each bag page's front and side sketches stand their bodies on one base line, at one body height", async ({
  page,
}) => {
  let placed = 0;
  for (const [slug, code] of Object.entries(DRAWINGS)) {
    await page.goto(`/bags/${slug}`);
    placed += check(await measure(page.locator(".spec-sheet .draw"), code), [], code, "bag page");
  }
  expect(placed).toBeGreaterThan(0);
});
