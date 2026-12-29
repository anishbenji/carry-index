import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { ALL_BAGS, BAGS_ON_PAGES, BAGS_PAGES, lastOnFirstPage } from "./bags-pages.ts";
import { inBand } from "./charted-bags.ts";
import { approvedViews, exportedModels } from "./drawing-catalogue.ts";
import { comparisonOf, gotoReady, listCount, paged, watch } from "./ready.ts";

const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];
const SHARED = "/bags?volume=10-19,20-24&sort=weight-asc";

const backpacks = exportedModels().filter(isBackpack);
/** The status line of a backpacks list filtered to this many bags, on its first page. */
const filteredStatus = (matches: number, all: number) =>
  `${matches} of ${all} backpacks · Weight: lightest first${matches > CARDS_IN_HTML ? ` · Page 1 of ${Math.ceil(matches / CARDS_IN_HTML)}` : ""}`;

/** The script of /bags, which is another one while the list has numbered pages. */
const DIRECTORY_SCRIPT = BAGS_PAGES.length > 1 ? /\/assets\/numbered-bags-/ : /\/assets\/bags-/;
const rows = (page: Page) => page.locator(".dir [data-model]:visible");
const apply = (page: Page) => page.getByRole("button", { name: "Apply shared filters and sort" });
const toggle = (page: Page) => page.getByRole("button", { name: "Filter and sort", exact: true });
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Opens an address with filters while its script is held back until the wait has run out and the whole list shows. */
async function gotoLate(page: Page, path: string): Promise<void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(DIRECTORY_SCRIPT, async (route) => {
    await held;
    await route.continue();
  });
  // The held script also holds the load event.
  await page.goto(path, { waitUntil: "commit" });
  await expect(rows(page).first()).toBeVisible({ timeout: 8_000 });
  release();
  await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
}
/** The least and most litres of each version shown, from `22`, `35-45` or `35,30-45`. */
const litres = (page: Page) =>
  rows(page)
    .evaluateAll((found) =>
      found
        .flatMap((row) => [...row.querySelectorAll("[data-vol]"), row])
        .filter(
          (el): el is HTMLElement =>
            el instanceof HTMLElement && el.dataset.vol !== undefined && el.offsetParent !== null,
        )
        .map((el) => el.dataset.vol ?? ""),
    )
    .then((all) => all.map(span));
const span = (vol: string) => {
  const sizes = vol.split(/[,-]/).map(Number);
  return { low: Math.min(...sizes), high: Math.max(...sizes) };
};
/** Whether a volume from `from` up to, but not including, `below` is in the range. */
const within = ({ low, high }: { low: number; high: number }, from: number, below: number) =>
  high >= from && low < below;

for (const [name, path] of [
  ["closed", "/bags"],
  ["open", "/bags"],
  ["with a shared link", SHARED],
] as const) {
  test(`${name}: no accessibility violation, sideways scroll or blocked script`, async ({ page }) => {
    const problems = await watch(page);
    await gotoReady(page, path);
    if (name === "open") await toggle(page).click();
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(results.violations.map(({ id }) => id)).toEqual([]);
    expect(await overflow(page)).toBe(0);
    await page.setViewportSize({ width: 320, height: 700 });
    expect(await overflow(page)).toBe(0);
    expect(problems).toEqual([]);
  });
}

test("nothing moves as the page loads, with or without a shared link", { tag: "@light" }, async ({ page }) => {
  for (const path of ["/bags", SHARED, "/bags?fabric=ultra", "/bags?fabric=nylon#slings", "/bags?fabric=none"]) {
    await page.goto(path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    const moved = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          let sum = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) sum += (entry as PerformanceEntry & { value: number }).value;
          }).observe({ type: "layout-shift", buffered: true });
          setTimeout(() => resolve(sum), 300);
        }),
    );
    expect(moved, path).toBe(0);
  }
});

