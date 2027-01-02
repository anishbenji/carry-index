import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import { fabricGrid } from "../apps/web/src/fabric-grid.ts";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { cardFigures } from "./card-figures.ts";
import { bagPageFixture, comparisonFixture } from "./comparison-fixture.ts";
import { exportedDrawingSets, exportedModels, setPanel } from "./drawing-catalogue.ts";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { printedImages, squareImage } from "./pdf-images.ts";
import { cardPages, comparisonOf, gotoReady, onlySplit, splitPages, watch } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";

const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el instanceof HTMLInputElement
      ? { kind: el.type, name: el.name, value: el.value, card: el.closest(".card")?.id ?? "" }
      : { kind: el?.tagName ?? "", name: "", value: "", card: el?.closest(".card")?.id ?? "" };
  });

test("the keyboard switches a listing card's version while its front and side drawings stay in place", {
  tag: "@light",
}, async ({ page }) => {
  const problems = await watch(page);
  await page.goto(LISTING);
  const card = page.locator(".card:has(.bsw)").first();
  const id = (await card.getAttribute("id")) ?? "";
  await card.locator(".card-link").focus();

  let at = await focused(page);
  for (let i = 0; i < 6 && at.kind !== "radio"; i++) {
    await page.keyboard.press("Tab");
    at = await focused(page);
  }
  expect(at).toMatchObject({ kind: "radio", value: "1", card: id });
  const radios = card.getByRole("radio");
  await expect(radios.first()).toBeChecked();
  await expect(card.locator(".bp").first()).toBeVisible();

  await page.keyboard.press("ArrowRight");
  await expect(radios.nth(1)).toBeChecked();
  await expect(radios.first()).not.toBeChecked();
  await expect(card.locator('.bp[data-bp="2"]')).toBeVisible();
  await expect(card.locator('.bp[data-bp="1"]')).toBeHidden();
  await expect(card.locator('.buy[data-bp="1"]')).toBeHidden();
  const name = await radios.nth(1).getAttribute("value");
  expect(name).toBe("2");

  const drawings = card.locator(".draw :is(.view-front, .view-side) img");
  await expect(drawings).toHaveCount(2);
  await expect(drawings.first()).toHaveAttribute("src", /-sketch-front\.svg\?v=[0-9a-f]{6}$/);
  await expect(drawings.nth(1)).toHaveAttribute("src", /-sketch-side\.svg\?v=[0-9a-f]{6}$/);
  for (const drawing of await drawings.all()) {
    await expect(drawing).toHaveAttribute("loading", "lazy");
    await expect(drawing).toHaveAttribute("decoding", "async");
  }
  expect(problems).toEqual([]);
});

