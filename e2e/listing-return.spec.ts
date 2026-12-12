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

/** Waits for the page to have kept the reader's place as it is now: the card or section, and how far down it starts. */
async function place(page: Page): Promise<{ id: string; top: number; y: number }> {
  let kept = { id: "", top: Number.NaN, y: Number.NaN };
  await expect(async () => {
    const { state, now } = await page.evaluate(() => {
      const el = [...document.querySelectorAll("main > section[id], #packs .card:not([hidden])")].findLast(
        (found) => found.getBoundingClientRect().top <= innerHeight / 2,
      );
      return {
        state: history.state,
        now: { id: el?.id ?? "", top: el?.getBoundingClientRect().top ?? Number.NaN, y: scrollY },
      };
    });
    expect(state).toBe(`#place;${now.id};${now.top.toFixed(2)};${now.y.toFixed(2)};`);
    kept = now;
  }).toPass({ timeout: 5000 });
  return kept;
}

/** Opens the listing with its font cached, and each later load reporting its shifts and when its controls have run. */
async function open(page: Page, width: number, height = width < 700 ? 780 : 900): Promise<void> {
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
  await page.setViewportSize({ width, height });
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
  page.evaluate(async (nth) => {
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const card = [...document.querySelectorAll("#packs .card:not([hidden])")][nth];
    for (let i = 0; card && i < 200 && card.getBoundingClientRect().top > 150; i++) {
      scrollBy(0, 500);
      await frame();
      await frame();
    }
    await frame();
    await frame();
  }, nth);

async function leaveAndReturn(page: Page, how: "Back" | "reload"): Promise<number> {
  if (how === "Back") await page.goto(ABOUT);
  const ran = controlsRun(page);
  await (how === "Back" ? page.goBack() : page.reload());
  return ran;
}

/** Holds the controls back on the next load, until what it returns is called. */
async function holdControls(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/assets\/(?:controls|listing-controls)-[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

/** Whether the browser has laid out what is inside the nth card. */
const laidOut = (page: Page, nth: number) =>
  page.evaluate(
    (nth) =>
      document.querySelectorAll("#packs .card")[nth]?.firstElementChild?.checkVisibility({
        contentVisibilityAuto: true,
      }),
    nth,
  );

async function expectBackAt(page: Page, left: { id: string; top: number }): Promise<void> {
  await expect(page.locator("html")).not.toHaveAttribute("data-js", /place/);
  const now = await page.evaluate((id) => document.getElementById(id)?.getBoundingClientRect().top, left.id);
  expect(Math.abs((now ?? Number.NaN) - left.top)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts)).toEqual([]);
}

/** How a reader gets down the listing; the last thing each does moves the page. */
const ways = {
  reading: (page: Page) => readTo(page, 15),
  "a unit switch": async (page: Page) => {
    await readTo(page, 15);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-units-set="imperial"]')?.click());
    await frames(page);
  },
  "a resize": async (page: Page, width: number) => {
    await readTo(page, 15);
    await page.setViewportSize({ width: width < 700 ? 700 : 900, height: 800 });
    await frames(page);
  },
  "a filter": async (page: Page) => {
    await page.locator("[data-filter-class]").first().click();
    await expect(page.locator("#packs .card[hidden]").first()).toBeAttached();
    await readTo(page, 3);
  },
  "a sort": async (page: Page) => {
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
    // In a timer, so the navigation can't start before `evaluate` has its answer.
    await page.evaluate(() => void setTimeout(() => history.go(-2)));
    await ran;
    await expect(page).toHaveURL(new RegExp(`${LISTING}$`));
    await expectBackAt(page, before);
  });

  for (const act of ["press", "Tab"] as const) {
    test(`a ${act} at ${width} px before the controls have loaded keeps the page where it is`, async ({ page }) => {
      await open(page, width);
      await readTo(page, 15);
      const left = await place(page);
      const release = await holdControls(page);
      const asked = page.waitForRequest(/\/assets\/(?:controls|listing-controls)-[^/]*\.js$/);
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

for (const width of [390, 1280]) {
  test(`a drag at ${width} px over cards never drawn keeps no place`, async ({ page }) => {
    await open(page, width);
    await readTo(page, 2);
    await place(page);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight * 0.6));
    await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
    await leaveAndReturn(page, "reload");
    await expect(page.locator("html")).toHaveAttribute("data-js", "1");
    expect(await laidOut(page, 0)).toBe(false);
  });
}

test("a finger held down as the controls load keeps the page where it is", async ({ page, hasTouch }) => {
  test.skip(!hasTouch, "a touch screen only");
  await open(page, 390);
  await readTo(page, 15);
  // Changes the heights of the cards above, so the place is not where the browser puts the page.
  await ways["a unit switch"](page);
  const left = await place(page);
  const release = await holdControls(page);
  const ran = controlsRun(page);
  const asked = page.waitForRequest(/\/assets\/(?:controls|listing-controls)-[^/]*\.js$/);
  await page.reload();
  await asked;
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 100, y: 300 }] });
  release();
  expect(Math.abs((await ran) - left.y)).toBeLessThanOrEqual(1);
  await expect(page.locator("html")).toHaveAttribute("data-js", "1");
});

