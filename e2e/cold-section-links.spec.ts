import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { MENU } from "./journal.ts";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { onlySplit } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";

async function slow4g(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8,
    uploadThroughput: (750 * 1024) / 8,
  });
}

type Shifts = { total: number; moved: string[] };

// Count all shifts regardless of hadRecentInput; Chromium treats phone viewport changes as user input.
const watchShifts = (page: Page) =>
  page.addInitScript(() => {
    const shifts: Shifts = { total: 0, moved: [] };
    const record = (entries: PerformanceEntryList) => {
      for (const entry of entries as unknown as LayoutShift[]) {
        shifts.total += entry.value;
        for (const { node } of entry.sources) {
          const el = node instanceof Element ? node : node?.parentElement;
          shifts.moved.push(`${el?.tagName.toLowerCase()}#${el?.id}.${el?.className}`);
        }
      }
    };
    type LayoutShift = { value: number; sources: { node?: Node | null }[] };
    const observer = new PerformanceObserver((list) => record(list.getEntries()));
    observer.observe({ type: "layout-shift", buffered: true });
    (window as unknown as { shiftsSoFar: () => Shifts }).shiftsSoFar = () => {
      record(observer.takeRecords());
      return shifts;
    };
  });

// The one-page sample, and the published list's own pages once it is split into numbered ones.
const FIRST_VISITS = [412, 1280, 1350].flatMap((width) =>
  ["map", "bag", "table", "about"].flatMap((section) => [
    { width, section, split: false, list: ONE_PAGE_LIST, on: "the listing" },
    { width, section, split: true, list: section === "table" ? `${LISTING}/compare` : LISTING, on: "a split list" },
  ]),
);
for (const { width, section, split, list, on } of FIRST_VISITS) {
  test(`a first visit on slow 4G to ${on}'s #${section} at ${width} px moves nothing`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page, request, colorScheme }) => {
    test.skip(colorScheme === "dark", "the colour scheme changes no layout");
    if (split) await onlySplit(request, LISTING);
    let target = section;
    if (section === "bag") {
      const ids = [...(await (await request.get(list)).text()).matchAll(/<li class="card" id="(bag-[a-z0-9-]+)"/g)];
      target = ids.at(-1)?.[1] ?? "";
      expect(target, "a bag's card on the listing").not.toBe("");
    }
    await page.setViewportSize({ width, height: 900 });
    await watchShifts(page);
    await slow4g(page);
    await page.goto(`${list}#${target}`, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
    const table = !split || section === "table";
    if (table) await expect(page.locator('[data-controls="listing"]').first()).toBeVisible();
    await page.evaluate(async () => {
      const images = [...document.querySelectorAll<HTMLImageElement>("img")].filter((img) => {
        const box = img.getBoundingClientRect();
        const clip = img.closest(".drawing-strip")?.getBoundingClientRect();
        const clippedOut =
          clip !== undefined &&
          (box.width > 0
            ? box.right <= clip.left || box.left >= clip.right
            : box.left < clip.left || box.left >= clip.right);
        return box.top < innerHeight && box.bottom > 0 && box.left < innerWidth && box.right > 0 && !clippedOut;
      });
      await Promise.all(
        images.map((img) =>
          img.complete
            ? img.decode().catch(() => {})
            : new Promise<void>((resolve) => {
                img.addEventListener(
                  "load",
                  () => {
                    void img
                      .decode()
                      .catch(() => {})
                      .finally(resolve);
                  },
                  { once: true },
                );
                img.addEventListener("error", () => resolve(), { once: true });
              }),
        ),
      );
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    });
    await expect(page.locator(`#${target}`)).toBeInViewport();
    if (table) await expect(page.locator(".table-scroll table")).toBeVisible();
    const shifts = await page.evaluate(() => (window as unknown as { shiftsSoFar: () => Shifts }).shiftsSoFar());
    expect(shifts, "layout shift over the whole load").toEqual({ total: 0, moved: [] });
  });
}

