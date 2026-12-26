import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { comparisonFixture } from "./comparison-fixture.ts";
import { exportedModels } from "./drawing-catalogue.ts";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { comparisonOf, gotoReady, paged } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";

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
  [["fold", "trail"], ["travel"]],
  [["trail"], ["city"]],
  [["budget"], ["travel"]],
];

test("backpack comparison marks follow the volume filter and return when it is cleared", { tag: "@once" }, async ({
  page,
}) => {
  await comparisonFixture(page, "/backpacks");
  await page.goto("/backpacks?volume=16-20");
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect
    .poll(() => markedRows(page))
    .toEqual([
      [["daily"], ["pro"]],
      [["daily"], ["city"]],
      [["city"], ["pro"]],
    ]);
  const promoted = page.locator('tr[data-model="daily"] td:nth-child(4) .figure.best:visible');
  await expect(promoted.locator(".mk")).toHaveText("●");
  await expect(promoted.locator(".mk")).toHaveAttribute("aria-hidden", "true");
  await expect(promoted.locator(".vh")).toHaveText("(best)");
  await page.locator("#volume-from").fill("");
  const to = page.locator("#volume-to");
  await to.fill("");
  await to.press("Enter");
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
});

test("UHMWPE comparison marks follow the maker filter and return when it is cleared", { tag: "@light" }, async ({
  page,
}) => {
  await comparisonFixture(page, LISTING);
  await gotoReady(page, LISTING);
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
  await page.locator("[data-facets-open]").click();
  const maker = page.getByRole("group", { name: "Maker", exact: true });
  const pick = maker.getByRole("button", { name: /^Alpha \(/ });
  await pick.focus();
  await pick.click();
  await expect
    .poll(() => markedRows(page))
    .toEqual([
      [["city"], ["travel"]],
      [["travel"], ["city"]],
      [["city"], ["travel"]],
    ]);
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect.poll(() => markedRows(page)).toEqual(wholeListing);
});

/** Filters a list's comparison down to nothing and back, and reads its key in both units. */
async function expectEmptyKey(page: Page, path: string, litres: number) {
  await page.goto(`${path}?volume=${litres}-${litres}`);
  expect((await markedRows(page)).flat(2).length, "a filled comparison to empty").toBeGreaterThan(0);
  await page.locator('[data-units-set="metric"]').click();
  const key = page.locator("#table p.lede").first();
  const opts = { useInnerText: true };
  await expect(key).toContainText("Weight", opts);
  await expect(key).toContainText("g/L", opts);
  await expect(key).toContainText("Price", opts);
  await expect(key).toContainText("●", opts);
  await expect(key).toContainText("○", opts);
  await expect(key).not.toContainText("L/lb", opts);
  await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  await expect(key).toContainText("Weight", opts);
  await expect(page.locator("#table tbody tr:visible")).toHaveCount(0);
  await expect(key).toContainText("g/L", opts);
  await expect(key).not.toContainText("Price", opts);
  await expect(key).not.toContainText("L/lb", opts);
  await page.locator('[data-units-set="imperial"]').click();
  await expect(key).toContainText("Weight", opts);
  await expect(key).toContainText("L/lb", opts);
  await expect(key).not.toContainText("Price", opts);
  await expect(key).not.toContainText("g/L", opts);
  const to = page.locator("#volume-to");
  await page.locator("#volume-from").fill("");
  await to.fill("");
  await to.press("Enter");
  await expect(key).toContainText("Weight", opts);
  await expect(key).toContainText("L/lb", opts);
  await expect(key).toContainText("Price", opts);
  await expect(key).not.toContainText("g/L", opts);
}

test("an empty comparison leaves Price out of the key in both units", { tag: "@once" }, async ({ page }, info) => {
  await comparisonFixture(page, "/backpacks");
  await expectEmptyKey(page, "/backpacks", 99);
  // A list split into pages keeps its table on a page of its own, without filters.
  await page.unrouteAll();
  // Above every bag's volume, so no list has a row for it.
  const litres =
    Math.floor(Math.max(...exportedModels().flatMap((bag) => bag.builds.flatMap((b) => b.capacityLitres ?? [])))) + 1;
  let live = 0;
  for (const path of ["/backpacks", "/backpacks/uhmwpe"]) {
    if (await paged(page.request, path)) continue;
    live++;
    await expectEmptyKey(page, path, litres);
  }
  if (live === 0) {
    const description = "every live list is split into pages, so only the made-up list was checked";
    info.annotations.push({ type: "coverage", description });
    console.log(`empty comparison: ${description}`);
  }
});

test("filtering a tied gram weight updates its imperial note, suffix and range dash", { tag: "@light" }, async ({
  page,
}) => {
  await comparisonFixture(page, LISTING);
  await gotoReady(page, LISTING);
  await page.locator('[data-units-set="imperial"]').click();
  const row = page.locator('tr[data-model="trail"]');
  const note = row.locator(".deciding-grams");
  const suffix = row.locator("[data-mark-suffix]");
  const dash = row.locator("[data-mark-join]");
  await page.locator("[data-facets-open]").click();
  const maker = page.getByRole("group", { name: "Maker", exact: true });
  await expect(note).toBeVisible();
  await expect(suffix).toHaveText("lb");
  expect(await dash.textContent()).toBe(" – ");
  const pick = maker.getByRole("button", { name: /^Trail \(/ });
  await pick.focus();
  await pick.click();
  await expect(note).toHaveCount(0);
  await expect(suffix).toHaveCount(0);
  await expect(dash).toHaveCount(0);
  await expect(row.locator("td:nth-child(4) [data-i]")).toHaveText("1.15 lb");
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(note).toHaveText("(520 g each)");
  await expect(suffix).toHaveText("lb");
  expect(await dash.textContent()).toBe(" – ");
  await gotoReady(page, `${LISTING}?volume=22-22,30-30`);
  await page.locator("[data-facets-apply]").click();
  for (const [slug, pounds] of [
    ["trail", "1.15"],
    ["fold", "1.13"],
  ]) {
    const weight = page.locator(`tr[data-model="${slug}"] td:nth-child(4)`);
    await expect(weight.locator("[data-i]")).toHaveText(`${pounds} lb`);
    await expect(weight.locator(".deciding-grams")).toHaveText("(520 g each)");
  }
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  for (const path of [LISTING, "/backpacks?volume=16-20"]) {
    test(`${path} still renders marks across the whole listing`, { tag: "@once" }, async ({ page }) => {
      await comparisonFixture(page, path === LISTING ? LISTING : "/backpacks");
      await page.goto(path);
      await expect.poll(() => markedRows(page)).toEqual(wholeListing);
      await expect(page.locator('tr[data-model="fold"] td:nth-child(4) .figure.best .vh')).toHaveText("(best)");
    });
  }
});

test("the comparison table marks best and weakest with a visible glyph, and weakest is not the link colour", async ({
  page,
}) => {
  await page.goto(ONE_PAGE_LIST);
  await expectMarks(page);
  if (await paged(page.request, LISTING)) {
    await page.goto(`${LISTING}/compare`);
    await expectMarks(page);
  }
});

async function expectMarks(page: Page): Promise<void> {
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
  const gap = hueGap(rgb(await colourOf("td .figure.worst:visible")), rgb(await colourOf("th a")));
  expect(gap, "hue gap between weakest and link colour, degrees").toBeGreaterThanOrEqual(25);
}

function rgb(css: string): [number, number, number] {
  const m = css.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/);
  if (!m) throw new Error(`not an rgb() colour: ${css}`);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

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
  await gotoReady(page, ONE_PAGE_LIST);
  const results = await new AxeBuilder({ page })
    .include("#table")
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

for (const path of ["/slings", "/backpacks"]) {
  test(`the ${path} comparison fits at 1280 px, and its columns stay put through sorts and fewer rows`, {
    tag: "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoReady(page, await comparisonOf(page.request, path));
    const box = page.locator(".table-scroll");
    const read = () =>
      box.evaluate((el) => ({
        overflow: el.scrollWidth - el.clientWidth,
        spilt: [...el.querySelectorAll("th, td")].filter((cell) => cell.scrollWidth > cell.clientWidth + 1).length,
        widths: [...el.querySelectorAll("thead th")].map((th) => th.getBoundingClientRect().width),
      }));
    const start = await read();
    for (const units of ["imperial", "metric"]) {
      await page.locator(`[data-units-set="${units}"]`).click();
      expect(await read(), units).toEqual({ overflow: 0, spilt: 0, widths: start.widths });
    }
    for (const sort of await box.locator("thead button").all()) {
      await sort.click();
      await expect(sort.locator("..")).toHaveAttribute("aria-sort", /./);
      expect(await read()).toEqual({ overflow: 0, spilt: 0, widths: start.widths });
    }
    await box.evaluate((el) => {
      for (const row of [...el.querySelectorAll<HTMLElement>("tbody tr")].slice(1)) row.hidden = true;
    });
    expect((await read()).widths).toEqual(start.widths);
  });
}

for (const path of ["/slings", "/backpacks"]) {
  test(`on a 390 px phone, a unit switch leaves the ${path} comparison's columns as wide`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoReady(page, await comparisonOf(page.request, path));
    const widths = async (units: string) => {
      await page.locator(`[data-units-set="${units}"]`).click();
      return page
        .locator(".table-scroll thead th")
        .evaluateAll((heads) => heads.map((th) => Math.round(th.getBoundingClientRect().width)));
    };
    expect(await widths("imperial")).toEqual(await widths("metric"));
  });
}
