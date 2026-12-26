import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { ONE_PAGE_SITE } from "./one-page.ts";
import { gotoReady, listCount, onlySplit } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";
const COMPARE = "/fabrics/compare";
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];
const READY = "[data-facets][data-ready]";

const sortStates = (page: import("@playwright/test").Page) =>
  page
    .locator("#table thead th[aria-sort]")
    .evaluateAll((ths) => ths.map((th) => [th.getAttribute("data-sort-key"), th.getAttribute("aria-sort")]));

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

/** `TABLE` is the page of the list's comparison: the list itself, or a split list's own page for it. */
const semantics = (TABLE: string) => {
  test("the comparison table's sort buttons are there before the island loads, and a keyboard sort is said in the table's own status", async ({
    page,
  }) => {
    const requested: string[] = [];
    page.on("request", (request) => requested.push(new URL(request.url()).pathname));
    await page.goto(TABLE, { waitUntil: "load" });
    // A split list's comparison has a page of its own, which has no filters to count for.
    const status = page.locator("[data-count]");
    const count = TABLE === LISTING ? await status.textContent() : "";
    if (count === null) throw new Error("Missing backpack count");
    const table = page.locator("#table table");
    const model = table.getByRole("button", { name: "Model", exact: true });
    await expect(model).toBeVisible();
    const sortable = await table.locator("th[data-sort-key]").count();
    await expect(table.locator("th[data-sort-key] button.sort-btn:visible")).toHaveCount(sortable);
    await expect(table.locator(".sort-txt:visible")).toHaveCount(0);
    expect(await sortStates(page)).toEqual([["weight", "ascending"]]);
    expect(requested.filter((p) => /^\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/.test(p))).toEqual([]);

    await model.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#table [data-table-status]")).toHaveText("Sorted by Model, ascending.");
    expect(await sortStates(page)).toEqual([["name", "ascending"]]);
    if (count) await expect(status).toHaveText(count);
    else await expect(status).toHaveCount(0);
    const rows = table.locator("tbody th[scope='row']");
    const names = await rows.locator("a").allTextContents();
    expect(names.length).toBeGreaterThan(1);
    expect(
      await rows.evaluateAll((ths) => ths.map((th) => th.getAttribute("data-sort-value") ?? th.textContent)),
    ).toEqual(names);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));

    const results = await new AxeBuilder({ page }).include("#table").withTags(AXE_TAGS).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });

  test("a sort button clicked before the island loads is sorted once it mounts", { tag: "@light" }, async ({
    page,
  }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(/\/assets\/listing-[A-Za-z0-9_-]{8}\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await gotoReady(page, TABLE);
    const model = page.locator("#table").getByRole("button", { name: "Model", exact: true });
    // Wait for layout around #table to settle before clicking so un-skipping cards above cannot shift the button.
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
    expect(await sortStates(page)).toEqual([["weight", "ascending"]]);
    release();
    await expect(page.locator("#table [data-table-status]")).toHaveText("Sorted by Model, ascending.");
    expect(await sortStates(page)).toEqual([["name", "ascending"]]);
  });

  test("a blocked controls script leaves the headers as plain text, not dead buttons", { tag: "@once" }, async ({
    page,
  }) => {
    let blocked = 0;
    await page.route(/\/assets\/(?:controls|listing-controls)-[^/]*\.js$/, async (route) => {
      blocked++;
      await route.abort();
    });
    await page.goto(TABLE, { waitUntil: "load" });
    await expect.poll(() => blocked).toBeGreaterThan(0);
    await expect(page.locator("html")).toHaveAttribute("data-js", "1");
    await expect(page.locator("#table th button:visible")).toHaveCount(0);
    const sortable = await page.locator("#table th[data-sort-key]").count();
    await expect(page.locator("#table .sort-txt:visible")).toHaveCount(sortable);
    await expect(page.locator("#table th[aria-sort='ascending'] .sort-txt")).toHaveText("Weight");
  });

  test("loading the island says nothing; choosing a sort does", { tag: "@once" }, async ({ page }) => {
    await gotoReady(page, LISTING);
    await page.locator("[data-facets-open]").click();
    const sort = page.locator("#cj-sort");
    await sort.focus();
    await expect(page.locator(READY).first()).toBeAttached();
    const cards = page.locator(".cards > li");
    const count = TABLE === LISTING ? await cards.count() : await listCount(page.request, LISTING);
    await expect(page.locator("[role=status][data-count]")).toHaveText(
      new RegExp(`^${count} backpacks${TABLE === LISTING ? "" : "(?: · Page 1 of \\d+)?"}$`),
    );
    await sort.selectOption("weight-desc");
    await expect(page.locator("[role=status][data-count]")).toContainText("Weight: heaviest first");
    if (TABLE !== LISTING) await gotoReady(page, TABLE);
    await expect(page.locator("#table [data-table-status]")).toHaveText("");
  });

  test("the comparison table is a region named by its caption, with one short row header per row and a Class column", {
    tag: "@once",
  }, async ({ page }) => {
    await page.goto(TABLE);
    const region = page.getByRole("region", { name: "UHMWPE backpacks side by side" });
    await expect(region).toHaveCount(1);
    const rows = page.locator("#table tbody tr");
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);
    await expect(page.locator("#table tbody th[scope='row'] a")).toHaveCount(count);
    await expect(page.locator("#table tbody th[scope='row'] .sub")).toHaveCount(0);
    const heads = await page
      .locator("#table thead th")
      .evaluateAll((ths) => ths.map((th) => (th.querySelector(".sort-txt") ?? th).textContent?.trim()));
    expect(heads).toContain("Model");
    expect(heads).toContain("Maker");
    expect(heads).toContain("Class");
  });

  test("a scroll box is a tab stop only while it scrolls", { tag: "@light" }, async ({ page }) => {
    for (const path of [LISTING, TABLE, COMPARE]) {
      await gotoReady(page, path);
      // Scroll .table-scroll into view so content-visibility: auto lays it out before measuring.
      if (path === TABLE) await page.locator(".table-scroll").scrollIntoViewIfNeeded();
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

  test("a card's build switch says the chosen build's price and weight, and its heading carries the maker", {
    tag: "@light",
  }, async ({ page }) => {
    await gotoReady(page, LISTING);
    const card = page.locator("ol.cards > li:has(.bsw)").first();
    const radio = card.locator(".bsw input").nth(1);
    const name = ((await card.locator(".bsw label").nth(1).textContent()) ?? "").trim();
    await radio.focus();
    await page.keyboard.press("Space");
    await expect(radio).toBeChecked();
    const weight = ((await card.locator(`.bp[data-bp="2"] [data-g]`).first().textContent()) ?? "").trim();
    await expect(card.locator("[data-bsw-status]")).toContainText(`${name} weighs ${weight}.`);

    const brand = ((await card.locator("h3 .brand").textContent()) ?? "").trim();
    expect(brand.length).toBeGreaterThan(0);
    await expect(card.getByRole("heading", { level: 3 })).toContainText(brand);
    const href = await card.locator(".card-link").getAttribute("href");
    if (!href) throw new Error("Card has no bag-page link");
    await page.goto(href);
    await expect(page.locator(".vsw")).toContainText("of the");
  });

  test("outbound links carry the same mark on the listing, the sources page and the fabric notes", {
    tag: "@once",
  }, async ({ page }) => {
    // A split list's own page for its comparison has no outbound link.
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

    test("the table's headers are plain text, not buttons that do nothing", { tag: "@light" }, async ({ page }) => {
      await page.goto(TABLE);
      await expect(page.locator("#table th button:visible")).toHaveCount(0);
      await expect(page.locator("#table .sort-txt").first()).toBeVisible();
      await expect(page.locator("#table th[aria-sort='ascending'] .sort-txt")).toHaveText("Weight");
    });
  });
};

test.describe("on one page", () => {
  test.use({ baseURL: ONE_PAGE_SITE });
  semantics(LISTING);
});

test.describe("on the published list's numbered pages", () => {
  test.beforeEach(({ request }) => onlySplit(request, LISTING));
  semantics(`${LISTING}/compare`);
});
