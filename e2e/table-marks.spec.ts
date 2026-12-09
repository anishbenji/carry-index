import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";

/** The listing's route (ADR-0023). */
const LISTING = "/uhmwpe-backpacks";

test("the comparison table marks best and weakest with a visible glyph, and weakest is not the link colour", async ({
  page,
}) => {
  await page.goto(LISTING);
  const table = page.locator("#table table");
  for (const [kind, glyph] of [
    ["best", "●"],
    ["worst", "○"],
  ] as const) {
    const cells = table.locator(`td .figure.${kind}:visible`);
    const count = await cells.count();
    expect(count, kind).toBeGreaterThan(0);
    const marks = cells.locator(".mk");
    await expect(marks).toHaveText(Array<string>(count).fill(glyph));
    for (const mark of await marks.all()) await expect(mark).toBeVisible();
  }
  const colourOf = (selector: string) =>
    table
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).color);
  // The weakest red must sit clearly apart from the link orange in hue, not merely differ (the old #b3401c was 3° away).
  const gap = hueGap(rgb(await colourOf("td .figure.worst:visible")), rgb(await colourOf("th a")));
  expect(gap, "hue gap between weakest and link colour, degrees").toBeGreaterThanOrEqual(25);
});

/** The red, green and blue of a computed `rgb()`/`rgba()` colour. */
function rgb(css: string): [number, number, number] {
  const m = css.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/);
  if (!m) throw new Error(`not an rgb() colour: ${css}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** The shortest distance between two colours' hues on the colour wheel, in degrees. */
function hueGap(a: [number, number, number], b: [number, number, number]): number {
  const hue = ([r, g, bl]: [number, number, number]) => {
    const max = Math.max(r, g, bl);
    const d = max - Math.min(r, g, bl);
    if (d === 0) return 0;
    const h = max === r ? ((g - bl) / d) % 6 : max === g ? (bl - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  const diff = Math.abs(hue(a) - hue(b));
  return Math.min(diff, 360 - diff);
}

test("axe finds no WCAG 2.2 AA violation in the comparison table's section", async ({ page }) => {
  await gotoReady(page, LISTING);
  const results = await new AxeBuilder({ page })
    .include("#table")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});