test("sort by price and the build-class chips work on the cards and the table", { tag: "@light" }, async ({ page }) => {
  const problems = await watch(page);
  await page.goto(ONE_PAGE_LIST);
  await expect(page.locator("[data-facets]").first()).toBeVisible();
  await page.locator("[data-facets-open]").click();
  const sort = page.locator("#cj-sort");
  await sort.focus();
  await expect(page.locator("[data-facets][data-ready]").first()).toBeAttached();
  await sort.selectOption("price-asc");
  const prices = (await cardFigures(page.locator("[data-facet-list] > li:not([hidden])"))).map((card) => {
    const listed = card.prices.filter((price) => price !== null);
    return listed.length > 0 ? Math.min(...listed) : null;
  });
  const priced = prices.filter((price) => price !== null);
  expect(priced.length).toBeGreaterThan(1);
  // A bag with no price, such as a discontinued one, comes after every priced bag.
  expect(prices).toEqual([...priced.sort((a, b) => a - b), ...prices.filter((price) => price === null)]);

  const chip = page.getByRole("button", { name: /^Structured \(/ });
  const cls = "structured";
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  const shown = await page.locator("[data-facet-list] > li:not([hidden])").evaluateAll((cards) =>
    cards.map((c) =>
      c
        .getAttribute("data-t")
        ?.split(" ")
        .find((t) => t.startsWith("b"))
        ?.slice(1),
    ),
  );
  expect(shown.length).toBeGreaterThan(0);
  expect(new Set(shown)).toEqual(new Set([cls]));
  const rows = await page
    .locator("#table tbody tr:not([hidden])")
    .evaluateAll((trs) => trs.map((tr) => tr.children[7]?.textContent?.toLowerCase()));
  expect(new Set(rows)).toEqual(new Set([cls]));
  await expect(page.locator("[role=status][data-count]")).toContainText(`${shown.length} of`);
  expect(problems).toEqual([]);
});

test("sort by price and the build-class chips work across the published list's numbered pages", {
  tag: "@light",
}, async ({ page, request }) => {
  await onlySplit(request, LISTING);
  const problems = await watch(page);
  await page.goto(LISTING);
  await expect(page.locator("[data-facets][data-ready]").first()).toBeVisible();
  await page.locator("[data-facets-open]").click();
  const status = page.locator("[role=status][data-count]");
  const cards = page.locator("[data-facet-list] > li:not([hidden])");
  const total = Number.parseInt((await status.textContent()) ?? "", 10);
  /** Reads the cards shown on every page of the list, turning each in place. */
  const onEveryPage = async <T>(count: number, read: () => Promise<T[]>): Promise<T[]> => {
    const all: T[] = [];
    for (let n = 1; all.length < count; n++) {
      if (n > 1) {
        const before = (await cards.first().getAttribute("id")) ?? "";
        await page.locator("[data-pages]").getByText(`Page ${n}`, { exact: true }).click();
        await expect(cards.first()).not.toHaveId(before);
      }
      await expect(cards).toHaveCount(Math.min(CARDS_IN_HTML, count - all.length));
      await expect(page).toHaveURL(n > 1 ? new RegExp(`/page/${n}(?:\\?|$)`) : /\/uhmwpe(?:\?|$)/);
      all.push(...(await read()));
    }
    return all;
  };
  const sort = page.locator("#cj-sort");
  await sort.selectOption("price-asc");
  await expect(page).toHaveURL(/sort=price-asc/);
  await expect(status).toContainText("Price");
  const prices = (await onEveryPage(total, () => cardFigures(cards))).map((card) => {
    const listed = card.prices.filter((price) => price !== null);
    return listed.length > 0 ? Math.min(...listed) : null;
  });
  const priced = prices.filter((price) => price !== null);
  expect(prices).toHaveLength(total);
  expect(prices).toEqual([...priced.sort((a, b) => a - b), ...prices.filter((price) => price === null)]);

  await page.goto(LISTING);
  await expect(page.locator("[data-facets][data-ready]").first()).toBeVisible();
  await page.locator("[data-facets-open]").click();
  const chip = page.getByRole("button", { name: /^Structured \(/ });
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(status).toHaveText(new RegExp(`^\\d+ of ${total} `));
  const count = Number.parseInt((await status.textContent()) ?? "", 10);
  const classes = await onEveryPage(count, () =>
    cards.evaluateAll((all) =>
      all.map((card) =>
        card
          .getAttribute("data-t")
          ?.split(" ")
          .find((t) => t.startsWith("b"))
          ?.slice(1),
      ),
    ),
  );
  expect(classes.length).toBeGreaterThan(0);
  expect(new Set(classes)).toEqual(new Set(["structured"]));
  expect(problems).toEqual([]);
});

test("the published list's comparison gives the order of its cards for each shared sort", { tag: "@once" }, async ({
  page,
  request,
}) => {
  await onlySplit(request, LISTING);
  const cards = page.locator(".cards > li[data-model]");
  const rows = page.locator("#table tbody tr[data-model]");
  const order = (list: typeof cards) => list.evaluateAll((all) => all.map((el) => el.getAttribute("data-model")));
  const [, ...later] = await cardPages(request, LISTING);
  const table = await page.context().newPage();
  await table.goto(await comparisonOf(request, LISTING));
  const tableRows = table.locator("#table tbody tr[data-model]");
  const total = await tableRows.count();
  expect(total).toBeGreaterThan(CARDS_IN_HTML);
  await expect(rows).toHaveCount(0);
  for (const [key, direction] of [
    ["weight", "asc"],
    ["weight", "desc"],
    ["capacity", "asc"],
    ["capacity", "desc"],
    ["price", "asc"],
    ["gpl", "asc"],
    ["maker", "asc"],
  ] as const) {
    const said = direction === "asc" ? "ascending" : "descending";
    const heading = table.locator(`#table th[data-sort-key="${key}"]`);
    for (let press = 0; press < 2 && (await heading.getAttribute("aria-sort")) !== said; press++) {
      const before = await heading.getAttribute("aria-sort");
      await heading.locator("button").press("Enter");
      await expect(heading).not.toHaveAttribute("aria-sort", before ?? "none");
    }
    await expect(heading).toHaveAttribute("aria-sort", said);
    const expected = await order(tableRows);
    const sorted: (string | null)[] = [];
    for (const path of [LISTING, ...later]) {
      await page.goto(`${path}?sort=${key}-${direction}`);
      const here = expected.slice(sorted.length, sorted.length + CARDS_IN_HTML);
      await expect.poll(() => order(cards), `${path}, ${key} ${said}`).toEqual(here);
      sorted.push(...here);
    }
    expect(sorted).toHaveLength(total);
  }
});

test("loading the listing island shifts no layout", { tag: "@light" }, async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { cjShift: number }).cjShift = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) (window as unknown as { cjShift: number }).cjShift += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const split = await splitPages(page.request, LISTING);
  for (const path of [ONE_PAGE_LIST, ...split]) {
    const comparison = path === split.at(-1);
    await page.goto(path, { waitUntil: "load" });
    if (!comparison) await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    if (comparison || path === ONE_PAGE_LIST) {
      const button = page.locator("#table .sort-btn").first();
      await expect(button).toBeVisible();
      await button.focus();
      await expect(button).toHaveAttribute("data-ready", "");
    }
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.evaluate(() => (window as unknown as { cjShift: number }).cjShift), path).toBe(0);
  }
});

