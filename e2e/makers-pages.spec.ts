import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { MAKERS_PAGES } from "./makers-pages.ts";
import { gotoReady, watch } from "./ready.ts";

// The makers' page cut into the most pages.
const [longest] = [...MAKERS_PAGES].toSorted(([, a], [, b]) => b.length - a.length);
if (!longest) throw new Error("no fabric has a makers' page");
const [BASE, PAGES] = longest;

const headings = (page: Page) => page.locator("main h2:not(#fabric-bags, #sources)");
const pageLinks = (page: Page) => page.locator("[data-pages]");
const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test("each numbered makers' page shows its own makers, passes axe and has no sideways scroll, also with text at 200%", async ({
  page,
}) => {
  test.slow();
  const problems = await watch(page);
  for (const { path, makers } of PAGES) {
    await gotoReady(page, path);
    await expect(headings(page), path).toHaveText(makers.map(({ maker }) => maker));
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    expect(
      results.violations.map(({ id }) => id),
      path,
    ).toEqual([]);
    expect(await overflow(page), path).toBe(0);
    await page.evaluate(() => document.documentElement.style.setProperty("font-size", "200%"));
    expect(await overflow(page), path).toBe(0);
  }
  expect(problems).toEqual([]);
});

test("the first makers' page names every maker once, and each name opens that maker's section", async ({ page }) => {
  test.slow();
  await gotoReady(page, BASE);
  const index = page.locator('nav.toc a:not([href="#sources"], [href="#fabric-bags"])');
  await expect(index).toHaveText([...new Set(PAGES.flatMap(({ makers }) => makers.map(({ maker }) => maker)))]);
  const links = await index.evaluateAll((all) =>
    all.map((a) => ({ maker: a.textContent ?? "", href: (a as HTMLAnchorElement).href })),
  );
  for (const path of new Set(links.map(({ href }) => new URL(href).pathname))) {
    const here = links.filter(({ href }) => new URL(href).pathname === path);
    await gotoReady(page, path);
    const opened = await page.evaluate(
      (ids) => ids.map((id) => document.getElementById(id)?.textContent),
      here.map(({ href }) => decodeURIComponent(new URL(href).hash.slice(1))),
    );
    expect(opened, path).toEqual(here.map(({ maker }) => maker));
  }
});

test("a reader goes from page to page by the links at the end, and from a later maker in the index to its section", async ({
  page,
}) => {
  await gotoReady(page, BASE);
  if (PAGES.length === 1) {
    await expect(pageLinks(page)).toHaveCount(0);
    return;
  }
  for (const [i, { path, makers }] of PAGES.entries()) {
    if (i > 0)
      await pageLinks(page)
        .getByRole("link", { name: `Page ${i + 1}`, exact: true })
        .click();
    await expect(page).toHaveURL(path);
    await expect(headings(page).first()).toHaveText(makers[0]?.maker ?? "");
    await expect(pageLinks(page).getByRole("link")).toHaveCount(PAGES.length);
    await expect(pageLinks(page).locator("[aria-current=page]")).toHaveText(new RegExp(`${i + 1}$`));
  }
  await gotoReady(page, BASE);
  // The last maker that starts on a later page: one that runs on from page 1 is not among them.
  const starts = PAGES.flatMap(({ path, makers }, i) =>
    makers
      .filter(({ maker }) => !PAGES.slice(0, i).some((page) => page.makers.some((other) => other.maker === maker)))
      .map(({ maker }) => ({ path, maker })),
  );
  const last = starts.at(-1);
  const later = page.getByRole("navigation", { name: "On later pages" });
  if (!last || last.path === BASE) {
    await expect(later).toHaveCount(0);
    return;
  }
  await later.getByRole("link", { name: last.maker, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${last.path}#`));
  await expect(headings(page).filter({ hasText: last.maker }).last()).toBeInViewport();
});
