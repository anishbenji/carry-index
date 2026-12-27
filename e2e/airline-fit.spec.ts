import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { backpacksByWeight } from "./drawing-catalogue.ts";
import { gotoReady, paged, watch } from "./ready.ts";

const path = "/bags/ctactical-ct21-plus";
for (const width of [320, 390, 1440]) {
  test(`airline fit reserves its height and opens under the served CSP at ${width}`, async ({ page }) => {
    const problems = await watch(page);
    await page.setViewportSize({ width, height: 900 });
    const gate = Promise.withResolvers<void>();
    await page.route("**/assets/summary-*.json", async (route) => {
      await gate.promise;
      await route.continue();
    });
    const early: string[] = [];
    page.on("request", (r) => {
      if (/\/assets\/(rules-|sizes-|airlines-)/.test(r.url())) early.push(r.url());
    });
    const response = await gotoReady(page, path);
    expect(response?.headers()["content-security-policy"]).toBeTruthy();
    const bars = page.locator(".af"),
      summary = page.locator("#fit summary");
    await summary.scrollIntoViewIfNeeded();
    const top = () => summary.evaluate((e) => e.getBoundingClientRect().top + scrollY);
    const before = await top();
    gate.resolve();
    await expect(bars.locator("canvas")).toHaveCount(4);
    expect(await top()).toBe(before);
    const axe = async () =>
      expect((await new AxeBuilder({ page }).include(".af").include("#fit").analyze()).violations).toEqual([]);
    await axe();
    expect(early).toEqual([]);
    const rules = page.waitForResponse(/\/assets\/rules-.*\.json$/);
    await summary.press("Enter");
    const { rows }: { rows: [string, string, string | null][] } = await (await rules).json();
    const dated = rows.filter((r) => r[2]);
    await expect(page.locator("#fit output")).toContainText(`10 of ${rows.length} airlines`);
    await axe();
    await page.getByRole("button", { name: "Show 10 more" }).click();
    await expect(page.locator("#fit tbody tr")).toHaveCount(20);
    await page.getByRole("button", { name: "Checked only" }).click();
    await expect(page.locator("#fit output")).toContainText(`10 of ${dated.length} airlines`);
    await page.locator("#fit").getByRole("button", { name: "Clear" }).click();
    const search = page.getByRole("searchbox", { name: "Find an airline" });
    // Below 16 px, iPhones zoom the page in on focus.
    await expect(search).toHaveCSS("font-size", "16px");
    const pending = rows.find((r) => !r[2]);
    const airline = pending ?? dated[0];
    if (!airline) throw new Error("Missing airline");
    await search.fill("no-such-airline-123");
    await expect(page.locator("#panel [aria-live=polite]").first()).toHaveText("No airlines match.");
    await search.fill(airline[0]);
    await search.press("Enter");
    await expect(page.locator("#fit tbody th a")).toHaveText(airline[0]);
    if (pending) {
      await expect(page.locator("#fit tbody th")).toContainText("Undated");
      await expect(page.locator("#fit tbody td b").first()).toHaveText(/^(Fits|Close|No|No published size)$/);
    }
    expect(problems).toEqual([]);
  });
}

/** Opens the airline list. `named` gives the names a text should find, best match first, from the file the page loads. */
async function openAirlines(page: Page) {
  await gotoReady(page, path);
  const response = page.waitForResponse(/\/assets\/rules-.*\.json$/);
  await page.locator("#fit summary").click();
  const { rows }: { rows: [string, string, string | null][] } = await (await response).json();
  await expect(page.locator("#fit tbody tr")).toHaveCount(10);
  const place = (name: string, text: string) =>
    name === text ? 0 : name.startsWith(text) ? 1 : name.split(" ").some((word) => word.startsWith(text)) ? 2 : 3;
  const named = (text: string, dated = false) =>
    rows
      .filter(([n, , date]) => n.toLowerCase().includes(text) && (!dated || date))
      .map(([n]) => n)
      .sort((a, b) => place(a.toLowerCase(), text) - place(b.toLowerCase(), text));
  return {
    named,
    search: page.getByRole("searchbox", { name: "Find an airline" }),
    shown: page.locator("#fit tbody th a"),
    count: page.locator("#fit output"),
    button: (name: string) => page.locator("#panel").getByRole("button", { name, exact: true }),
  };
}

