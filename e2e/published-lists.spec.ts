import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { isBackpack } from "../apps/web/build/later-cards.ts";
import { formatGrams } from "../apps/web/src/format.ts";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { NO_CARRY_TYPES } from "../packages/schema/src/bag-types.ts";
import { backpacksByWeight, exportedModels, publishedLists } from "./drawing-catalogue.ts";
import { printedLinks } from "./pdf-images.ts";
import { watch } from "./ready.ts";
import { checkScaleNote } from "./scale-note.ts";

// The published lists, as the real site builds them: past CARDS_IN_HTML bags each numbered page holds that many full
// cards and links the others, and the comparison has a page of its own (ADR-0056, ADR-0060). `e2e/evidence/` checks the
// same on synthetic sites of 21 to 61 bags.
const LISTS = publishedLists();
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

async function published(request: APIRequestContext, path: string): Promise<{ html: string; count: number }> {
  const html = await (await request.get(path)).text();
  return { html, count: Number(/data-count>(\d+) (?:backpack|bag)s?</.exec(html)?.[1]) };
}

/** The ids of the bags a numbered list's first page links on to, in the list's order. */
const others = (html: string): string[] =>
  [...(/<ul data-other[^>]*>(.*?)<\/ul>/s.exec(html)?.[1] ?? "").matchAll(/<li id="([^"]+)"/g)].map(
    (found) => found[1] ?? "",
  );
const pageLink = (page: Page, n: number): Locator =>
  page.locator("[data-pages]").getByText(`Page ${n}`, { exact: true });

const cards = (page: Page): Locator => page.locator(".cards > .card");
const full = (page: Page): Locator => page.locator(".cards > .card[data-model]");
const ready = (page: Page): Promise<void> => expect(page.locator("[data-facets][data-ready]")).toBeVisible();
const ids = (list: Locator): Promise<string[]> => list.evaluateAll((all) => all.map((el) => el.id));

