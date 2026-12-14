import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { LargeSite } from "./large-list-site.ts";
import { buildLargeSite } from "./large-list-site.ts";
import { watch } from "./ready.ts";

/**
 * `/backpacks` with more bags than its HTML holds (ADR-0056 amendment), on a synthetic list of 30 built as the real
 * site is. What the filters do while the later cards are on their way is in `apps/web/test/large-list.test.ts`; here is
 * what only a browser shows.
 */
// One worker for the file, so each project builds the site once.
test.describe.configure({ mode: "default" });
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];
let site: LargeSite;
test.beforeAll(() => {
  test.setTimeout(240_000);
  site = buildLargeSite(30);
});
test.afterAll(() => site.remove());

const status = (page: Page): Locator => page.locator("[data-count]");
const cards = (page: Page): Locator => page.locator(".cards > .card");
const full = (page: Page): Locator => page.locator(".cards > .card[data-model]");
const shown = (page: Page): Promise<string[]> =>
  cards(page).evaluateAll((all) => all.filter((el) => !(el as HTMLElement).hidden).map((el) => el.id));
const ready = (page: Page): Promise<void> => expect(page.locator("[data-facets][data-ready]")).toBeVisible();
/** The room between the list and what follows it. */
const gapAfterList = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const bottom = document.querySelector(".cards")?.getBoundingClientRect().bottom ?? Number.NaN;
    return Math.round((document.querySelector("#packs + section")?.getBoundingClientRect().top ?? Number.NaN) - bottom);
  });
/** The slugs of the cards the HTML leaves out. */
const later = (page: Page): Promise<string[]> => cards(page).evaluateAll((all) => all.slice(20).map((el) => el.id));
const topOf = (el: Locator): Promise<number> =>
  el.evaluate(
    (el) =>
      new Promise<number>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done(el.getBoundingClientRect().top))),
      ),
  );
/** Where it is once the page has stopped moving. */
const settled = async (el: Locator): Promise<number> => {
  let last = Number.NaN;
  await expect
    .poll(async () => {
      const was = last;
      last = await topOf(el);
      return last === was;
    })
    .toBe(true);
  return last;
};
const openFilters = async (page: Page): Promise<void> => {
  await ready(page);
  await page.locator("[data-facets-open]").click();
};
const axe = async (page: Page): Promise<void> => {
  const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
};

test("the built cards are the cards a page that holds them all has", async ({ page, context }) => {
  const problems = await watch(page);
  await site.serve(page);
  const wholePage = await context.newPage();
  await site.serve(wholePage, { whole: true });
  await page.goto("/backpacks");
  await wholePage.goto("/backpacks");
  await expect(full(page)).toHaveCount(30);
  await Promise.all([ready(page), ready(wholePage)]);
  const ids = await later(page);
  expect(ids).toHaveLength(10);
  const markup = (from: Page) =>
    cards(from).evaluateAll((all) =>
      all.slice(20).map((card) => {
        const plain = (el: Element): unknown => [
          el.namespaceURI,
          el.localName,
          Object.fromEntries([...el.attributes].map(({ name, value }) => [name, value])),
          [...el.childNodes].map((node) => (node instanceof Element ? plain(node) : node.textContent)),
        ];
        return plain(card);
      }),
    );
  expect(await gapAfterList(page)).toBe(await gapAfterList(wholePage));
  // Every card drawn and measured, so each scroll box has the state its width gives it.
  for (const each of [page, wholePage]) {
    for (const id of ids) {
      await each.locator(`#${id}`).scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          each.locator(`#${id} img`).evaluateAll((all) => all.every((img) => (img as HTMLImageElement).complete)),
        )
        .toBe(true);
    }
  }
  await expect.poll(() => markup(page)).toEqual(await markup(wholePage));
  for (const units of ["imperial", "metric"]) {
    for (const each of [page, wholePage]) await each.locator(`[data-units-set="${units}"]`).first().click();
    expect(await markup(page), units).toEqual(await markup(wholePage));
  }
  expect(problems).toEqual([]);
});