test("every approved listing view loads in order on scroll and bag drawings load when selected", {
  tag: "@light",
}, async ({ page }) => {
  // Room for a busy machine to load the drawings, which happened outside the time limit when the file did it.
  test.setTimeout(60_000);
  const sets = exportedDrawingSets();
  const fetched = new Set<string>();
  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());
    fetched.add(pathname + search);
  });
  for (const path of [LISTING, ...(await cardPages(page.request, "/backpacks"))]) {
    await page.goto(path);
    const cards = page.locator("#packs .card");
    expect(await cards.count()).toBeGreaterThan(0);
    for (const [at, card] of (await cards.all()).entries()) {
      const slug = await card.getAttribute("data-model");
      if (!slug) throw new Error("Card without model");
      const expected = drawingViews(sets[slug]).map(([, drawing]) => drawing.src);
      // Each drawing in turn is scrolled to and must load while in view. The whole card goes in one call: a call or more
      // for each of the hundreds of drawings took most of this test's time.
      const views = await card.locator(".draw img").evaluateAll(async (images) => {
        const seen: { src: string | null; loading: string | null; loaded: boolean }[] = [];
        for (const image of images as HTMLImageElement[]) {
          const until = performance.now() + 5000;
          let loaded = false;
          while (!loaded && performance.now() < until) {
            image.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
            await new Promise((frame) => requestAnimationFrame(frame));
            const box = image.getBoundingClientRect();
            const across = box.width > 0 && box.right > 0 && box.left < innerWidth;
            const down = box.height > 0 && box.bottom > 0 && box.top < innerHeight;
            const shown = across && down && image.checkVisibility({ visibilityProperty: true });
            loaded = shown && image.complete && image.naturalWidth > 0;
          }
          seen.push({ src: image.getAttribute("src"), loading: image.getAttribute("loading"), loaded });
        }
        return seen;
      });
      expect(
        views.map(({ src }) => src),
        `${path}: ${slug} exact views`,
      ).toEqual(expected);
      // The listing script loads all of the first card's at once, marked by their priority, and makes them lazy again
      // when the last is decoded or after 5 s, so one that has just loaded can still be eager.
      if (at === 0) {
        for (const drawing of await card.locator(".draw img").all()) {
          await expect(drawing).toHaveJSProperty("fetchPriority", "high");
          await expect(drawing).toHaveAttribute("loading", "lazy", { timeout: 10_000 });
        }
      }
      for (const [index, { src, loading, loaded }] of views.entries()) {
        if (at > 0 && index >= 2) expect(loading, `${path}: ${src} is lazy`).toBe("lazy");
        expect(loaded, `${path}: ${src} loads when scrolled to`).toBe(true);
        await expect.poll(() => fetched.has(src ?? ""), `${path}: ${src} is requested`).toBe(true);
      }
    }
  }

  const [slug, set] =
    Object.entries(sets).find(([key, set]) => set.side && set.back && set.iso && !setPanel(key)) ?? [];
  const sideSrc = set?.side?.src;
  if (!slug || !sideSrc) throw new Error("Expected a bag with a side, a back and a ¾ drawing");
  // The page's script, not Chrome, brings a drawing that partly shows into the row, so the Tab below waits for it.
  await gotoReady(page, `/bags/${slug}`);
  await page.locator(`img[src="${sideSrc}"]`).scrollIntoViewIfNeeded();
  await expect.poll(() => fetched.has(sideSrc)).toBe(true);
  const back = page.locator('img[src*="-sketch-back.svg?v="]');
  const src = (await back.getAttribute("src")) ?? "";
  expect(src).toMatch(/-sketch-back\.svg\?v=[0-9a-f]{6}$/);
  // Its link takes the focus, which on a phone brings it into the row's view.
  await page.locator(".draw a[data-viewer]").nth(1).focus();
  await page.keyboard.press("Tab");
  await expect(page.locator(".view-back a")).toBeFocused();
  await expect(back).toBeInViewport({ ratio: 0.9 });
  await expect.poll(() => fetched.has(src)).toBe(true);
});

