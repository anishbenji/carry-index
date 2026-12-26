import type { Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { KEEP_DRAWING } from "./launch.ts";
import { ONE_PAGE_SITE } from "./one-page.ts";
import { onlySplit, paged } from "./ready.ts";

// Disable font hinting so Linux headless Chromium wraps text at subpixel widths like macOS/phones.
test.use({ launchOptions: { args: ["--font-render-hinting=none", KEEP_DRAWING] } });

const LISTING = "/backpacks/uhmwpe";
const ABOUT = "/about";

declare global {
  interface Window {
    listingStep<T>(step: string, wait: Promise<T>, card?: Element, trackScroll?: boolean): Promise<T>;
    listingFrames(step: string, count: number): Promise<void>;
  }
}

const frames = (page: Page, step: string) => page.evaluate((step) => window.listingFrames(step, 2), step);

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

async function open(page: Page, width: number, height = width < 700 ? 780 : 900, path = LISTING): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(ABOUT, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.load("400 16px Archivo"));
  await page.addInitScript((listingPath) => {
    // While Back is loading, the page we are leaving can still report its own controls and scroll position.
    if (location.pathname !== listingPath) return;
    window.listingStep = async (step, wait, card, trackScroll) => {
      const timeout = Promise.withResolvers<never>();
      const stalled = () =>
        new Error(
          `${step} stalled for 2 s: scrollY=${scrollY}` +
            (card ? `, ${card.id} top=${card.getBoundingClientRect().top}` : "") +
            `, visibilityState=${document.visibilityState}, hasFocus=${document.hasFocus()}`,
        );
      const fail = () => timeout.reject(stalled());
      let timer = window.setTimeout(fail, 2000);
      const arm = () => {
        clearTimeout(timer);
        timer = window.setTimeout(fail, 2000);
      };
      // A single continuous gesture can take longer than two seconds while still moving.
      if (trackScroll) document.addEventListener("scroll", arm);
      try {
        return await Promise.race([wait, timeout.promise]);
      } finally {
        clearTimeout(timer);
        document.removeEventListener("scroll", arm);
      }
    };
    window.listingFrames = (step, count) =>
      window.listingStep(
        step,
        new Promise<void>((done) => {
          const frame = () => (count-- > 0 ? requestAnimationFrame(frame) : done());
          frame();
        }),
      );
    const report = (error: Error) => console.error(error.message);
    // The boot script waits for a frame before importing controls on a visible page.
    addEventListener("load", () => {
      if (!document.hidden && document.querySelector('[data-controls="prefs"][hidden]'))
        window.listingFrames("controlsRun before import", 1).catch(report);
    });
    const shifts: number[] = [];
    Object.assign(window, { shifts });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) shifts.push((entry as unknown as { value: number }).value);
    }).observe({ type: "layout-shift", buffered: true });
    new MutationObserver((_, observer) => {
      if (!document.querySelector('[data-controls="prefs"]:not([hidden])')) return;
      observer.disconnect();
      const placed = async () => {
        while (document.documentElement.dataset.js?.includes("#place;")) await window.listingFrames("place kept", 1);
      };
      window
        .listingFrames("controlsRun (6 frames)", 6)
        .then(() => console.log("controls ran", scrollY))
        .then(placed)
        .then(() => console.log("place settled"), report);
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
  }, new URL(path, page.url()).pathname);
  const ran = controlsRun(page);
  await page.goto(path, { waitUntil: "load" });
  await ran;
}

const controlsRun = async (page: Page): Promise<number> => {
  const message = await page.waitForEvent("console", (found) => /^(controls ran|controlsRun )/.test(found.text()));
  if (message.type() === "error") throw new Error(message.text());
  return Number(message.text().split(" ").at(-1));
};

// A filtered list in numbered pages puts the reader back only once its other cards are in. Heard from the page, as
// Playwright's own calls into it count as the reader's touch, after which the controls leave the page where it is.
const placeSettled = async (page: Page): Promise<void> => {
  const message = await page.waitForEvent("console", (found) => /^(place settled|place kept )/.test(found.text()));
  if (message.type() === "error") throw new Error(message.text());
};

