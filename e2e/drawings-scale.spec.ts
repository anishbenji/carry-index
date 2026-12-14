import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { loadDrawings } from "../apps/web/build/drawings.ts";
import { DRAWING_PAIR_WIDTH, drawingScales } from "../apps/web/src/drawing-scale.ts";
import type { View } from "../apps/web/src/drawings.ts";
import { BODY_BOXES, DRAWINGS, SCALED_VIEWS } from "../apps/web/src/drawings.ts";
import type { PublicModel } from "../packages/schema/src/public.ts";
import { backpackCards } from "./drawing-scroll.ts";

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
function exportedModels(): readonly PublicModel[] {
  const dir = mkdtempSync(join(tmpdir(), "cj-e2e-export-"));
  try {
    const out = join(dir, "catalogue.json");
    const run = spawnSync("bun", [`${REPO}packages/pipeline/src/cli/export.ts`, out], {
      stdio: ["ignore", "ignore", "inherit"],
    });
    if (run.status !== 0) throw new Error("the catalogue export failed (see above)");
    return (JSON.parse(readFileSync(out, "utf8")) as { models: PublicModel[] }).models;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The drawing sets the build makes: the catalogue export's approved views, read by the build's own loader. */
const MODELS = exportedModels();
const SETS = loadDrawings(REPO, MODELS).sets;
const BAND_SCALE = drawingScales(MODELS, SETS)["backpack:0"];
interface DrawingGeometry {
  src: string | null;
  width: number;
  height: number;
  rectWidth: number;
  rectHeight: number;
}

test("both listings show every exported view at the same scale", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const measurements: Record<string, DrawingGeometry[]>[] = [];
  for (const path of ["/backpacks", LISTING]) {
    await page.goto(path);
    const cards = page.locator("li.card");
    await cards.locator(".draw img").evaluateAll(async (images) => {
      await document.fonts.ready;
      for (const image of images) {
        const img = image as HTMLImageElement;
        img.loading = "eager";
        await img.decode();
      }
    });
    const drawn = await cards.evaluateAll(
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
    );
    for (const [slug, set] of Object.entries(SETS))
      expect(drawn[slug], `${path}: ${slug}`).toHaveLength(Object.keys(set).length);
    measurements.push(drawn);
  }
  const [first, second] = measurements;
  if (!first || !second) throw new Error("Missing listing measurements");
  const used = (values: typeof first) =>
    Object.fromEntries(
      Object.entries(values).map(([slug, views]) => [
        slug,
        views.map(({ src, width, height }) => ({ src, width, height })),
      ]),
    );
  expect(used(first)).toEqual(used(second));
  for (const [slug, views] of Object.entries(first))
    for (const [index, view] of views.entries()) {
      const other = second[slug]?.[index];
      if (!other) throw new Error("Missing matching view");
      expect(Math.abs(view.rectWidth - other.rectWidth), `${slug}: rendered width`).toBeLessThanOrEqual(0.01);
      expect(Math.abs(view.rectHeight - other.rectHeight), `${slug}: rendered height`).toBeLessThanOrEqual(0.01);
    }
});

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
      const view = /-sketch-(front|side|back|iso)\.svg\?v=[0-9a-f]{6}$/.exec(el.getAttribute("src") ?? "")?.[1];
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
  if (await toggle.isVisible()) await toggle.check();
  // The back view is compared with the side view's measurement: on a phone the switch shows one pair at a time.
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
  const lift = await draw.locator(".v-bi .im").evaluate((im) => {
    const line = im.querySelector(".dh");
    return line ? im.getBoundingClientRect().bottom - line.getBoundingClientRect().bottom : 0;
  });
  expect(
    Math.abs(lift),
    `${where} ${code}: the back's height line stands at the foot of its image`,
  ).toBeLessThanOrEqual(1);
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
  await page.setViewportSize({ width: 1280, height: 800 });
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
    await expect(images).toHaveCount(Object.keys(SETS[slug] ?? {}).length);
    const pair = draw.locator(".v-fs img");
    await expect(pair.first()).toHaveAttribute("src", SETS[slug]?.front.src ?? "");
    await expect(pair.nth(1)).toHaveAttribute("src", SETS[slug]?.side.src ?? "");
    for (const image of await images.all()) {
      await expect(image).toHaveAttribute("alt", "");
      await expect(image).toHaveAttribute("width", /^[1-9]\d*$/);
      await expect(image).toHaveAttribute("height", /^[1-9]\d*$/);
    }
    const frontSide = await measure(draw.locator(".v-fs"), code);
    expect(drawn(frontSide), `card ${code}: the boxed front and side views drawn`).toEqual(
      boxedViews(slug, ["front", "side"]),
    );
    const back = (await measure(draw.locator(".v-bi"), code)).filter((view) => view.view === "back");
    expect(drawn(back), `card ${code}: the boxed back view drawn`).toEqual(boxedViews(slug, ["back"]));
    placed += check(frontSide, back, code, "card");
    const ruler = draw.locator(".dh svg").first();
    if (await ruler.count()) {
      const rulerHeight = await ruler.evaluate((el) => el.getBoundingClientRect().height);
      const sideHeight = await pair.nth(1).evaluate((el) => el.getBoundingClientRect().height);
      expect(Math.abs(rulerHeight - sideHeight), `${slug}: height ruler follows side scale`).toBeLessThanOrEqual(1);
    }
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

// The fluid shared factor is checked at the former breakpoint edges and the owner's phone widths.
for (const width of [320, 359, 375, 390, 393, 430]) {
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
        // Sheet borders 3px, inner gutters 40px, card borders 2px, drawing padding 24px,
        // and strip padding plus pair gap 60px leave the shared drawing width.
        const expected = Math.max(BAND_SCALE.minimumZoom, (width - 129) / DRAWING_PAIR_WIDTH);
        expect(factors.get(slug), `${width}px ${slug}: absolute band factor`).toBe(Math.round(expected * 100) / 100);
      }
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
        els.map((el) => [
          /-sketch-(\w+)\.svg\?v=[0-9a-f]{6}$/.exec(el.getAttribute("src") ?? "")?.[1],
          el.getAttribute("alt"),
        ]),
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

for (const path of ["/backpacks", LISTING]) {
  test(`the back has its own rules and hanging straps clear the width row on ${path}`, async ({ page }, info) => {
    const phone = info.project.name.startsWith("phone");
    await page.setViewportSize({ width: phone ? 390 : 1280, height: 900 });
    await page.goto(path);
    const dragonfly = page.locator("#bag-ula-dragonfly-30l .drawing-strip");
    const bodies = await measure(dragonfly, "dfly");
    expect(drawn(bodies)).toEqual(["back", "front", "side"]);
    const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
    if (phone) {
      expect(spread(bodies.map((m) => m.base))).toBeLessThanOrEqual(1);
      expect(spread(bodies.map((m) => m.base - m.body))).toBeLessThanOrEqual(1);
    }

    for (const strip of await page.locator("li.card .drawing-strip").all()) {
      const geometry = await strip.evaluate((strip) => {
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
        const side = rect(".view-side img");
        const ruler = rect(".view-back .dh");
        return {
          slug,
          widths: widths.map((line) => line.parentElement?.querySelector(".vlab")?.textContent),
          row: widths.map((line) => line.getBoundingClientRect().top),
          heights: lines
            .filter((line) => line.matches(".dh"))
            .map((line) => line.closest(".vw")?.querySelector(".vlab")?.textContent),
          end: ruler.bottom - rect(".view-back .im").bottom,
          length: ruler.height - side.height,
          room: rect(".view-front .dh").left - strip.getBoundingClientRect().left,
          clearance: rect(".view-back .dw").top - rect(".view-back img").bottom,
          overlaps: lines
            .filter((line) => {
              const box = line.getBoundingClientRect();
              return images.some(
                (img) => box.left < img.right && box.right > img.left && box.top < img.bottom && box.bottom > img.top,
              );
            })
            .map((line) => line.textContent),
          iso: rect(".view-iso img").height,
          footprint: rect(".view-side .dw").bottom - side.top,
          mean: images.slice(0, 3).reduce((sum, image) => sum + image.height, 0) / 3,
        };
      });
      const label = `${path} ${geometry.slug}`;
      expect(geometry.widths, label).toEqual(["Front", "Side", "Back"]);
      expect(geometry.heights, label).toEqual(phone ? ["Front"] : ["Front", "Back"]);
      expect(geometry.overlaps, label).toEqual([]);
      expect(geometry.clearance, label).toBeGreaterThanOrEqual(0);
      // The strip scrolls on phones, so it cuts off anything that starts outside it.
      expect(geometry.room, `${label}: the height line starts inside the strip`).toBeGreaterThanOrEqual(0);
      if (phone) {
        expect(spread(geometry.row), label).toBeLessThanOrEqual(1);
        expect(Math.abs(geometry.iso - geometry.footprint), label).toBeLessThanOrEqual(1);
      } else {
        // Like the front's, the back's height line stands at the foot of the image box.
        expect.soft(Math.abs(geometry.end), label).toBeLessThanOrEqual(1);
        expect(Math.abs(geometry.length), label).toBeLessThanOrEqual(1);
        expect(Math.abs(geometry.iso - geometry.mean), label).toBeLessThanOrEqual(1);
      }
    }
  });
}

for (const path of ["/backpacks", LISTING]) {
  test(`portrait print keeps four drawings inside each card on ${path}`, async ({ page }) => {
    await page.setViewportSize({ width: 718, height: 1000 });
    const [first] = await backpackCards(page, path);
    if (!first?.back) throw Error("Missing first backpack drawing");
    await page.route(first.back, () => {});
    await page.goto(path);
    await page.locator('[data-controls="prefs"]').first().waitFor();
    if (path === "/backpacks") await expect(page.locator("li.card").nth(1).locator(".draw img").first()).toBeHidden();
    await page.emulateMedia({ media: "print" });
    const boxes = await page.locator("li.card").evaluateAll((cards) =>
      cards.map((card) => {
        const bounds = card.getBoundingClientRect();
        return [...card.querySelectorAll(".draw img")].filter((img) => {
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
      }),
    );
    expect(boxes.length).toBeGreaterThan(1);
    expect(new Set(boxes)).toEqual(new Set([4]));
  });
  for (const units of ["metric", "imperial"]) {
    test(`large phone text keeps ${units} labels on one line and bodies aligned on ${path}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 900 });
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
      await page.addInitScript((value) => localStorage.setItem("cj-units", value), units);
      await page.goto(path);
      await expect(page.locator("html")).toHaveCSS("font-size", "32px");
      await expect(page.locator(".view-side .dw").first()).toContainText(units === "metric" ? "cm" : "in");
      for (const card of await page.locator("li.card").all()) {
        const slug = (await card.getAttribute("data-model")) ?? "";
        const bodies = await measure(card.locator(".draw"), DRAWINGS[slug] ?? "");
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
