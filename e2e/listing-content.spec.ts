import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { watch } from "./ready.ts";

/**
 * The listing's full cards (listing content slice) on the built site, in every project (light and dark, desktop and
 * phone): a keyboard walk through a multi-build card's build switch and views switch, sort and filter, no console
 * error, and no layout shift when the listing island loads.
 */

const LISTING = "/uhmwpe-backpacks";

/** The element with focus, described by what the walk checks. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLInputElement
      ? { kind: el.type, name: el.name, value: el.value, card: el.closest(".card")?.id ?? "" }
      : { kind: el?.tagName ?? "", name: "", value: "", card: el?.closest(".card")?.id ?? "" };
  });

test("the keyboard operates a multi-build card's build switch and its views switch, and both announce their state", async ({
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

  // On to the views switch: a checkbox that swaps front and side for back and three-quarter.
  for (let i = 0; i < 6 && at.kind !== "checkbox"; i++) {
    await page.keyboard.press("Tab");
    at = await focused(page);
  }
  expect(at).toMatchObject({ kind: "checkbox", card: id });
  const views = card.getByRole("checkbox", { name: "Back & ¾ views" });
  await expect(views).not.toBeChecked();
  await expect(card.locator(".v-fs")).toBeVisible();
  await expect(card.locator(".v-bi")).toBeHidden();
  await page.keyboard.press("Space");
  await expect(views).toBeChecked();
  await expect(card.locator(".v-bi")).toBeVisible();
  await expect(card.locator(".v-fs")).toBeHidden();
  await expect(card.getByRole("img", { name: /back view$/ })).toBeVisible();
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

test("the back and ¾ drawings are not fetched on load or while scrolling, only once a card's views switch is on", async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (/-sketch-(?:back|iso)\.svg$/.test(path)) fetched.push(path);
  });
  await page.goto(LISTING, { waitUntil: "networkidle" });
  // Bring every card into view in turn, a frame each, so a lazy image that would load in view has had its chance.
  for (const each of await page.locator(".card").all()) {
    await each.scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  expect(fetched).toEqual([]);

  const card = page
    .locator(".card")
    .filter({ has: page.getByRole("checkbox", { name: "Back & ¾ views" }) })
    .first();
  // Hidden until the switch is on, so found by its file rather than its role.
  const back = card.locator('img[src$="-sketch-back.svg"]');
  const src = (await back.getAttribute("src")) ?? "";
  expect(src).toMatch(/-sketch-back\.svg$/);
  const views = card.getByRole("checkbox", { name: "Back & ¾ views" });
  await views.focus();
  await page.keyboard.press("Space");
  await expect(views).toBeChecked();
  await expect(back).toBeVisible();
  await expect.poll(() => fetched.includes(src)).toBe(true);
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

/** The pressed unit's fill and the theme's `--ink` as the same kind of value, both read in the first frame after `act`. */
const pressedFillAndInk = () =>
  new Promise<{ fill: string; ink: string }>((resolve) => {
    requestAnimationFrame(() => {
      const pressed = document.querySelector('.seg [data-units-set][aria-pressed="true"]') as Element;
      const probe = document.body.appendChild(document.createElement("i"));
      probe.style.color = "var(--ink)";
      const ink = getComputedStyle(probe).color;
      probe.remove();
      resolve({ fill: getComputedStyle(pressed).backgroundColor, ink });
    });
  });

const held = (page: Page) => page.evaluate(() => document.documentElement.classList.contains("theme-switching"));

test("a theme change repaints the units switch at once, from the button or the system, and the fade stays", async ({
  page,
  colorScheme,
}) => {
  await page.goto(LISTING, { waitUntil: "load" });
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
          probe.style.color = "var(--ink)";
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
});

