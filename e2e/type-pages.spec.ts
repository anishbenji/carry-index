import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { modelsByLightest } from "../apps/web/src/view.ts";
import { bagsPageOf } from "./bags-pages.ts";
import { inBand } from "./charted-bags.ts";
import { exportedModels } from "./drawing-catalogue.ts";
import { filteredByLightest } from "./filtered-order.ts";
import { cardPages, gotoReady, paged, splitPages, watch } from "./ready.ts";

/** The types whose page is reached from their heading on /bags, each with a volume filter that shows some of its bags. */
const LISTS = [
  { types: ["tote"], list: "totes", name: "Totes", title: "Totes and totepacks", band: [20, 25] },
  {
    types: ["duffel", "weekender"],
    list: "duffels",
    name: "Duffels",
    title: "Duffels and weekenders",
    band: [35, 46],
  },
  {
    types: ["messenger", "briefcase"],
    list: "messengers",
    name: "Messengers",
    title: "Messengers and briefcases",
    band: [10, 20],
  },
] as const;
const SLINGS = "Slings, crossbodies and hip packs";
/** The types without a page of their own, whose headings on /bags open another type's list with its Type filter on. */
const SHARED = [
  { type: "crossbody", id: "crossbodies", name: "Crossbodies", list: "slings", title: SLINGS },
  { type: "hip-pack", id: "hip-packs", name: "Hip packs", list: "slings", title: SLINGS },
  { type: "weekender", id: "weekenders", name: "Weekenders", list: "duffels", title: "Duffels and weekenders" },
  { type: "briefcase", id: "briefcases", name: "Briefcases", list: "messengers", title: "Messengers and briefcases" },
] as const;
/** The live bags of these types in the order their list opens in. */
function live(...types: string[]) {
  const models = exportedModels().filter((model) => types.includes(model.category) && model.builds.length > 0);
  const slugs = modelsByLightest(models).map(({ slug }) => slug);
  expect(slugs).toHaveLength(models.length);
  return slugs;
}
/** The bags on a list's first page. */
const first = (slugs: string[]) => slugs.slice(0, CARDS_IN_HTML);
const visibleCards = (page: Page) =>
  page
    .locator(".cards .card:visible")
    .evaluateAll((cards) => cards.map((card) => card.getAttribute("data-model") ?? ""));

/** Opens every page of a list in turn and expects exactly these bags across them, in this order. */
async function expectEveryPage(page: Page, list: string, slugs: string[]) {
  const shown: string[] = [];
  for (const address of await cardPages(page.request, `/${list}`)) {
    await page.goto(address);
    await expect.poll(() => visibleCards(page)).toEqual(slugs.slice(shown.length, shown.length + CARDS_IN_HTML));
    shown.push(...(await visibleCards(page)));
  }
  expect(shown).toEqual(slugs);
}

/** Steps through a filtered list with its page links, expects exactly these bags in this order, then returns with Back. */
async function expectFiltered(page: Page, list: string, filter: string, slugs: string[]) {
  const pages = Math.ceil(slugs.length / CARDS_IN_HTML);
  const link = (n: number) => page.locator("[data-pages]").getByRole("link", { name: `Page ${n}`, exact: true });
  const address = (n: number) => `/${list}${n > 1 ? `/page/${n}` : ""}?${filter}`;
  await expect(page).toHaveURL(address(1));
  await expect(page.locator("[data-count]")).toContainText(`${slugs.length} of `);
  for (let n = 1; n <= pages; n++) {
    if (n > 1) await link(n).click();
    await expect(page).toHaveURL(address(n));
    await expect.poll(() => visibleCards(page)).toEqual(slugs.slice((n - 1) * CARDS_IN_HTML, n * CARDS_IN_HTML));
  }
  await expect(link(pages + 1)).toBeHidden();
  for (let n = pages - 1; n > 0; n--) {
    await page.goBack();
    await expect(page).toHaveURL(address(n));
  }
}