test("the published list of 20 or fewer asks for none of it", { tag: "@once" }, async ({ page, request }) => {
  const small = [];
  for (const path of LISTS) {
    const list = await published(request, path);
    if (list.count <= CARDS_IN_HTML) small.push({ path, ...list });
  }
  test.skip(small.length === 0, "every published list is past 20 bags");
  for (const { path, html, count } of small) {
    expect(html.match(/<li class="card"/g)?.length ?? 0, path).toBe(count);
    const asked: string[] = [];
    const listen = (sent: { url: () => string }) => asked.push(new URL(sent.url()).pathname);
    page.on("request", listen);
    await page.goto(path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    await page.waitForLoadState("networkidle");
    page.off("request", listen);
    expect(
      asked.filter((asset) => /later-|large-|\.json$/.test(asset)),
      path,
    ).toEqual([]);
    await expect(full(page), path).toHaveCount(count);
  }
});

for (const path of LISTS) {
  test.describe(`${path} past 20 bags`, () => {
    let count = 0;
    let later: string[] = [];
    test.beforeEach(async ({ request }) => {
      let html: string;
      ({ html, count } = await published(request, path));
      test.skip(count <= CARDS_IN_HTML, `${path} lists 20 bags or fewer`);
      later = others(html);
    });

    test(`every later bag on ${path} becomes a full card in its place, from the list's own files`, async ({ page }) => {
      const problems = await watch(page);
      const asked: string[] = [];
      page.on("request", (sent) => asked.push(new URL(sent.url()).pathname));
      await page.goto(path);
      const order = await ids(cards(page));
      // Before the pager attaches, a click follows the HTML fallback and never requests the card data.
      await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
      expect(order).toHaveLength(CARDS_IN_HTML);
      expect(later).toHaveLength(count - CARDS_IN_HTML);
      expect(await ids(full(page))).toEqual(order);
      for (let n = 2; n <= Math.ceil(count / CARDS_IN_HTML); n++) {
        const here = later.slice((n - 2) * CARDS_IN_HTML, (n - 1) * CARDS_IN_HTML);
        await pageLink(page, n).click();
        await expect(page).toHaveURL(`${path}/page/${n}`);
        await expect(full(page)).toHaveCount(here.length);
        expect(await ids(cards(page))).toEqual(here);
      }
      // A later card has its attributes, `data-model` too, as soon as the data arrives, and its contents only once built.
      const last = full(page).last();
      const slug = await last.getAttribute("data-model");
      const model = exportedModels().find((m) => m.slug === slug);
      if (!model) throw new Error(`the catalogue has no ${slug}`);
      // The airline check is on every card but those of types nobody carries on alone. They show their own weight.
      const carried = !NO_CARRY_TYPES.some((type) => type === model.category);
      const filled = last.locator(carried ? ".af" : ".card-specs");
      await filled.scrollIntoViewIfNeeded();
      const weights = model.builds.map((b) => formatGrams(b.weightGrams)).join("|");
      await expect(filled).toContainText(carried ? "Carry-on weight" : new RegExp(`Weight\\s*(?:${weights})`));
      const files = asked.flatMap((asset) => /^\/assets\/later-(index|data)-[0-9a-f]+\.json$/.exec(asset)?.[1] ?? []);
      expect(files.sort()).toEqual(["data", "index"]);
      expect(problems).toEqual([]);
    });

    test(`a shared ${path}/page/2 link opens the list at bag 21`, async ({ page }) => {
      await page.goto(`${path}/page/2`, { waitUntil: "commit" });
      await expect(page).toHaveURL(`${path}/page/2`);
      await expect(full(page).first()).toHaveId(later[0] ?? "");
    });

    // Axe needs script callbacks, so the site's own scripts are blocked in the response for the audit.
    test(`${path}'s second page and comparison are accessible without site scripts`, async ({ page }) => {
      await page.route(
        (url) => url.pathname === `${path}/page/2` || url.pathname === `${path}/compare`,
        async (route) => {
          const response = await route.fetch();
          const headers = response.headers();
          const policy = headers["content-security-policy"] ?? "";
          headers["content-security-policy"] = policy.replace(/script-src [^;]*/, "script-src 'none'");
          await route.fulfill({ response, headers });
        },
      );
      for (const part of ["page/2", "compare"]) {
        await page.goto(`${path}/${part}`);
        await expect(page).toHaveURL(`${path}/${part}`);
        await expect(page.locator("html")).not.toHaveAttribute("data-js");
        const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
        expect(violations.map(({ id, nodes }) => `${part} ${id}: ${nodes[0]?.html}`)).toEqual([]);
      }
    });

    test.describe("without scripts", () => {
      test.use({ javaScriptEnabled: false });
      test(`${path} links its later bags to page 2, which holds them in full, and its comparison to every bag`, async ({
        page,
      }) => {
        await page.goto(path);
        await expect(full(page)).toHaveCount(CARDS_IN_HTML);
        expect(later.length).toBeGreaterThan(0);
        for (const id of later) await expect(page.locator(`#${id} a`)).toBeVisible();
        await page.getByRole("link", { name: /Page 2/ }).click();
        await expect(page).toHaveURL(`${path}/page/2`);
        const second = later.slice(0, CARDS_IN_HTML);
        expect((await ids(full(page))).slice(0, second.length)).toEqual(second);
        await page.getByRole("link", { name: "Full comparison table" }).click();
        await expect(page).toHaveURL(`${path}/compare`);
        await expect(page.locator(".table-scroll tbody tr[data-model]")).toHaveCount(count);
      });
    });
  });
}

const LATER = "**/assets/later-*.json";
const status = (page: Page): Locator => page.locator("[data-count]");

/** Holds the list's own data files back until told to let them through or to fail them. */
async function holdLater(page: Page): Promise<{ asked: Promise<void>; answer: (how: "file" | "fail") => void }> {
  let answer: (how: "file" | "fail") => void = () => {};
  const answered = new Promise<"file" | "fail">((done) => {
    answer = done;
  });
  let ask = () => {};
  const asked = new Promise<void>((done) => {
    ask = done;
  });
  await page.route(LATER, async (route) => {
    ask();
    await ((await answered) === "file" ? route.continue() : route.abort("connectionfailed"));
  });
  return { asked, answer };
}

test("cards built from the list's data are the cards page 2 has as HTML, in the units the reader has chosen", {
  tag: "@once",
}, async ({ page, context }) => {
  const problems = await watch(page);
  await page.goto("/backpacks");
  await page.locator('[data-units-set="imperial"]').first().click();
  await page.reload();
  await ready(page);
  await pageLink(page, 2).click();
  await expect(page).toHaveURL("/backpacks/page/2");
  await expect(full(page)).toHaveCount(CARDS_IN_HTML);
  const labels = await full(page)
    .locator("[data-i]")
    .evaluateAll((all) => all.map((el) => [el.textContent, (el as HTMLElement).dataset.i]));
  expect(labels.length).toBeGreaterThan(0);
  expect(labels.filter(([text, imperial]) => text !== imperial)).toEqual([]);

  const html = await context.newPage();
  await html.goto("/backpacks/page/2");
  await ready(html);
  for (const each of [page, html]) {
    for (const card of await full(each).all()) {
      await card.scrollIntoViewIfNeeded();
      await card.locator(".af").scrollIntoViewIfNeeded();
      await expect(card.locator(".af")).toContainText("Carry-on");
      await expect
        .poll(() => card.locator("img").evaluateAll((all) => all.every((img) => (img as HTMLImageElement).complete)))
        .toBe(true);
    }
  }
  // Only the HTML's first card asks for its drawings ahead of the rest.
  const markup = (from: Page) =>
    full(from).evaluateAll((all) => {
      const plain = (el: Element): unknown => [
        el.namespaceURI,
        el.localName,
        Object.fromEntries(
          [...el.attributes].flatMap(({ name, value }) => (name === "fetchpriority" ? [] : [[name, value]])),
        ),
        [...el.childNodes].map((node) => (node instanceof Element ? plain(node) : node.textContent)),
      ];
      return all.map(plain);
    });
  await expect.poll(() => markup(page)).toEqual(await markup(html));
  for (const each of [page, html]) await each.locator('[data-units-set="metric"]').first().click();
  expect(await markup(page)).toEqual(await markup(html));
  expect(problems).toEqual([]);
});

for (const retried of [false, true]) {
  test(`a list has no accessibility problem ${retried ? "once Try again has brought its cards" : "when a choice could not load its cards"}`, async ({
    page,
    request,
  }) => {
    const { count } = await published(request, "/backpacks");
    let fails = true;
    await page.route(LATER, (route) => (fails ? route.abort("connectionfailed") : route.continue()));
    await page.goto("/backpacks");
    await ready(page);
    await page.locator("[data-facets-open]").click();
    const before = await ids(cards(page));
    await page.selectOption("#cj-sort", "weight-desc");
    await expect(status(page)).toHaveText(`${count - CARDS_IN_HTML} backpacks didn’t load.`);
    expect(await ids(cards(page))).toEqual(before);
    if (retried) {
      fails = false;
      await page.getByRole("button", { name: "Try again", exact: true }).press("Enter");
      await expect(status(page)).toContainText("Weight: heaviest first");
      expect(await ids(full(page))).not.toEqual(before);
    }
    const { violations } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0]?.html}`)).toEqual([]);
  });
}

test("with data saver on, the button that brings the other cards works from the keyboard and does not print", {
  tag: "@once",
}, async ({ page, request }) => {
  const { count } = await published(request, "/backpacks");
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } }),
  );
  await page.goto("/backpacks");
  const load = page.getByRole("button", { name: `Load ${count - CARDS_IN_HTML} more cards` });
  await expect(load).toBeVisible();
  await page.emulateMedia({ media: "print" });
  await expect(load).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await load.press("Enter");
  await expect(page.locator("[data-facets-open]")).toBeFocused();
  await expect(page.locator("[data-later-load]")).toBeHidden();
});

test.describe("a long list on paper", () => {
  const A4 = { format: "A4" };
  let path = "";
  test.beforeEach(async ({ request }) => {
    // The shortest, as a PDF takes longer with each bag.
    const long = [];
    for (const list of LISTS) long.push({ list, count: (await published(request, list)).count });
    path = long.filter(({ count }) => count > CARDS_IN_HTML).sort((a, b) => a.count - b.count)[0]?.list ?? "";
    test.skip(!path, "every published list is 20 bags or fewer");
  });
  /** The bags whose cards a PDF holds, in order. A card's own name is its one link to the top of the bag's page. */
  const printed = (pdf: Buffer): string[] => {
    const bags = printedLinks(pdf).flatMap((link) => /^\/bags\/([a-z0-9-]+)$/.exec(link)?.[1] ?? []);
    return bags.filter((slug, i) => bags[i - 1] !== slug).map((slug) => `bag-${slug}`);
  };
  /** Turns every page of the list, which waits for its cards, and returns the bags on them in order. */
  const turned = async (page: Page): Promise<string[]> => {
    const all: string[] = [];
    const links = page.locator("[data-pages] a:not(#table):not([hidden])");
    for (let n = 1; n === 1 || n <= (await links.count()); n++) {
      if (n > 1 || (await links.count()) > 0) await pageLink(page, n).click();
      if ((await links.count()) > 0) await expect(status(page)).toContainText(`Page ${n} of`);
      all.push(...(await ids(full(page))));
    }
    return all;
  };
  const screen = (page: Page) =>
    page.evaluate(() => ({
      title: document.title,
      heading: document.querySelector("h1")?.textContent,
      count: document.querySelector("[data-count]")?.textContent,
      address: location.href,
      focused: document.activeElement?.outerHTML.slice(0, 200),
      selected: getSelection()?.toString(),
      cards: [...document.querySelectorAll(".cards > .card")].map(({ id }) => id),
      versions: [...document.querySelectorAll<HTMLInputElement>(".cards .bsw input:checked")].map(({ value }) => value),
      hidden: [...document.querySelectorAll(".cards [hidden]")].length,
      pages: [...document.querySelectorAll<HTMLAnchorElement>("[data-pages] a")].map((link) => [
        link.getAttribute("href"),
        link.hidden,
        link.getAttribute("aria-current"),
      ]),
      buttons: [...document.querySelectorAll<HTMLButtonElement>("#packs button, [data-facets] button")].map(
        (button) => [button.textContent, button.checkVisibility(), button.getAttribute("aria-pressed")],
      ),
    }));

  test("prints every card in order from a numbered page, then gives the reader's page back", {
    tag: "@once",
  }, async ({ page }) => {
    const problems = await watch(page);
    await page.goto(`${path}/page/2`);
    await ready(page);
    const order = await turned(page);
    expect(order.length).toBeGreaterThan(CARDS_IN_HTML);
    await pageLink(page, 1).click();
    await expect(page).toHaveURL(path);
    await pageLink(page, 2).click();
    await expect(page).toHaveURL(`${path}/page/2`);
    await full(page)
      .last()
      .evaluate((card) => {
        card.scrollIntoView({ block: "center", behavior: "instant" });
        card.querySelector<HTMLElement>(".card-link")?.focus({ preventScroll: true });
        getSelection()?.selectAllChildren(card.querySelector(".card-specs") ?? card);
      });
    const before = await screen(page);
    expect(before.cards).toEqual(order.slice(CARDS_IN_HTML, 2 * CARDS_IN_HTML));
    const top = () =>
      full(page)
        .last()
        .evaluate((card) => card.getBoundingClientRect().top);
    const place = await top();
    for (let time = 1; time <= 2; time++) {
      expect(printed(await page.pdf(A4)), `print ${time}`).toEqual(order);
      expect(await screen(page), `after print ${time}`).toEqual(before);
      // Chromium measures skipped cards afresh after any print, which alone moves a phone's list by up to 14 px.
      expect(Math.abs((await top()) - place), `moved by print ${time}`).toBeLessThan(30);
    }
    // Back still goes to the page before, as printing leaves no step of its own.
    await page.goBack();
    await expect(page).toHaveURL(path);
    expect(problems).toEqual([]);
  });

  test("prints the first page's list whole before anything has been drawn on it, and leaves it as it was served", {
    tag: "@once",
  }, async ({ page, request }) => {
    const { html } = await published(request, path);
    const data = page.waitForResponse(/\/assets\/later-data-/);
    await page.goto(path);
    await ready(page);
    await (await data).finished();
    const first = await ids(cards(page));
    const before = await screen(page);
    // The cards are read some time after their file has come.
    let all: string[] = [];
    await expect
      .poll(async () => {
        all = printed(await page.pdf(A4));
        return all.length;
      })
      .toBeGreaterThan(CARDS_IN_HTML);
    expect(all).toEqual([...first, ...others(html)]);
    expect(await screen(page)).toEqual(before);
  });

  test("prints only what a filter leaves, over all of its pages and in the order chosen", {
    tag: "@once",
  }, async ({ page }) => {
    const model = (id: string) => exportedModels().find(({ slug }) => `bag-${slug}` === id);
    await page.goto(path);
    await ready(page);
    const whole = await turned(page);
    // The smallest volume range that still takes a second page.
    const smallest = (id: string) => Math.min(...(model(id)?.builds ?? []).map((b) => b.capacityLitres ?? Infinity));
    const to = Math.ceil(whole.map(smallest).sort((a, b) => a - b)[CARDS_IN_HTML] ?? Number.NaN);
    test.skip(!Number.isFinite(to), "too few bags have a volume");
    await page.goto(`${path}/page/2?volume=0-${to}&sort=weight-desc`);
    await expect(status(page)).toContainText("Weight: heaviest first · Page 2 of");
    const order = await turned(page);
    expect(order.length).toBeGreaterThan(CARDS_IN_HTML);
    const before = await screen(page);
    expect(printed(await page.pdf(A4))).toEqual(order);
    expect(await screen(page)).toEqual(before);
  });

  for (const held of ["with data saver on", "while the other cards are on their way"]) {
    test(`${held}, prints the page on screen with links to the rest, and asks for no cards`, {
      tag: "@once",
    }, async ({ page }) => {
      const asked: string[] = [];
      page.on("request", (sent) => asked.push(new URL(sent.url()).pathname));
      const later = await holdLater(page);
      if (held.includes("saver"))
        await page.addInitScript(() =>
          Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } }),
        );
      await page.goto(path);
      await ready(page);
      if (held.includes("saver")) await expect(page.locator("[data-later-load]")).toBeVisible();
      else await later.asked;
      const files = () => asked.filter((asset) => asset.includes("/later-"));
      const before = { files: files(), screen: await screen(page) };
      expect(before.files).toHaveLength(held.includes("saver") ? 0 : 1);
      const pdf = await page.pdf(A4);
      expect(printed(pdf)).toEqual(before.screen.cards);
      expect(before.screen.cards).toHaveLength(CARDS_IN_HTML);
      expect(printedLinks(pdf)).toContain(`${path}/page/2`);
      expect({ files: files(), screen: await screen(page) }).toEqual(before);
    });
  }
});

test.describe("a reader below the list stays there", () => {
  /** Runs `change` with the fabric section's heading mid-screen, then checks each frame that follows. */
  const stays = async (page: Page, change: () => Promise<void>): Promise<void> => {
    const heading = page.locator("#fabric h2");
    const top = () =>
      heading.evaluate(
        (el) =>
          new Promise<number>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done(el.getBoundingClientRect().top))),
          ),
      );
    await heading.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    let before = Number.NaN;
    await expect
      .poll(async () => {
        const was = before;
        before = await top();
        return before === was;
      })
      .toBe(true);
    await change();
    for (let i = 0; i < 12; i++) expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  };

  test("when a filter that waited for the cards shortens it", { tag: "@light" }, async ({ page }) => {
    const later = await holdLater(page);
    await page.goto("/backpacks?build=packable");
    await ready(page);
    await later.asked;
    await expect(cards(page)).toHaveCount(CARDS_IN_HTML);
    await stays(page, async () => {
      later.answer("file");
      await expect(status(page)).toHaveText(/^\d+ of \d+ backpacks/);
    });
    expect(await page.locator(".cards > .card:not([hidden])").count()).toBeLessThan(CARDS_IN_HTML);
  });

  test("when its cards could not load, in a browser without scroll anchoring", { tag: "@light" }, async ({ page }) => {
    await page.addInitScript(() => {
      const none = new CSSStyleSheet();
      none.replaceSync("html{overflow-anchor:none!important}");
      document.adoptedStyleSheets = [none];
    });
    const later = await holdLater(page);
    await page.goto("/backpacks");
    await ready(page);
    await later.asked;
    await stays(page, async () => {
      later.answer("fail");
      await expect(page.locator("[data-later-load]")).toBeVisible();
    });
  });
});

test("the scale note follows the drawings on numbered pages", async ({ page }) => {
  const listed = exportedModels().filter(isBackpack);
  const order = backpacksByWeight();
  const pages = Math.ceil(order.length / CARDS_IN_HTML);
  await page.goto("/backpacks");
  await checkScaleNote(page, listed);
  for (const n of [...Array.from({ length: pages - 1 }, (_, i) => i + 2), 1]) {
    await pageLink(page, n).click();
    await expect(page.locator(`#${order[(n - 1) * CARDS_IN_HTML]}.card`)).toBeVisible();
    await checkScaleNote(page, listed);
  }
  await page.goto("/backpacks/page/2");
  await checkScaleNote(page, listed);
});