test("jumping to the filters on a 390 px phone keeps them in place once the chart lays out", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(LISTING, { waitUntil: "load" });
  const filters = page.locator(".listing-controls");
  // Document Y while #map above is still skipped by content-visibility: auto.
  const beforeY = await filters.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  // Jump to #packs, then make sure #map has been laid out (as happens right after the jump).
  await page.locator('.jump a[href="#packs"]').click();
  await page.locator("#map").scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const afterY = await filters.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  expect(Math.abs(afterY - beforeY)).toBeLessThanOrEqual(4);
});

/**
 * Sets the page in Archivo. It is `font-display: optional` (ADR-0050): when it misses the first paint, as on some cold
 * first visits, the page keeps the system font and every text box has another height than the one reserved for it.
 */
const inArchivo = (page: Page) =>
  page.evaluate(async () => {
    const rule = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .find((found) => found instanceof CSSFontFaceRule);
    if (!(rule instanceof CSSFontFaceRule)) throw new Error("no @font-face rule on the page");
    const of = (name: string) => rule.style.getPropertyValue(name);
    const face = new FontFace("Archivo", of("src"), {
      weight: of("font-weight"),
      stretch: of("font-stretch"),
      display: "block",
    });
    document.fonts.add(await face.load());
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

/**
 * Whether a section's whole heading comes to rest on screen. What nears the viewport is laid out in the frames after a
 * jump and moves the page, so within 5 s the heading must be shown, and the section unmoved, for 500 ms on end. The
 * section's empty top padding may scroll off.
 */
const headingSettles = (page: Page, target: string) =>
  page.locator(target).evaluate(async (el) => {
    const heading = el.querySelector("h2");
    if (!heading) return false;
    const text = document.createRange();
    text.selectNodeContents(heading);
    const start = performance.now();
    let last = Number.NaN;
    let since = start;
    while (performance.now() - start < 5000) {
      await new Promise((r) => requestAnimationFrame(r));
      const { top } = el.getBoundingClientRect();
      // The text's own box, which a line too long for the heading makes wider than the heading's.
      const box = text.getBoundingClientRect();
      const shown =
        box.height > 0 &&
        heading.scrollWidth <= heading.clientWidth &&
        box.top >= 0 &&
        box.left >= 0 &&
        box.bottom <= window.innerHeight &&
        box.right <= document.documentElement.clientWidth;
      if (!shown || top > 300 || top !== last) since = performance.now();
      last = top;
      if (performance.now() - since >= 500) return true;
    }
    return false;
  });

/** Whether the browser has laid out what is inside an element that `content-visibility: auto` may skip. */
const laidOut = (page: Page, selector: string) =>
  page
    .locator(selector)
    .last()
    .evaluate((el) => el.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }));

for (const { width, units, target, above } of [
  { width: 320, units: "metric", target: "#table", above: "#packs .card:not(:last-child)" },
  { width: 1024, units: "metric", target: "#table", above: "#packs .card:not(:last-child)" },
  { width: 1024, units: "metric", target: "#about", above: ".table-scroll" },
  { width: 1280, units: "imperial", target: "#about", above: ".table-scroll" },
]) {
  test(`a first jump to ${target} at ${width} px (${units}) shows its heading and stays, close to the reserved place`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((value) => localStorage.setItem("cj-units", value), units);
    await page.goto(LISTING, { waitUntil: "load" });
    await inArchivo(page);
    const box = page.locator(target);
    const onPage = () => box.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    expect(await laidOut(page, above), `${above} is skipped at first`).toBe(false);
    const reserved = await onPage();

    await page.locator(`.jump a[href="${target}"]`).click();
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    expect(await headingSettles(page, target), "the heading is on screen and still").toBe(true);

    // Lay out everything above at once. 300 px leaves room for new bags and edited texts; the heights this replaced were
    // off by more than 1,100 px.
    await page.evaluate(() => {
      for (const el of document.querySelectorAll<HTMLElement>("main *")) {
        if (getComputedStyle(el).contentVisibility === "auto") el.style.contentVisibility = "visible";
      }
    });
    expect(await laidOut(page, above)).toBe(true);
    expect(Math.abs((await onPage()) - reserved)).toBeLessThanOrEqual(300);
  });
}