/** Puts a long range in a page's first range cell at 320 px, and checks that it stays inside: in half a row, by breaking. */
async function expectRangeBreaks(page: Page, path: string) {
  await page.goto(path);
  await page.setViewportSize({ width: 320, height: 900 });
  const spill = await page.evaluate(() => {
    const range = [...document.querySelectorAll<HTMLElement>(".specs dd .u-m")].find(
      (el) => el.getClientRects().length > 0 && el.textContent?.includes("\u2013"),
    );
    const cell = range?.closest<HTMLElement>(".specs > div");
    if (!range?.classList.contains("rng") || !cell) return null;
    const half = cell.getBoundingClientRect().width <= 160;
    range.textContent = "12\u202f251\u201318\u202f831\u202fcu\u00a0in";
    const past = () =>
      range.getBoundingClientRect().right -
      (cell.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(cell).paddingRight));
    const wrapped = past();
    range.style.whiteSpace = "nowrap";
    return { half, wrapped, oneLine: past() };
  });
  expect(spill, `${path} marks its range`).not.toBeNull();
  expect(spill?.wrapped).toBeLessThanOrEqual(0.5);
  if (spill?.half) expect(spill.oneLine).toBeGreaterThan(0.5);
  return spill?.half;
}

test("a range breaks after its dash in a half-width spec cell at 320 px instead of spilling out", {
  tag: "@phone-light",
}, async ({ page }) => {
  // A bag whose versions differ in grams per litre shows their range on its page.
  const ranged = ({ builds }: { builds: readonly { gramsPerLitre: number | null }[] }) =>
    new Set(builds.flatMap((build) => build.gramsPerLitre ?? [])).size > 1;
  const real = exportedModels().filter(ranged);
  const bag = CATALOGUE.models.find(ranged);
  const host = real[0];
  if (!host || !bag) throw new Error("No real or no made-up bag has a range");
  await bagPageFixture(page, bag, host.slug);
  expect(await expectRangeBreaks(page, `/bags/${bag.slug}`), "the made-up range is in a half-width cell").toBe(true);
  // A real bag without dimensions can give its range a full row.
  for (const { slug } of real) await expectRangeBreaks(page, `/bags/${slug}`);
});

