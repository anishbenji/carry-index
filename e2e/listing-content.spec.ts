import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import { DRAWINGS, SCALED_VIEWS } from "../apps/web/src/drawings.ts";
import { comparisonFixture } from "./comparison-fixture.ts";
import { exportedDrawingSets } from "./drawing-catalogue.ts";
import { watch } from "./ready.ts";

/**
 * The listing's full cards (listing content slice) on the built site, in every project (light and dark, desktop and
 * phone): a keyboard walk through a multi-build card's build switch, sort and filter, no console
 * error, and no layout shift when the listing island loads.
 */

const LISTING = "/uhmwpe-backpacks";
const SETS = exportedDrawingSets();

/** The element with focus, described by what the walk checks. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLInputElement
      ? { kind: el.type, name: el.name, value: el.value, card: el.closest(".card")?.id ?? "" }
      : { kind: el?.tagName ?? "", name: "", value: "", card: el?.closest(".card")?.id ?? "" };
  });

test("the keyboard switches a listing card's version while its front and side drawings stay in place", async ({
  page,
}) => {
  const problems = await watch(page);
  await page.goto(LISTING);
  const card = page.locator(".card:has(.bsw)").first();
  const id = (await card.getAttribute("id")) ?? "";
  await card.locator(".card-link").focus();

  // Tab to the build switch: one tab stop, on the checked (first) build.
  let at = await focused(page);
  for (let i = 0; i < 6 && at.kind !== "radio"; i++) {
    await page.keyboard.press("Tab");
    at = await focused(page);
  }
  expect(at).toMatchObject({ kind: "radio", value: "1", card: id });
  const radios = card.getByRole("radio");
  await expect(radios.first()).toBeChecked();
  await expect(card.locator(".bp").first()).toBeVisible();

  // An arrow key chooses the next build: its pane, price and maker link show, the first build's hide.
  await page.keyboard.press("ArrowRight");
  await expect(radios.nth(1)).toBeChecked();
  await expect(radios.first()).not.toBeChecked();
  await expect(card.locator('.bp[data-bp="2"]')).toBeVisible();
  await expect(card.locator('.bp[data-bp="1"]')).toBeHidden();
  await expect(card.locator('.buy[data-bp="1"]')).toBeHidden();
  const name = await radios.nth(1).getAttribute("value");
  expect(name).toBe("2");

  const drawings = card.locator(".draw .v-fs img");
  await expect(drawings).toHaveCount(2);
  await expect(drawings.first()).toHaveAttribute("src", /-sketch-front\.svg$/);
  await expect(drawings.nth(1)).toHaveAttribute("src", /-sketch-side\.svg$/);
  for (const drawing of await drawings.all()) {
    await expect(drawing).toHaveAttribute("loading", "lazy");
    await expect(drawing).toHaveAttribute("decoding", "async");
  }
  expect(problems).toEqual([]);
});

test("sort by price and the build-class chips work on the cards and the table", async ({ page }) => {
  const problems = await watch(page);
  await page.goto(LISTING);
  // The boot snippet adds the controls module after the page has loaded and painted (ADR-0051); wait for it.
  await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
  const sort = page.locator("[data-sort-select]");
  await sort.focus();
  await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
  await sort.selectOption("price-asc");
  const prices = await page
    .locator("[data-list='builds'] > li:not([hidden])")
    .evaluateAll((cards) => cards.map((c) => Number(c.getAttribute("data-price"))));
  expect(prices.length).toBeGreaterThan(1);
  expect(prices).toEqual([...prices].sort((a, b) => a - b));

  const chip = page.locator("[data-filter-class]").first();
  const cls = (await chip.getAttribute("data-filter-class")) ?? "";
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  const shown = await page
    .locator("[data-list='builds'] > li:not([hidden])")
    .evaluateAll((cards) => cards.map((c) => c.getAttribute("data-class")));
  expect(shown.length).toBeGreaterThan(0);
  expect(new Set(shown)).toEqual(new Set([cls]));
  const rows = await page
    .locator("#table tbody tr:not([hidden])")
    .evaluateAll((trs) => trs.map((tr) => tr.getAttribute("data-class")));
  expect(new Set(rows)).toEqual(new Set([cls]));
  await expect(page.locator("[data-listing-status]")).toContainText(`Showing ${shown.length} of`);
  expect(problems).toEqual([]);
});

test("loading the listing island shifts no layout", async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { cjShift: number }).cjShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) (window as unknown as { cjShift: number }).cjShift += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  await page.goto(LISTING, { waitUntil: "load" });
  // The boot snippet adds the controls module after the page has loaded and painted (ADR-0051); wait for it.
  await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
  await page.locator("[data-sort-select]").focus();
  await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await page.evaluate(() => (window as unknown as { cjShift: number }).cjShift)).toBe(0);
});

test("every approved listing view loads in order on scroll and bag drawings load when selected", async ({ page }) => {
  const fetched = new Set<string>();
  page.on("request", (request) => fetched.add(new URL(request.url()).pathname));
  for (const path of [LISTING, "/backpacks"]) {
    await page.goto(path);
    const cards = page.locator("#packs .card");
    expect(await cards.count()).toBeGreaterThan(0);
    for (const card of await cards.all()) {
      const slug = await card.getAttribute("data-model");
      if (!slug) throw new Error("Card without model");
      const expected = drawingViews(SETS[slug]).map(([, drawing]) => drawing.src);
      const images = card.locator(".draw img");
      expect(
        await images.evaluateAll((images) => images.map((image) => image.getAttribute("src"))),
        `${path}: ${slug} exact views`,
      ).toEqual(expected);
      for (const [index, image] of (await images.all()).entries()) {
        if (index >= 2) await expect(image).toHaveAttribute("loading", "lazy");
        await image.scrollIntoViewIfNeeded();
        await expect.poll(() => fetched.has(expected[index] ?? "")).toBe(true);
      }
    }
  }

  const [slug, code] = Object.entries(DRAWINGS).find(([, set]) => SCALED_VIEWS[set]?.includes("back")) ?? [];
  if (!slug || !code) throw new Error("Expected a bag with a dimensioned back drawing");
  await page.goto(`/bags/${slug}`);
  const side = page.locator(`img[src="/drawings/${code}/sketch/${code}-sketch-side.svg"]`);
  await side.scrollIntoViewIfNeeded();
  await expect.poll(() => fetched.has(`/drawings/${code}/sketch/${code}-sketch-side.svg`)).toBe(true);
  const views = page.getByRole("checkbox", { name: "Back & ¾ views" });
  const back = page.locator('img[src$="-sketch-back.svg"]');
  const src = (await back.getAttribute("src")) ?? "";
  expect(src).toMatch(/-sketch-back\.svg$/);
  await expect(page.locator(".v-fs")).toBeVisible();
  await expect(back).toBeHidden();
  await views.focus();
  await page.keyboard.press("Space");
  await expect(views).toBeChecked();
  await expect(back).toBeVisible();
  await expect(page.locator(".v-fs")).toBeHidden();
  await expect.poll(() => fetched.has(src)).toBe(true);
});

test("a range breaks after its dash in a half-width spec cell at 320 px instead of spilling out", async ({ page }) => {
  // A bag page whose grams per litre differ between its versions, so a real range element sits in a half-width cell.
  await page.goto("/bags/ctactical-ct21-lite");
  await page.setViewportSize({ width: 320, height: 900 });
  const spill = await page.evaluate(() => {
    const range = [...document.querySelectorAll<HTMLElement>(".specs dd .u-m")].find(
      (el) => el.getClientRects().length > 0 && el.textContent?.includes("\u2013"),
    );
    const cell = range?.closest<HTMLElement>(".specs > div");
    if (!range || !cell || cell.getBoundingClientRect().width > 160) return null;
    // Longer than any real range, so that it can't fit the cell on one line at the range's small text size.
    range.textContent = "12\u202f251\u201318\u202f831\u202fcu\u00a0in";
    const past = () =>
      range.getBoundingClientRect().right -
      (cell.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(cell).paddingRight));
    const wrapped = past();
    range.style.whiteSpace = "nowrap";
    return { wrapped, oneLine: past() };
  });
  expect(spill).not.toBeNull();
  expect(spill?.wrapped).toBeLessThanOrEqual(0.5);
  // The control: kept on one line, the same range does spill.
  expect(spill?.oneLine).toBeGreaterThan(0.5);
});

test("a card's spec grid has two columns on a phone and no empty cell at any width", async ({ page }) => {
  // A bag page holds the same card, with the range across its versions in one cell.
  for (const path of [LISTING, "/bags/ctactical-ct21-lite"]) {
    await page.goto(path);
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      // Every shown grid's rows: how many cells each holds, and how much of the row's width they leave uncovered.
      const rows = await page.locator(".card .specs").evaluateAll((grids) =>
        grids
          .filter((grid) => grid.getClientRects().length > 0)
          .flatMap((grid) => {
            const byTop = new Map<number, DOMRect[]>();
            for (const cell of grid.children) {
              const box = cell.getBoundingClientRect();
              byTop.set(Math.round(box.top), [...(byTop.get(Math.round(box.top)) ?? []), box]);
            }
            return [...byTop.values()].map((cells) => ({
              cells: cells.length,
              // The 1 px gaps between cells are the grid's rules, not empty space.
              uncovered: grid.clientWidth - cells.reduce((sum, box) => sum + box.width, 0) - (cells.length - 1),
            }));
          }),
      );
      expect(rows.length, `${width} px`).toBeGreaterThan(0);
      expect(Math.max(...rows.map((row) => Math.abs(row.uncovered))), `${width} px`).toBeLessThan(1.5);
      if (width <= 375) expect(Math.max(...rows.map((row) => row.cells)), `${width} px`).toBe(2);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${width} px`).toBeLessThanOrEqual(0);
    }
  }
});

test("spec values stay unclipped at 320 px with 200% text size", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "text size is set through the Chromium DevTools protocol");
  await page.setViewportSize({ width: 320, height: 900 });
  await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  // A bag page holds the same card, with the range across its versions in one cell.
  for (const path of [LISTING, "/bags/ctactical-ct21-lite"]) {
    await page.goto(path);
    const clipped = await page.locator(".card .specs > div").evaluateAll((cells) =>
      cells
        .filter((c) => c.getClientRects().length > 0)
        .flatMap((c) => {
          const limit = c.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(c).paddingRight) + 1;
          return [...c.querySelectorAll<HTMLElement>("dd .nb")]
            .filter((el) => el.getClientRects().length > 0 && el.getBoundingClientRect().right > limit)
            .map((el) => el.textContent);
        }),
    );
    expect(clipped).toEqual([]);
  }
});

/** The pressed unit's fill and the theme's `--in` as the same kind of value, both read in the first frame after `act`. */
const pressedFillAndInk = () =>
  new Promise<{ fill: string; ink: string }>((resolve) => {
    requestAnimationFrame(() => {
      const pressed = document.querySelector('.seg [data-units-set][aria-pressed="true"]') as Element;
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = "var(--in)";
      const ink = getComputedStyle(probe).color;
      probe.remove();
      resolve({ fill: getComputedStyle(pressed).backgroundColor, ink });
    });
  });