test("the airline rows follow the text as it is typed, and clearing it brings back what was shown", async ({
  page,
}) => {
  const { named, search, shown, count, button } = await openAirlines(page);
  await button("Show 10 more").click();
  await expect(shown).toHaveCount(20);
  await search.click();
  const top = () => search.evaluate((e) => e.getBoundingClientRect().top);
  const before = await top();
  for (const text of ["r", "ry", "rya", "ryanair"]) {
    await search.pressSequentially(text.slice((await search.inputValue()).length));
    await expect(shown).toHaveText(named(text).slice(0, 10));
    await expect(count).toContainText(` of ${named(text).length} airlines`);
    await expect(search).toBeFocused();
    expect(await top()).toBe(before);
  }
  await expect(button("Ryanair")).toBeVisible();
  // Phone keyboards add a space after a suggested word.
  await search.press("Space");
  await expect(shown).toHaveText(named("ryanair"));
  await search.fill("no-such-airline-123");
  await expect(shown).toHaveCount(0);
  await expect(page.locator("#panel").getByText("No airlines match.").filter({ visible: true }).first()).toBeVisible();
  await search.fill("");
  await expect(shown).toHaveText(named("").slice(0, 20));
  await expect(count).toContainText(`20 of ${named("").length} airlines`);
  await expect(search).toBeFocused();
});

test("typing keeps the chosen airlines on show and works with Checked only and Show 10 more", async ({ page }) => {
  const { named, search, shown, count, button } = await openAirlines(page);
  await search.fill("lufthansa");
  await search.press("Enter");
  const chosen = await shown.allTextContents();
  expect(chosen).toEqual(named("lufthansa").slice(0, 1));
  const chip = button(`Remove ${chosen[0]}`);
  await search.pressSequentially("ryanair");
  await expect(shown).toHaveText(named("ryanair"));
  await expect(chip).toBeVisible();
  await search.fill("");
  await expect(shown).toHaveText(chosen);
  await search.fill("ryanair");
  await search.press("Enter");
  await expect(search).toHaveValue("");
  await expect(shown).toHaveText([...chosen, ...named("ryanair")]);
  // An airline already chosen is still found.
  await search.fill("ryanair");
  await expect(shown).toHaveText(named("ryanair"));
  await expect(page.getByText("No airlines match.")).toHaveCount(0);
  await search.fill("air");
  await button("Checked only").click();
  const dated = named("air", true);
  await expect(shown).toHaveText(dated.slice(0, 10));
  await button("Show 10 more").click();
  await expect(shown).toHaveText(dated.slice(0, 20));
  await expect(count).toContainText(`20 of ${dated.length} airlines`);
  await expect(shown.nth(10)).toBeFocused();
  await expect(search).toHaveValue("air");
});

test("Enter chooses the airline whose name was typed, and a screen reader hears which", async ({ page }) => {
  const { search, shown } = await openAirlines(page);
  const chosen: string[] = [];
  for (const name of ["ANA", "LOT"]) {
    await search.pressSequentially(name.toLowerCase());
    await expect(shown.first()).toHaveText(name);
    await search.press("Enter");
    chosen.push(name);
    await expect(shown).toHaveText(chosen);
    await expect(page.locator("#panel [aria-live=polite]")).toHaveText(new RegExp(`^${name}, .*airlines$`));
  }
});