for (const listing of [LISTING, "/backpacks"]) {
  test(`the content below the phone header on ${listing} has room for late navigation links`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    await page.setViewportSize({ width: 412, height: 900 });
    await page.route(
      `**${listing}`,
      async (route) => {
        const response = await route.fetch();
        const whole = await response.text();
        const beforeLinks = /(<nav class="topnav"[^>]*><a class="wordmark"[^>]*>Carry Journal<\/a>)[\s\S]*?(<\/nav>)/;
        if (!beforeLinks.test(whole)) throw new Error("Could not find the navigation in the response");
        await route.fulfill({ response, body: whole.replace(beforeLinks, "$1$2") });
      },
      { times: 1 },
    );
    const links = page.locator(".topnav a");
    const mainY = () => page.locator("header.site + main").evaluate((main) => main.getBoundingClientRect().y);
    await page.goto(listing);
    await expect(links).toHaveCount(1);
    const partialY = await mainY();

    await page.goto(listing);
    await expect(links).toHaveText(["Carry Journal", ...MENU]);
    expect(partialY, "main position before the navigation links arrive").toBe(await mainY());
  });

  for (const width of [1280, 1350]) {
    test(`a partly delivered wordmark on ${listing} is already in place at ${width} px`, { tag: "@once" }, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.route(
        `**${listing}`,
        async (route) => {
          const response = await route.fetch();
          const whole = await response.text();
          const partialWordmark = /<a class="wordmark"[^>]*>Carry/.exec(whole);
          if (!partialWordmark) throw new Error("Could not find the wordmark in the response");
          const cut = partialWordmark.index + partialWordmark[0].length;
          await route.fulfill({ response, body: whole.slice(0, cut) });
        },
        { times: 1 },
      );

      const wordmark = page.locator(".topnav .wordmark");
      const wordmarkY = () => wordmark.evaluate((link) => link.getBoundingClientRect().y);
      await page.goto(listing);
      await expect(wordmark).toHaveText("Carry");
      const partialY = await wordmarkY();

      await page.goto(listing);
      await expect(wordmark).toHaveText("Carry Journal");
      expect(partialY, "wordmark position before the rest of the header arrives").toBe(await wordmarkY());
    });
  }
}

for (const [list, where] of [
  [ONE_PAGE_LIST, ""],
  [`${LISTING}/compare`, " on the published list's own page for it"],
] as const) {
  test(`a visit to #table whose page is cut off in the table still shows the rows that arrived${where}`, {
    tag: "@light",
  }, async ({ page, request }) => {
    if (where) await onlySplit(request, LISTING);
    await page.route(`**${list.slice(list.indexOf(LISTING))}`, async (route) => {
      const response = await route.fetch();
      const whole = await response.text();
      const table = whole.indexOf('id="table"');
      // After the first row, whose end tag the page leaves out: the second row's start ends it.
      const cut = whole.indexOf("<tr", whole.indexOf("<tr", whole.indexOf("<tbody", table)) + 1);
      expect(table, "the table's section").toBeGreaterThan(0);
      expect(cut, "a row of the table").toBeGreaterThan(table);
      await route.fulfill({ response, body: whole.slice(0, cut) });
    });
    await page.goto(`${list}#table`, { waitUntil: "load" });
    const box = page.locator(".table-scroll");
    await expect(box).toHaveCSS("visibility", "hidden");
    await box.evaluate((el) => {
      for (const animation of el.getAnimations()) animation.finish();
    });
    await expect(box).toHaveCSS("visibility", "visible");
    await expect(box.locator("tbody tr").first()).toBeVisible();
  });
}

/** Opens a list at its chart with the chart's title still empty, then lets the filters apply and the title fill. */
async function fillTitle(page: Page, path: string, title: RegExp, prepare: (plot: Locator) => Promise<void>) {
  const gate = Promise.withResolvers<void>();
  await page.route("**/listing-controls-*.js", async (route) => {
    await gate.promise;
    await route.continue();
  });
  await page.goto(`${path}#map`, { waitUntil: "domcontentloaded" });
  const plot = page.locator("#vplot");
  await prepare(plot);
  const place = () =>
    plot.evaluate((el) => {
      const chart = el.querySelector(".chart-wrap")?.getBoundingClientRect().top ?? Number.NaN;
      return chart - el.getBoundingClientRect().top;
    });
  const before = await place();
  await expect(plot.locator(".plot-controls b")).toBeEmpty();
  gate.resolve();
  // A long list can name all its bags for a moment, before its filters apply.
  await expect(plot.locator(".plot-controls b")).toHaveText(title);
  await expect(plot.getByRole("button", { name: "Clear filters" })).toBeVisible();
  return Math.abs((await place()) - before);
}

// The site's font can arrive too late for a first visit, which then keeps the system's: DejaVu Sans on Linux, as wide as
// Verdana.
for (const [width, path, title] of [
  [320, "/slings?type=crossbody", /^Crossbodies · \d+ of \d+$/],
  [360, "/backpacks/x-pac?build=structured&volume=20-30", /^20–30\sL · Structured · \d+ of \d+$/],
] as const) {
  test(`the chart of ${path} stays in place at ${width} px in a wide font when its title is filled`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const moved = await fillTitle(page, path, title, (plot) =>
      plot.evaluate((el) => {
        for (const part of [el, ...el.querySelectorAll<HTMLElement>(".plot-controls *, .plot-zoom *")])
          part.style.fontFamily = 'Verdana, "DejaVu Sans", sans-serif';
      }),
    );
    expect(moved).toBeLessThanOrEqual(1);
  });
}

