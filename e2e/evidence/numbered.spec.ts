import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { compressed } from "../../packages/checks/src/route-budgets.ts";
import type { LargeSite } from "../large-list-site.ts";
import { buildLargeSite } from "../large-list-site.ts";

test.describe.configure({ mode: "default", timeout: 120000 });
const once = { tag: "@once" };
const cards = ".cards > .card";
const ready = (page: Page) => expect(page.locator("[data-facets][data-ready]")).toBeVisible();
const link = (page: Page, n: number) => page.locator("[data-pages]").getByText(`Page ${n}`, { exact: true });
let site: LargeSite;
test.beforeAll(() => {
  site = buildLargeSite(61);
});
test.afterAll(() => site.remove());

// Each side of a page boundary: 21 bags start the second page and 41 the third; 40 fill two exactly.
for (const count of [21, 40, 41, 61] as const) {
  test(`${count} backpacks without scripts, both lists and every fragment`, once, async ({ page }) => {
    const built = count === 61 ? site : buildLargeSite(count);
    try {
      const headers = readFileSync(join(built.client, "_headers"), "utf8").match(/^[^#\s].*/gm) ?? [];
      console.log(count, "header rules", headers.length);
      expect(headers.length).toBeLessThanOrEqual(100);
      await built.serve(page, { blockScripts: true });
      for (const base of ["/backpacks", "/backpacks/uhmwpe"]) {
        const all = new Set<string>();
        let ids: string[] = [];
        const pages = Math.ceil(count / 20);
        expect(existsSync(join(built.client, `${base}/page/${pages + 1}.html`))).toBe(false);
        for (let n = 1; n <= pages + 1; n++) {
          const path = base + (n === 1 ? "" : n > pages ? "/compare" : `/page/${n}`);
          const html = readFileSync(join(built.client, `${path}.html`), "utf8");
          const bytes = compressed(html);
          console.log(count, path, bytes);
          expect(Math.max(bytes.gzip, bytes.brotli)).toBeLessThanOrEqual(39999);
          const fold = compressed(html.split(n > pages ? '<section id="table"' : '<ol class="cards"')[0] ?? "");
          expect(Math.max(fold.gzip, fold.brotli)).toBeLessThanOrEqual(14000);
          await page.goto(`${path}?maker=example-maker-a&build=structured`);
          await expect(page.locator("[data-facets]")).toBeHidden();
          if (n > pages) {
            await expect(page.locator(".table-scroll tbody tr[data-model]")).toHaveCount(count);
            break;
          }
          const here = await page.locator(cards).evaluateAll((els) => els.map((el) => el.id));
          expect(here.length).toBe(Math.min(20, count - 20 * (n - 1)));
          for (const id of here) all.add(id);
          const away = await page.locator("[data-other] li").evaluateAll((els) =>
            els.map((el) => {
              if (el.querySelector("a")?.getAttribute("href") !== `/bags/${el.id.slice(4)}`) throw new Error(el.id);
              return el.id;
            }),
          );
          if (n === 1) ids = [...here, ...away];
          expect([...here, ...away].sort((a, b) => a.localeCompare(b))).toEqual(
            [...ids].sort((a, b) => a.localeCompare(b)),
          );
          await expect(page.locator("[data-pages] a")).toHaveCount(pages + 1);
          await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
            "href",
            n === 1 ? /^https:\/\/carryjournal.com\/backpacks(\/uhmwpe)?$/ : `https://carryjournal.com${path}`,
          );
        }
        expect(all.size).toBe(count);
      }
    } finally {
      if (count !== 61) built.remove();
    }
  });
}

for (const file of ["index", "data"] as const) {
  test(`latest page wins while ${file} waits, Back restores the first`, once, async ({ page }) => {
    const wire = await site.serve(page);
    wire.hold(file);
    await page.goto("/backpacks");
    await ready(page);
    const first = await page.locator(cards).first().getAttribute("id");
    await link(page, 2).click();
    await link(page, 4).click();
    await expect(page).toHaveURL(/\/backpacks$/);
    await expect(page.locator("[data-count]")).toHaveText("Loading…");
    wire.release();
    await expect(page).toHaveURL(/page\/4$/);
    await expect(page.locator(cards)).toHaveCount(1);
    await expect(page.locator("#packsH")).toBeFocused();
    await page.goBack();
    await expect(page.locator(cards).first()).toHaveAttribute("id", first ?? "");
    expect(wire.asked.filter((x) => x === "index" || x === "data")).toEqual(["index", "data"]);
  });
  test(`failed ${file} leaves cards and retries the wanted page`, once, async ({ page }) => {
    const wire = await site.serve(page);
    wire.answer(file, "fail");
    await page.goto("/backpacks/uhmwpe");
    await ready(page);
    await link(page, 3).click();
    await expect(page.locator(cards)).toHaveCount(20);
    await expect(page).toHaveURL(/uhmwpe$/);
    wire.answer(file, "file");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page).toHaveURL(/uhmwpe\/page\/3$/);
  });
}

