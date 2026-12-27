import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { modelSummary } from "../apps/web/src/view.ts";
import { bagOfSet } from "./drawing-catalogue.ts";
import { gotoReady } from "./ready.ts";

/** One of each class, 30, 40, 60 and 80 cm, one with photos and one whose straps hang far under its body. */
const BAGS = ["alpaka-flight-pouch", "aer-day-sling-4", "ula-dragonfly-36l", "bellroy-venture-ready-duffel-40l"];

/** For each row of views: its squares, and its height lines, whose foot is the line the bodies stand on. */
const rowsOf = (draw: Locator, phone: boolean) =>
  draw.locator(phone ? ".drow" : ".dviews").evaluateAll((rows) =>
    rows.flatMap((row) => {
      const squares = [...row.querySelectorAll(".squares > span")].find((el) => el.checkVisibility());
      if (!squares) throw Error("a row of views without squares");
      const lines = [...row.querySelectorAll(".dh > span")].map((line) => line.getBoundingClientRect());
      const px = Number.parseFloat(getComputedStyle(squares, "::before").width) / 100;
      return [{ px, base: squares.getBoundingClientRect().top, lines: lines.map((l) => [l.height, l.bottom]) }];
    }),
  );

for (const width of [320, 390, 900, 1280])
  test(`at ${width} px the squares behind a drawing are the size its caption says, from the line it stands on`, {
    tag: "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const slug of BAGS) {
      const { height = 0, width: across = 0 } = modelSummary(bagOfSet(slug)).versions[0].dimensionsMm ?? {};
      await gotoReady(page, `/bags/${slug}`);
      const draw = page.locator(".draw").first();
      for (const units of ["metric", "imperial"]) {
        await page.locator(`[data-units-set="${units}"]`).first().click();
        const caption = draw.locator(".fig-cap .sq [data-i]").filter({ visible: true }).first();
        const said = Number.parseFloat((await caption.textContent()) ?? "");
        const mm = said * (units === "metric" ? 10 : 25.4);
        expect(mm, slug).toBeCloseTo((Math.max(height, across) > 400 ? 100 : 50) * (units === "metric" ? 1 : 1.016), 5);
        const rows = await rowsOf(draw, width < 900);
        expect(rows.flatMap((row) => row.lines).length, slug).toBeGreaterThan(0);
        for (const { px, base, lines } of rows)
          for (const [length = 0, foot = 0] of lines) {
            // The height line is rounded to a whole pixel.
            const label = `${slug} at ${width} px, ${units}`;
            expect(Math.abs((px * height) / mm - length), `${label}: ${px} px a square`).toBeLessThanOrEqual(0.75);
            expect(Math.abs(base - foot), `${label}: the squares count from the bodies' line`).toBeLessThanOrEqual(0.5);
          }
      }
    }
  });

test("a browser without round() has the squares its caption names", { tag: "@once" }, async ({ page }) => {
  const path = "/bags/aer-day-sling-4";
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch();
    const { "content-security-policy": _, ...headers } = response.headers();
    const body = (await response.text()).replaceAll(/\bround\(/g, "unknown(");
    await route.fulfill({ response, headers, body });
  });
  await gotoReady(page, path);
  const squares = page.locator(".draw .squares > span").first();
  for (const units of ["metric", "imperial"]) {
    await page.locator(`[data-units-set="${units}"]`).first().click();
    const [square, ...grids] = await squares.evaluate((el) =>
      [el.getBoundingClientRect(), ...["::before", "::after"].map((each) => getComputedStyle(el, each))].map((box) =>
        Number.parseFloat(`${box.width}`),
      ),
    );
    expect(square).toBeGreaterThan(10);
    for (const grid of grids) expect(grid / (square ?? 0), units).toBeCloseTo(units === "metric" ? 100 : 101.6, 1);
  }
});

/** Where whole lines of the squares' colour cross a picture of `el`, whose views are hidden. */
async function painted(page: Page, el: Locator) {
  await el.evaluate((row) => {
    for (const view of row.querySelectorAll<HTMLElement>(".vw")) view.style.visibility = "hidden";
  });
  const png = (await el.screenshot()).toString("base64");
  // Read on a blank page: the site's own policy blocks an image from data.
  const sheet = await page.context().newPage();
  const found = await sheet.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("No canvas");
    ctx.drawImage(image, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, image.width, image.height);
    const light = (x: number, y: number) => data[(y * width + x) * 4] ?? 0;
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    const range = (n: number) => Array.from({ length: n }, (_, i) => i);
    const columns = range(width).map((x) => mean(range(height).map((y) => light(x, y))));
    const lines = range(height).map((y) => mean(range(width).map((x) => light(x, y))));
    // A line that falls between two pixels is painted across both, so one next to another is the same line.
    const dark = (means: number[]) => {
      const ground = Math.max(...means);
      const found = means.flatMap((v, i) => (ground - v > 8 && ground - v < 60 ? [i] : []));
      return found.filter((at) => !found.includes(at - 1));
    };
    return { width, height, x: dark(columns), y: dark(lines), edges: [columns[1] ?? 0, columns.at(-2) ?? 0] };
  }, png);
  await sheet.close();
  return found;
}

test("the squares are painted: lines a square apart both ways, one on the bodies' line and one mid-row", {
  tag: "@once",
}, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await gotoReady(page, "/bags/aer-day-sling-4");
  const row = page.locator(".draw .dviews").first();
  const { px, base, top, middle } = await row.evaluate((row) => {
    const squares = row.querySelector(".squares > span") as Element;
    const box = squares.getBoundingClientRect();
    const px = Number.parseFloat(getComputedStyle(squares, "::before").width) / 100;
    const { top, left } = row.getBoundingClientRect();
    return { px, base: box.top, top, middle: box.left + box.width / 2 - left };
  });
  const { x, y, width, height } = await painted(page, row);
  for (const [lines, from, size] of [
    [x, middle, width],
    [y, base - top, height],
  ] as const) {
    const steps = lines.map((at) => (at - from) / px);
    for (const [i, step] of steps.entries())
      expect(Math.abs(step - Math.round(step)) * px, `a line at ${lines[i]} px`).toBeLessThanOrEqual(1.25);
    // Every line there is room for, from edge to edge, and the one they count from.
    const first = Math.ceil(-from / px);
    expect(steps.map(Math.round)).toEqual(
      Array.from({ length: Math.floor((size - 1 - from) / px) - first + 1 }, (_, i) => first + i),
    );
    expect(steps.map(Math.round)).toContain(0);
  }
});

for (const [where, path, scroller] of [
  ["a list's card", "/slings", ".drawing-strip"],
  ["a bag page's gallery", "/bags/ula-dragonfly-36l", ".media"],
] as const)
  test(`on a phone ${where} is shaded at the edge with more drawings behind it`, { tag: "@once" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.emulateMedia({ colorScheme: "light" });
    await gotoReady(page, path);
    const row = page.locator(scroller).first();
    const [left = 0, right = 0] = (await painted(page, row)).edges;
    expect(left - right, "at its start").toBeGreaterThan(10);
    if (scroller === ".media") return;
    await row.evaluate((el) => el.scrollTo({ left: el.scrollWidth, behavior: "instant" }));
    const [from = 0, to = 0] = (await painted(page, row)).edges;
    expect(to - from, "at its end").toBeGreaterThan(10);
  });