const held = (page: Page) => page.evaluate(() => document.documentElement.classList.contains("theme-switching"));

async function expectInstantThemeChange(page: Page, colorScheme: string | null | undefined) {
  const imperial = page.locator('.seg [data-units-set="imperial"]').first();
  await imperial.click();
  await expect(imperial).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(0, 0);
  const fadeOf = () => imperial.evaluate((el) => getComputedStyle(el).transitionDuration);
  await expect.poll(fadeOf).toBe("0.12s, 0.12s, 0.12s");
  // Let any setup fades from clicking Imperial or moving the pointer finish before counting theme fades.
  await page.evaluate(async () => {
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    await Promise.all(
      [...document.querySelectorAll(".seg, .seg *")].flatMap((el) =>
        el.getAnimations().map((a) => a.finished.catch(() => {})),
      ),
    );
  });
  // Every fade the browser starts on the switch is counted.
  await page.evaluate(() => {
    const w = window as Window & { cjFades?: number };
    w.cjFades = 0;
    document.addEventListener("transitionrun", (event) => {
      if ((event.target as Element).closest(".seg")) w.cjFades = (w.cjFades ?? 0) + 1;
    });
  });

  // Auto, Light, Dark and back to Auto.
  for (const choice of ["Light", "Dark", "Auto"]) {
    await page.locator("[data-theme-cycle]").evaluate((el: HTMLElement) => el.click());
    const { fill, ink } = await page.evaluate(pressedFillAndInk);
    await expect(page.locator("[data-theme-label]").first()).toHaveText(choice);
    expect(fill, choice).toBe(ink);
    await expect.poll(() => held(page)).toBe(false);
  }

  // The button's changes start none at all.
  const fades = () => page.evaluate(() => (window as Window & { cjFades?: number }).cjFades ?? 0);
  expect(await fades()).toBe(0);

  // Under Auto, the system switches over and back. The browser may start a fade, and paint one frame of it, before the
  // page hears of the change; the class then cuts it short, so what counts here is the first frame after it hears.
  const own = colorScheme === "dark" ? "dark" : "light";
  for (const scheme of [own === "dark" ? "light" : "dark", own] as const) {
    // Read in the first frame after the page hears of the change: a style read before then would itself start a fade.
    // The page itself reads the colours in that frame, so a slow round trip from the test cannot let the fade finish
    // first and hide a missing fix.
    await page.evaluate(() => {
      const w = window as Window & { cjSystem?: Promise<{ fill: string; ink: string }> };
      w.cjSystem = new Promise((resolve) => {
        const read = () => {
          const pressed = document.querySelector('.seg [data-units-set][aria-pressed="true"]') as Element;
          const probe = document.body.appendChild(document.createElement("i"));
          probe.style.color = "var(--in)";
          const ink = getComputedStyle(probe).color;
          probe.remove();
          resolve({ fill: getComputedStyle(pressed).backgroundColor, ink });
        };
        matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => requestAnimationFrame(read), {
          once: true,
        });
      });
    });
    await page.emulateMedia({ colorScheme: scheme });
    const { fill, ink } = await page.evaluate(
      () =>
        (window as Window & { cjSystem?: Promise<{ fill: string; ink: string }> }).cjSystem as Promise<{
          fill: string;
          ink: string;
        }>,
    );
    expect(fill, `system ${scheme}`).toBe(ink);
    await expect.poll(() => held(page)).toBe(false);
  }
  // The fade still runs for a change that is not the theme's: pressing the other unit.
  await expect.poll(fadeOf).toBe("0.12s, 0.12s, 0.12s");
  const before = await fades();
  await page.locator('.seg [data-units-set="metric"]').first().click();
  await expect.poll(fades).toBeGreaterThan(before);
}

