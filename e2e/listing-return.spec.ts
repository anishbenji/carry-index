import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * Where a reload or Back puts a reader of the listing. Playwright's Chromium has no back/forward cache, so each loads the
 * page anew, with the heights of its skipped cards forgotten (`keepPlace` in `controls-dom.ts`).
 */
// As in listing-heights.spec.ts: text wraps on a Linux runner as it does elsewhere.
test.use({ launchOptions: { args: ["--font-render-hinting=none"] } });

const LISTING = "/uhmwpe-backpacks";
const ABOUT = "/about";

const frames = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** The card or section being read (the last to start above the middle of the screen) and how far down it starts. */
const place = (page: Page) =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll("main > section[id], #packs .card:not([hidden])")].findLast(
      (found) => found.getBoundingClientRect().top <= innerHeight / 2,
    );
    return { id: el?.id ?? "", top: el?.getBoundingClientRect().top ?? Number.NaN, y: scrollY };
  });

/** Opens the listing with its font cached, and each later load reporting its shifts and when its controls have run. */
async function open(page: Page, width: number): Promise<void> {
  await page.addInitScript(() => {
    const shifts: number[] = [];
    Object.assign(window, { shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) shifts.push((entry as unknown as { value: number }).value);
    }).observe({ type: "layout-shift", buffered: true });
    // Said on the console, as every `evaluate` counts as the reader's own press.
    new MutationObserver((_, observer) => {
      if (!document.querySelector('[data-controls="prefs"]:not([hidden])')) return;
      observer.disconnect();
      let left = 6;
      const frame = () => (left-- > 0 ? requestAnimationFrame(frame) : console.log("controls ran", scrollY));
      frame();
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
  });
  await page.setViewportSize({ width, height: width < 700 ? 780 : 900 });
  await page.goto(LISTING, { waitUntil: "load" });
  await page.goto(ABOUT);
  const ran = controlsRun(page);
  await page.goto(LISTING, { waitUntil: "load" });
  await ran;
}

/** Waits for the controls of the next load of the listing to have run; gives the scroll position after. */
const controlsRun = async (page: Page): Promise<number> => {
  const message = await page.waitForEvent("console", (found) => found.text().startsWith("controls ran"));
  return Number(message.text().split(" ").at(-1));
};

/** Scrolls down, frame by frame, until the nth card shown nears the top. */
const readTo = (page: Page, nth: number) =>
  page
    .evaluate(async (nth) => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      const card = [...document.querySelectorAll("#packs .card:not([hidden])")][nth];
      for (let i = 0; card && i < 200 && card.getBoundingClientRect().top > 150; i++) {
        scrollBy(0, 500);
        await frame();
        await frame();
      }
      await frame();
      await frame();
    }, nth)
    .then(() => page.waitForTimeout(400));

async function leaveAndReturn(page: Page, how: "Back" | "reload"): Promise<number> {
  if (how === "Back") await page.goto(ABOUT);
  const ran = controlsRun(page);
  await (how === "Back" ? page.goBack() : page.reload());
  return ran;
}

async function expectBackAt(page: Page, left: { id: string; top: number }): Promise<void> {
  await expect(page.locator("html")).not.toHaveAttribute("data-js", /place/);
  const now = await page.evaluate((id) => document.getElementById(id)?.getBoundingClientRect().top, left.id);
  expect(Math.abs((now ?? Number.NaN) - left.top)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts)).toEqual([]);
}

/** How a reader gets down the listing; the last thing each does moves the page. */
const ways: Record<string, (page: Page, width: number) => Promise<void>> = {
  reading: (page) => readTo(page, 15),
  dragging: async (page) => {
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight * 0.6));
    // The place is kept again a fifth of a second after what moved the page: here, the cards being drawn.
    await page.waitForTimeout(400);
  },
  "a unit switch": async (page) => {
    await readTo(page, 15);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-units-set="imperial"]')?.click());
    await page.waitForTimeout(400);
  },
  "a resize": async (page, width) => {
    await readTo(page, 15);
    await page.setViewportSize({ width: width < 700 ? 700 : 900, height: 800 });
    await page.waitForTimeout(400);
  },
  "a filter": async (page) => {
    await page.locator("[data-filter-class]").first().click();
    await expect(page.locator("#packs .card[hidden]").first()).toBeAttached();
    await readTo(page, 3);
  },
  "a sort": async (page) => {
    const first = await page.locator("#packs .card").first().getAttribute("id");
    await page.locator("[data-sort-select]").selectOption("weight-desc");
    await expect(page.locator("#packs .card").first()).not.toHaveAttribute("id", first ?? "");
    await readTo(page, 8);
  },
};

for (const width of [390, 1280]) {
  for (const [way, go] of Object.entries(ways)) {
    for (const how of ["Back", "reload"] as const) {
      test(`${how} at ${width} px after ${way} returns to the card left, and shifts nothing`, async ({ page }) => {
        await open(page, width);
        await go(page, width);
        const left = await place(page);
        expect(left.id).toMatch(/^bag-/);
        await leaveAndReturn(page, how);
        await expectBackAt(page, left);
      });
    }
  }

  test(`each side of a jump link at ${width} px has a place of its own`, async ({ page }) => {
    await open(page, width);
    await readTo(page, 12);
    const before = await place(page);
    await page.evaluate(() => document.querySelector<HTMLElement>('.jump a[href="#table"]')?.click());
    await frames(page);
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => scrollBy(0, -500));
      await frames(page);
    }
    const after = await place(page);
    expect(Math.abs(after.y - before.y)).toBeGreaterThan(500);
    await leaveAndReturn(page, "Back");
    await expectBackAt(page, after);
    await page.goto(ABOUT);
    const ran = controlsRun(page);
    await page.evaluate(() => history.go(-2));
    await ran;
    await expect(page).toHaveURL(new RegExp(`${LISTING}$`));
    await expectBackAt(page, before);
  });

  for (const act of ["press", "Tab"] as const) {
    test(`a ${act} at ${width} px before the controls have loaded keeps the page where it is`, async ({ page }) => {
      await open(page, width);
      await readTo(page, 15);
      const left = await place(page);
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/assets/controls-*.js", async (route) => {
        await held;
        await route.continue();
      });
      const asked = page.waitForRequest("**/assets/controls-*.js");
      const ran = controlsRun(page);
      await page.reload();
      await asked;
      if (act === "press") {
        await page.mouse.move(width / 2, 300);
        await page.mouse.down();
      } else await page.keyboard.press("Tab");
      const y = act === "press" ? left.y : await page.evaluate(() => scrollY);
      release();
      expect(Math.abs((await ran) - y)).toBeLessThanOrEqual(1);
      await expect(page.locator("html")).toHaveAttribute("data-js", "1");
    });
  }
}

test("a return to the top of the listing leaves the cards below skipped", async ({ page }) => {
  await open(page, 390);
  await readTo(page, 3);
  await page.evaluate(() => scrollTo(0, 0));
  await frames(page);
  await leaveAndReturn(page, "reload");
  await expect(page.locator("html")).toHaveAttribute("data-js", "1");
  const drawn = await page.evaluate(() =>
    [...document.querySelectorAll("#packs .card")].map((card) =>
      card.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }),
    ),
  );
  expect(drawn.slice(5, -1)).not.toContain(true);
});
