import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { combinedListings } from "../apps/web/src/directory.ts";
import { CARDS_IN_HTML, MAX_ON_PAGE } from "../apps/web/src/routes.ts";
import { exportedModels } from "./drawing-catalogue.ts";
import { laterCardsIn, paged, watch } from "./ready.ts";

// The published lists, as the real site builds them: a list of more than CARDS_IN_HTML bags holds the rest as
// top rows that its script fills in, with a second page and a comparison for readers without scripts (ADR-0056, D398).
// Past MAX_ON_PAGE bags each numbered page holds CARDS_IN_HTML full cards and links the others, and the comparison has
// a page of its own. A combined list (ADR-0060) does so past CARDS_IN_HTML. `e2e/evidence/` checks the same on a synthetic site of 30 to 61 bags.
const LISTS = ["/backpacks", "/backpacks/uhmwpe", ...combinedListings(exportedModels()).map(({ path }) => path)];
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
    let numbered = false;
    test.beforeEach(async ({ request }) => {
      let html: string;
      ({ html, count } = await published(request, path));
      test.skip(count <= CARDS_IN_HTML, `${path} lists 20 bags or fewer`);
      later = others(html);
      numbered = await paged(request, path);
    });
    const split = () => numbered;

    test(`every later bag on ${path} becomes a full card in its place, from the list's own files`, async ({ page }) => {
      const problems = await watch(page);
      const asked: string[] = [];
      page.on("request", (sent) => asked.push(new URL(sent.url()).pathname));
      await page.goto(path);
      const order = await ids(cards(page));
      if (split()) {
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
      } else {
        expect(order).toHaveLength(count);
        await laterCardsIn(page);
        expect(await ids(full(page))).toEqual(order);
      }
      const fit = full(page).last().locator(".af");
      await fit.scrollIntoViewIfNeeded();
      await expect(fit).toContainText("Carry-on weight");
      const files = asked.flatMap((asset) => /^\/assets\/later-(index|data)-[0-9a-f]+\.json$/.exec(asset)?.[1] ?? []);
      expect(files.sort()).toEqual(["data", "index"]);
      expect(problems).toEqual([]);
    });

    test(`a shared ${path}/page/2 link opens the list at bag 21`, async ({ page }) => {
      await page.goto(`${path}/page/2`, { waitUntil: "commit" });
      await laterCardsIn(page);
      if (split()) {
        await expect(page).toHaveURL(`${path}/page/2`);
        await expect(full(page).first()).toHaveId(later[0] ?? "");
        return;
      }
      const first = full(page).nth(CARDS_IN_HTML);
      await expect(page).toHaveURL(`${path}#${await first.getAttribute("id")}`);
      await expect(first.locator("h3")).toBeInViewport();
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
        const rest = split() ? later : (await ids(cards(page))).slice(CARDS_IN_HTML);
        expect(rest.length).toBeGreaterThan(0);
        for (const id of rest) await expect(page.locator(`#${id} ${split() ? "" : "h3 "}a`)).toBeVisible();
        if (!split()) await expect(page.locator(".table-scroll tbody tr[data-model]")).toHaveCount(count);
        await page.getByRole("link", { name: /Page 2/ }).click();
        await expect(page).toHaveURL(`${path}/page/2`);
        const second = rest.slice(0, CARDS_IN_HTML);
        expect((await ids(full(page))).slice(0, second.length)).toEqual(second);
        await page.getByRole("link", { name: "Full comparison table" }).click();
        await expect(page).toHaveURL(`${path}/compare`);
        await expect(page.locator(".table-scroll tbody tr[data-model]")).toHaveCount(count);
      });
    });
  });
}

test("the scale note follows the drawings on numbered pages", async ({ page }) => {
  await page.goto("/backpacks/page/2");
  const note = page.getByText("The front and side drawings share one height scale", { exact: false });
  await expect(note).toBeVisible();
  await pageLink(page, 1).click();
  await expect(page.locator("#bag-fyro-levo-36l.card")).toBeVisible();
  await expect(note).toBeHidden();
  await page.reload();
  await expect(note).toBeHidden();
  await pageLink(page, 2).click();
  await expect(note).toBeVisible();
});

test.describe("the chart of a numbered list", () => {
  let pages = 0;
  test.beforeEach(async ({ request }) => {
    const { count } = await published(request, "/backpacks");
    test.skip(count <= MAX_ON_PAGE, "/backpacks is a single page");
    pages = Math.ceil(count / CARDS_IN_HTML);
  });
  const chart = (page: Page): Locator => page.locator("#map .chart");
  const chartLink = (page: Page): Locator => page.getByRole("link", { name: "Chart on page 1", exact: true });
  const ready = (page: Page) => expect(page.locator("[data-facets][data-ready]")).toBeVisible();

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
