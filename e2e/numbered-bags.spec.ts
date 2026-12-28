import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { ALL_BAGS, BAGS_ON_PAGES, BAGS_PAGES, bagsPageOf } from "./bags-pages.ts";
import { gotoReady, watch } from "./ready.ts";

const SECOND = "/bags/page/2";
const rows = (page: Page) => page.locator(".dir [data-model]:visible");
const count = (page: Page) => page.locator("[data-count]");
const toggle = (page: Page) => page.getByRole("button", { name: "Filter and sort", exact: true });
const pageLinks = (page: Page) => page.getByRole("navigation", { name: "Bag pages" });
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const top = (page: Page, id: string) =>
  page.locator(`section#${id}`).evaluate((section) => Math.abs(section.getBoundingClientRect().top));

test("a numbered page of /bags passes axe and has no sideways scroll, also with text at 200%", async ({ page }) => {
  const problems = await watch(page);
  await gotoReady(page, SECOND);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bags · Page 2");
  await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[1] ?? 0);
  await expect(count(page)).toHaveText(`${ALL_BAGS} bags`);
  await expect(pageLinks(page).getByRole("link", { name: "Page 2", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations.map(({ id }) => id)).toEqual([]);
  expect(await overflow(page)).toBe(0);
  await page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%"));
  expect(await overflow(page)).toBe(0);
  expect(problems).toEqual([]);
});

test("the page links look and sit as they do on /backpacks", { tag: "@light" }, async ({ page }) => {
  const look = () =>
    page.locator("[data-pages]").evaluate((nav) => {
      const of = (el: Element | null) => {
        if (!el) return undefined;
        const { fontSize, fontWeight, color, padding, textDecorationLine, margin, minHeight } = getComputedStyle(el);
        return { fontSize, fontWeight, color, padding, textDecorationLine, margin, minHeight };
      };
      const { gap, display, margin, padding, borderTopWidth } = getComputedStyle(nav);
      const [first, second] = [...nav.querySelectorAll("a")].map((link) => link.getBoundingClientRect());
      return {
        nav: { gap, display, margin, padding, borderTopWidth },
        own: of(nav.querySelector("[aria-current]")),
        other: of(nav.querySelector("a:not([aria-current])")),
        between: Math.round((second?.left ?? 0) - (first?.right ?? 0)),
      };
    });
  await page.goto("/backpacks");
  const wanted = await look();
  await page.goto("/bags");
  expect(await look()).toEqual(wanted);
});

test("filters from a numbered page cover every bag, keep focus, and Back returns to them", { tag: "@light" }, async ({
  page,
}) => {
  const problems = await watch(page);
  await gotoReady(page, SECOND);
  await toggle(page).focus();
  await page.keyboard.press("Enter");
  const pill = page.getByRole("group", { name: "Style" }).getByRole("button", { name: /^Travel pack \(\d+\)$/ });
  await pill.focus();
  await page.keyboard.press("Space");
  await expect(pill).toHaveAttribute("aria-pressed", "true");
  await expect(pill).toBeFocused();
  await expect(page).toHaveURL("/bags?style=travel-pack");
  const shown = await rows(page).count();
  await expect(count(page)).toHaveText(`${shown} of ${ALL_BAGS} bags`);
  await expect(page.locator(".dir section:visible")).toHaveCount(1);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Bags");
  await expect(pageLinks(page)).toBeHidden();

  await rows(page).first().locator("a").first().click();
  await expect(page).toHaveURL(/\/bags\/[a-z0-9-]+$/);
  await page.goBack();
  await expect(count(page)).toHaveText(`${shown} of ${ALL_BAGS} bags`);
  await toggle(page).click();
  await page.getByRole("button", { name: "Reset filters" }).click();
  // The filtered list is the whole list's address, so it ends on the first page.
  await expect(page).toHaveURL("/bags");
  await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  await expect(pageLinks(page)).toBeVisible();
  expect(problems).toEqual([]);
});

test("Back and Forward show what the address says after a type link and a reset", { tag: "@light" }, async ({
  page,
}) => {
  await gotoReady(page, "/bags?volume=20-24");
  const filtered = (await count(page).textContent()) ?? "";
  expect(filtered).toContain(` of ${ALL_BAGS} bags`);
  await page.locator(".jump").getByRole("link", { name: "Backpacks", exact: true }).click();
  await expect(page).toHaveURL("/bags?volume=20-24#backpacks");
  await expect(count(page)).toHaveText(filtered);
  await toggle(page).click();
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page).toHaveURL("/bags#backpacks");
  await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  for (let i = 0; i < 2; i++) {
    await page.goBack();
    await expect(page).toHaveURL("/bags?volume=20-24");
    await expect(count(page)).toHaveText(filtered);
    await expect(rows(page)).toHaveCount(Number.parseInt(filtered, 10));
    await page.goForward();
    await expect(page).toHaveURL("/bags#backpacks");
    await expect(count(page)).toHaveText(`${ALL_BAGS} bags`);
    await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  }
});