test("a first jump to #table at 320 px shows its heading when the page keeps the system font", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.route("**/*.woff2", (route) => route.abort());
  await page.goto(LISTING, { waitUntil: "load" });
  expect(await laidOut(page, "#packs .card:not(:last-child)"), "the cards above are skipped at first").toBe(false);
  await page.locator('.jump a[href="#table"]').click();
  expect(await headingSettles(page, "#table")).toBe(true);
});

test("the last card shown is laid out at 320 px, also after a filter moves hidden cards to the end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(LISTING, { waitUntil: "load" });
  await inArchivo(page);
  expect(await laidOut(page, "#packs .card")).toBe(true);
  await page.locator("[data-filter-class]").first().click();
  await expect(page.locator("#packs .card[hidden]").first()).toBeAttached();
  await expect(page.locator("#packs .card").last()).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => laidOut(page, "#packs .card:not([hidden])")).toBe(true);
  await page.locator('.jump a[href="#table"]').click();
  expect(await headingSettles(page, "#table")).toBe(true);
});

test("the comparison table is no tab stop on a wide screen when it is taller than the height reserved for it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/*.woff2", (route) => route.abort());
  await page.goto(LISTING, { waitUntil: "load" });
  await expect(page.locator(".table-scroll")).not.toHaveAttribute("tabindex");
  // The browser may or may not have sized the skipped table when the controls measure its box, so make every such
  // reading size it first. Then change the reserved height, so that the controls measure the box again.
  const overflow = await page.locator(".table-scroll").evaluate(async (el) => {
    const height = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")?.get;
    const readings: boolean[] = [];
    Object.defineProperty(el, "scrollHeight", {
      get: () => {
        el.querySelector("table")?.getBoundingClientRect();
        const value: number = height?.call(el);
        readings.push(el.scrollWidth <= el.clientWidth && value > el.clientHeight);
        return value;
      },
    });
    el.style.containIntrinsicBlockSize = `${el.clientHeight - 10}px`;
    for (let frame = 0; frame < 120 && readings.length === 0; frame++) {
      await new Promise((r) => requestAnimationFrame(r));
    }
    await new Promise((r) => requestAnimationFrame(r));
    return readings;
  });
  expect(overflow.length, "the controls measured the box again").toBeGreaterThan(0);
  expect(overflow, "its width fits and it is taller than its reserved height").not.toContain(false);
  expect(await laidOut(page, ".table-scroll")).toBe(false);
  await expect(page.locator(".table-scroll")).not.toHaveAttribute("tabindex");
});

test("what follows #about stays within 24 px once #about is laid out at 1,024 px", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(LISTING, { waitUntil: "load" });
  await inArchivo(page);
  const below = () =>
    page.evaluate(() => {
      const top = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? Number.NaN;
      return top(".titleblock") - top("#about");
    });
  expect(await laidOut(page, "#about"), "#about is skipped at first").toBe(false);
  const reserved = await below();
  await page.locator("#about").evaluate((el) => {
    el.style.contentVisibility = "visible";
  });
  expect(await laidOut(page, "#about")).toBe(true);
  expect(Math.abs((await below()) - reserved)).toBeLessThanOrEqual(24);
});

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
  await expect(restFor).toContainText("… 3 more");
  const restBox = await restFor.boundingBox();
  expect(restBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  const more = superlite.locator(".more a");
  await expect(more).toContainText("Sources for these points");
  const moreBox = await more.boundingBox();
  expect(moreBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  await restFor.click();
  await expect(page).toHaveURL(/\/bags\/tortuga-superlite-backpack#reviews$/);
  await expect(page.locator("#reviews .pc.for li")).toHaveCount(6);
  await expect(page.locator("#reviews .pc.against li")).toHaveCount(4);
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
    await expect(p.locator("#reviews .pc.for li")).toHaveCount(6);
    expect(await p.locator("#reviews .sup a").count()).toBeGreaterThan(0);
  } finally {
    await noJs.close();
  }
});