/** Opens /bags, brings a type's heading to the top as a reader part way down has it, and returns its link. */
async function headingOnBags(page: Page, type: string) {
  // The font is optional: a first visit can keep the fallback, whose lines wrap elsewhere, and Back would then have it.
  await page.goto("/about");
  await page.evaluate(() => document.fonts.load("400 16px Archivo"));
  await gotoReady(page, bagsPageOf(type));
  await page.locator(`#${type}`).evaluate((section) => section.scrollIntoView());
  return page.locator(`#${type}-h a`);
}

for (const { types, list, name, title } of LISTS)
  test(`the ${name} heading on /bags opens a page of exactly the live ${list}, and Back returns to it in place`, async ({
    page,
  }) => {
    const errors = await watch(page);
    const link = await headingOnBags(page, list);
    await expect(link).toHaveAccessibleName(name);
    const top = () => link.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await link.click();
    await expect(page).toHaveURL(`/${list}`);
    const split = live(...types).length > CARDS_IN_HTML;
    await expect(page.locator("h1")).toHaveText(split ? `${title} · Page 1` : title);
    await expect.poll(() => visibleCards(page)).toEqual(first(live(...types)));
    await page.goBack();
    await expect(page).toHaveURL(bagsPageOf(list));
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    await page.goForward();
    await expect(page).toHaveURL(`/${list}`);
    await expect.poll(() => visibleCards(page)).toEqual(first(live(...types)));
    await expectEveryPage(page, list, live(...types));
    expect(errors).toEqual([]);
  });

for (const { type, id, name, list, title } of SHARED)
  test(`the ${name} heading on /bags opens /${list} showing that type only, and Back returns to it in place`, async ({
    page,
  }) => {
    const errors = await watch(page);
    const filtered = filteredByLightest(exportedModels().filter((m) => m.category === type)).map(({ slug }) => slug);
    const link = await headingOnBags(page, id);
    await expect(link).toHaveAccessibleName(`${name}, on the ${title} page`);
    const top = () => link.evaluate((el) => el.getBoundingClientRect().top);
    const before = await top();
    await link.click();
    await expectFiltered(page, list, `type=${type}`, filtered);
    await page.goBack();
    await expect(page).toHaveURL(bagsPageOf(id));
    await expect.poll(async () => Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
    // The same address typed or shared, rather than followed.
    await page.goto("about:blank");
    await page.goto(`/${list}#type=${type}`);
    await expectFiltered(page, list, `type=${type}`, filtered);
    expect(errors).toEqual([]);
  });

for (const {
  types,
  list,
  band: [from, below],
} of LISTS)
  test(`/${list} serves itself, filters its bags, and passes axe without sideways scrolling`, async ({ page }) => {
    const errors = await watch(page);
    const response = await page.request.get(`/${list}`, { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    // An address kept with a slash ends at the page too, not at the section /bags still has.
    const slashed = await page.request.get(`/${list}/`);
    expect(new URL(slashed.url()).pathname).toBe(`/${list}`);
    const filter = `volume=${from}-${below - 1}`;
    await gotoReady(page, `/${list}?${filter}`);
    const matches = exportedModels()
      .filter((m) => m.builds.some((b) => inBand(b, from, below)))
      .map(({ slug }) => slug);
    const matching = live(...types).filter((slug) => matches.includes(slug));
    expect(matching.length).toBeGreaterThan(0);
    // A numbered list applies them at once.
    if (!(await paged(page.request, `/${list}`)))
      await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
    await expectFiltered(page, list, filter, matching);
    // A split list's comparison table has a page of its own.
    const split = await splitPages(page.request, `/${list}`);
    for (const address of split.length ? split : [`/${list}`]) {
      await page.goto(address);
      for (const card of await page.locator(".cards .card").all()) {
        await card.scrollIntoViewIfNeeded();
        for (const image of await card.locator(".listing-draw img").all())
          await expect.poll(() => image.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
      }
      await page.locator("#table").scrollIntoViewIfNeeded();
      // After the scroll: a card or table below the screen is not laid out until a reader comes near it.
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(over, address).toBeLessThanOrEqual(0);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
        .analyze();
      expect(results.violations, address).toEqual([]);
    }
    expect(errors).toEqual([]);
  });

/** Samples what each frame paints of a list's opening: the tops of its heading, controls and first card, and its cards. */
async function sampleFrames(page: Page) {
  await page.addInitScript(() => {
    const seen = { heading: [] as number[], controls: [] as number[], card: [] as number[], cards: [] as string[] };
    const record = { seen, frames: 0, shift: 0 };
    Object.assign(window, { record });
    if (PerformanceObserver.supportedEntryTypes.includes("layout-shift"))
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) record.shift += (entry as PerformanceEntry & { value: number }).value;
      }).observe({ type: "layout-shift", buffered: true });
    const note = <T>(all: T[], value: T) => all.includes(value) || all.push(value);
    const frame = () => {
      const painted = (selector: string) =>
        [...document.querySelectorAll(selector)].filter((el) =>
          el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: false }),
        );
      const cards = painted(".cards > .card");
      for (const [name, el] of [
        ["heading", painted("h1")[0]],
        ["controls", painted("[data-facets]")[0]],
        ["card", cards[0]],
      ] as const)
        if (el) note(seen[name], Math.round(el.getBoundingClientRect().top + scrollY));
      if (cards.length) note(seen.cards, cards.map((card) => card.getAttribute("data-model")).join());
      record.frames++;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // The mark the controls take away once they have put a returning reader back.
    if (!String(history.state).startsWith("#place;")) return;
    addEventListener("DOMContentLoaded", () =>
      new MutationObserver((_, observer) => {
        if (document.documentElement.dataset.js?.includes("#place;")) return;
        observer.disconnect();
        console.log("place restored");
      }).observe(document.documentElement, { attributeFilter: ["data-js"] }),
    );
  });
  const read = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            record: {
              seen: { heading: number[]; controls: number[]; card: number[]; cards: string[] };
              frames: number;
              shift: number;
            };
          }
        ).record,
    );
  return {
    read,
    /** Waits until the page has drawn this many more frames. */
    async pass(frames: number) {
      const from = (await read()).frames;
      await expect.poll(async () => (await read()).frames).toBeGreaterThan(from + frames);
    },
  };
}