// Catches cards that join in metric on a page the reader already reads in imperial.
test("the cards join in the units the reader has chosen", async ({ page }) => {
  await site.serve(page);
  await page.goto("/backpacks");
  await ready(page);
  await page.locator('[data-units-set="imperial"]').first().click();
  await page.reload();
  await expect(full(page)).toHaveCount(30);
  const labels = await cards(page).evaluateAll((all) =>
    all
      .slice(20)
      .flatMap((card) => [...card.querySelectorAll<HTMLElement>("[data-unit][data-i]")])
      .map((el) => [el.textContent, el.dataset.i]),
  );
  expect(labels.length).toBeGreaterThan(0);
  expect(labels.filter(([text, imperial]) => text !== imperial)).toEqual([]);
});

// Catches a rule axe knows broken by the short entries, the message or the cards built from data. One scan of a page
// this long takes seconds, so each state is its own test.
for (const failed of [true, false]) {
  test(`no accessibility problem ${failed ? "when a choice could not load the cards" : "once Try again has brought them"}`, async ({
    page,
  }) => {
    const served = await site.serve(page);
    served.answer("index", "fail");
    await page.goto("/backpacks");
    await openFilters(page);
    const before = await shown(page);
    await page.selectOption("#cj-sort", "weight-desc");
    await expect(status(page)).toHaveText("10 backpacks didn’t load.");
    expect(await shown(page)).toEqual(before);
    if (!failed) {
      served.answer("index", "file");
      await page.getByRole("button", { name: "Try again", exact: true }).press("Enter");
      await expect(full(page)).toHaveCount(30);
      await expect(status(page)).toContainText("Weight: heaviest first");
    }
    await axe(page);
  });
}

test.describe("what the reader is looking at stays still when the cards join", () => {
  for (const [where, selector, fails] of [
    ["on a later bag", ".cards > .card:nth-child(27) h3"],
    ["below the list", "#table h2"],
    ["on a later bag, though they do not come", ".cards > .card:nth-child(27) h3", true],
  ] as const) {
    test(where, async ({ page }) => {
      await page.addInitScript(() => {
        const w = window as Window & { shifts?: number };
        w.shifts = 0;
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
            if (!shift.hadRecentInput) w.shifts = (w.shifts ?? 0) + (shift.value ?? 0);
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      const served = await site.serve(page);
      served.hold("data");
      await page.goto("/backpacks");
      await ready(page);
      await expect.poll(() => served.asked.includes("data")).toBe(true);
      const anchor = page.locator(selector);
      // When the kept room closes, the first heading on screen is the one that stays.
      await anchor.evaluate(
        (el, block) => el.scrollIntoView({ block, behavior: "instant" }),
        fails ? ("start" as const) : ("center" as const),
      );
      const before = await settled(anchor);
      const shifted = () => page.evaluate(() => (window as Window & { shifts?: number }).shifts ?? 0);
      const shiftsBefore = await shifted();
      // Where it is in every frame while the cards join, so a jump put right a frame later fails too.
      await anchor.evaluate((el, was) => {
        const w = window as Window & { moved?: number };
        w.moved = 0;
        // The words a later bag's entry and its card share are a new element in the card.
        const card = el.closest(".card");
        const watch = (): void => {
          const now = (card?.querySelector("h3") ?? el).getBoundingClientRect().top;
          w.moved = Math.max(w.moved ?? 0, Math.abs(now - was));
          requestAnimationFrame(watch);
        };
        watch();
      }, before);
      if (fails) served.answer("data", "fail");
      served.release();
      if (fails) await expect(page.locator("[data-later-load]")).toBeVisible();
      else await expect(full(page)).toHaveCount(30);
      expect(Math.abs((await settled(anchor)) - before)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => (window as Window & { moved?: number }).moved)).toBeLessThanOrEqual(1);
      if (!fails) expect((await shifted()) - shiftsBefore).toBe(0);
    });
  }
});

// Catches the rest fetched against the reader's wish, a button that does not bring them, and a card cut short in print.
test("with data saver on, a button that does not print brings the rest, and then a print holds every card", {
  tag: "@once",
}, async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } }),
  );
  const served = await site.serve(page);
  await page.goto("/backpacks");
  const load = page.getByRole("button", { name: "Load 10 more cards" });
  await expect(load).toBeVisible();
  expect(served.asked.filter((file) => !file.startsWith("/"))).toEqual(["script", "index"]);
  await page.emulateMedia({ media: "print" });
  await expect(load).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await load.click();
  await expect(full(page)).toHaveCount(30);
  await page.emulateMedia({ media: "print" });
  const printed = await cards(page).evaluateAll((all) =>
    all.map((card) => card.querySelector(".card-specs")?.checkVisibility()),
  );
  expect(printed).toEqual(Array.from({ length: 30 }, () => true));
});