test.describe("the chart of a numbered list", () => {
  let pages = 0;
  test.beforeEach(async ({ request }) => {
    const { count } = await published(request, "/backpacks");
    test.skip(count <= CARDS_IN_HTML, "/backpacks is a single page");
    pages = Math.ceil(count / CARDS_IN_HTML);
  });
  const chart = (page: Page): Locator => page.locator("#map .chart");
  const chartLink = (page: Page): Locator => page.getByRole("link", { name: "Chart on page 1", exact: true });

  test("is on /backpacks and on no later page, and each page keeps its own address in search", async ({ request }) => {
    const sitemap = await (await request.get("/sitemap.xml")).text();
    for (let n = 1; n <= pages; n++) {
      const path = n === 1 ? "/backpacks" : `/backpacks/page/${n}`;
      const { html } = await published(request, path);
      const section = /<section id="map".*?<\/section>/s.exec(html)?.[0] ?? "";
      expect(section, path).toContain("Weight against volume (all backpacks)");
      expect(section.includes("<svg"), path).toBe(n === 1);
      expect(section.includes('href="/backpacks#map"'), path).toBe(n > 1);
      expect(html, path).toContain(`<link rel="canonical" href="https://carryjournal.com${path}">`);
      expect(sitemap, path).toContain(`<loc>https://carryjournal.com${path}</loc>`);
    }
  });

  test("shows after page 2, page 1 in place and the link, and Back returns", async ({ page }) => {
    await page.goto("/backpacks/page/2");
    await ready(page);
    await pageLink(page, 1).click();
    await expect(page).toHaveURL("/backpacks");
    await expect(chart(page)).toHaveCount(0);
    await chartLink(page).click();
    await expect(page).toHaveURL("/backpacks#map");
    await expect(chart(page)).toBeInViewport();
    await ready(page);
    await expect(chart(page)).toBeInViewport();
    await page.goBack();
    await page.goBack();
    await expect(page).toHaveURL("/backpacks/page/2");
    await expect(page.locator("[data-count]")).toContainText("Page 2 of");
  });

  test("stays when page 2 opens in place, and gives way to the link on a reload", async ({ page }) => {
    await page.goto("/backpacks");
    await ready(page);
    await pageLink(page, 2).click();
    await expect(page).toHaveURL("/backpacks/page/2");
    await expect(chart(page)).toHaveCount(1);
    await expect(chartLink(page)).toHaveCount(0);
    await page.reload();
    await ready(page);
    await expect(chart(page)).toHaveCount(0);
    await expect(chartLink(page)).toBeVisible();
  });

  test("opens in a new tab from a modified click", async ({ page, context }) => {
    await page.goto("/backpacks/page/2");
    await ready(page);
    await pageLink(page, 1).click();
    await expect(page).toHaveURL("/backpacks");
    const opened = context.waitForEvent("page");
    await chartLink(page).click({ modifiers: ["ControlOrMeta"] });
    const tab = await opened;
    await expect(tab).toHaveURL("/backpacks#map");
    await expect(chart(tab)).toHaveCount(1);
    await expect(page).toHaveURL("/backpacks");
  });

  test("leaves its link and heading on a printed page 2", async ({ page }) => {
    await page.goto("/backpacks/page/2");
    await page.emulateMedia({ media: "print" });
    await expect(page.locator("#mapH")).toBeVisible();
    await expect(chartLink(page)).toBeVisible();
  });

  test.describe("without scripts", () => {
    test.use({ javaScriptEnabled: false });
    test("is one plain link away from the jump list and an old #map address", async ({ page }) => {
      await page.goto("/backpacks/page/2#map");
      await expect(chartLink(page)).toBeInViewport();
      await page.goto("/backpacks/page/2");
      await page.locator(".jump-sections").getByRole("link", { name: "Chart", exact: true }).click();
      await expect(chartLink(page)).toBeInViewport();
      await chartLink(page).click();
      await expect(page).toHaveURL("/backpacks#map");
      await expect(chart(page)).toBeInViewport();
    });
  });
});