const readTo = (page: Page, nth: number) =>
  page.evaluate(async (nth) => {
    const card = document.querySelectorAll("#packs .card:not([hidden])")[nth];
    if (!card) throw new Error(`Missing visible card at index ${nth}`);
    let step = 0;
    while (card.getBoundingClientRect().top > 150) {
      const y = scrollY;
      scrollBy({ top: 500, behavior: "instant" });
      if (scrollY <= y) throw new Error(`Scroll stopped at ${y} before reaching ${card.id}`);
      await window.listingStep(
        `readTo scrollend step ${++step}`,
        new Promise<void>((done) => document.addEventListener("scrollend", () => done(), { once: true })),
        card,
      );
    }
  }, nth);

async function leaveAndReturn(page: Page, how: "Back" | "reload"): Promise<number> {
  if (how === "Back") await page.goto(ABOUT);
  const [ran] = await Promise.all([
    controlsRun(page),
    placeSettled(page),
    how === "Back" ? page.goBack() : page.reload(),
  ]);
  return ran;
}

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

test("Back from a backpack keeps the reader's place in a shared volume range", async ({ page }) => {
  await open(page, 390, 844, "/backpacks?volume=20-24");
  const count = page.locator("[data-count]");
  await expect(count).toHaveText(/^\d+ of \d+ backpacks/);
  await readTo(page, 8);
  const left = await place(page);
  expect(left.id).toMatch(/^bag-/);
  await page.locator(`#${left.id} a.card-link`).evaluate((link: HTMLElement) => link.click());
  await page.waitForURL("**/bags/**");
  await Promise.all([controlsRun(page), placeSettled(page), page.goBack()]);
  await expect(count).toHaveText(/^\d+ of \d+ backpacks/);
  await expectBackAt(page, left);
  await expect(page.locator("#volume-from")).toHaveValue("20");
  await expect(page.locator("#volume-to")).toHaveValue("24");
});

test("a wheel scroll near the saved offset wins while Back waits for filtered cards", async ({ page }) => {
  await open(page, 390, 844, "/backpacks?volume=20-24");
  const count = page.locator("[data-count]");
  await expect(count).toHaveText(/^\d+ of \d+ backpacks/);
  await readTo(page, 3);
  const left = await place(page);
  expect(left.id).toMatch(/^bag-/);
  await page.goto(ABOUT);
  await page.setViewportSize({ width: 900, height: 800 });
  const held = Promise.withResolvers<Route>();
  await page.route("**/assets/later-data-*.json", held.resolve);
  // Polling the page before restoration ends would count as user activation and mask the wheel check.
  await page.addInitScript(() => {
    addEventListener("scrollend", () => {
      if (!document.documentElement.dataset.w) return;
      console.log("wheel ended", scrollY);
      new MutationObserver((_, observer) => {
        if (document.documentElement.dataset.js !== "1") return;
        observer.disconnect();
        console.log("restore ended");
      }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-js"] });
    });
  });
  const ran = controlsRun(page);
  await page.goBack();
  const data = await held.promise;
  const scrolled = page.waitForEvent("console", (message) => message.text().startsWith("wheel ended "));
  await page.mouse.wheel(0, left.y + 1 - (await ran));
  const y = Number((await scrolled).text().split(" ").at(-1));
  expect(y).toBe(left.y + 1);
  const restored = page.waitForEvent("console", (message) => message.text() === "restore ended");
  await data.continue();
  await restored;
  await expect(count).toHaveText(/^\d+ of \d+ backpacks/);
  await expect(page.locator("html")).toHaveAttribute("data-js", "1");
  expect(await page.evaluate(() => scrollY)).toBe(y);
});

const ways = {
  reading: (page: Page) => readTo(page, 15),
  "a unit switch": async (page: Page) => {
    await readTo(page, 15);
    await page.evaluate(() => document.querySelector<HTMLElement>('[data-units-set="imperial"]')?.click());
    await frames(page, "after unit switch");
  },
  "a resize": async (page: Page, width: number) => {
    await readTo(page, 15);
    await page.setViewportSize({ width: width < 700 ? 700 : 900, height: 800 });
    await frames(page, "after resize");
  },
  "a filter": async (page: Page) => {
    await page.locator("[data-facets-open]").click();
    await page.getByRole("button", { name: /^Ultralight \(/ }).click();
    await expect(page.locator("[data-count]")).toHaveText(/^\d+ of \d+ backpacks/);
    if (!(await paged(page.request, LISTING))) {
      await expect(page.locator("#packs .card[hidden]").first()).toBeAttached();
    }
    await readTo(page, 3);
  },
  "a sort": async (page: Page) => {
    const first = await page.locator("#packs .card").first().getAttribute("id");
    await page.locator("[data-facets-open]").click();
    await page.locator("#cj-sort").selectOption("weight-desc");
    await expect(page.locator("#packs .card").first()).not.toHaveAttribute("id", first ?? "");
    await readTo(page, 8);
  },
};

/** The card or section across the middle of the window, and where its top is. */
const onScreen = (page: Page) =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll("main > section[id], #packs .card:not([hidden])")].findLast(
      (found) => found.getBoundingClientRect().top <= innerHeight / 2,
    );
    return { id: el?.id ?? "", top: el?.getBoundingClientRect().top ?? Number.NaN };
  });
