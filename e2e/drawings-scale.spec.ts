import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { BODY_BOXES, DRAWINGS, SCALED_VIEWS } from "../apps/web/src/drawings.ts";

/**
 * The drawings' body corrections as rendered (brief 36), in every project: on each listing card (both pairs of views)
 * and each bag page, every front and back view with a measured body (`BODY_BOXES`) has its body base on the side
 * view's base line, within half a pixel, and each corrected view's body (`SCALED_VIEWS`) is drawn the side view's height,
 * within 1.5 %. The ¾ views carry no box and are not checked.
 */

const LISTING = "/uhmwpe-backpacks";
const viewOf = (alt: string) =>
  /front view$/.test(alt) ? "front" : /side view$/.test(alt) ? "side" : /back view$/.test(alt) ? "back" : "iso";

interface Measured {
  view: "front" | "side" | "back" | "iso";
  /** The body's height on screen, CSS px. */
  body: number;
  /** How far the body base sits above the bottom of the image's layout box (its place before any shift), CSS px. */
  lift: number;
}

/** Each visible drawing in `scope`, loaded, with its body measured from its box and its drawn and layout boxes. */
async function measure(scope: Locator, code: string): Promise<Measured[]> {
  const boxes = BODY_BOXES[code] ?? {};
  const imgs = scope.locator("img");
  const out: Measured[] = [];
  for (let i = 0; i < (await imgs.count()); i++) {
    const img = imgs.nth(i);
    if (!(await img.isVisible())) continue;
    const view = viewOf((await img.getAttribute("alt")) ?? "") as Measured["view"];
    const box = boxes[view];
    if (!box) continue;
    const [top, bottom, height] = box;
    out.push({
      view,
      ...(await img.evaluate(
        async (el: HTMLImageElement, [top, bottom, height]) => {
          el.loading = "eager";
          await el.decode();
          const drawn = el.getBoundingClientRect();
          // The layout box: where the image sits with its shift (a CSS translate) taken off.
          const shift = el.style.translate;
          el.style.translate = "none";
          const layout = el.getBoundingClientRect();
          el.style.translate = shift;
          const base = drawn.top + (bottom / height) * drawn.height;
          return { body: ((bottom - top) / height) * drawn.height, lift: layout.bottom - base };
        },
        [top, bottom, height] as const,
      )),
    });
  }
  return out;
}

function check(measured: Measured[], code: string, where: string) {
  const side = measured.find((m) => m.view === "side");
  if (!side) return;
  for (const m of measured) {
    if (m.view === "side") continue;
    expect(m.lift, `${where} ${code} ${m.view}: body base against the side view's`).toBeCloseTo(side.lift, 0);
    if (SCALED_VIEWS[code]?.includes(m.view)) {
      expect(Math.abs(m.body / side.body - 1), `${where} ${code} ${m.view}: body height`).toBeLessThan(0.015);
    }
  }
}

async function cards(page: Page): Promise<string[]> {
  await page.goto(LISTING);
  return page.locator("li.card").evaluateAll((els) => els.map((e) => e.getAttribute("data-model") ?? ""));
}

test("each card's front, side and back views stand their bodies on one base line, at one body height", async ({
  page,
}) => {
  for (const slug of await cards(page)) {
    const code = DRAWINGS[slug];
    if (!code) continue;
    const draw = page.locator(`#bag-${slug} .draw`);
    const frontSide = await measure(draw.locator(".v-fs"), code);
    const toggle = draw.locator(".vsw input");
    if ((await toggle.count()) > 0) await toggle.check();
    // The back view is compared with the side view's measurement: the switch shows one pair at a time.
    const back = (await measure(draw.locator(".v-bi"), code)).filter((m) => m.view === "back");
    check([...frontSide, ...back], code, "card");
  }
});

test("each bag page's front and side sketches stand their bodies on one base line, at one body height", async ({
  page,
}) => {
  for (const [slug, code] of Object.entries(DRAWINGS)) {
    await page.goto(`/bags/${slug}`);
    check(await measure(page.locator(".spec-sheet .draw"), code), code, "bag page");
  }
});