test("an address's filters and sort apply before the list is first painted", { tag: "@light" }, async ({ page }) => {
  // How many bags each frame shows, from the first.
  await page.addInitScript(() => {
    const seen = new Set<number>();
    Object.assign(window, { seen });
    const look = () => {
      const shown = [...document.querySelectorAll<HTMLElement>(".dir [data-model]")].filter(
        (row) => row.offsetParent && getComputedStyle(row).visibility === "visible",
      );
      if (shown.length > 0) seen.add(shown.length);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await gotoReady(page, "/bags?fabric=ultra&volume=10-19,20-24&sort=weight-asc");
  const all = await page.locator(".dir [data-model]").count();
  const shown = await rows(page).count();
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(all);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => [...(window as unknown as { seen: Set<number> }).seen])).toEqual([shown]);
  await expect(page.locator("[data-count]")).toHaveText(`${shown} of ${all} bags · Weight: lightest first`);
  await expect(page.locator(".dir-count").getByRole("link", { name: "Show all" })).toBeVisible();
  await expect(apply(page)).toBeHidden();
  await expect(page.locator("body")).toBeFocused();
  // Sections and jump links with no bag left are gone; the others stay.
  const sections = await page.locator(".dir section:visible").evaluateAll((found) => found.map(({ id }) => `#${id}`));
  expect(sections.length).toBeLessThan(await page.locator(".dir section").count());
  expect(
    await page.locator(".jump a:visible").evaluateAll((links) => links.map((link) => link.getAttribute("href"))),
  ).toEqual(sections);
  await toggle(page).click();
  await expect(page.getByRole("button", { name: /^ULTRA \(\d+\)$/ })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator('[data-volume-group] [aria-pressed="true"]')).toHaveCount(2);
  await expect(page.getByLabel("Sort", { exact: true })).toHaveValue("weight-asc");
});

test("an address with no valid filter shows every bag", { tag: "@once" }, async ({ page }) => {
  for (const path of ["/bags?fabric=ULTRA!&sort=none", "/bags?volume=30-10"]) {
    await gotoReady(page, path);
    await expect(rows(page)).toHaveCount(await page.locator(".dir [data-model]").count());
    await expect(apply(page)).toBeHidden();
    await expect(page).toHaveURL(path);
  }
});

test("a section an address names stays in place, and one with no bag left gives way to the count", {
  tag: "@light",
}, async ({ page }) => {
  await gotoReady(page, "/bags?fabric=nylon&sort=weight-asc#slings");
  const top = () => page.locator("#slings").evaluate((section) => Math.abs(section.getBoundingClientRect().top));
  await expect.poll(top).toBeLessThanOrEqual(1);
  await gotoReady(page, "/bags?fabric=ultra#briefcases");
  await expect(page.locator("#briefcases")).toBeHidden();
  await expect(page.locator("[data-count]")).toBeInViewport();
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("going back to a filtered address returns to the same place", { tag: "@light" }, async ({ page }) => {
  // The web font can miss the first load and be cached for Back, which wraps the rows above differently.
  await page.route("**/*.woff2", (route) => route.abort());
  for (const path of ["/bags?fabric=nylon&sort=weight-asc", "/bags?fabric=nylon#slings"]) {
    await gotoReady(page, path);
    // Far enough down that the section the address names, taller before the filter, is on the screen again on return.
    const row = page.locator("#slings [data-model]:visible").nth(20);
    await row.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    // The browser records the place with the next frames.
    await page.waitForTimeout(200);
    const place = await page.evaluate(() => scrollY);
    await row.locator("a").first().click();
    await expect(page).toHaveURL(/\/bags\/[a-z0-9-]+$/);
    const bag = page.url();
    await page.goBack();
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    // The page has loaded again: Playwright's browser keeps none for Back.
    expect(
      await page.evaluate(() => performance.getEntriesByType("navigation").map((e) => Reflect.get(e, "type"))),
    ).toEqual(["back_forward"]);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    expect(Math.abs((await page.evaluate(() => scrollY)) - place)).toBeLessThanOrEqual(1);
    await expect(row).toBeInViewport();
    await page.goForward();
    await expect(page).toHaveURL(bag);
  }
});

test("a shared link whose script comes late waits for its button, pressed by click", { tag: "@light" }, async ({
  page,
}) => {
  await gotoLate(page, SHARED);
  await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  await expect(toggle(page)).toBeHidden();
  await apply(page).click();
  await expect(toggle(page)).toBeFocused();
  await expect(apply(page)).toBeHidden();
  const shown = await rows(page).count();
  expect(shown).toBeLessThan(ALL_BAGS);
  expect((await litres(page)).every((l) => within(l, 10, 25))).toBe(true);
  await expect(page.locator("[data-count]")).toHaveText(`${shown} of ${ALL_BAGS} bags · Weight: lightest first`);
  expect(new URL(page.url()).search).toBe("?volume=10-19,20-24&sort=weight-asc");
});

test("a late shared link's button works from the keyboard and keeps the reader's place", { tag: "@light" }, async ({
  page,
}) => {
  const bag = `#bag-${lastOnFirstPage("travel-pack")}`;
  await gotoLate(page, `/bags?style=travel-pack${bag}`);
  const row = page.locator(bag);
  await expect(row).toBeInViewport();
  await apply(page).focus();
  const top = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  await expect(toggle(page)).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(top);
  await expect(row).toBeVisible();
});

test("applying late shared filters keeps an on-screen bag in view", { tag: "@light" }, async ({ page }) => {
  await gotoLate(page, "/bags?sort=weight-desc#bag-aer-city-pack-2");
  const row = page.locator("#bag-aer-city-pack-2");
  const button = apply(page);
  await button.focus();
  const height = await row.evaluate((el) => Math.ceil(el.getBoundingClientRect().bottom + scrollY) + 1);
  await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height });
  await page.evaluate(() => scrollTo(0, 0));
  await expect(button).toBeInViewport();
  await expect(row).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(toggle(page)).toBeFocused();
  await expect(row).toBeInViewport();
});

test("links the bag an address names when the filters leave it out", { tag: "@once" }, async ({ page }) => {
  await gotoReady(page, "/bags?volume=0-19#bag-ula-dragonfly-36l");
  const link = page.locator(".dir-count").getByRole("link", { name: /Dragonfly/ });
  await expect(link).toBeInViewport();
  await expect(link).toHaveAttribute("href", /\/bags\/ula-dragonfly-36l$/);
  await page.getByRole("link", { name: "Show all" }).click();
  await expect(page).toHaveURL(/\/bags$/);
});

test("filters by key, says how many show, and the address brings the choice back", { tag: "@light" }, async ({
  page,
}) => {
  await gotoReady(page, "/bags");
  await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  await expect(page.locator("[data-count]")).toHaveText(`${ALL_BAGS} bags`);
  await toggle(page).focus();
  await page.keyboard.press("Enter");
  await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  const pill = page.getByRole("group", { name: "Style" }).getByRole("button", { name: /^Travel pack \(\d+\)$/ });
  await pill.focus();
  await page.keyboard.press("Space");
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  const shown = await rows(page).count();
  expect(shown).toBeLessThan(ALL_BAGS);
  await expect(page.locator("[data-count]")).toHaveText(`${shown} of ${ALL_BAGS} bags`);
  await page.reload();
  await expect(rows(page)).toHaveCount(shown);
});

test("the list stands alone when its script fails or scripts are off", { tag: "@light" }, async ({
  page,
  browser,
  baseURL,
}) => {
  await page.route(DIRECTORY_SCRIPT, (route) => route.abort());
  const failed = page.waitForEvent("requestfailed", (request) => DIRECTORY_SCRIPT.test(request.url()));
  await page.goto(SHARED);
  await failed;
  // The wait for the script runs out after five seconds.
  await expect(rows(page).first()).toBeVisible({ timeout: 8_000 });
  await expect(page.locator("[data-facets]")).toBeHidden();
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  const plain = await context.newPage();
  await plain.goto(SHARED);
  await expect(rows(plain)).toHaveCount(await rows(page).count());
  await context.close();
});

test("a version's link lands on its row of the bag's page", { tag: "@light" }, async ({ page }) => {
  await page.goto("/bags");
  const link = page.locator(".dir li ul a").first();
  await link.click();
  await expect(page.locator(":target")).toBeInViewport();
});

test("every bag in the list has a page", async ({ page, request }) => {
  const hrefs: string[] = [];
  for (const address of BAGS_PAGES) {
    await page.goto(address);
    const links = page.locator(".dir [data-model] a");
    hrefs.push(...(await links.evaluateAll((found) => found.map((a) => (a as HTMLAnchorElement).pathname))));
  }
  expect(new Set(hrefs).size).toBe(ALL_BAGS);
  for (const path of new Set(hrefs)) expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(200);
});

test("the backpack address serves its own listing and keeps shared filters", { tag: "@light" }, async ({
  page,
  request,
}) => {
  const split = await paged(request, "/backpacks");
  const travelPacks = backpacks.filter((m) => m.subStyles?.includes("travel-pack")).length;
  const response = await request.get("/backpacks?style=travel-pack", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(response.headers().location).toBeUndefined();
  for (const alias of ["/backpacks/", "/backpacks.html"]) {
    const incoming = `${alias}?style=travel-pack`;
    const redirect = await request.get(incoming, { maxRedirects: 0 });
    expect(redirect.status(), alias).toBe(307);
    expect(redirect.headers().location, alias).toBe("/backpacks?style=travel-pack");
    const landing = await page.goto(incoming);
    expect(landing?.status(), alias).toBe(200);
    const url = new URL(page.url());
    expect(url.pathname + url.search, alias).toBe("/backpacks?style=travel-pack");
    if (split) await expect(page.locator("[data-count]")).toHaveText(filteredStatus(travelPacks, backpacks.length));
    else await expect(apply(page)).toBeVisible();
    // Read after the count: the unfiltered list's heading has a page number too.
    const heading = `Backpacks${travelPacks > CARDS_IN_HTML ? " · Page 1" : ""}`;
    await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible();
  }
});

test("a backpack filter updates card and comparison rows together from the keyboard", { tag: "@light" }, async ({
  page,
}) => {
  const problems = await watch(page);
  // A list split into pages has no table beside its cards, and takes a shared filter without an Apply step.
  const split = await paged(page.request, "/backpacks");
  await page.goto(`/backpacks${split ? "" : "?volume=20-24"}#bag-matador-edx`);
  const cards = page.locator(".cards .card:not([hidden])");
  const comparison = page.locator("tbody tr:not([hidden])");
  const all = split ? await listCount(page.request, "/backpacks") : await cards.count();
  expect(all).toBe(backpacks.length);
  if (!split) await expect(comparison).toHaveCount(all);
  await expect(page.locator("#bag-matador-edx")).toBeInViewport();
  if (split) {
    await toggle(page).press("Enter");
    await page.locator("#volume-from").fill("20");
    await page.locator("#volume-to").fill("24");
    await page.locator("#volume-to").press("Enter");
    await expect(page.locator("[data-count]")).toHaveText(/ of /);
  } else {
    await apply(page).press("Enter");
    await expect(toggle(page)).toBeFocused();
    await expect(page.locator("#bag-matador-edx")).toBeInViewport();
  }
  const shown = await cards.count();
  expect(shown).toBeGreaterThan(0);
  expect(shown).toBeLessThan(all);
  if (!split) {
    await expect(comparison).toHaveCount(shown);
    await expect(comparison.first()).toBeVisible();
    const excludedRows = await page.locator("tbody tr[hidden]").all();
    expect(excludedRows).toHaveLength(all - shown);
    for (const row of excludedRows) await expect(row).toBeHidden();
    const modelIds = (elements: Element[]) =>
      elements.map((el) => el.getAttribute("data-model") ?? "").sort((a, b) => a.localeCompare(b));
    expect(await comparison.evaluateAll(modelIds)).toEqual(await cards.evaluateAll(modelIds));
  }
  const volumes = await cards.evaluateAll((entries) =>
    entries.flatMap((entry) =>
      [entry, ...entry.querySelectorAll("[data-vol]:not([hidden])")]
        .filter((el) => el.hasAttribute("data-vol"))
        .map((el) => el.getAttribute("data-vol") ?? ""),
    ),
  );
  expect(volumes.length).toBeGreaterThanOrEqual(shown);
  expect(volumes.every((volume) => within(span(volume), 20, 25))).toBe(true);
  const matches = backpacks.filter((m) => m.builds.some((b) => inBand(b, 20, 25))).length;
  expect(shown).toBe(Math.min(matches, CARDS_IN_HTML));
  await expect(page.locator("[data-count]")).toHaveText(filteredStatus(matches, all));
  expect(problems).toEqual([]);
});

test("backpack drawings load if the preferences controls fail", { tag: "@light" }, async ({ page }) => {
  await page.route("**/assets/listing-controls-*.js", (route) => route.abort());
  await page.goto("/backpacks");
  await expect(page.locator("html")).toHaveAttribute("data-js");
  await expect(page.locator('[data-controls="prefs"]')).toHaveAttribute("hidden");
  await page.locator("[data-facet-list]").evaluate((list) => {
    for (const animation of list.getAnimations()) animation.finish();
  });
  const card = page.locator(".card:has(.drawing-strip)").first();
  const drawings = card.locator(".drawing-strip img");
  const approved = approvedViews((await card.getAttribute("data-model")) ?? "");
  expect(approved.length).toBeGreaterThan(1);
  await expect(drawings).toHaveCount(approved.length);
  const views = await drawings.evaluateAll((all) => all.map((img) => img.getAttribute("src")?.split("?")[0]));
  expect(new Set(views)).toEqual(new Set(approved));
  await expect(drawings.first()).toBeVisible();
  await drawings.first().scrollIntoViewIfNeeded();
  for (const drawing of await drawings.all()) {
    await expect(drawing).toBeVisible();
    await expect.poll(() => drawing.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  }
});

test("the backpack comparison shows Weight at 390 px without sideways scrolling", { tag: "@phone-light" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${await comparisonOf(page.request, "/backpacks")}#table`);
  const table = page.locator(".table-scroll");
  const weight = table.locator('th[data-sort-key="weight"]');
  await table.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(weight).toBeInViewport({ ratio: 1 });
  const box = await table.boundingBox();
  const cell = await weight.boundingBox();
  expect(box).not.toBeNull();
  expect(cell).not.toBeNull();
  if (!box || !cell) throw new Error("The table or its Weight header has no box");
  expect(cell.x + cell.width).toBeLessThanOrEqual(Math.min(box.x + box.width, 390));
  expect(await table.evaluate((el) => el.scrollLeft)).toBe(0);
});

test("volume fields apply on Enter, retain focus, validate and clear with a preset", async ({ page }) => {
  const problems = await watch(page);
  await gotoReady(page, "/bags");
  await toggle(page).click();
  const from = page.getByRole("spinbutton", { name: "From", exact: true });
  const to = page.getByRole("spinbutton", { name: "To", exact: true });
  const onPage = BAGS_ON_PAGES[0] ?? 0;
  const volume = page.getByRole("group", { name: "Volume (L)", exact: true });
  const presets = await volume.getByRole("button").count();
  expect((await from.boundingBox())?.height).toBe(
    (await page.getByLabel("Sort", { exact: true }).boundingBox())?.height,
  );
  await from.fill("18");
  await expect(rows(page)).toHaveCount(onPage);
  await to.fill("26");
  await to.press("Enter");
  await expect(to).toBeFocused();
  // The other pages' bags can still be on their way.
  await expect(page.locator("[data-count]")).toContainText(" of ");
  expect(new URL(page.url()).search).toBe("?volume=18-26");
  expect((await litres(page)).every((l) => within(l, 18, 27))).toBe(true);
  const shown = await rows(page).count();
  expect(shown).toBeGreaterThan(0);
  await expect(page.locator("[data-count]")).toHaveText(`${shown} of ${ALL_BAGS} bags`);
  const message = page.locator("#volume-error");
  await expect(message).toBeVisible();
  await expect(message).toHaveText("");
  const beforeError = await volume.getByRole("button").first().boundingBox();
  await from.fill("30");
  await from.press("Enter");
  await expect(from).toHaveAttribute("aria-invalid", "true");
  await expect(to).toHaveAttribute("aria-describedby", "volume-error");
  await expect(page.locator("#volume-error")).toHaveText("From must be no greater than To.");
  await expect(rows(page)).toHaveCount(shown);
  expect(await volume.getByRole("button").first().boundingBox()).toEqual(beforeError);
  expect(new URL(page.url()).search).toBe("?volume=18-26");
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(results.violations.map(({ id }) => id)).toEqual([]);
  await page.setViewportSize({ width: 320, height: 700 });
  expect(await overflow(page)).toBe(0);
  expect(await from.evaluate((el) => getComputedStyle(el).fontSize)).toBe("16px");
  expect(await from.evaluate((el) => getComputedStyle(el).cursor)).toBe("text");
  expect((await from.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  const pill = volume.getByRole("button", { name: /^20–24/ });
  await pill.focus();
  await page.keyboard.press("Space");
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("");
  await expect(from).not.toHaveAttribute("aria-invalid");
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(volume.getByRole("button")).toHaveCount(presets);
  await page.getByRole("button", { name: "Imperial", exact: true }).click();
  await expect(volume).toBeVisible();
  await expect(pill).toHaveText(/20–24.*L/);
  await from.fill("999");
  await to.fill("999");
  await to.press("Enter");
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator("[data-count]")).toHaveText(`0 of ${ALL_BAGS} bags`);
  await page.getByRole("link", { name: "Show all", exact: true }).click();
  await expect(rows(page)).toHaveCount(onPage);
  expect(problems).toEqual([]);
});

test("single old and custom shared volume links fill fields; multiple ranges keep separate pills", {
  tag: "@once",
}, async ({ page }) => {
  for (const range of ["18-26", "18-", "35-39", "50-"]) {
    await gotoReady(page, `/bags?volume=${range}`);
    const [from = "", to = ""] = range.split("-");
    await expect(page.getByLabel("From", { exact: true })).toHaveValue(from);
    await expect(page.getByLabel("To", { exact: true })).toHaveValue(to);
    expect(new URL(page.url()).search).toBe(`?volume=${range}`);
  }
  await gotoReady(page, "/bags?volume=10-19,25-29");
  await toggle(page).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("");
  await expect(page.locator('[data-volume-group] [aria-pressed="true"]')).toHaveCount(2);
  expect(await rows(page).count()).toBeGreaterThan(0);
  expect((await litres(page)).every((l) => within(l, 10, 20) || within(l, 25, 30))).toBe(true);
});

test("a pointer press on a volume pill survives uncommitted valid and invalid field blur", { tag: "@light" }, async ({
  page,
}) => {
  await gotoReady(page, "/bags");
  await toggle(page).click();
  const from = page.getByLabel("From", { exact: true });
  const to = page.getByLabel("To", { exact: true });
  for (const [low, high] of [
    ["30", "18"],
    ["16", "16"],
  ]) {
    await from.fill(low ?? "");
    await to.fill(high ?? "");
    const pill = page.getByRole("button", { name: /^20–24/ });
    const box = await pill.boundingBox();
    if (!box) throw new Error("no volume pill");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.up();
    await expect(pill).toHaveAttribute("aria-pressed", "true");
    await expect(from).toHaveValue("");
    await expect(to).toHaveValue("");
    await expect(page.locator("#volume-error")).toHaveText("");
    expect(new URL(page.url()).search).toBe("?volume=20-24");
    expect(await rows(page).count()).toBeGreaterThan(0);
  }
});

test("reload clears invalid fields, and sort and blank Enter preserve zero-count shared ranges", {
  tag: "@light",
}, async ({ page }) => {
  await gotoReady(page, "/bags");
  await toggle(page).click();
  const from = page.getByLabel("From", { exact: true });
  const to = page.getByLabel("To", { exact: true });
  await from.fill("27");
  await to.fill("18");
  await to.press("Enter");
  await expect(from).toHaveAttribute("aria-invalid", "true");
  await page.evaluate(() => history.replaceState(null, "", "/bags"));
  await page.reload();
  await toggle(page).click();
  await expect(from).toHaveValue("");
  await expect(to).toHaveValue("");
  await expect(page.locator("#volume-error")).toBeVisible();
  await expect(page.locator("#volume-error")).toHaveText("");
  await gotoReady(page, "/bags?volume=900-910,950-960");
  await toggle(page).click();
  await page.getByLabel("Sort", { exact: true }).selectOption("weight-asc");
  await from.press("Enter");
  await expect(rows(page)).toHaveCount(0);
  expect(new URL(page.url()).search).toBe("?volume=900-910,950-960&sort=weight-asc");
});

test("the ULTRA note and both listings agree on the bags in each fabric", async ({ page }) => {
  await page.goto("/fabrics/ultra");
  // Nearby content-visibility sections replace their estimated heights as the link comes into view.
  const ultra = page.locator("#fabric-bags + p a");
  await ultra.scrollIntoViewIfNeeded();
  await expect(ultra).toBeInViewport();
  await ultra.click();
  await expect(page).toHaveURL("/bags?fabric=ultra");
  const listed = page.locator(".dir [data-model]:not([hidden]), #packs .card:not([hidden])");
  const names = () => listed.evaluateAll((bags) => bags.map((bag) => bag.getAttribute("data-model")).sort());
  for (const path of ["/bags", "/backpacks"]) {
    const split = await paged(page.request, path);
    const models = exportedModels().filter((model) => path === "/bags" || model.category === "backpack");
    const all = models.map((model) => model.slug).sort();
    for (const id of ["ultra", "graflyte", "uhmwpe"]) {
      const expected = models
        .filter((model) =>
          model.builds.some((build) => {
            if (id === "uhmwpe") return build.fabric === id;
            return build.shellFabrics.some(({ family, style }) =>
              id === "ultra" ? /^ULTRA( |$)/.test(family) : style === "ALUULA Graflyte",
            );
          }),
        )
        .map((model) => model.slug)
        .sort();
      expect(expected.length).toBeGreaterThan(0);
      const link = `${path}?fabric=${id}`;
      if (link !== "/bags?fabric=ultra") await page.goto(link);
      if (!split && path !== "/bags") {
        expect(await names()).toEqual(all);
        await apply(page).click();
      }
      if (split && expected.length > CARDS_IN_HTML) {
        const found: (string | null)[] = [];
        for (let n = 1; n <= Math.ceil(expected.length / CARDS_IN_HTML); n++) {
          const next = page.locator("[data-pages]").getByRole("link", { name: `Page ${n}`, exact: true });
          if (n > 1) await next.click();
          else await expect(page).toHaveURL(link);
          await expect(next).toHaveAttribute("aria-current", "page");
          await expect(page.locator("[data-count]")).toContainText(`${expected.length} of ${all.length} `);
          await expect(listed).toHaveCount(Math.min(CARDS_IN_HTML, expected.length - (n - 1) * CARDS_IN_HTML));
          found.push(...(await names()));
        }
        expect(new Set(found)).toEqual(new Set(expected));
      } else {
        await expect.poll(names).toEqual(expected);
        await expect(page).toHaveURL(link);
      }
    }
  }
});

test("the directory loads home-controls (not bag-controls) while theme, units and filters still work", async ({
  page,
}) => {
  const problems = await watch(page);
  const scripts: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith(".js")) scripts.push(new URL(req.url()).pathname);
  });
  await gotoReady(page, "/bags");
  expect(scripts.some((s) => /^\/assets\/home-controls-/.test(s))).toBe(true);
  expect(scripts.some((s) => DIRECTORY_SCRIPT.test(s))).toBe(true);
  expect(scripts.some((s) => /^\/assets\/bag-controls-/.test(s))).toBe(false);
  await page.locator("[data-theme-cycle]").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.locator('[data-units-set="imperial"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-units", "imperial");
  await toggle(page).click();
  await expect(page.locator(".facets")).toBeVisible();
  expect(problems).toEqual([]);
});

test("sorting draws every bag's figures again as they were built", async ({ browser, page }) => {
  const figures = (list: Page) =>
    list
      .locator(".dir [data-model]")
      .evaluateAll((bags) =>
        Object.fromEntries(
          bags.map((bag) => [
            bag.id,
            [".litres", ".u-m", ".u-i"].map((selector) => bag.querySelector(selector)?.textContent),
          ]),
        ),
      );
  // Without scripts, so the figures are the built ones.
  const plain = await browser.newPage({ javaScriptEnabled: false });
  const built: Awaited<ReturnType<typeof figures>> = {};
  for (const address of BAGS_PAGES) {
    await plain.goto(address);
    Object.assign(built, await figures(plain));
  }
  await plain.close();
  await gotoReady(page, "/bags?sort=weight-asc");
  await expect(rows(page).first()).not.toHaveId(Object.keys(built)[0] ?? "");
  expect(await figures(page)).toEqual(built);
});

test("Reset filters moves the keyboard to Filter and sort without scrolling, and a second Enter filters nothing", {
  tag: "@light",
}, async ({ page }) => {
  for (const [path, maker] of [
    ["/backpacks", /^ALPAKA/],
    ["/backpacks/uhmwpe", /^Ctactical/],
  ] as const) {
    await gotoReady(page, path);
    await expect(toggle(page)).toBeVisible();
    const count = page.locator("[data-count]");
    await toggle(page).press("Enter");
    const makers = page.getByRole("group", { name: "Maker", exact: true }).locator("button:visible");
    await makers.filter({ hasText: maker }).press("Enter");
    await expect(count).toContainText(" of ");
    const reset = page.getByRole("button", { name: "Reset filters" });
    await reset.focus();
    // The first line of the panel on screen, which the reader must find where it was.
    const held = await page.locator("#facets").evaluateHandle((panel) => {
      const texts = [...panel.querySelectorAll("button, legend, label")];
      const el = texts.find((text) => text.getClientRects().length > 0 && text.getBoundingClientRect().top >= 0);
      if (!el) throw new Error("no line of the panel is on screen");
      return { el, top: el.getBoundingClientRect().top };
    });
    const before = await page.evaluate(() => scrollY);
    await page.keyboard.press("Enter");
    await expect(reset).toBeHidden();
    await expect(toggle(page)).toBeFocused();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    // On the longer list the Reset row that goes was above the text, so Chromium scrolls up by its height instead.
    if (path === "/backpacks/uhmwpe")
      // Chromium may scroll down to keep the text on screen still as the filters above it come back.
      expect(await page.evaluate(() => scrollY)).toBeGreaterThanOrEqual(before - 1);
    expect(Math.abs(await held.evaluate(({ el, top }) => el.getBoundingClientRect().top - top))).toBeLessThanOrEqual(1);
    await page.keyboard.press("Enter");
    await expect(page.locator("#facets")).toBeHidden();
    await expect(page).not.toHaveURL(/maker=/);
  }
});

test("each bag's volume ends at the right edge of its row, beside the name or under it", { tag: "@once" }, async ({
  page,
}) => {
  for (const path of BAGS_PAGES)
    for (const [width, size] of [
      [390, "100%"],
      [320, "200%"],
    ] as const) {
      await page.setViewportSize({ width, height: 844 });
      await gotoReady(page, path);
      await page.evaluate((fontSize) => Object.assign(document.documentElement.style, { fontSize }), size);
      const ends = await rows(page).evaluateAll((all) =>
        all.map((row) => {
          const text = document.createRange();
          text.selectNodeContents(row.querySelector(".dir-facts") as HTMLElement);
          const parts = [...text.getClientRects()].filter((part) => part.width > 1);
          const last = parts.at(-1) as DOMRect;
          const right = row.getBoundingClientRect().right;
          return {
            bag: row.id,
            // The furthest right on each line of the figures.
            gaps: parts.map(
              ({ bottom }) =>
                right -
                Math.max(...parts.filter((part) => Math.abs(part.bottom - bottom) < 1).map((part) => part.right)),
            ),
            under: last.top >= (row.querySelector("a")?.getBoundingClientRect().bottom ?? 0),
          };
        }),
      );
      expect(
        ends.filter(({ under }) => under).length,
        `${path} at ${width} px has volumes under a name`,
      ).toBeGreaterThan(0);
      expect(ends.filter(({ gaps }) => gaps.some((gap) => Math.abs(gap) > 1))).toEqual([]);
    }
});
