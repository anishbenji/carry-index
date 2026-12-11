import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";

/**
 * Table semantics and screen-reader checks from the 30 Nov site audit (A-4 to A-12, A-15 to A-18), on the built site
 * in every project: sort buttons and `aria-sort` before and after the island loads, the status lines, captions naming
 * the scroll regions, row and group headers, and scroll boxes that are tab stops only while they scroll.
 */

const LISTING = "/uhmwpe-backpacks";
const COMPARE = "/fabrics/compare";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];
const READY = "[data-controls='listing'][data-ready]";

/** Each `aria-sort` in the comparison table's head, by sort key. */
const sortStates = (page: import("@playwright/test").Page) =>
  page
    .locator("#table thead th[aria-sort]")
    .evaluateAll((ths) => ths.map((th) => [th.getAttribute("data-sort-key"), th.getAttribute("aria-sort")]));

test("the comparison table's sort buttons are there before the island loads, and a keyboard sort is said in the table's own status", async ({
  page,
}) => {
  const requested: string[] = [];
  page.on("request", (request) => requested.push(new URL(request.url()).pathname));
  await page.goto(LISTING, { waitUntil: "load" });
  const table = page.locator("#table table");
  const model = table.getByRole("button", { name: "Model", exact: true });
  await expect(model).toBeVisible();
  // Every sortable column is a button in the HTML; its plain-text twin, for a page without scripts, is hidden.
  const sortable = await table.locator("th[data-sort-key]").count();
  await expect(table.locator("th[data-sort-key] button.sort-btn:visible")).toHaveCount(sortable);
  await expect(table.locator(".sort-txt:visible")).toHaveCount(0);
  expect(await sortStates(page)).toEqual([["weight", "ascending"]]);
  expect(requested.filter((p) => /^\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/.test(p))).toEqual([]);

  await model.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#table [data-table-status]")).toHaveText("Sorted by Model, ascending.");
  expect(await sortStates(page)).toEqual([["name", "ascending"]]);
  await expect(page.locator("[data-listing-status]")).toHaveText("");
  const names = await table
    .locator("tbody th[scope='row']")
    .evaluateAll((ths) => ths.map((th) => th.getAttribute("data-sort-value") ?? ""));
  expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));

  const results = await new AxeBuilder({ page }).include("#table").withTags(AXE_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test("a sort button clicked before the island loads is sorted once it mounts", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await gotoReady(page, LISTING);
  const model = page.locator("#table").getByRole("button", { name: "Model", exact: true });
  // Cards above the table can still be skipped. Scroll the sort button into view and wait for
  // layout around `#table` to settle before clicking, so an un-skipping card above cannot shift the button out from
  // under the pointer between `pointerdown` and `mouseup`.
  await expect
    .poll(async () => {
      await model.scrollIntoViewIfNeeded();
      return model.evaluate(
        (el) =>
          new Promise<boolean>((resolve) => {
            const snap = () => {
              const r = el.getBoundingClientRect();
              return { top: r.top, bottom: r.bottom, scrollY: window.scrollY };
            };
            const a = snap();
            requestAnimationFrame(() => {
              const b = snap();
              requestAnimationFrame(() => {
                const c = snap();
                requestAnimationFrame(() => {
                  const d = snap();
                  const same = (x: typeof a, y: typeof a) =>
                    Math.abs(x.top - y.top) < 0.5 && Math.abs(x.scrollY - y.scrollY) < 0.5;
                  resolve(d.top >= 0 && d.bottom <= window.innerHeight && same(a, b) && same(b, c) && same(c, d));
                });
              });
            });
          }),
      );
    })
    .toBe(true);
  const island = page.waitForRequest(/\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/);
  await model.click();
  await island;
  // Nothing has sorted yet: the click is waiting for the island.
  expect(await sortStates(page)).toEqual([["weight", "ascending"]]);
  release();
  await expect(page.locator("#table [data-table-status]")).toHaveText("Sorted by Model, ascending.");
  expect(await sortStates(page)).toEqual([["name", "ascending"]]);
});

test("a blocked controls script leaves the headers as plain text, not dead buttons", async ({ page }) => {
  let blocked = 0;
  await page.route(/\/assets\/(?:controls|listing-controls)-[^/]*\.js$/, async (route) => {
    blocked++;
    await route.abort();
  });
  await page.goto(LISTING, { waitUntil: "load" });
  // The boot snippet requests the controls module after the page has loaded and painted (ADR-0051); wait for it.
  await expect.poll(() => blocked).toBeGreaterThan(0);
  // The boot snippet ran, so scripts are on; only the controls script is missing.
  await expect(page.locator("html")).toHaveAttribute("data-js", "1");
  await expect(page.locator("#table th button:visible")).toHaveCount(0);
  const sortable = await page.locator("#table th[data-sort-key]").count();
  await expect(page.locator("#table .sort-txt:visible")).toHaveCount(sortable);
  await expect(page.locator("#table th[aria-sort='ascending'] .sort-txt")).toHaveText("Weight");
});