test("a reload in the background returns to the card left once the page is shown", async ({ page }) => {
  await open(page, 390);
  await readTo(page, 15);
  // Changes the heights of the cards above, so the place is not where the browser puts the page.
  await ways["a unit switch"](page);
  const left = await place(page);
  // A hidden page runs no frames. It is shown from a timer, as an `evaluate` would count as the reader's own press.
  await page.addInitScript(() => {
    const frame = requestAnimationFrame.bind(window);
    const waiting: FrameRequestCallback[] = [];
    let hidden = true;
    Object.defineProperty(document, "hidden", { get: () => hidden });
    window.requestAnimationFrame = (cb) => (hidden ? waiting.push(cb) : frame(cb));
    addEventListener("load", () =>
      setTimeout(() => {
        hidden = false;
        // This page only says it is hidden, so it paints while it loads. In the background no reader sees that.
        (window as unknown as { shifts: number[] }).shifts.length = 0;
        for (const cb of waiting.splice(0)) frame(cb);
      }, 1000),
    );
  });
  await leaveAndReturn(page, "reload");
  await expectBackAt(page, left);
});

// The taller screen shows a card from the start, which no event tells controls that load late of.
for (const [width, height] of [
  [390, 780],
  [1920, 1080],
] as const) {
  test(`Back at ${width} px after one unbroken scroll from the top returns to the card left`, async ({ page }) => {
    await open(page, width, height);
    const release = await holdControls(page);
    const ran = controlsRun(page);
    await page.goto(LISTING, { waitUntil: "load" });
    await frames(page);
    release();
    await ran;
    // Past the place the controls keep a fifth of a second after they run, which would see the cards shown.
    await page.waitForTimeout(400);
    const top = await page.evaluate(() => {
      const card = document.querySelectorAll("#packs .card")[10];
      return Math.round((card?.getBoundingClientRect().top ?? 0) + scrollY);
    });
    const session = await page.context().newCDPSession(page);
    const ends = page.evaluate(
      () => new Promise<number>((done) => addEventListener("scrollend", () => done(scrollY), { once: true })),
    );
    await session.send("Input.synthesizeScrollGesture", { x: 200, y: 400, yDistance: -top, speed: 8000 });
    expect(await ends, "the first scroll to end is the whole one").toBeGreaterThan(top * 0.9);
    const left = await place(page);
    expect(left.id).toMatch(/^bag-/);
    await leaveAndReturn(page, "Back");
    await expectBackAt(page, left);
  });
}

test("a browser that scrolls back only after the controls have run still ends at the card left", async ({ page }) => {
  await open(page, 390);
  await readTo(page, 15);
  const left = await place(page);
  await page.addInitScript((y) => {
    history.scrollRestoration = "manual";
    addEventListener("load", () => setTimeout(() => scrollTo(0, y), 1000));
  }, left.y);
  await leaveAndReturn(page, "reload");
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(left.y);
  await expect(page.locator("html")).toHaveAttribute("data-js", "1");
  const now = await page.evaluate((id) => document.getElementById(id)?.getBoundingClientRect().top, left.id);
  expect(Math.abs((now ?? Number.NaN) - left.top)).toBeLessThanOrEqual(1);
});

test("a return to the top of the listing leaves the cards below skipped", async ({ page }) => {
  await open(page, 390);
  await readTo(page, 3);
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(() => page.evaluate(() => history.state)).toBeNull();
  await leaveAndReturn(page, "reload");
  await expect(page.locator("html")).toHaveAttribute("data-js", "1");
  const drawn = await page.evaluate(() =>
    [...document.querySelectorAll("#packs .card")].map((card) =>
      card.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }),
    ),
  );
  expect(drawn.slice(5, -1)).not.toContain(true);
});