// Catches the focus left on a card far above the screen, or the page moving to it.
test("a reader who loads the cards from the keyboard is on a card they can see", async ({ page }) => {
  const served = await site.serve(page);
  served.answer("data", "fail");
  await page.goto("/backpacks");
  const load = page.locator("[data-later-load]");
  await expect(load).toBeVisible();
  served.answer("data", "file");
  await load.focus();
  await settled(load);
  const tops = () =>
    cards(page).evaluateAll((all) => Object.fromEntries(all.map((el) => [el.id, el.getBoundingClientRect().top])));
  const before = await tops();
  await page.keyboard.press("Enter");
  await expect(full(page)).toHaveCount(30);
  const focused = page.locator(".card a:focus");
  await expect(focused).toBeInViewport({ ratio: 1 });
  const id = await focused.evaluate((el) => el.closest(".card")?.id ?? "");
  expect(Math.abs(((await tops())[id] ?? Number.NaN) - (before[id] ?? Number.NaN))).toBeLessThanOrEqual(1);
});

test("a link to a bag the HTML leaves out opens on its full card", async ({ page }) => {
  await site.serve(page);
  await page.goto("/backpacks");
  const id = (await later(page))[6] ?? "";
  // Another page first, so the next address opens the page rather than moving within it.
  await page.goto("about:blank");
  await page.goto(`/backpacks#${id}`);
  await expect(page.locator(`#${id}[data-model]`)).toBeInViewport();
  await expect(page.locator(`#${id} h3`)).toBeInViewport();
});

// Catches a reader who opened a later bag's page and came back being left somewhere else in the list. The list's
// script may load before the controls have put the reader back, or after.
for (const [how, late, near] of [
  ["", false, false],
  [", with a slow script", true, false],
  [", when the browser puts the page near it", false, true],
] as const) {
  test(
    `a reader who comes back to the list is on the later bag they left${how}`,
    near ? { tag: "@once" } : {},
    async ({ page }) => {
      const served = await site.serve(page);
      // Said on the console, as an `evaluate` counts as the reader's own press, which stops the return.
      await page.addInitScript(() => {
        let returning = false;
        const watch = () => {
          const at = document.documentElement?.dataset.js?.includes("#place;") ?? false;
          if (returning && !at) console.log("put back");
          else requestAnimationFrame(watch);
          returning = at;
        };
        watch();
      });
      await page.goto("/backpacks");
      await expect(full(page)).toHaveCount(30);
      const left = cards(page).nth(26);
      const top = () => left.locator("h3").evaluate((el) => Math.round(el.getBoundingClientRect().top));
      // Read down to it: the page keeps no place after a jump past cards it has not drawn.
      await left.evaluate(async (last) => {
        // A browser under load can fail to answer a frame request, so a wait never rests on one alone.
        const tick = () =>
          new Promise((done) => {
            requestAnimationFrame(done);
            setTimeout(done, 250);
          });
        for (const card of document.querySelectorAll(".cards > .card")) {
          card.scrollIntoView({ block: "start", behavior: "instant" });
          const until = performance.now() + 5_000;
          do {
            if (performance.now() > until) throw new Error(`${card.id} was not drawn in 5 s`);
            await tick();
          } while (!card.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }));
          if (card === last) break;
        }
        scrollBy({ top: -innerHeight / 3, behavior: "instant" });
      });
      await expect.poll(() => page.evaluate(() => String(history.state))).toContain("place");
      const before = await top();
      await page.goto("about:blank");
      if (late) {
        served.hold("script");
        // The first card's drawings, far above, must not hold back the empty card on screen.
        await page.addInitScript(() => {
          HTMLImageElement.prototype.decode = () => new Promise(() => {});
        });
      }
      // As Chromium does when it goes by an element it noted, which it does in some runs only.
      if (near)
        await page.addInitScript(() => {
          history.scrollRestoration = "manual";
          const to = Number(String(history.state).split(";")[3]) - 100;
          let tries = 300;
          const put = () => {
            scrollTo({ top: to, behavior: "instant" });
            if (Math.abs(scrollY - to) > 1 && --tries) requestAnimationFrame(put);
          };
          if (to > 0) put();
        });
      const back = page.waitForEvent("console", (said) => said.text() === "put back");
      await page.goBack();
      await back;
      served.release();
      await expect(full(page)).toHaveCount(30, { timeout: 4_000 });
      await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(12);
    },
  );
}