test("the open airline list reads the latest version, theme and units after delayed rules", async ({ page }) => {
  const problems = await watch(page);
  const gate = Promise.withResolvers<void>();
  await page.route("**/assets/rules-*.json", async (route) => {
    await gate.promise;
    await route.continue();
  });
  await gotoReady(page, path);
  const requested = page.waitForRequest(/\/assets\/rules-/);
  await page.locator("#fit summary").click();
  await requested;
  await page.locator(".bsw label").nth(1).click();
  await page.locator('[data-units-set="imperial"]').click();
  await page.locator("[data-theme-cycle]").click();
  await page.locator("[data-theme-cycle]").click();
  gate.resolve();
  await expect(page.locator("#fit tbody tr")).toHaveCount(10);
  await expect(page.locator("#fit tbody")).toContainText(" in");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator(".bsw input").nth(1)).toBeChecked();
  await page.locator('[data-units-set="metric"]').click();
  await expect(page.locator("#fit tbody")).toContainText(" cm");
  expect(problems).toEqual([]);
});

for (const file of ["summary", "rules", "sizes"]) {
  test(`reopening retries a tampered ${file} file`, async ({ page }) => {
    await page.route(
      `**/assets/${file}-*.json`,
      async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: `${await response.text()} ` });
      },
      { times: 1 },
    );
    await gotoReady(page, path);
    const summary = page.locator("#fit summary");
    await summary.scrollIntoViewIfNeeded();
    if (file !== "summary") await summary.click();
    await expect(page.locator(file === "summary" ? ".af" : "#panel")).toContainText("Reopen to retry");
    if (file !== "summary") await summary.click();
    await summary.click();
    await expect(page.locator("#fit tbody tr")).toHaveCount(10);
  });
}

test("first visit and saved choices work across home, bags and listings", async ({ browser }) => {
  const page = await browser.newPage({ timezoneId: "America/New_York" });
  try {
    const requests: string[] = [];
    page.on("request", (r) => requests.push(r.url()));
    await gotoReady(page, "/");
    const root = page.locator("html");
    await expect(root).toHaveAttribute("data-units", "imperial");
    await page.locator('[data-units-set="metric"]').click();
    await page.locator("[data-theme-cycle]").click();
    expect(requests.some((r) => /\/(bag-controls|airlines|rules|sizes|summary)-/.test(r))).toBe(false);
    for (const route of [path, "/backpacks", "/"]) {
      await gotoReady(page, route);
      await expect(root).not.toHaveAttribute("data-units", "imperial");
      await expect(root).toHaveAttribute("data-theme", "light");
    }
  } finally {
    await page.close();
  }
});

for (const event of ["restore", "theme"]) {
  test(`30 rows, focus and scroll survive a ${event}`, async ({ page }) => {
    await gotoReady(page, path);
    await page.locator("#fit summary").click();
    const more = page.getByRole("button", { name: "Show 10 more" });
    await more.click();
    await more.click();
    const rows = page.locator("#fit tbody tr");
    await expect(rows).toHaveCount(30);
    const link = rows.last().locator("a");
    await link.evaluate((el) => {
      el.scrollIntoView({ block: "center", behavior: "instant" });
      el.focus();
    });
    await expect(link).toBeFocused();
    const y = await page.evaluate(() => scrollY);
    await page.evaluate((event) => {
      if (event === "restore") window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
      else document.querySelector<HTMLElement>("[data-theme-cycle]")?.click();
    }, event);
    await expect(rows).toHaveCount(30);
    await expect(link).toBeFocused();
    expect(await page.evaluate(() => scrollY)).toBe(y);
  });
}

test("a delayed summary failure appears in the open airline list", async ({ page }) => {
  const gate = Promise.withResolvers<void>();
  await page.route("**/assets/summary-*.json", async (route) => {
    await gate.promise;
    await route.fulfill({ status: 404 });
  });
  await gotoReady(page, path);
  await page.locator("#fit summary").click();
  gate.resolve();
  await expect(page.locator("#panel")).toHaveText("The airline list didn’t load. Reopen to retry.");
  await expect(page.locator(".bands")).toBeHidden();
  await expect(page.locator(".af")).toBeHidden();
});