test("loading the island says nothing; choosing a sort does", async ({ page }) => {
  await gotoReady(page, LISTING);
  const sort = page.locator("[data-sort-select]");
  await sort.focus();
  await expect(page.locator(READY).first()).toBeAttached();
  await expect(page.locator("[data-listing-status]")).toHaveText("");
  await sort.selectOption("weight-desc");
  await expect(page.locator("[data-listing-status]")).toContainText("heaviest first.");
  await expect(page.locator("#table [data-table-status]")).toHaveText("");
});

test("the comparison table is a region named by its caption, with one short row header per row and a Class column", async ({
  page,
}) => {
  await page.goto(LISTING);
  const region = page.getByRole("region", { name: "UHMWPE backpacks side by side" });
  await expect(region).toHaveCount(1);
  const rows = page.locator("#table tbody tr");
  const count = await rows.count();
  expect(count).toBeGreaterThan(0);
  // The row header holds the model link alone; the maker name is in the Maker cell.
  await expect(page.locator("#table tbody th[scope='row'] a")).toHaveCount(count);
  await expect(page.locator("#table tbody th[scope='row'] .sub")).toHaveCount(0);
  const heads = await page
    .locator("#table thead th")
    .evaluateAll((ths) => ths.map((th) => (th.querySelector(".sort-txt") ?? th).textContent?.trim()));
  expect(heads).toContain("Model");
  expect(heads).toContain("Maker");
  expect(heads).toContain("Class");
});

test("each fabric comparison table is named by its caption, with row headers and group headers", async ({ page }) => {
  await gotoReady(page, COMPARE);
  const captions = await page.locator("table > caption").allTextContents();
  expect(captions.map((c) => c.trim())).toEqual([
    "Weight",
    "Tear",
    "Abrasion",
    "Waterproofing",
    "Fabric test figures by family",
  ]);
  for (const caption of captions) {
    await expect(page.getByRole("region", { name: caption.trim(), exact: true })).toHaveCount(1);
  }
  expect(await page.locator("th[scope='rowgroup']").count()).toBeGreaterThan(0);
  const rows = await page.locator("tbody tr:not(:has(th[scope='rowgroup']))").count();
  await expect(page.locator("tbody th[scope='row']")).toHaveCount(rows);
  const results = await new AxeBuilder({ page }).include("main").withTags(AXE_TAGS).analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
});

test("a scroll box is a tab stop only while it scrolls", async ({ page }) => {
  for (const path of [LISTING, COMPARE]) {
    await gotoReady(page, path);
    // The narrow table can be skipped. Bring it into view before checking its laid-out size.
    if (path === LISTING) await page.locator(".table-scroll").scrollIntoViewIfNeeded();
    // The controls script checks each box once it runs, and again on a resize.
    await expect
      .poll(() =>
        page
          .locator(".table-scroll, .table-wrap, .chart-wrap")
          .evaluateAll((boxes) =>
            boxes.filter(
              (box) =>
                box.hasAttribute("tabindex") !==
                (box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight),
            ),
          )
          .then((wrong) => wrong.length),
      )
      .toBe(0);
  }
});

test("a card's build switch says the chosen build's price and weight, and its heading carries the maker", async ({
  page,
}) => {
  await gotoReady(page, LISTING);
  const card = page.locator("ol.cards > li:has(.bsw)").first();
  const radio = card.locator(".bsw input").nth(1);
  const name = ((await card.locator(".bsw label").nth(1).textContent()) ?? "").trim();
  await radio.focus();
  await page.keyboard.press("Space");
  await expect(radio).toBeChecked();
  const weight = ((await card.locator(`.bp[data-bp="2"] [data-unit="g"]`).first().textContent()) ?? "").trim();
  await expect(card.locator("[data-bsw-status]")).toContainText(`${name} weighs ${weight}.`);

  const brand = ((await card.locator("h3 .brand").textContent()) ?? "").trim();
  expect(brand.length).toBeGreaterThan(0);
  await expect(card.getByRole("heading", { level: 3 })).toContainText(brand);
  const href = await card.locator(".card-link").getAttribute("href");
  if (!href) throw new Error("Card has no bag-page link");
  await page.goto(href);
  await expect(page.locator(".vsw")).toContainText("of the");
});

test("outbound links carry the same mark on the listing, the sources page and the fabric notes", async ({ page }) => {
  for (const path of [LISTING, "/sources", COMPARE]) {
    await page.goto(path);
    const marks = await page
      .locator("main a[href^='https:']")
      .evaluateAll((links) => links.map((a) => getComputedStyle(a, "::after").content));
    expect(marks.length, path).toBeGreaterThan(0);
    expect(new Set(marks), path).toEqual(new Set(['"↗" / ""']));
  }
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });

  test("the table's headers are plain text, not buttons that do nothing", async ({ page }) => {
    await page.goto(LISTING);
    await expect(page.locator("#table th button:visible")).toHaveCount(0);
    await expect(page.locator("#table .sort-txt").first()).toBeVisible();
    await expect(page.locator("#table th[aria-sort='ascending'] .sort-txt")).toHaveText("Weight");
  });
});
