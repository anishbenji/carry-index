import { readFileSync } from "node:fs";
import { join } from "node:path";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { compressed } from "../../packages/checks/src/route-budgets.ts";
import type { LargeSite } from "../large-list-site.ts";
import { buildLargeSite } from "../large-list-site.ts";

test.describe.configure({ mode: "default", timeout: 120000 });
const once = { tag: "@once" };
const cards = ".cards > .card:visible";
const status = (page: Page) => page.locator("[data-count]");
const link = (page: Page, n: number) => page.locator("[data-pages]").getByText(`Page ${n}`, { exact: true });
const ids = (page: Page) => page.locator(cards).evaluateAll((all) => all.map((el) => el.id));
const ready = (page: Page) => expect(page.locator("[data-facets][data-ready]")).toBeVisible();
const sorted = (all: Iterable<string>) => [...all].sort((a, b) => a.localeCompare(b));
/** The heavy end of each shown card, which "heaviest first" orders by. */
const heaviest = (page: Page) =>
  page
    .locator(cards)
    .evaluateAll((all) =>
      all.map((el) => Number(el.getAttribute("data-weight-max") ?? el.getAttribute("data-weight-g"))),
    );

const sites = new Map<number, LargeSite>();
const site = (count: 23 | 40): LargeSite => {
  const built = sites.get(count) ?? buildLargeSite(count, "slings");
  sites.set(count, built);
  return built;
};
test.afterAll(() => {
  for (const built of sites.values()) built.remove();
});
/** The bags whose cards each page's HTML holds. */
const split = (count: 23 | 40) =>
  ["slings.html", "slings/page/2.html"].map((path) =>
    [...readFileSync(join(site(count).client, path), "utf8").matchAll(/<li class="card" id="([^"]+)"/g)].map(
      (found) => found[1] ?? "",
    ),
  );

