import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** The listing's route (ADR-0023). */
const LISTING = "/uhmwpe-backpacks";

test("the comparison table marks best and weakest with a visible glyph, and weakest is not the link colour", async ({
  page,
}) => {
  await page.goto(LISTING);
  const table = page.locator("#table table");
  for (const [kind, glyph] of [
    ["best", "▲"],
    ["worst", "▼"],
  ] as const) {
    const cells = table.locator(`td.${kind}`);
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
  expect(await colourOf("td.worst")).not.toBe(await colourOf("th a"));
});

test("axe finds no WCAG 2.2 AA violation in the comparison table's section", async ({ page }) => {
  await page.goto(LISTING);
  const results = await new AxeBuilder({ page })
    .include("#table")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});