test("a held or failed script leaves working links", once, async ({ page }) => {
  const wire = await site.serve(page);
  wire.hold("script");
  await page.goto("/backpacks", { waitUntil: "domcontentloaded" });
  await expect(link(page, 3)).toBeVisible();
  wire.answer("script", "fail");
  wire.release();
  await link(page, 3).click();
  await expect(page).toHaveURL(/page\/3$/);
  await expect(page.locator(cards)).toHaveCount(20);
  await expect(page.locator("[data-other] a")).toHaveCount(41);
});

test("data saver waits, sort then filter draws only matches", once, async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true } }));
  const wire = await site.serve(page);
  wire.hold("data");
  await page.goto("/backpacks/page/2");
  await ready(page);
  await page.locator("[data-facets-open]").click();
  expect(wire.asked.filter((x) => !x.startsWith("/"))).toEqual(["script"]);
  await page.locator("#cj-sort").focus();
  await page.selectOption("#cj-sort", "weight-desc");
  await expect(page.locator("[data-count]")).toHaveText("Sorting…");
  await page.locator('[data-volume="20-24"]').click();
  await expect(page.locator("[data-count]")).toHaveText("Filtering…");
  wire.release();
  await expect(page).toHaveURL(/backpacks\?volume=20-24&sort=weight-desc$/);
  // A filtered list sorts by the lightest version that matches, so a bag's other versions do not count. The band ends
  // just before 25 L, and a version matches when any part of its reported range is inside it.
  const weights = await page.locator(cards).evaluateAll((els) =>
    els.map((el) => {
      const versions = (el.getAttribute("data-figures")?.split(";") ?? []).map((version): [string, number] => {
        const [slug = "", grams] = version.split("|");
        return [slug, Number(grams)];
      });
      if (versions.length === 0) return Number(el.getAttribute("data-weight-g"));
      const inBand = ([slug]: [string, number]) => {
        const pane = el.querySelector(`.bp:has(> .more a[href$="#v-${slug}"])`)?.getAttribute("data-bp");
        const label = el.querySelector(`.bsw input[value="${pane}"]`)?.closest<HTMLElement>("[data-vol]");
        const sizes = label?.dataset.vol?.split(",") ?? [];
        return sizes.some((size) => {
          const ends = size.split("-").map(Number);
          return Math.max(...ends) >= 20 && Math.min(...ends) < 25;
        });
      };
      return Math.min(...versions.filter(inBand).map(([, grams]) => grams));
    }),
  );
  expect(weights.length).toBeGreaterThan(0);
  expect(weights.length).toBeLessThanOrEqual(20);
  expect(weights).toEqual([...weights].sort((a, b) => b - a));
});

