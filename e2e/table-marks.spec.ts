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