test("the chart's title keeps its words whole at 320 px with the text size at 200%, and the chart stays in place", {
  tag: "@phone-light",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  const moved = await fillTitle(page, "/slings?type=crossbody", /^Crossbodies · \d+ of \d+$/, async () => {});
  expect(moved).toBeLessThanOrEqual(1);
  const row = () =>
    page.locator("#vplot").evaluate((el) => {
      const title = el.querySelector(".plot-controls b");
      const text = title?.firstChild;
      const split = [...(text?.textContent ?? "").matchAll(/\S+/g)].filter(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(text as Node, index);
        range.setEnd(text as Node, index + word.length);
        return new Set([...range.getClientRects()].map(({ top }) => top)).size > 1;
      });
      const plot = el.getBoundingClientRect();
      const boxes = [title, ...el.querySelectorAll(".plot-controls :is(button, select, output)")].map(
        (part) => part?.getBoundingClientRect() ?? new DOMRect(),
      );
      return {
        split: split.map(([word]) => word),
        outside: boxes.filter(({ left, right }) => left < plot.left - 1 || right > plot.right + 1).length,
        overlaps: boxes.filter((a, i) =>
          boxes.some(
            (b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1,
          ),
        ).length,
      };
    });
  expect(await row()).toEqual({ split: [], outside: 0, overlaps: 0 });
  await page.locator("#vplot").getByRole("button", { name: "Clear filters" }).tap();
  await expect(page.locator("#vplot .plot-controls b")).toHaveText(/^All bags · /);
  expect(await row()).toEqual({ split: [], outside: 0, overlaps: 0 });
});

// The slings address is one where no section moves, yet Chromium counts cards that move above the window.
for (const width of [320, 1280]) {
  for (const path of ["/backpacks/x-pac?build=structured", "/slings?type=crossbody"]) {
    test(`${path}#map stays in place at ${width} px when its filters apply after paint`, {
      tag: width < 700 ? "@phone-light" : "@once",
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await watchShifts(page);
      const gate = Promise.withResolvers<void>();
      await page.route("**/listing-controls-*.js", async (route) => {
        await gate.promise;
        await route.continue();
      });
      await page.goto(`${path}#map`, { waitUntil: "domcontentloaded" });
      const place = () =>
        page.locator("#map").evaluate(async (section) => {
          await document.fonts.ready;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const { shiftsSoFar } = window as unknown as { shiftsSoFar: () => Shifts };
          return { top: section.getBoundingClientRect().top, shifts: structuredClone(shiftsSoFar()) };
        });
      const before = await place();
      expect(Math.abs(before.top)).toBeLessThanOrEqual(1);
      // A reader can scroll up into the list at any moment, so no frame may leave it out.
      await page.evaluate(() => {
        const seen = new Set<string>();
        const sample = () => {
          for (const el of document.querySelectorAll("#packs, #packs .cards")) {
            const { opacity, visibility, display } = getComputedStyle(el);
            seen.add(`${el.tagName} opacity ${opacity}, ${visibility}${display === "none" ? ", not displayed" : ""}`);
          }
          requestAnimationFrame(sample);
        };
        sample();
        Object.assign(window, { listLooks: () => [...seen].sort((a, b) => a.localeCompare(b)) });
      });
      gate.resolve();
      await expect(page.locator("[data-count]")).toContainText(/^\d+ of \d+ /);
      const after = await place();
      expect.soft(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
      expect(after.shifts).toEqual(before.shifts);
      const looks = await page.evaluate(() => (window as unknown as { listLooks: () => string[] }).listLooks());
      expect(looks).toEqual(["OL opacity 1, visible", "SECTION opacity 1, visible"]);
    });
  }

  test(`a filtered list's chart stays in place when it clears the filters at ${width} px`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
    const top = () => page.locator("#map").evaluate((section) => section.getBoundingClientRect().top);
    const count = page.locator("[data-count]");
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/backpacks?volume=20-24");
    await expect(count).toContainText(/^\d+ of \d+ /);
    await page.locator('.bhero .jump a[href="#map"]').click();
    await expect.poll(async () => Math.abs(await top())).toBeLessThanOrEqual(1);
    // WebKit does not hold the page still when what is above it changes height, so neither does Chromium here.
    await page.evaluate(() => {
      document.documentElement.style.overflowAnchor = "none";
      scrollBy({ top: -200, behavior: "instant" });
    });
    const before = await top();
    expect(before).toBeGreaterThan(100);
    await page.locator("#map").getByRole("button", { name: "Clear filters" }).click();
    await expect(count).toContainText(/^\d+ backpacks/);
    expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  });
}
