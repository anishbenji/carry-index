import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { cardPages, gotoReady, listCount, watch } from "./ready.ts";

/** Each fabric's page, written out: its address, the filter link it answers for, and its heading. */
const PAGES = [
  ["/backpacks/uhmwpe", "uhmwpe", "UHMWPE backpacks"],
  ["/backpacks/nylon", "nylon", "Nylon backpacks"],
  ["/backpacks/x-pac", "x-pac", "X-Pac backpacks"],
  ["/backpacks/canvas", "canvas", "Canvas backpacks"],
  ["/backpacks/ecopak", "ecopak", "ECOPAK backpacks"],
] as const;
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];

/** What a page of a list shows: each bag's card, and each of its versions. A bag with one version names it on the card. */
const shown = (page: Page) =>
  page
    .locator("#packs .card[data-model]:not([hidden])")
    .evaluateAll((cards) =>
      cards.map((card) => [
        card.id,
        ...[card, ...card.querySelectorAll("*")]
          .filter((el) => el.matches("[data-version]:not([hidden])"))
          .map((el) => el.getAttribute("data-version")),
      ]),
    );
const status = (page: Page) => page.locator("[data-count]");
/** The first page's whole heading: a list in numbered pages says which one it is. */
const heading = async (page: Page, path: string, title: string) =>
  (await listCount(page.request, path)) > 20 ? `${title} · Page 1` : title;

/** The lines each "X-Pac" in the page's own text takes, headings and bag names left out. */
const xPacLines = (page: Page) =>
  page.locator(".bhero .thin, #fabric p, .range-note p, #table tbody td:nth-of-type(1)").evaluateAll((parts) =>
    parts.flatMap((part) => {
      const lines: number[] = [];
      const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const text = texts.currentNode.textContent ?? "";
        for (let at = text.indexOf("X-Pac"); at >= 0; at = text.indexOf("X-Pac", at + 1)) {
          const range = document.createRange();
          range.setStart(texts.currentNode, at);
          range.setEnd(texts.currentNode, at + 5);
          lines.push(new Set([...range.getClientRects()].map(({ top }) => top)).size);
        }
      }
      return lines;
    }),
  );

/** What the list open in `page` shows on all of its pages, turning each in place. */
async function everyPage(page: Page, count: number) {
  const all = await shown(page);
  for (let n = 2; n <= Math.ceil(count / 20); n++) {
    await page.locator("[data-pages]").getByText(`Page ${n}`, { exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/page/${n}(?:\\?|$)`));
    await expect.poll(async () => (await shown(page))[0]?.[0]).not.toBe(all.at(-20)?.[0]);
    all.push(...(await shown(page)));
  }
  return all;
}

for (const [path, , title] of PAGES)
  test(`${path} works with the controls on, has no accessibility fault and fits the screen`, async ({ page }) => {
    const problems = await watch(page);
    await gotoReady(page, path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(await heading(page, path, title));
    if (path === "/backpacks/x-pac") {
      await page.locator("#table").scrollIntoViewIfNeeded();
      const lines = await xPacLines(page);
      expect(lines.length).toBeGreaterThan(4);
      expect(new Set(lines)).toEqual(new Set([1]));
    }
    expect((await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(problems).toEqual([]);
  });

test("each fabric page lists what its filter link shows, with and without scripts", { tag: "@once" }, async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  const noScripts = await browser.newContext({ baseURL: baseURL ?? "", javaScriptEnabled: false });
  const plain = await noScripts.newPage();
  for (const [path, fabric] of PAGES) {
    const count = await listCount(page.request, path);
    await page.goto(`/backpacks?fabric=${fabric}`);
    await expect(status(page), path).toHaveText(new RegExp(`^${count} of `));
    const filtered = await everyPage(page, count);
    expect(filtered, path).toHaveLength(count);

    await gotoReady(page, path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    expect(await everyPage(page, count), path).toEqual(filtered);

    const parts = [];
    for (const part of await cardPages(page.request, path)) {
      await plain.goto(part);
      parts.push(...(await shown(plain)));
    }
    expect(parts, `${path} without scripts`).toEqual(filtered);
    await plain.goto(path);
    await plain.getByRole("link", { name: "all backpacks", exact: true }).click();
    await expect(plain).toHaveURL("/backpacks");
  }
  await noScripts.close();
});

test("each fabric page keeps its filter's order under every sort", { tag: "@once" }, async ({ page }) => {
  test.setTimeout(120_000);
  /** The bags in order under each sort `path` offers. */
  const orders = async (path: string, count: number) => {
    await gotoReady(page, path);
    await expect(page.locator("[data-facets][data-ready]")).toBeVisible();
    const sorts = await page
      .locator("#cj-sort option")
      .evaluateAll((all) =>
        all.map((option) => [(option as HTMLOptionElement).value, option.textContent ?? ""] as const),
      );
    const found: Record<string, unknown[]> = {};
    for (const [value, label] of sorts) {
      const query = new URL(page.url()).searchParams;
      query.set("sort", value || "maker-asc");
      await page.goto(`${path.split("?")[0]}?${query}`);
      if (value !== "weight-asc") await expect(status(page), `${path} ${label}`).toContainText(label);
      found[label] = (await everyPage(page, count)).map(([id]) => id);
    }
    return found;
  };
  for (const [path, fabric] of PAGES) {
    const count = await listCount(page.request, path);
    const own = await orders(path, count);
    expect(Object.keys(own).length, path).toBeGreaterThanOrEqual(7);
    expect(await orders(`/backpacks?fabric=${fabric}`, count), path).toMatchObject(own);
  }
});

test("the backpacks page links every fabric page, and each links back", { tag: "@once" }, async ({ page }) => {
  await page.goto("/backpacks");
  const links = page.locator(".bhero .thin a");
  expect(await links.evaluateAll((all) => all.map((a) => a.getAttribute("href")))).toEqual(PAGES.map(([path]) => path));
  for (const [i, [path, , title]] of PAGES.entries()) {
    await links.nth(i).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(await heading(page, path, title));
    await page.getByRole("link", { name: "all backpacks", exact: true }).click();
    await expect(page).toHaveURL("/backpacks");
  }
});

test("a shared sort opens on the nylon list's second page, and a bag link opens the page its bag is on", {
  tag: "@once",
}, async ({ page }) => {
  const path = "/backpacks/nylon";
  const count = await listCount(page.request, path);
  await gotoReady(page, `${path}/page/2`);
  const lightest = await shown(page);
  expect(lightest).toHaveLength(Math.min(count - 20, 20));

  await page.goto(`${path}/page/2?sort=weight-desc`);
  await expect.poll(async () => (await shown(page))[0]).not.toEqual(lightest[0]);
  await expect(page).toHaveURL(`${path}/page/2?sort=weight-desc`);
  const heaviest = await shown(page);
  expect(heaviest).toHaveLength(lightest.length);
  await gotoReady(page, path);
  const [unsorted] = await shown(page);
  await page.goto(`${path}?sort=weight-desc`);
  await expect.poll(async () => (await shown(page))[0]).not.toEqual(unsorted);
  const first = await shown(page);
  expect(new Set([...first, ...heaviest].map(([id]) => id)).size).toBe(first.length + heaviest.length);

  const [last = ""] = lightest.at(-1) ?? [];
  await page.goto(`${path}#${last}`);
  await expect(page).toHaveURL(`${path}/page/2#${last}`);
  await expect(page.locator(`#${last}[data-model]`)).toBeInViewport();
});