const OPENINGS = [
  { type: "weekender", link: "/duffels#type=weekender" },
  { type: "hip-pack", link: "/slings#type=hip-pack" },
  { type: "crossbody", link: "/slings?type=crossbody" },
] as const;
const PARTS = [
  { part: "controls", file: "**/listing-controls-*.js" },
  { part: "other pages' cards", file: "**/later-data-*.json" },
] as const;

for (const { type, link } of OPENINGS)
  for (const { part, file } of PARTS)
    for (const width of [390, 1280])
      test(`${link} paints only its own bags, in place, when the ${part} come late at ${width} px`, {
        tag: "@once",
      }, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        const gate = Promise.withResolvers<void>();
        await page.route(file, async (route) => {
          await gate.promise;
          await route.continue();
        });
        const frames = await sampleFrames(page);
        const asked = page.waitForRequest(file);
        await page.goto(link, { waitUntil: "domcontentloaded" });
        await asked;
        await frames.pass(10);
        const early = await frames.read();
        expect(early.seen.heading).toHaveLength(1);
        expect(early.seen.cards).toEqual([]);
        gate.resolve();

        const bags = filteredByLightest(exportedModels().filter((m) => m.category === type)).map(({ slug }) => slug);
        await expect(page.locator("[data-count]")).toContainText(`${bags.length} of `);
        await expect(page.locator(".cards > .card").first()).toBeVisible();
        await frames.pass(10);
        const { seen, shift } = await frames.read();
        expect(seen.cards).toEqual([first(bags).join()]);
        expect(seen.heading).toHaveLength(1);
        expect(seen.controls).toHaveLength(1);
        expect(seen.card).toHaveLength(1);
        expect(shift).toBe(0);

        const card = page.locator(".cards > .card").nth(2);
        await card.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
        // The place is kept once the scroll has ended.
        await expect
          .poll(() => page.evaluate(() => String(history.state)))
          .toContain(`#place;${await card.getAttribute("id")}`);
        const top = () => card.evaluate((el) => el.getBoundingClientRect().top);
        const before = await top();
        await page.goto("/about");
        // Heard from the page: a call into it counts as the reader's touch, after which the page stays where it is.
        await Promise.all([
          page.waitForEvent("console", (message) => message.text() === "place restored"),
          page.goBack(),
        ]);
        expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
        const back = await frames.read();
        expect(back.seen.cards).toEqual([first(bags).join()]);
        expect(back.shift).toBe(0);
      });