for (const file of ["rules", "sizes"]) {
  test(`reopening retries when the ${file} file fails to load`, async ({ page }) => {
    await page.route(`**/assets/${file}-*.json`, async (route) => route.fulfill({ status: 404 }), { times: 1 });
    await gotoReady(page, path);
    const summary = page.locator("#fit summary");
    await summary.scrollIntoViewIfNeeded();
    await expect(page.locator(".af canvas")).toHaveCount(4);
    await summary.click();
    await expect(page.locator("#panel")).toHaveText("The airline list didn’t load. Reopen to retry.");
    await summary.click();
    await summary.click();
    await expect(page.locator("#fit tbody tr")).toHaveCount(10);
  });
}

test("the airline list asks for the rules and one file of bag sizes at once", async ({ page }) => {
  const gate = Promise.withResolvers<void>();
  const asked: string[] = [];
  await page.route(/\/assets\/(rules|sizes)-.*\.json$/, async (route) => {
    asked.push(/(rules|sizes)-/.exec(route.request().url())?.[1] ?? "");
    await gate.promise;
    await route.continue();
  });
  await gotoReady(page, path);
  await page.locator("#fit summary").click();
  // Neither is answered yet, so a page that waited for one before asking for the other would never reach two.
  await expect.poll(() => new Set(asked)).toEqual(new Set(["rules", "sizes"]));
  gate.resolve();
  await expect(page.locator("#fit tbody tr")).toHaveCount(10);
  expect(asked).toHaveLength(2);
});