test("a card's spec grid has two columns on a phone and no empty cell at any width", { tag: "@once" }, async ({
  page,
}) => {
  for (const path of [LISTING, "/bags/ctactical-ct21-lite"]) {
    await page.goto(path);
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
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

test("the fabric cards fill each row evenly: up to four in one row on a desktop, two a row from 520 px", {
  tag: "@once",
}, async ({ page }) => {
  // The live listings, then counts no listing has yet, built on one listing with the classes the build would give them.
  for (const [path, count] of [
    [LISTING, undefined],
    ["/backpacks", undefined],
    [LISTING, 5],
    [LISTING, 6],
    [LISTING, 7],
  ] as const) {
    await page.goto(path);
    if (count) {
      const classes = fabricGrid(count);
      await page.locator(".fabric-grid").evaluate(
        (grid, { gridClass, cardClasses }) => {
          const first = grid.firstElementChild;
          if (!first) throw new Error("no fabric card");
          grid.replaceChildren(
            ...cardClasses.map((cardClass) => {
              const card = first.cloneNode(true) as Element;
              card.setAttribute("class", cardClass);
              return card;
            }),
          );
          grid.setAttribute("class", gridClass);
        },
        { gridClass: classes.grid, cardClasses: Array.from({ length: count }, (_, i) => classes.card(i)) },
      );
    }
    for (const width of [800, 1280, 1600]) {
      await page.setViewportSize({ width, height: 900 });
      const rows = await page.locator(".fabric-grid").evaluate((grid) => {
        const byTop = new Map<number, DOMRect[]>();
        for (const card of grid.children) {
          const box = card.getBoundingClientRect();
          byTop.set(Math.round(box.top), [...(byTop.get(Math.round(box.top)) ?? []), box]);
        }
        const gap = Number.parseFloat(getComputedStyle(grid).columnGap);
        return [...byTop.values()].map((cards) => ({
          cards: cards.length,
          uncovered: grid.clientWidth - cards.reduce((sum, box) => sum + box.width, 0) - (cards.length - 1) * gap,
          unequal: Math.max(...cards.map((box) => box.width)) - Math.min(...cards.map((box) => box.width)),
        }));
      });
      const cards = rows.reduce((sum, row) => sum + row.cards, 0);
      const perRow = width < 1100 ? 2 : cards <= 4 ? cards : 3;
      const split = Array.from({ length: Math.ceil(cards / perRow) }, (_, row) =>
        Math.min(perRow, cards - row * perRow),
      );
      const name = `${path}${count ? ` with ${count} cards` : ""} at ${width} px`;
      expect
        .soft(
          rows.map((row) => row.cards),
          name,
        )
        .toEqual(split);
      expect.soft(Math.max(...rows.map((row) => Math.abs(row.uncovered))), `${name}: no empty track`).toBeLessThan(1.5);
      expect.soft(Math.max(...rows.map((row) => row.unequal)), `${name}: equal widths in a row`).toBeLessThan(1.5);
    }
  }
});

test("spec values stay unclipped at 320 px with 200% text size", { tag: "@phone-light" }, async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "text size is set through the Chromium DevTools protocol");
  await page.setViewportSize({ width: 320, height: 900 });
  await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32 } });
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
  // Let setup fades finish before counting theme-switch transitions.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // Checked on every frame: `finished` settles only when Chromium draws one, and a page at rest may never do so.
  await page.waitForFunction(() =>
    [...document.querySelectorAll(".seg, .seg *")].every((el) =>
      el.getAnimations().every((a) => a.playState === "finished"),
    ),
  );
  await page.evaluate(() => {
    const w = window as Window & { cjFades?: number };
    w.cjFades = 0;
    document.addEventListener("transitionrun", (event) => {
      if ((event.target as Element).closest(".seg")) w.cjFades = (w.cjFades ?? 0) + 1;
    });
  });

  for (const choice of ["Light", "Dark", "Auto"]) {
    await page.locator("[data-theme-cycle]").evaluate((el: HTMLElement) => el.click());
    const { fill, ink } = await page.evaluate(pressedFillAndInk);
    await expect(page.locator("[data-theme-label]").first()).toHaveText(choice);
    expect(fill, choice).toBe(ink);
    await expect.poll(() => held(page)).toBe(false);
  }

  const fades = () => page.evaluate(() => (window as Window & { cjFades?: number }).cjFades ?? 0);
  expect(await fades()).toBe(0);

  const own = colorScheme === "dark" ? "dark" : "light";
  for (const scheme of [own === "dark" ? "light" : "dark", own] as const) {
    // Read colours inside the first frame after the media event; an earlier read starts a fade, a later round trip lets it finish.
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
  await expect.poll(fadeOf).toBe("0.12s, 0.12s, 0.12s");
  const before = await fades();
  await page.locator('.seg [data-units-set="metric"]').first().click();
  await expect.poll(fades).toBeGreaterThan(before);
}