test("Back to a Type on a list of one page keeps the reader's place when the script that filters it comes late", {
  tag: "@once",
}, async ({ page }) => {
  const { type, list } = SHARED[3];
  await page.setViewportSize({ width: 390, height: 844 });
  await sampleFrames(page);
  await page.addInitScript((path) => {
    let frames = 0;
    const frame = () => (++frames === 30 ? console.log("30 frames") : requestAnimationFrame(frame));
    if (location.pathname === path) requestAnimationFrame(frame);
  }, `/${list}`);
  const said = (text: string) => page.waitForEvent("console", (message) => message.text() === text);
  const filtered = () => expect(page.locator("[data-count]")).toContainText(`${live(type).length} of `);
  await page.goto(`/${list}#type=${type}`);
  await filtered();
  const card = page.locator(".cards > .card:visible").nth(2);
  const id = await card.getAttribute("id");
  await card.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => String(history.state))).toContain(`#place;${id}`);
  const top = () => page.locator(`#${id}`).evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  await page.goto("/about");
  const late = said("30 frames");
  await page.route(/\/assets\/(bags|large-combined)-[^/]+\.js$/, async (route) => {
    await late;
    await route.continue();
  });
  // Heard from the page, as a call into it counts as the reader's touch.
  await Promise.all([said("place restored"), page.goBack()]);
  await filtered();
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

test("a Type link shows the whole list when its script never comes, or at once when its bags fail", {
  tag: "@once",
}, async ({ page }) => {
  const { type, link } = OPENINGS[0];
  const list = link.split("#")[0] ?? "";
  const whole = async () => {
    await page.goto(list);
    return visibleCards(page);
  };
  const all = await whole();
  const painted = page.locator(".cards > .card").first();
  await page.route("**/listing-controls-*.js", (route) => route.abort());
  await page.goto("about:blank");
  await page.goto(link);
  await expect(painted).toBeHidden();
  await expect(painted).toBeVisible({ timeout: 8_000 });
  expect(await visibleCards(page)).toEqual(all);
  await page.unroute("**/listing-controls-*.js");

  await page.route("**/later-data-*.json", (route) => route.abort());
  await page.goto("about:blank");
  await page.goto(link);
  await expect(page.locator("[data-count]")).toContainText("didn’t load");
  await expect(painted).toBeVisible({ timeout: 1_000 });
  expect(await visibleCards(page)).toEqual(all);
  await page.unroute("**/later-data-*.json");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL(`${list}?type=${type}`);

  // A Type the list doesn't have.
  await page.goto("about:blank");
  await page.goto(`${list}#type=none`);
  await expect(painted).toBeVisible({ timeout: 3_000 });
  expect(await visibleCards(page)).toEqual(all);
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("the headings on /bags of types on these lists still lead to them", async ({ page }) => {
    for (const { types, list } of LISTS) {
      await page.goto(bagsPageOf(list));
      await page.locator(`#${list}-h a`).click();
      await expect(page).toHaveURL(`/${list}`);
      expect(await visibleCards(page)).toEqual(first(live(...types)));
      await expectEveryPage(page, list, live(...types));
    }
    for (const { type, id, list, title } of SHARED) {
      await page.goto(bagsPageOf(id));
      await page.locator(`#${id}-h a`).click();
      await expect(page).toHaveURL(`/${list}#type=${type}`);
      await expect(page.locator("h1")).toContainText(title);
    }
  });
});
