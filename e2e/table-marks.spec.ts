import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";

/** The listing's route (ADR-0023). */
const LISTING = "/uhmwpe-backpacks";

async function markedRows(page: Page) {
  return page.locator("#table tbody tr:not([hidden])").evaluateAll((rows) =>
    [3, 4, 5].map((column) =>
      ["best", "worst"].map((kind) =>
        rows
          .filter((row) => row.children[column]?.querySelector(`.figure.${kind}:not(.u-i .figure)`))
          .map((row) => row.getAttribute("data-model"))
          .sort(),
      ),
    ),
  );
}

const wholeListing = [
  [["db-weigh-lighter-hugger-30l", "matador-edx"], ["aer-travel-pack-4-35l"]],
  [["db-weigh-lighter-hugger-30l"], ["aer-city-pack-2"]],
  [["alpaka-momentum-backpack"], ["evergoods-civic-travel-bag-26l"]],
];

test("backpack comparison marks follow the volume filter and return when it is cleared", async ({ page }) => {
  await page.goto("/backpacks?volume=16-20");
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect
    .poll(() => markedRows(page))
    .toEqual([
      [["tortuga-superlite-daily"], ["aer-city-pack-pro-2-20l"]],
      [["tortuga-superlite-daily"], ["aer-city-pack-2"]],
      [["aer-city-pack-2"], ["aer-city-pack-pro-2-20l"]],
    ]);
  const promoted = page.locator('tr[data-model="tortuga-superlite-daily"] td:nth-child(4) .figure.best:visible');
  await expect(promoted.locator(".mk")).toHaveText("●");
  await expect(promoted.locator(".mk")).toHaveAttribute("aria-hidden", "true");
  await expect(promoted.locator(".vh")).toHaveText("(best)");
  await page.locator("#volume-from").fill("");
  const to = page.locator("#volume-to");
  await to.fill("");
  await to.press("Enter");
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
});

test("UHMWPE comparison marks follow the maker filter and return when it is cleared", async ({ page }) => {
  await gotoReady(page, LISTING);
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
  const maker = page.locator("[data-filter-maker]");
  await maker.focus();
  await maker.selectOption("Aer");
  await expect
    .poll(() => markedRows(page))
    .toEqual([
      [["aer-city-pack-2"], ["aer-travel-pack-4-35l"]],
      [["aer-travel-pack-4-35l"], ["aer-city-pack-2"]],
      [["aer-city-pack-2"], ["aer-travel-pack-4-35l"]],
    ]);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
});

test("an empty comparison leaves Price out of the key in both units", async ({ page }) => {
  await page.goto("/backpacks?volume=99-99");
  await page.locator('[data-units-set="metric"]').click();
  const key = page.locator("#table p.lede").first();
  await expect(key).toHaveText("In the Weight, g/L and Price columns, ● marks the best figure and ○ the weakest.", {
    useInnerText: true,
  });
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect(key).toHaveText("In the Weight and g/L columns, ● marks the best figure and ○ the weakest.", {
    useInnerText: true,
  });
  await page.locator('[data-units-set="imperial"]').click();
  await expect(key).toHaveText("In the Weight and L/lb columns, ● marks the best figure and ○ the weakest.", {
    useInnerText: true,
  });
  const to = page.locator("#volume-to");
  await page.locator("#volume-from").fill("");
  await to.fill("");
  await to.press("Enter");
  await expect(key).toHaveText("In the Weight, L/lb and Price columns, ● marks the best figure and ○ the weakest.", {
    useInnerText: true,
  });
});

test("filtering a tied gram weight updates its imperial note, suffix and range dash", async ({ page }) => {
  // The catalogue has a tie at 520 g. Give one of those rows a second endpoint
  // so the real maker filter also has an imperial range separator to update.
  await page.route(`**${LISTING}`, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/<tr data-model="db-weigh-lighter-hugger-30l"[\s\S]*?<\/tr>/, (row) =>
      row
        .replace(/data-compare="([^"]+)"/, (_attribute, encoded: string) => {
          const data = JSON.parse(encoded.replaceAll("&quot;", '"')) as [number[][], ...unknown[]];
          data[0].push([800, 1.76]);
          return `data-compare="${JSON.stringify(data).replaceAll('"', "&quot;")}"`;
        })
        .replace(
          /(<td[^>]* data-mark-column="weight"[^>]*>)[\s\S]*?<\/td>/,
          '$1<span class="u-i"><span class="figure best" data-mark-values="520">1.15<span data-mark-suffix=" lb"> lb</span><span class="cv deciding-grams" data-deciding-grams="520" data-mark-text=" (520 g each)"> (520 g each)</span></span><span data-mark-join> – </span><span class="figure" data-mark-values="800">1.76 lb</span></span></td>',
        ),
    );
    await route.fulfill({ response, body });
  });
  await gotoReady(page, LISTING);
  await page.locator('[data-units-set="imperial"]').click();
  const row = page.locator('tr[data-model="db-weigh-lighter-hugger-30l"]');
  const note = row.locator(".deciding-grams");
  const suffix = row.locator("[data-mark-suffix]");
  const dash = row.locator("[data-mark-join]");
  const maker = page.locator("[data-filter-maker]");
  await expect(note).toBeVisible();
  await expect(suffix).toHaveText("lb");
  expect(await dash.textContent()).toBe(" – ");
  await maker.focus();
  await maker.selectOption("Db Journey");
  await expect(note).toHaveCount(0);
  await expect(suffix).toBeEmpty();
  await expect(dash).toHaveText("–");
  expect(await dash.textContent()).toBe("–");
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(note).toHaveText("(520 g each)");
  await expect(suffix).toHaveText("lb");
  expect(await dash.textContent()).toBe(" – ");
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  for (const path of [LISTING, "/backpacks?volume=16-20"]) {
    test(`${path} still renders marks across the whole listing`, async ({ page }) => {
      await page.goto(path);
      await expect.poll(() => markedRows(page)).toEqual(wholeListing);
      await expect(page.locator('tr[data-model="matador-edx"] td:nth-child(4) .figure.best .vh')).toHaveText("(best)");
    });
  }
});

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