for (const count of [23, 40] as const) {
  test(`${count} slings without scripts: every bag, the comparison and the limits`, once, async ({ page }) => {
    const { client, serve } = site(count);
    expect((readFileSync(join(client, "_headers"), "utf8").match(/^[^#\s].*/gm) ?? []).length).toBeLessThanOrEqual(100);
    await serve(page, { blockScripts: true });
    const all: string[] = [];
    for (const [path, shown] of [
      ["/slings", 20],
      ["/slings/page/2", count - 20],
      ["/slings/compare", 0],
    ] as const) {
      const html = readFileSync(join(client, `${path}.html`), "utf8");
      const bytes = compressed(html);
      const fold = compressed(html.split(shown ? '<ol class="cards"' : '<section id="table"')[0] ?? "");
      console.log(count, path, bytes, "above the cards", fold);
      expect(Math.max(bytes.gzip, bytes.brotli)).toBeLessThanOrEqual(39_999);
      expect(Math.max(fold.gzip, fold.brotli)).toBeLessThanOrEqual(14_000);
      await page.goto(`${path}?type=crossbody`);
      await expect(page.locator("[data-facets]")).toBeHidden();
      await expect(page.locator(cards)).toHaveCount(shown);
      all.push(...(await ids(page)));
      if (shown) await expect(page.locator("[data-pages] a")).toHaveCount(3);
      else {
        await expect(page.locator("#table tbody tr[data-model]")).toHaveCount(count);
        await expect(page.locator('main a[href="/slings"]').first()).toBeVisible();
      }
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"])
        .analyze();
      expect(violations.map(({ id, nodes }) => `${path} ${id}: ${nodes[0]?.html}`)).toEqual([]);
    }
    expect(new Set(all).size).toBe(count);
  });

  test(`${count} slings: the old crossbody address shows every page's crossbodies`, once, async ({ page }) => {
    await site(count).serve(page);
    await page.goto("/slings#type=crossbody");
    await expect(page).toHaveURL("/slings?type=crossbody");
    await expect(status(page)).toContainText(` of ${count} bags`);
    // The last synthetic bag is a crossbody, and the heaviest, so page 1's HTML does not hold it.
    await expect(page.locator(`#bag-synthetic-pack-${count}`)).toBeVisible();
    await expect(page.locator("h1")).toHaveText("Slings and crossbodies");
    await ready(page);
    await page.getByRole("button", { name: "Filter and sort", exact: true }).click();
    await expect(page.getByLabel("Type", { exact: true })).toHaveValue("crossbody");
    await page.reload();
    await expect(page.locator(`#bag-synthetic-pack-${count}`)).toBeVisible();
  });

  test(`${count} slings sort by weight over every page`, once, async ({ page }) => {
    await site(count).serve(page);
    await page.goto("/slings/page/2");
    await expect(page.locator(cards)).toHaveCount(count - 20);
    await ready(page);
    await page.getByRole("button", { name: "Filter and sort", exact: true }).click();
    await page.selectOption("#cj-sort", "weight-desc");
    await expect(page).toHaveURL("/slings?sort=weight-desc");
    await expect(page.locator(cards)).toHaveCount(20);
    const [first, order] = [await ids(page), await heaviest(page)];
    await link(page, 2).click();
    await expect(page).toHaveURL("/slings/page/2?sort=weight-desc");
    await expect(page.locator(cards)).toHaveCount(count - 20);
    order.push(...(await heaviest(page)));
    expect(order).toEqual([...order].sort((a, b) => b - a));
    expect(sorted([...first, ...(await ids(page))])).toEqual(sorted(split(count).flat()));
  });
}

test("an old link to a bag on page 2 opens that page at the bag", once, async ({ page }) => {
  await site(23).serve(page);
  const id = split(23)[1]?.[1] ?? "";
  expect(id).toMatch(/^bag-/);
  await page.goto(`/slings#${id}`);
  await expect(page).toHaveURL(`/slings/page/2#${id}`);
  await expect(page.locator(`#${id}.card h3`)).toBeInViewport();
});

for (const file of ["index", "data"] as const) {
  test(`failed ${file} keeps the cards and address, and Try again opens the page`, once, async ({ page }) => {
    const wire = await site(23).serve(page);
    wire.answer(file, "fail");
    await page.goto("/slings");
    await ready(page);
    const first = await ids(page);
    await link(page, 2).click();
    await expect(status(page)).toContainText("3 bags didn’t load");
    await expect(page).toHaveURL("/slings");
    expect(await ids(page)).toEqual(first);
    wire.answer(file, "file");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page).toHaveURL("/slings/page/2");
    await expect(page.locator(cards)).toHaveCount(3);
  });
}

test(
  "a numbered combined list does not put the one-page steps back in the backpacks script",
  once,
  async ({ request }) => {
    const script = (html: string) => /\/assets\/large-list-[\w-]+\.js/.exec(html)?.[0] ?? "";
    const published = await request.get(script(await (await request.get("/backpacks")).text()));
    const { client } = site(23);
    const own = script(readFileSync(join(client, "backpacks.html"), "utf8"));
    // Only a one-page list fills its short cards in from a document of their own.
    expect(await published.text()).not.toContain("createHTMLDocument");
    expect(readFileSync(join(client, own), "utf8")).not.toContain("createHTMLDocument");
  },
);

test("the chart is on page 1 only, and its link from page 2 lands on it", once, async ({ page }) => {
  await site(23).serve(page);
  await page.goto("/slings/page/2");
  await ready(page);
  await expect(page.locator("#map .chart")).toHaveCount(0);
  await link(page, 1).click();
  await expect(page).toHaveURL("/slings");
  await page.getByRole("link", { name: "Chart on page 1", exact: true }).click();
  await expect(page).toHaveURL("/slings#map");
  await expect(page.locator("#map .chart")).toBeInViewport();
  await expect(page.locator("#map .chart .dot").first()).toBeAttached();
  await expect(page.locator("#vplot")).toHaveCount(0);
});

test("a failed script leaves working links to page 2 and the comparison", once, async ({ page }) => {
  const wire = await site(23).serve(page);
  wire.answer("script", "fail");
  await page.goto("/slings");
  await link(page, 2).click();
  await expect(page).toHaveURL("/slings/page/2");
  await expect(page.locator(cards)).toHaveCount(3);
  await page.locator('[data-pages] a[href="/slings/compare"]').click();
  await expect(page.locator("#table tbody tr[data-model]")).toHaveCount(23);
});

test("the comparison page sorts its whole table", once, async ({ page }) => {
  await site(23).serve(page);
  await page.goto("/slings/compare");
  const rows = page.locator("#table tbody tr[data-model]");
  await page.locator("#table").scrollIntoViewIfNeeded();
  const head = page.locator("#table thead button", { hasText: "Weight" }).first();
  const order = () => rows.evaluateAll((all) => all.map((el) => el.getAttribute("data-model")));
  // The page arrives lightest first.
  await expect(head.locator("..")).toHaveAttribute("aria-sort", "ascending");
  const up = await order();
  expect(up).toHaveLength(23);
  await head.click();
  await expect(head.locator("..")).toHaveAttribute("aria-sort", "descending");
  const down = await order();
  expect(sorted(down.map(String))).toEqual(sorted(up.map(String)));
  // Every row takes part: the last synthetic bag is the heaviest of all.
  expect(down[0]).toBe("synthetic-pack-23");
});

test("page 2 prints its own cards and the way to the chart", once, async ({ page }) => {
  await site(23).serve(page);
  await page.goto("/slings/page/2");
  await ready(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(cards)).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Chart on page 1", exact: true })).toBeVisible();
  await expect(page.locator("#mapH")).toBeVisible();
});

test("the numbered pages have no sideways scroll at phone and desktop widths", once, async ({ page }, info) => {
  await site(23).serve(page);
  for (const width of [390, 1280])
    for (const [name, path] of [
      ["list", "/slings"],
      ["page-2", "/slings/page/2"],
      ["compare", "/slings/compare"],
    ] as const) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      await info.attach(`${name}-${width}`, {
        body: await page.screenshot({ fullPage: name !== "list" }),
        contentType: "image/png",
      });
    }
});