test("a tampered viewer stylesheet is refused by integrity check and falls back to the image link", async ({
  page,
}) => {
  await page.route(
    "**/assets/viewer-*.css",
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()} ` });
    },
    { times: 1 },
  );
  await gotoReady(page, path);
  const first = page.locator("a[data-viewer]").first();
  const href = await first.getAttribute("href");
  if (!href) throw new Error("Missing viewer href");
  await Promise.all([page.waitForURL((url) => url.pathname + url.search === href), first.click()]);
});

test("bag page drawings and airline fit degrade cleanly with JavaScript disabled", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, ...(baseURL ? { baseURL } : {}) });
  try {
    const page = await context.newPage();
    await page.goto(path);
    const link = page.locator(".draw a[data-viewer]").first();
    await expect(link).toHaveAttribute("href", /^\/drawings\//);
    await expect(page.locator(".af")).toBeEmpty();
    await expect(page.locator(".bands")).toBeHidden();
    expect(await page.locator(".af").evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(2);
    await page.locator("#fit summary").click();
    await expect(page.locator("#panel")).toHaveText("Checking airlines needs JavaScript.", { useInnerText: true });
  } finally {
    await context.close();
  }
});

test("list cards share one summary and keep the airline panel off the list", async ({ page }) => {
  const problems = await watch(page);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (/\/assets\/(summary|rules|sizes|airlines)-/.test(request.url())) requests.push(request.url());
  });
  await gotoReady(page, "/backpacks?fabric=uhmwpe");
  if (!(await paged(page.request, "/backpacks"))) await page.locator("[data-facets-apply]").click();
  await expect(page.locator("[data-count]")).toHaveText(/ of /);
  const visible = page.locator(".cards > .card:not([hidden])");
  await visible.last().locator(".af").scrollIntoViewIfNeeded();
  await expect(visible.last().locator(".af i")).toHaveCount(16);
  const fit = visible.first().locator(".af");
  await fit.scrollIntoViewIfNeeded();
  await expect(fit).toContainText("Personal item weight");
  const text = await fit.textContent();
  await page.locator('[data-units-set="imperial"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-units", "imperial");
  expect(await fit.textContent()).toBe(text);
  expect(requests).toEqual([expect.stringContaining("/assets/summary-")]);
  await gotoReady(page, "/slings");
  await page.locator(".cards .af").first().scrollIntoViewIfNeeded();
  await expect(page.locator(".cards .af").first().locator("i")).toHaveCount(16);
  expect(problems).toEqual([]);
});

test("At a glance keeps its space above airline fit on a bag without points, on its page and its card", {
  tag: "@once",
}, async ({ page }) => {
  for (const at of [path, "/backpacks"])
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, at);
      const card = page.locator("div.card:has(.reviews), .cards > .card:has(.reviews)").first();
      await card.scrollIntoViewIfNeeded();
      const gaps = await card.evaluate((el) => {
        const shown = (selector: string) => [...el.querySelectorAll(selector)].find((each) => each.checkVisibility());
        const gapTo = (selector: string) =>
          (shown(selector)?.getBoundingClientRect().top ?? Number.NaN) -
          (shown(".ataglance")?.getBoundingClientRect().bottom ?? Number.NaN);
        const points = gapTo(".reviews > *");
        el.querySelector(".reviews")?.remove();
        return { points, fit: gapTo(".af") };
      });
      expect(gaps.points, `${at} ${width}`).toBeGreaterThan(0);
      expect(gaps.fit, `${at} ${width}`).toBeCloseTo(gaps.points, 1);
    }
});

test.describe("list cards without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("leave no blank chart space and link to the bag", async ({ page }) => {
    await page.goto("/backpacks/uhmwpe");
    const card = page.locator(".cards > .card").first();
    await expect(card.locator("h3 a").first()).toHaveAttribute("href", /^\/bags\//);
    await expect(card.locator(".af")).toBeEmpty();
    expect(await card.locator(".af").evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(2);
  });
});

test("airline counts follow the selected version and the version left by a fabric filter", async ({ page }) => {
  const id = "bag-aer-city-pack-2";
  const at = backpacksByWeight().indexOf(id);
  expect(at, `${id} is on the backpacks list`).toBeGreaterThanOrEqual(0);
  const part = Math.floor(at / CARDS_IN_HTML) + 1;
  await gotoReady(page, part > 1 ? `/backpacks/page/${part}` : "/backpacks");
  const card = page.locator(`#${id}`);
  const fit = card.locator(".af");
  await fit.scrollIntoViewIfNeeded();
  await expect(fit).toContainText("Carry-on weight");
  // Each version's switch, by the number of the pane that links to it.
  const switchTo = async (version: string) => {
    const pane = card.locator(".bp", { has: page.locator(`> .more a[href$="#v-${version}"]`) });
    return card.locator(".bsw label", { has: page.locator(`input[value="${await pane.getAttribute("data-bp")}"]`) });
  };
  const ultra = (await switchTo("city-pack-2-ultra")).locator("input");
  const cordura = await switchTo("city-pack-2");
  await expect(ultra).toBeChecked();
  const original = (await fit.textContent()) ?? "";
  await cordura.click();
  await expect(cordura.locator("input")).toBeChecked();
  await expect(fit).not.toHaveText(original);
  await expect(fit).toContainText("Carry-on weight");
  await page.locator("[data-facets-open]").click();
  await page
    .locator("#cj-filter-fabric")
    .getByRole("button", { name: /^UHMWPE \(/ })
    .click();
  await expect(cordura).toBeHidden();
  await expect(ultra).toBeChecked();
  await expect(fit).toHaveText(original);
});

test("the next card retries a failed airline summary without using the cached response", async ({ page }) => {
  await page.addInitScript(() => {
    const fetch = window.fetch;
    window.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/assets/summary-") && init?.cache !== "reload")
        return Promise.reject(new Error("offline"));
      return fetch(input, init);
    }, fetch);
  });
  await gotoReady(page, "/backpacks");
  const slots = page.locator(".cards .af");
  await slots.first().scrollIntoViewIfNeeded();
  await expect(slots.first()).toHaveText("The airline list didn’t load.");
  await slots.last().scrollIntoViewIfNeeded();
  await expect(slots.last()).toContainText("Carry-on weight");
});