for (const path of ["/", "/bags/ctactical-ct21-lite", LISTING]) {
  test(`a theme change on ${path} repaints the units switch at once, from the button or the system, and the fade stays`, async ({
    page,
    colorScheme,
  }) => {
    await page.goto(path, { waitUntil: "load" });
    await expectInstantThemeChange(page, colorScheme);
  });
}

test("short listing cards link to the bag page's #reviews with all points and sources, with scripts on or off", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto(LISTING, { waitUntil: "load" });
  const superlite = page.locator("#bag-tortuga-superlite-backpack");
  await superlite.scrollIntoViewIfNeeded();
  await expect(superlite.locator(".pc.for li")).toHaveCount(3);
  await expect(superlite.locator(".pc.against li")).toHaveCount(3);
  await expect(superlite.locator(".reviews .sup")).toHaveCount(0);

  const restFor = superlite.locator(".pc.for .rest a");
  await expect(restFor).toContainText("… 2 more");
  const restBox = await restFor.boundingBox();
  expect(restBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  const more = superlite.locator(".more a");
  await expect(more).toContainText("Sources for these points");
  const moreBox = await more.boundingBox();
  expect(moreBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  await restFor.click();
  await expect(page).toHaveURL(/\/bags\/tortuga-superlite-backpack#reviews$/);
  await expect(page.locator("#reviews .pc.for li")).toHaveCount(5);
  await expect(page.locator("#reviews .pc.against li")).toHaveCount(3);
  expect(await page.locator("#reviews .sup a").count()).toBeGreaterThan(0);

  // Print media expands skipped cards and clears overflow: hidden so every card's points print.
  await page.goto(LISTING, { waitUntil: "load" });
  await page.emulateMedia({ media: "print" });
  const printStyle = await page
    .locator("#packs .card")
    .first()
    .evaluate((el) => {
      const s = getComputedStyle(el);
      return { cv: s.contentVisibility, overflow: s.overflow };
    });
  expect(printStyle).toEqual({ cv: "visible", overflow: "visible" });

  // Same navigation works without JavaScript.
  const noJs = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  try {
    const p = await noJs.newPage();
    await p.goto(LISTING, { waitUntil: "load" });
    await p.locator("#bag-tortuga-superlite-backpack .more a").click();
    await expect(p).toHaveURL(/\/bags\/tortuga-superlite-backpack#reviews$/);
    await expect(p.locator("#reviews .pc.for li")).toHaveCount(5);
    expect(await p.locator("#reviews .sup a").count()).toBeGreaterThan(0);
  } finally {
    await noJs.close();
  }
});

test("the table and cards start together and give the same order for each shared sort", async ({ page }) => {
  await page.goto(LISTING);
  const sort = page.locator("[data-sort-select]");
  await expect(sort).toBeVisible();
  await sort.focus();
  await expect(page.locator('[data-controls="listing"][data-ready]').first()).toBeAttached();
  const cards = page.locator(".cards > li[data-model]");
  const rows = page.locator("#table tbody tr[data-model]");
  const cardOrder = () => cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-model")));
  const tableOrder = () => rows.evaluateAll((items) => items.map((item) => item.getAttribute("data-model")));
  const starting = await cardOrder();
  expect(starting).toHaveLength(Object.keys(SETS).length);
  expect(new Set(starting)).toEqual(new Set(Object.keys(SETS)));
  expect(await tableOrder()).toEqual(starting);
  expect(starting).toEqual(expect.arrayContaining(["ctactical-ct21-plus", "ctactical-ct21-lite"]));

  for (const [key, direction] of [
    ["weight", "desc"],
    ["weight", "asc"],
    ["capacity", "asc"],
    ["capacity", "desc"],
    ["price", "asc"],
    ["gpl", "asc"],
    ["maker", "asc"],
  ] as const) {
    const sortKey = `${key}-${direction}`;
    await sort.selectOption(sortKey);
    const heading = page.locator(`#table th[data-sort-key="${key}"]`);
    await heading.locator("button").press("Enter");
    await expect(heading).toHaveAttribute("aria-sort", direction === "asc" ? "ascending" : "descending");
    const sorted = await cardOrder();
    expect(await tableOrder(), sortKey).toEqual(sorted);
    if (sortKey === "weight-desc") {
      expect(sorted.indexOf("ctactical-ct21-lite")).toBeLessThan(sorted.indexOf("ctactical-ct15-lite"));
    }
  }
  const gpl = page.locator('#table th[data-sort-key="gpl"]');
  await sort.selectOption("gpl-asc");
  await gpl.locator("button").press("Enter");
  await page.getByRole("button", { name: "Imperial", exact: true }).click();
  await expect(gpl).toHaveAttribute("aria-sort", "descending");
  await expect(page.locator("[data-table-status]")).toHaveText("Litres per pound, highest first.");
  expect(await tableOrder()).toEqual(await cardOrder());
  expect(await cardOrder()).not.toEqual(starting);
});

test("card ranks count both tied bags and explain the tie in imperial", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await comparisonFixture(page, LISTING);
  await page.goto(LISTING);
  await expect(page.locator("#bag-city .bp:visible .gl-rank")).toHaveText("5th lightest bag listed");
  await page.getByRole("button", { name: "Imperial", exact: true }).click();
  await expect(page.locator("#bag-fold .gl-rank")).toHaveText("Joint lightest bag listed (520 g each)");
});

test("version names, counts and ranges agree across the listing and bag page at 320 px in both units", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(LISTING);
  const slug = "ula-dragonfly-30l";
  const card = page.locator(`#bag-${slug}`);
  const row = page.locator(`#table tr[data-model="${slug}"]`);
  const name = "Dragonfly 30L";
  const labels = ["Standard", "Patchless", "Pass Thru"];
  await expect(card.locator(".card-link")).toHaveText(name);
  await expect(row.locator("th a")).toHaveText(name);
  await expect(row.locator("th .version-count")).toHaveText("3 versions");
  await expect(row.locator("th .version-count")).toBeVisible();
  await expect(card.locator(".bsw label")).toHaveText(labels);
  await expect(card.getByRole("radio", { name: "Standard" })).toBeChecked();
  await expect(card.locator(".bp:visible .gl-rank")).toBeVisible();
  await expect(page.locator(".chart .lbl", { hasText: name })).toHaveText(name);
  await expect(row.locator("td").nth(1)).toHaveText("30 L");
  await expect(row.locator("td").nth(4)).toHaveText("$289.99 – $319.99");
  // A price range may break only after its dash.
  expect(await row.locator("td").nth(4).textContent()).toBe("$289.99\u00a0– $319.99");
  const weight = row.locator("td").nth(2);
  const rate = row.locator("td").nth(3);
  await expect(weight.locator(".u-m")).toBeVisible();
  await expect(weight.locator(".u-m")).toHaveText("777–880 g");
  await expect(rate.locator(".u-m")).toHaveText("25.9–29.3 g/L");

  await page.getByRole("button", { name: "Imperial", exact: true }).click();
  await expect(weight.locator(".u-i")).toBeVisible();
  await expect(weight.locator(".u-i")).toHaveText("1.71–1.94 lb");
  await expect(rate.locator(".u-i")).toHaveText("15.5–17.5 L/lb");

  await row.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(`/bags/${slug}`);
  await expect(page.locator("h1")).toHaveText(name);
  await expect(page.locator(".bag-hero .lede")).toContainText("3 versions");
  await expect(page.locator(".bsw label")).toHaveText(labels);
  await expect(page.locator(".bag-hero .u-i")).toHaveText("1.71–1.94 lb");
  const versions = page.locator(".builds-sec tbody tr");
  await expect(versions).toHaveCount(3);
  await expect(versions.locator('td [data-unit="g"]')).toHaveText(["1.71 lb", "1.71 lb", "1.94 lb"]);
  await expect(versions.locator('td [data-unit="gpl"]')).toHaveText(["17.5 L/lb", "17.5 L/lb", "15.5 L/lb"]);
  await expect(versions.locator("td:nth-child(6)")).toHaveText(["$289.99", "$289.99", "$319.99"]);
  await expect(page.locator(".card .bp .gl-rank")).toHaveCount(2);
  await page.getByRole("button", { name: "Metric", exact: true }).click();
  await expect(versions.locator('td [data-unit="g"]')).toHaveText(["777 g", "777 g", "880 g"]);
});

test("backpack fabric and maker links keep their keyboard rings inside the clipping box", async ({ page }) => {
  await page.goto("/backpacks");
  const makers = page.locator("#about .refs a");
  await makers.nth(1).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(makers.first()).toBeFocused();

  for (const link of [makers.first(), ...(await page.locator("#fabric a").all())]) {
    await link.focus();
    const ring = await link.evaluate((el) => {
      const style = getComputedStyle(el);
      const width = Number.parseFloat(style.outlineWidth);
      const reach = width + Number.parseFloat(style.outlineOffset);
      // content-visibility:auto imposes paint containment even while the section is on screen.
      const section = el.closest("section");
      if (!section) throw new Error("Expected a listing section");
      const clip = (
        getComputedStyle(section).contentVisibility === "visible" ? document.documentElement : section
      ).getBoundingClientRect();
      return {
        visible: el.matches(":focus-visible") && style.outlineStyle !== "none" && width > 0,
        inside: Array.from(el.getClientRects()).every(
          (r) =>
            r.left - reach >= clip.left &&
            r.right + reach <= clip.right &&
            r.top - reach >= clip.top &&
            r.bottom + reach <= clip.bottom,
        ),
      };
    });
    expect(ring, (await link.textContent()) ?? "listing link").toEqual({ visible: true, inside: true });
  }
});