test("a shared link whose other bags do not load says so and offers to try again", { tag: "@light" }, async ({
  page,
}) => {
  await page.route("**/bags/page/*", (route) => route.abort());
  await page.goto("/bags?style=travel-pack");
  await expect(count(page)).toHaveText(`${ALL_BAGS - (BAGS_ON_PAGES[0] ?? 0)} bags didn’t load.`);
  await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  await page.unroute("**/bags/page/*");
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(count(page)).toContainText(` of ${ALL_BAGS} bags`);
  await expect(page).toHaveURL("/bags?style=travel-pack");
  await expect(page.getByRole("link", { name: "Try again" })).toHaveCount(0);
});

test("a page published after the one that is open is refused, and Try again gets both afresh", {
  tag: "@light",
}, async ({ page }) => {
  // The first bag of page 1 has moved to page 2, as when a new bag takes its place.
  await page.route("**/bags/page/2", async (route) => {
    const [first, response] = [await (await page.request.get("/bags")).text(), await route.fetch()];
    // The build leaves out </li>, so a row ends where the next begins.
    const row = /<li id="bag-[\s\S]*?(?=<li id="bag-)/.exec(first)?.[0] ?? "";
    expect(row).not.toBe("");
    await route.fulfill({ response, body: (await response.text()).replace(/(?=<li id="bag-)/, () => row) });
  });
  await gotoReady(page, "/bags");
  await toggle(page).click();
  const pill = page.getByRole("group", { name: "Volume (L)", exact: true }).getByRole("button", { name: /^20–24/ });
  await pill.click();
  await expect(count(page)).toHaveText(`${ALL_BAGS - (BAGS_ON_PAGES[0] ?? 0)} bags didn’t load.`);
  await expect(page.locator(".dir [data-model]")).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  await page.unroute("**/bags/page/2");
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(count(page)).toContainText(` of ${ALL_BAGS} bags`);
});

test("a type's address on /bags lands on the type, whatever page has it", { tag: "@light" }, async ({ page }) => {
  await page.goto("/bags#totes");
  await expect(page).toHaveURL(`${bagsPageOf("totes")}#totes`);
  await expect.poll(() => top(page, "totes")).toBeLessThanOrEqual(1);
  // From the first page's type links.
  await gotoReady(page, "/bags");
  await page.locator(".jump").getByRole("link", { name: "Slings", exact: true }).click();
  await expect(page).toHaveURL(`${bagsPageOf("slings")}#slings`);
  await expect.poll(() => top(page, "slings")).toBeLessThanOrEqual(1);
});

test("the other bags failing to load leaves the page as it was, and Try again filters them all", {
  tag: "@light",
}, async ({ page }) => {
  await page.route("**/bags/page/*", (route) => route.abort());
  await gotoReady(page, "/bags");
  await toggle(page).click();
  await page
    .getByRole("group", { name: "Volume (L)", exact: true })
    .getByRole("button", { name: /^20–24/ })
    .click();
  await expect(count(page)).toHaveText(`${ALL_BAGS - (BAGS_ON_PAGES[0] ?? 0)} bags didn’t load.`);
  await expect(rows(page)).toHaveCount(BAGS_ON_PAGES[0] ?? 0);
  await expect(page).toHaveURL("/bags");
  await page.unroute("**/bags/page/*");
  await page.getByRole("link", { name: "Try again" }).click();
  await expect(page).toHaveURL("/bags?volume=20-24");
  await expect(count(page)).toContainText(` of ${ALL_BAGS} bags`);
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("the pages together list every bag once, and a type's address offers a link to its page", {
    tag: "@light",
  }, async ({ page }) => {
    const listed: (string | null)[] = [];
    for (const [i, address] of BAGS_PAGES.entries()) {
      if (i === 0) await page.goto(address);
      else
        await pageLinks(page)
          .getByRole("link", { name: `Page ${i + 1}`, exact: true })
          .click();
      await expect(page).toHaveURL(address);
      listed.push(...(await rows(page).evaluateAll((found) => found.map((row) => row.id))));
    }
    expect(listed).toHaveLength(ALL_BAGS);
    expect(new Set(listed).size).toBe(ALL_BAGS);
    await page.goto("/bags#totes");
    const link = page.locator("#totes").getByRole("link", { name: "Totes", exact: true });
    await expect(link).toBeInViewport();
    await link.click();
    await expect(page).toHaveURL(`${bagsPageOf("totes")}#totes`);
    await expect(page.locator("section#totes")).toBeInViewport();
  });
});