// Safari has no scroll anchoring, so there only the page's own scrolling keeps the reader's place.
test.describe("in a browser without scroll anchoring", () => {
  test.beforeEach(({ page }) =>
    page.addInitScript(() => {
      const none = new CSSStyleSheet();
      none.replaceSync("html{overflow-anchor:none!important}");
      document.adoptedStyleSheets = [none];
    }),
  );
  for (const [where, selector, address] of [
    ["on a later bag when the cards join", ".cards > .card:nth-child(27) h3", "/backpacks"],
    ["below the list when a waiting filter shortens it", "#table h2", "/backpacks?volume=0-24"],
  ] as const) {
    test(`a reader ${where} stays there`, async ({ page }) => {
      const served = await site.serve(page);
      served.hold("data");
      await page.goto(address);
      await ready(page);
      await expect.poll(() => served.asked.includes("data")).toBe(true);
      if (address.includes("?")) await page.locator("[data-facets-apply]").click();
      const anchor = page.locator(selector);
      await anchor.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
      const before = await settled(anchor);
      served.release();
      await expect(full(page)).toHaveCount(30);
      if (address.includes("?")) await expect(status(page)).not.toHaveText(/…$/);
      for (let i = 0; i < 12; i++) expect(Math.abs((await topOf(anchor)) - before)).toBeLessThanOrEqual(1);
    });
  }
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  // Only this synthetic site is built so: the real build refuses a 21st bag until these readers have page 2.
  test("every bag is in the list, the table and the chart, the later ones as links", async ({ page }) => {
    await site.serve(page);
    await page.goto("/backpacks");
    await expect(cards(page)).toHaveCount(30);
    await expect(full(page)).toHaveCount(20);
    for (const card of (await cards(page).all()).slice(20)) await expect(card.locator("h3 a")).toBeVisible();
    await expect(page.locator(".table-scroll tbody tr[data-model]")).toHaveCount(30);
  });
});

test("the published list of 20 or fewer asks for none of it", { tag: "@once" }, async ({ page, request }) => {
  const html = await (await request.get("/backpacks")).text();
  const count = html.match(/<li class="card"/g)?.length ?? 0;
  test.skip(count > 20, "the published list is a long one now");
  const asked: string[] = [];
  page.on("request", (sent) => asked.push(new URL(sent.url()).pathname));
  await page.goto("/backpacks");
  await ready(page);
  await page.waitForLoadState("networkidle");
  expect(asked.filter((path) => /later-|large-list|\.json$/.test(path))).toEqual([]);
  await expect(full(page)).toHaveCount(count);
});