const topOf = (page: Page, id: string) =>
  page.evaluate((id) => document.getElementById(id)?.getBoundingClientRect().top ?? Number.NaN, id);

const returns = (split: boolean) => {
  for (const width of [390, 1280]) {
    for (const [way, go] of Object.entries(ways)) {
      for (const how of ["Back", "reload"] as const) {
        test(`${how} at ${width} px after ${way} returns to the card left, and shifts nothing`, {
          tag: width < 700 ? "@phone-light" : "@once",
        }, async ({ page }) => {
          await open(page, width);
          await go(page, width);
          const left = await place(page);
          expect(left.id).toMatch(/^bag-/);
          await leaveAndReturn(page, how);
          await expectBackAt(page, left);
        });
      }
    }

    test(`each side of a jump link at ${width} px has a place of its own`, {
      tag: width < 700 ? "@phone-light" : "@once",
    }, async ({ page }) => {
      await open(page, width);
      await readTo(page, 12);
      const before = await place(page);
      // A split list's comparison is on another page.
      const target = split ? "#about" : "#table";
      await page.locator(`.jump a[href="${target}"]`).evaluate((link: HTMLElement) => link.click());
      await frames(page, `after jump to ${target}`);
      for (let i = 0; i < 4; i++) {
        await page.evaluate(() => scrollBy(0, -500));
        await frames(page, `after jump scroll ${i + 1}`);
      }
      const after = await place(page);
      expect(Math.abs(after.y - before.y)).toBeGreaterThan(500);
      await leaveAndReturn(page, "Back");
      await expectBackAt(page, after);
      await page.goto(ABOUT);
      const ran = Promise.all([controlsRun(page), placeSettled(page)]);
      // Defer history.go(-2) in setTimeout so navigation does not abort the evaluate call.
      await page.evaluate(() => void setTimeout(() => history.go(-2)));
      await ran;
      await expect(page).toHaveURL(new RegExp(`${LISTING}$`));
      await expectBackAt(page, before);
    });

    for (const act of ["press", "Tab"] as const) {
      test(`a ${act} at ${width} px before the controls have loaded keeps the page where it is`, {
        tag: width < 700 ? "@phone-light" : "@once",
      }, async ({ page }) => {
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
        const held = await onScreen(page);
        release();
        const now = await ran;
        // Cards of a split list take their heights as they are drawn, and the browser moves the page to keep them still.
        const moved = split && held.id ? (await topOf(page, held.id)) - held.top : now - y;
        expect(Math.abs(moved)).toBeLessThanOrEqual(1);
        await expect(page.locator("html")).toHaveAttribute("data-js", "1");
      });
    }
  }

  for (const width of [390, 1280]) {
    test(`a drag at ${width} px over cards never drawn keeps no place`, {
      tag: width < 700 ? "@phone-light" : "@once",
    }, async ({ page }) => {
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

  test("a finger held down as the controls load keeps the page where it is", { tag: "@phone-light" }, async ({
    page,
    hasTouch,
  }) => {
    test.skip(!hasTouch, "a touch screen only");
    await open(page, 390);
    await readTo(page, 15);
    await ways["a unit switch"](page);
    const left = await place(page);
    const release = await holdControls(page);
    const ran = controlsRun(page);
    const asked = page.waitForRequest(/\/assets\/(?:controls|listing-controls)-[^/]*\.js$/);
    await page.reload();
    await asked;
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 100, y: 300 }] });
    const held = await onScreen(page);
    release();
    const now = await ran;
    if (split) expect(Math.abs((await topOf(page, held.id)) - held.top)).toBeLessThanOrEqual(1);
    else expect(Math.abs(now - left.y)).toBeLessThanOrEqual(1);
    await expect(page.locator("html")).toHaveAttribute("data-js", "1");
  });

  test("a reload in the background returns to the card left once the page is shown", { tag: "@phone-light" }, async ({
    page,
  }) => {
    await open(page, 390);
    await readTo(page, 15);
    await ways["a unit switch"](page);
    const left = await place(page);
    // Show from a timer because page.evaluate counts as user input for layout-shift.
    await page.addInitScript(() => {
      const frame = requestAnimationFrame.bind(window);
      const waiting: FrameRequestCallback[] = [];
      let hidden = true;
      Object.defineProperty(document, "hidden", { get: () => hidden });
      window.requestAnimationFrame = (cb) => (hidden ? waiting.push(cb) : frame(cb));
      addEventListener("load", () =>
        setTimeout(() => {
          hidden = false;
          // A really hidden page would not have painted these shifts.
          (window as unknown as { shifts: number[] }).shifts.length = 0;
          for (const cb of waiting.splice(0)) frame(cb);
        }, 1000),
      );
    });
    await leaveAndReturn(page, "reload");
    await expectBackAt(page, left);
  });

  for (const [width, height] of [
    [390, 780],
    [1920, 1080],
  ] as const) {
    test(`Back at ${width} px after one unbroken scroll from the top returns to the card left`, {
      tag: width < 700 ? "@phone-light" : "@once",
    }, async ({ page }) => {
      await open(page, width, height);
      const release = await holdControls(page);
      const ran = controlsRun(page);
      await page.goto(LISTING, { waitUntil: "load" });
      await frames(page, "before releasing controls");
      release();
      await ran;
      // Wait 400 ms so the 200 ms post-controls place-save timer has already fired.
      await page.waitForTimeout(400);
      const top = await page.evaluate(() => {
        const card = document.querySelectorAll("#packs .card")[10];
        return Math.round((card?.getBoundingClientRect().top ?? 0) + scrollY);
      });
      const session = await page.context().newCDPSession(page);
      const ends = page.evaluate(() =>
        window.listingStep(
          "unbroken scrollend",
          new Promise<number>((done) => addEventListener("scrollend", () => done(scrollY), { once: true })),
          document.querySelectorAll("#packs .card")[10],
          true,
        ),
      );
      const [end] = await Promise.all([
        ends,
        session.send("Input.synthesizeScrollGesture", { x: 200, y: 400, yDistance: -top, speed: 8000 }),
      ]);
      expect(end, "the first scroll to end is the whole one").toBeGreaterThan(top * 0.9);
      const left = await place(page);
      expect(left.id).toMatch(/^bag-/);
      await leaveAndReturn(page, "Back");
      await expectBackAt(page, left);
    });
  }

  test("a browser that scrolls back only after the controls have run still ends at the card left", {
    tag: "@phone-light",
  }, async ({ page }) => {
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

  test("a return to the top of the listing leaves the cards below skipped", { tag: "@phone-light" }, async ({
    page,
  }) => {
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
};

test.describe("on one page", () => {
  test.use({ baseURL: ONE_PAGE_SITE });
  returns(false);
});

test.describe("on the published list's numbered pages", () => {
  test.beforeEach(({ request }) => onlySplit(request, LISTING));
  returns(true);
});

for (const path of ["/backpacks", "/slings"]) {
  test(`Back from page 2 of ${path} returns to the page link used, with the focus and on screen`, {
    tag: "@once",
  }, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    const link = page.locator("[data-pages]").getByText("Page 2", { exact: true });
    await link.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#packsH")).toBeFocused();
    await expect(page.locator("[data-count]")).toContainText("Page 2 of");
    await page.goBack();
    await expect(page).toHaveURL(path);
    await expect(link).toBeFocused();
    // The cards above it can still settle.
    await page.waitForTimeout(500);
    await expect(link).toBeInViewport();
  });
}