for (const path of ["/", "/bags/ctactical-ct21-lite", LISTING]) {
  test(`a theme change on ${path} repaints the units switch at once, from the button or the system, and the fade stays`, {
    tag: "@desktop",
  }, async ({ page, colorScheme }) => {
    await page.goto(path, { waitUntil: "load" });
    await expectInstantThemeChange(page, colorScheme);
  });
}

function reviewModel(): (typeof CATALOGUE.models)[number] {
  const base = CATALOGUE.models[1];
  if (!base) throw new Error("Missing synthetic single-build model");
  const point = (text: string) => ({
    text,
    buildNote: null,
    sources: [
      { name: "Example Reviews", title: null, url: "https://reviews.example.com/trail-reviews", version: null },
    ],
  });
  return {
    ...base,
    slug: "trail-reviews",
    brand: "Trail",
    name: "Trail 20L",
    claims: {
      for: [point("For 1."), point("For 2."), point("For 3."), point("For 4."), point("For 5.")],
      against: [point("Against 1."), point("Against 2."), point("Against 3.")],
      notes: [],
    },
    makerSays: [],
  };
}

test("short listing cards link to the bag page's #reviews with all points and sources, with scripts on or off", {
  tag: "@light",
}, async ({ page, browser, baseURL }) => {
  const fixture = reviewModel();
  await comparisonFixture(page, LISTING, [fixture]);
  await bagPageFixture(page, fixture);
  await page.goto(LISTING, { waitUntil: "load" });
  const card = page.locator("#bag-trail-reviews");
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".pc.for li")).toHaveCount(3);
  await expect(card.locator(".pc.against li")).toHaveCount(3);
  await expect(card.locator(".reviews .sup")).toHaveCount(0);

  const restFor = card.locator(".pc.for .rest a");
  await expect(restFor).toContainText("… 2 more");
  const restBox = await restFor.boundingBox();
  expect(restBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  const more = card.locator('.more a[href$="#reviews"]');
  await expect(more).toContainText("Sources for these points");
  const moreBox = await more.boundingBox();
  expect(moreBox?.height ?? 0).toBeGreaterThanOrEqual(24);

  await restFor.click();
  await expect(page).toHaveURL(/\/bags\/trail-reviews#reviews$/);
  await expect(page.locator("#reviews .pc.for li")).toHaveCount(5);
  await expect(page.locator("#reviews .pc.against li")).toHaveCount(3);
  expect(await page.locator("#reviews .sup a").count()).toBeGreaterThan(0);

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

  const noJs = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  try {
    const p = await noJs.newPage();
    await comparisonFixture(p, LISTING, [fixture]);
    await bagPageFixture(p, fixture);
    await p.goto(LISTING, { waitUntil: "load" });
    await p.locator('#bag-trail-reviews .more a[href$="#reviews"]').click();
    await expect(p).toHaveURL(/\/bags\/trail-reviews#reviews$/);
    await expect(p.locator("#reviews .pc.for li")).toHaveCount(5);
    expect(await p.locator("#reviews .sup a").count()).toBeGreaterThan(0);
  } finally {
    await noJs.close();
  }
});

test("the table and cards start together and give the same order for each shared sort", { tag: "@light" }, async ({
  page,
}) => {
  await comparisonFixture(page, LISTING);
  await page.goto(ONE_PAGE_LIST);
  await page.locator("[data-facets-open]").click();
  const sort = page.locator("#cj-sort");
  await expect(sort).toBeVisible();
  await sort.focus();
  await expect(page.locator("[data-facets][data-ready]").first()).toBeAttached();
  const cards = page.locator(".cards > li[data-model]");
  const rows = page.locator("#table tbody tr[data-model]");
  const cardOrder = () => cards.evaluateAll((items) => items.map((item) => item.getAttribute("data-model")));
  const tableOrder = () => rows.evaluateAll((items) => items.map((item) => item.getAttribute("data-model")));
  const starting = await cardOrder();
  const expectedSlugs = ["trail", "fold", "daily", "budget", "city", "pro", "travel"];
  expect(starting).toHaveLength(expectedSlugs.length);
  expect(new Set(starting)).toEqual(new Set(expectedSlugs));
  expect(await tableOrder()).toEqual(starting);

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
      expect(sorted).toEqual(["travel", "pro", "city", "trail", "budget", "daily", "fold"]);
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

test("backpack fabric and maker links keep their keyboard rings inside the clipping box", { tag: "@light" }, async ({
  page,
}) => {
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

for (const units of ["metric", "imperial"]) {
  test(`all ten columns of the comparison table print inside the paper's margins, in ${units} units`, {
    tag: "@once",
  }, async ({ page }) => {
    const [model] = CATALOGUE.models;
    const build = model?.builds[0];
    if (!model || !build) throw new Error("no made-up bag");
    const version = (slug: string, grams: number, dollars: number) => ({
      ...build,
      slug,
      shortName: slug,
      weightGrams: grams,
      gramsPerLitre: grams / 30,
      weightSource: null,
      imperialWeight: { pounds: Number((grams / 453.59237).toFixed(2)), asPrinted: null, converted: false },
      listPrice: { amount: dollars, currency: "USD" },
      shellFabrics: [{ family: "nylon", style: "Recycled ripstop ABCX450RS" }],
      laptopInches: 15.6,
      opening: "Drop-down front compartment",
    });
    const wide = {
      ...model,
      slug: "wide",
      name: "Compartment Carryall 30L",
      brand: "Madeupmaker",
      builds: [version("one", 1180, 289.99), version("two", 1320, 319.99)],
    };
    await comparisonFixture(page, LISTING, [wide, ...CATALOGUE.models.slice(1)]);
    await page.route("**/drawings/column-*", (route) =>
      route.fulfill({
        contentType: "image/bmp",
        body: squareImage(Number(/column-(\d+)/.exec(route.request().url())?.[1])),
      }),
    );
    await page.goto(LISTING, { waitUntil: "load" });
    await page.locator(`[data-units-set="${units}"]`).first().click();
    // A PDF keeps no readable text, so a picture 8 px wide, out of the flow, marks where each cell's text starts.
    const columns = await page.locator("#table tbody tr").evaluateAll(async (rows) => {
      const marks = rows.flatMap((row) =>
        [...row.children].map((cell, i) => {
          const mark = document.createElement("img");
          mark.src = `/drawings/column-${i + 1}.bmp`;
          Object.assign(mark.style, { position: "absolute", width: "8px", height: "8px" });
          cell.prepend(mark);
          return mark;
        }),
      );
      await Promise.all(marks.map((mark) => mark.decode()));
      return marks.length;
    });
    const all = Array.from({ length: 10 }, (_, i) => i + 1);
    const points = (px: number) => px * 0.75;
    // The first paper is 740 px wide with no margin. Chromium shrinks a page that is too wide for the paper, and cuts
    // off what still does not fit, so the size of the marks says whether the table fitted.
    for (const { paper, width, margin, size } of [
      { paper: { width: "740px", height: "1100px" }, width: points(740), margin: 0, size: 1 },
      { paper: { format: "A4" }, width: 595.92, margin: 0, size: 1 },
      { paper: { format: "A4" }, width: 595.92, margin: points(38), size: 0.9 },
      { paper: { format: "A4" }, width: 595.92, margin: points(76), size: 0.85 },
    ]) {
      const edge = `${margin / 0.75}px`;
      const pdf = await page.pdf({ ...paper, margin: { top: edge, right: edge, bottom: edge, left: edge } });
      const marks = printedImages(pdf).filter((image) => image.width <= 10);
      const where = `${JSON.stringify(paper)}, margins of ${edge}`;
      expect(marks.length, where).toBe(columns);
      for (let i = 0; i < marks.length; i += 10)
        expect(
          marks.slice(i, i + 10).map((mark) => mark.width),
          where,
        ).toEqual(all);
      expect(Math.max(...marks.map((mark) => mark.right)), where).toBeLessThan(width - margin);
      for (const mark of marks)
        expect((mark.right - mark.left) / points(8), `${where}: size of print`).toBeGreaterThan(size - 0.01);
    }
    // On the layout itself: no column runs past the table's frame.
    await page.emulateMedia({ media: "print" });
    for (const width of [740, 794]) {
      await page.setViewportSize({ width, height: 1000 });
      const [table, frame] = await page
        .locator(".table-scroll")
        .evaluate((el) => [el.firstElementChild, el].map((box) => box?.getBoundingClientRect().right ?? 0));
      expect(table, `${width} px`).toBeLessThanOrEqual(frame ?? 0);
    }
  });
}