test("an old fragment moves to its card and clears a conflicting filter", once, async ({ page }) => {
  await site.serve(page);
  await page.goto("/backpacks/page/4");
  const id = await page.locator(cards).first().getAttribute("id");
  await page.goto(`/backpacks?volume=0-0#${id}`);
  await expect(page.locator(`.cards #${id}`)).toBeVisible();
  await expect(page.locator("[data-count]")).toContainText("Filters cleared");
  await expect(page).toHaveURL(/page\/4#bag-/);
});

test("a removed build offers Reload at the wanted address", once, async ({ page }) => {
  const wire = await site.serve(page);
  wire.answer("data", 404);
  await page.goto("/backpacks");
  await ready(page);
  await link(page, 3).click();
  await expect(page).toHaveURL(/backpacks$/);
  wire.answer("data", "file");
  await page.getByRole("button", { name: "Reload" }).click();
  await expect(page).toHaveURL(/page\/3$/);
  await expect(page.locator(cards)).toHaveCount(20);
});

test("Back while data waits cancels the pending page", once, async ({ page }) => {
  const wire = await site.serve(page);
  wire.hold("data");
  await page.goto("/backpacks");
  await ready(page);
  await page.evaluate(() => history.pushState(null, "", "#packs"));
  await link(page, 3).click();
  await page.goBack();
  wire.release();
  await expect(page.locator("[data-count]")).toContainText("Page 1 of 4");
  await expect(page).toHaveURL(/backpacks$/);
  await expect(link(page, 1)).toHaveAttribute("aria-current", "page");
});

test("after ten seconds retry shares the original download", once, async ({ page }) => {
  const wire = await site.serve(page);
  wire.hold("data");
  await page.clock.install();
  await page.goto("/backpacks");
  await ready(page);
  await link(page, 4).click();
  await expect.poll(() => wire.asked.includes("data")).toBe(true);
  await page.clock.fastForward(10001);
  await page.getByRole("button", { name: "Try again" }).click();
  wire.release();
  await expect(page.locator(cards)).toHaveCount(1);
  expect(wire.asked.filter((x) => x === "data")).toHaveLength(1);
});

test("mismatched index from a different build cannot replace the current list", once, async ({ page }) => {
  await site.serve(page);
  await page.route("**/later-index-*.json", (route) => route.fulfill({ json: { build: "00000000", rows: [] } }));
  await page.goto("/backpacks");
  await ready(page);
  await link(page, 4).click();
  await expect(page.getByRole("button", { name: "Reload" })).toBeVisible();
  await expect(page.locator(cards)).toHaveCount(20);
  await expect(page).toHaveURL(/backpacks$/);
});

test("the pager starts without a second list even before the index arrives", once, async ({ page }) => {
  const wire = await site.serve(page);
  wire.hold("index");
  await page.goto("/backpacks/page/2");
  await ready(page);
  await expect(page.locator("[data-other]")).toBeHidden();
  const current = link(page, 2);
  await expect(current).toHaveAttribute("aria-current", "page");
  expect(await current.evaluate((el) => getComputedStyle(el).fontWeight)).not.toBe(
    await link(page, 1).evaluate((el) => getComputedStyle(el).fontWeight),
  );
  wire.release();
});

test("a failed old fragment still links directly to the bag", once, async ({ page }) => {
  const wire = await site.serve(page);
  wire.answer("data", "fail");
  await page.goto("/backpacks/page/4");
  const id = await page.locator(cards).first().getAttribute("id");
  await page.goto(`/backpacks#${id}`);
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.locator(`.dir-count a[href="/bags/${id?.slice(4)}"]`)).toBeVisible();
  await expect(page.locator("[data-other]")).toBeHidden();
});

test("reset follows a later maker's named bag back to its numbered page", once, async ({ page }) => {
  await site.serve(page);
  await page.goto("/backpacks/page/3");
  const later = page.locator('.cards .card[id^="bag-synthetic-pack-"]').first();
  const id = await later.getAttribute("id");
  const maker = (await later.getAttribute("data-t"))
    ?.split(" ")
    .find((t) => t.startsWith("m"))
    ?.slice(1);
  expect(maker).toBeTruthy();
  await page.goto(`/backpacks?maker=${maker},stale&build=unknown#${id}`);
  await expect(page.locator("[data-count]")).toContainText(" of 61 backpacks");
  await expect(page.locator(`.cards #${id}`)).toBeVisible();
  await page.locator("[data-facets-open]").click();
  await expect(page.getByRole("group", { name: "Maker", exact: true }).locator("[aria-pressed=true]")).toHaveCount(1);
  await page.getByRole("button", { name: "Reset filters" }).press("Enter");
  await expect(page).toHaveURL(new RegExp(`/backpacks/page/3#${id}$`));
  await expect(page.locator(`.cards #${id}`)).toBeVisible();
});
