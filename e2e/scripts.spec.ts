import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { cspPolicy, inlineHashes } from "../apps/web/build/csp.ts";
import { bootScript } from "../apps/web/src/scripts/boot.ts";
import { THEME_KEY, UNITS_KEY } from "../apps/web/src/scripts/prefs.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const DIST = join(REPO, "apps/web/dist/client");
const ASSETS_DIR = join(DIST, "assets");
const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa", "best-practice"];
/** The fixture pages' origin: served by Playwright request routing, never by a server or the network. HTTPS so the
 * origin is potentially trustworthy and Chromium applies the COOP header as the deployed site has it. */
const FIXTURE_ORIGIN = "https://fixture.test";

interface FixtureServer {
  origin: string;
  bagControlsAsset: string;
  listingControlsAsset: string;
  listingAsset: string;
  csp: string;
  /** Serves the fixture pages and the built scripts to every request from `context` to the fixture origin. */
  route: (context: BrowserContext) => Promise<void>;
}

function builtCss(): string {
  const html = readFileSync(join(DIST, "uhmwpe-backpacks.html"), "utf8");
  const match = /<style>([\s\S]*?)<\/style>/i.exec(html);
  if (!match?.[1]) throw new Error("could not extract inlined CSS from built uhmwpe-backpacks.html");
  return match[1];
}

function findAsset(prefix: string): string {
  const re = new RegExp(`^${prefix}-[A-Za-z0-9_-]{8}\\.js$`);
  const file = readdirSync(ASSETS_DIR).find((name) => re.test(name));
  if (!file) throw new Error(`missing built asset ${prefix}-*.js in ${ASSETS_DIR}`);
  return file;
}

const PREFS_CONTROLS_HTML = `
  <div class="controls prefs-controls" data-controls="prefs" hidden>
    <fieldset class="control-group">
      <legend class="sr-only">Theme</legend>
      <button type="button" data-theme-set="system" aria-pressed="true">System</button>
      <button type="button" data-theme-set="light" aria-pressed="false">Light</button>
      <button type="button" data-theme-set="dark" aria-pressed="false">Dark</button>
    </fieldset>
    <fieldset class="control-group">
      <legend class="sr-only">Units</legend>
      <button type="button" data-units-set="metric" aria-pressed="true">Metric</button>
      <button type="button" data-units-set="imperial" aria-pressed="false">Imperial</button>
    </fieldset>
  </div>`;

function buildListingFixture(css: string, listingControlsAsset: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Fixture Listing · Carry Journal</title><script>${bootScript(`/assets/${listingControlsAsset}`)}</script><style>${css}</style></head><body>
  <header class="site"><a class="home" href="/fixture-listing">Carry Journal</a>${PREFS_CONTROLS_HTML}</header>
  <main id="main">
    <h1>Backpacks</h1>
    <section class="controls listing-controls" data-controls="listing" aria-label="Sort and filter backpacks" hidden>
      <div class="control-field"><label for="cj-sort">Sort</label><select id="cj-sort" data-sort-select>
        <option value="weight-asc">Weight: lightest first</option>
        <option value="weight-desc">Weight: heaviest first</option>
        <option value="capacity-asc">Volume: smallest first</option>
        <option value="capacity-desc">Volume: largest first</option>
        <option value="maker-asc">Maker: A to Z</option>
        <option value="fabric-asc">Fabric: A to Z</option>
      </select></div>
      <div class="control-field"><label for="cj-filter-maker">Maker</label><select id="cj-filter-maker" data-filter-maker><option value="">All makers</option></select></div>
      <div class="control-field"><label for="cj-filter-fabric">Fabric</label><select id="cj-filter-fabric" data-filter-fabric><option value="">All fabrics</option></select></div>
      <button type="button" class="control-reset" data-filter-reset hidden>Reset filters</button>
      <p class="listing-status" role="status" aria-live="polite" data-listing-status></p>
    </section>
    <ol class="cards" data-list="builds" role="list">
      <li class="card" data-model="feather-18" data-weight-g="340" data-capacity-l="18" data-maker="Alpha Packs" data-fabric="UHMWPE">
        <h2><a href="/fixture-bag">Alpha Feather 18</a></h2>
        <dl>
          <div><dt>Weight</dt><dd><span data-unit="g" data-v="340" data-i="12.0 oz">340 g</span></dd></div>
          <div><dt>Capacity</dt><dd><span class="litres">18 L</span></dd></div>
          <div><dt>Height</dt><dd><span data-unit="mm" data-v="440" data-i="17.3 in">440 mm</span></dd></div>
        </dl>
      </li>
      <li class="card" data-model="day-24" data-weight-g="520" data-capacity-l="24" data-maker="Beta Gear" data-fabric="X-Pac">
        <h2><a href="/fixture-bag">Beta Day 24</a></h2>
        <dl>
          <div><dt>Weight</dt><dd><span data-unit="g" data-v="520" data-i="1.15 lb">520 g</span></dd></div>
          <div><dt>Capacity</dt><dd><span class="litres">24 L</span></dd></div>
          <div><dt>Height</dt><dd><span data-unit="mm" data-v="480" data-i="18.9 in">480 mm</span></dd></div>
        </dl>
      </li>
      <li class="card" data-model="trail-30" data-weight-g="812" data-capacity-l="30" data-maker="Alpha Packs" data-fabric="UHMWPE">
        <h2><a href="/fixture-bag">Alpha Trail 30</a></h2>
        <dl>
          <div><dt>Weight</dt><dd><span data-unit="g" data-v="812" data-i="1.79 lb">812 g</span></dd></div>
          <div><dt>Capacity</dt><dd><span class="litres">30 L</span></dd></div>
          <div><dt>Height</dt><dd><span data-unit="mm" data-v="510" data-i="20.1 in">510 mm</span></dd></div>
        </dl>
      </li>
      <li class="card" data-model="haul-35" data-weight-g="1234" data-capacity-l="35" data-maker="Gamma Works" data-fabric="EcoPak">
        <h2><a href="/fixture-bag">Gamma Haul 35</a></h2>
        <dl>
          <div><dt>Weight</dt><dd><span data-unit="g" data-v="1234" data-i="2.72 lb">1.23 kg</span></dd></div>
          <div><dt>Capacity</dt><dd><span class="litres">35 L</span></dd></div>
          <div><dt>Height</dt><dd><span data-unit="mm" data-v="540" data-i="21.3 in">540 mm</span></dd></div>
        </dl>
      </li>
    </ol>
    <h2 id="compare-heading">Comparison</h2>
    <section class="table-wrap" aria-labelledby="compare-heading" tabindex="0">
      <table data-sortable>
        <thead>
          <tr>
            <th scope="col" data-sort-key="name">Build</th>
            <th scope="col" data-sort-key="weight">Weight</th>
            <th scope="col" data-sort-key="capacity">Capacity</th>
            <th scope="col" data-sort-key="fabric">Fabric</th>
          </tr>
        </thead>
        <tbody>
          <tr data-model="haul-35"><th scope="row" data-sort-value="Gamma Haul 35">Gamma Haul 35</th><td data-sort-value="1234"><span data-unit="g" data-v="1234" data-i="2.72 lb">1.23 kg</span></td><td data-sort-value="35"><span class="litres">35 L</span></td><td data-sort-value="EcoPak">EcoPak</td></tr>
          <tr data-model="feather-18"><th scope="row" data-sort-value="Alpha Feather 18">Alpha Feather 18</th><td data-sort-value="340"><span data-unit="g" data-v="340" data-i="12.0 oz">340 g</span></td><td data-sort-value="18"><span class="litres">18 L</span></td><td data-sort-value="UHMWPE">UHMWPE</td></tr>
          <tr data-model="trail-30"><th scope="row" data-sort-value="Alpha Trail 30">Alpha Trail 30</th><td data-sort-value="812"><span data-unit="g" data-v="812" data-i="1.79 lb">812 g</span></td><td data-sort-value="30"><span class="litres">30 L</span></td><td data-sort-value="UHMWPE">UHMWPE</td></tr>
          <tr data-model="day-24"><th scope="row" data-sort-value="Beta Day 24">Beta Day 24</th><td data-sort-value="520"><span data-unit="g" data-v="520" data-i="1.15 lb">520 g</span></td><td data-sort-value="24"><span class="litres">24 L</span></td><td data-sort-value="X-Pac">X-Pac</td></tr>
        </tbody>
      </table>
    </section>
  </main>
</body></html>`;
}

function buildContentFixture(css: string, controlsAsset: string): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Alpha Feather 18 · Carry Journal</title><script>${bootScript(`/assets/${controlsAsset}`)}</script><style>${css}</style></head><body>
  <header class="site"><a class="home" href="/fixture-listing">Carry Journal</a>${PREFS_CONTROLS_HTML}</header>
  <main id="main">
    <h1>Alpha Feather 18</h1>
    <p>Weight: <span id="bag-w-small" data-unit="g" data-v="340" data-i="12.0\u202foz">340 g</span>; loaded: <span id="bag-w-large" data-unit="g" data-v="1234" data-i="2.72\u202flb">1.23 kg</span>.</p>
    <p>Capacity: <span id="bag-cap" class="litres">18 L</span>; height: <span id="bag-dim" data-unit="mm" data-v="440" data-i="17.3\u202fin">440 mm</span>.</p>
  </main>
</body></html>`;
}

function buildFixture(): FixtureServer {
  const css = builtCss();
  const bagControlsAsset = findAsset("controls-bag");
  const listingControlsAsset = findAsset("listing-controls");
  const listingAsset = findAsset("listing");
  const listingHtml = buildListingFixture(css, listingControlsAsset);
  const contentHtml = buildContentFixture(css, bagControlsAsset);
  const listingHashes = inlineHashes(listingHtml);
  const contentHashes = inlineHashes(contentHtml);
  if (JSON.stringify(listingHashes.styles) !== JSON.stringify(contentHashes.styles)) {
    throw new Error("fixture pages must share one stylesheet hash set");
  }
  // One set for both pages, as the site has: each page family's boot snippet loads its own entry.
  const scripts = [...new Set([...listingHashes.scripts, ...contentHashes.scripts])];
  // The built stylesheet names the site's font file (ADR-0050), so the fixture serves it and allows it as the site does.
  const fontAsset = readdirSync(ASSETS_DIR).find((name) => name.endsWith(".woff2"));
  if (!fontAsset) throw new Error(`missing built font *.woff2 in ${ASSETS_DIR}`);
  const csp = cspPolicy({ ...listingHashes, scripts, selfScripts: true, selfFonts: true });

  const baseHeaders = {
    "Content-Security-Policy": csp,
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  const pages = new Map([
    ["/fixture-listing", listingHtml],
    ["/fixture-bag", contentHtml],
  ]);
  const assets = new Set([`/assets/${bagControlsAsset}`, `/assets/${listingControlsAsset}`, `/assets/${listingAsset}`]);
  return {
    origin: FIXTURE_ORIGIN,
    bagControlsAsset,
    listingControlsAsset,
    listingAsset,
    csp,
    route: async (context) => {
      await context.route(`${FIXTURE_ORIGIN}/**`, (route) => {
        const pathname = new URL(route.request().url()).pathname;
        const page = pages.get(pathname);
        if (page !== undefined) {
          return route.fulfill({
            status: 200,
            headers: { ...baseHeaders, "Content-Type": "text/html; charset=utf-8" },
            body: page,
          });
        }
        if (assets.has(pathname)) {
          return route.fulfill({
            status: 200,
            headers: { ...baseHeaders, "Content-Type": "text/javascript; charset=utf-8" },
            path: join(ASSETS_DIR, pathname.slice("/assets/".length)),
          });
        }
        if (pathname === `/assets/${fontAsset}`) {
          return route.fulfill({
            status: 200,
            headers: { ...baseHeaders, "Content-Type": "font/woff2" },
            path: join(ASSETS_DIR, fontAsset),
          });
        }
        return route.fulfill({
          status: 404,
          headers: { "Content-Type": "text/plain; charset=utf-8" },
          body: "not found",
        });
      });
    },
  };
}

async function watchErrors(page: Page): Promise<string[]> {
  const problems: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error" || /content security policy/i.test(msg.text())) problems.push(msg.text());
  });
  page.on("pageerror", (err) => problems.push(err.message));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      console.error(`CSP violation: ${event.effectiveDirective}`);
    });
  });
  return problems;
}

async function bodyLuminance(page: Page): Promise<number> {
  const [r = 0, g = 0, b = 0] = await page.evaluate(() =>
    (getComputedStyle(document.body).backgroundColor.match(/\d+/g) ?? []).map(Number),
  );
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

let fixture: FixtureServer;

test.beforeAll(() => {
  fixture = buildFixture();
});

test.beforeEach(async ({ context }) => {
  await fixture.route(context);
});

test("controls stay hidden with scripts off and reveal with zero CSP or console errors when scripts run", async ({
  browser,
  page,
}) => {
  const noJsContext = await browser.newContext({ javaScriptEnabled: false });
  await fixture.route(noJsContext);
  try {
    const off = await noJsContext.newPage();
    await off.goto(`${fixture.origin}/fixture-listing`);
    await expect(off.locator('[data-controls="prefs"]')).toBeHidden();
    await expect(off.locator('[data-controls="listing"]')).toBeHidden();
    await expect(off.locator('[data-list="builds"] [data-model="feather-18"] [data-unit="g"]')).toHaveText("340 g");
  } finally {
    await noJsContext.close();
  }

  const problems = await watchErrors(page);
  await page.goto(`${fixture.origin}/fixture-listing`);
  await expect(page.locator('[data-controls="prefs"]')).toBeVisible();
  await expect(page.locator('[data-controls="listing"]')).toBeVisible();
  expect(problems).toEqual([]);
});

test("theme switch applies before first paint, persists across reload, and ignores malformed storage", async ({
  page,
}, testInfo) => {
  const problems = await watchErrors(page);
  await page.goto(`${fixture.origin}/fixture-listing`);
  const systemDark = testInfo.project.name.endsWith("-dark");

  // Default: system setting wins with no data-theme attribute.
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();
  await expect(page.locator('[data-theme-set="system"]')).toHaveAttribute("aria-pressed", "true");
  expect(systemDark ? (await bodyLuminance(page)) < 0.2 : (await bodyLuminance(page)) > 0.8).toBe(true);

  // Switch to light, then dark.
  await page.locator('[data-theme-set="light"]').click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
  await expect(page.locator('[data-theme-set="light"]')).toHaveAttribute("aria-pressed", "true");
  expect(await bodyLuminance(page)).toBeGreaterThan(0.8);

  await page.locator('[data-theme-set="dark"]').click();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  await expect(page.locator('[data-theme-set="dark"]')).toHaveAttribute("aria-pressed", "true");
  expect(await bodyLuminance(page)).toBeLessThan(0.2);

  // Reload: boot snippet applies data-theme before DOMContentLoaded / first paint.
  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  await expect(page.locator('[data-theme-set="dark"]')).toHaveAttribute("aria-pressed", "true");
  expect(await bodyLuminance(page)).toBeLessThan(0.2);

  // Malformed value in localStorage is ignored so system setting wins.
  await page.evaluate((key) => localStorage.setItem(key, "neon"), THEME_KEY);
  await page.reload({ waitUntil: "domcontentloaded" });
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined();
  await expect(page.locator('[data-theme-set="system"]')).toHaveAttribute("aria-pressed", "true");
  expect(problems).toEqual([]);
});

test("units switch converts g and mm, keeps litres, persists before first paint with zero CLS, and restores metric", async ({
  page,
}) => {
  const problems = await watchErrors(page);
  await page.goto(`${fixture.origin}/fixture-bag`);
  await expect(page.locator("#bag-w-small")).toHaveText("340 g");
  await expect(page.locator("#bag-w-large")).toHaveText("1.23 kg");
  await expect(page.locator("#bag-cap")).toHaveText("18 L");
  await expect(page.locator("#bag-dim")).toHaveText("440 mm");

  await page.locator('[data-units-set="imperial"]').click();
  await expect(page.locator('[data-units-set="imperial"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#bag-w-small")).toHaveText("12.0 oz");
  await expect(page.locator("#bag-w-large")).toHaveText("2.72 lb");
  // toHaveText folds every space, U+202F included, so the exact characters are read from the DOM: the imperial text
  // is the build's data-i as written, and the volume stays in litres (units rule 5).
  await expect.poll(() => page.locator("#bag-w-large").textContent()).toBe("2.72\u202flb");
  await expect.poll(() => page.locator("#bag-cap").textContent()).toBe("18 L");
  await expect(page.locator("#bag-dim")).toHaveText("17.3 in");

  // Reload with CLS observer attached from before navigation.
  await page.addInitScript(() => {
    const w = window as Window & { __cjCls?: number };
    w.__cjCls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
          if (!shift.hadRecentInput) w.__cjCls = (w.__cjCls ?? 0) + (shift.value ?? 0);
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {
      // Unsupported browser fallback.
    }
  });
  await page.reload({ waitUntil: "load" });
  await expect(page.locator("#bag-w-small")).toHaveText("12.0 oz");
  await expect(page.locator("#bag-w-large")).toHaveText("2.72 lb");
  // toHaveText folds every space, U+202F included, so the exact characters are read from the DOM: the imperial text
  // is the build's data-i as written, and the volume stays in litres (units rule 5).
  await expect.poll(() => page.locator("#bag-w-large").textContent()).toBe("2.72\u202flb");
  await expect.poll(() => page.locator("#bag-cap").textContent()).toBe("18 L");
  await expect(page.locator("#bag-dim")).toHaveText("17.3 in");
  const cls = await page.evaluate(() => (window as Window & { __cjCls?: number }).__cjCls ?? 0);
  expect(cls).toBe(0);

  // Switch back to metric and confirm exact original static text returns.
  await page.locator('[data-units-set="metric"]').click();
  await expect(page.locator("#bag-w-small")).toHaveText("340 g");
  await expect(page.locator("#bag-w-large")).toHaveText("1.23 kg");
  await expect(page.locator("#bag-cap")).toHaveText("18 L");
  await expect(page.locator("#bag-dim")).toHaveText("440 mm");

  // Malformed localStorage units value falls back to metric.
  await page.evaluate((key) => localStorage.setItem(key, "furlongs"), UNITS_KEY);
  await page.reload({ waitUntil: "load" });
  // The controls module has run (it reveals the controls), so its reading of the saved value is checked too.
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  await expect(page.locator("#bag-w-small")).toHaveText("340 g");
  expect(problems).toEqual([]);
});

test.describe("in a United States time zone (units rule 7)", () => {
  test.use({ timezoneId: "America/New_York" });

  test("shows imperial before first paint when nothing is saved, and keeps a reader's choice of metric", async ({
    page,
  }) => {
    const problems = await watchErrors(page);
    await page.goto(`${fixture.origin}/fixture-bag`);
    await page.evaluate((key) => localStorage.removeItem(key), UNITS_KEY);
    await page.reload({ waitUntil: "load" });
    expect(await page.evaluate(() => document.documentElement.dataset.units)).toBe("imperial");
    await expect(page.locator("#bag-w-small")).toHaveText("12.0 oz");
    await expect(page.locator('[data-units-set="imperial"]')).toHaveAttribute("aria-pressed", "true");

    await page.locator('[data-units-set="metric"]').click();
    await expect(page.locator("#bag-w-small")).toHaveText("340 g");
    await page.reload({ waitUntil: "load" });
    await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.dataset.units)).toBeUndefined();
    await expect(page.locator("#bag-w-small")).toHaveText("340 g");
    await expect(page.locator('[data-units-set="metric"]')).toHaveAttribute("aria-pressed", "true");
    expect(problems).toEqual([]);
  });
});

test("listing island stays unloaded on content pages and sorts/filters cards and table on the listing", async ({
  page,
}) => {
  const problems = await watchErrors(page);
  const requested: string[] = [];
  page.on("request", (req) => requested.push(new URL(req.url()).pathname));

  // Content page never loads the listing island or listing controls.
  await page.goto(`${fixture.origin}/fixture-bag`, { waitUntil: "networkidle" });
  await page.waitForTimeout(250);
  expect(requested).toContain(`/assets/${fixture.bagControlsAsset}`);
  expect(requested).not.toContain(`/assets/${fixture.listingControlsAsset}`);
  expect(requested).not.toContain(`/assets/${fixture.listingAsset}`);

  // Listing page loads the listing island on first interaction.
  await page.goto(`${fixture.origin}/fixture-listing`, { waitUntil: "load" });
  // The boot snippet adds the controls module after the page has loaded and painted (ADR-0051); wait for it.
  await expect(page.locator('[data-controls="listing"]')).toBeVisible();
  await page.locator("[data-sort-select]").focus();
  // The island marks the controls ready and announces nothing on mounting: the page is as it was (A-9).
  await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();
  await expect(page.locator("[data-listing-status]")).toHaveText("");
  expect(requested).toContain(`/assets/${fixture.listingAsset}`);

  // Sort cards heaviest first and verify DOM order matches visual order.
  await page.locator("[data-sort-select]").selectOption("weight-desc");
  await expect(page.locator("[data-listing-status]")).toHaveText("Showing 4 of 4 packs, heaviest first.");
  const cardOrder = await page
    .locator('[data-list="builds"] [data-model]')
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-model")));
  expect(cardOrder).toEqual(["haul-35", "trail-30", "day-24", "feather-18"]);

  // Filter by maker and fabric.
  await page.locator("[data-filter-maker]").selectOption("Alpha Packs");
  await expect(page.locator("[data-listing-status]")).toHaveText("Showing 2 of 4 packs, heaviest first.");
  await expect(page.locator('[data-list="builds"] [data-model]:visible')).toHaveCount(2);
  await expect(page.locator("table[data-sortable] tbody tr:visible")).toHaveCount(2);
  await expect(page.locator("[data-filter-reset]")).toBeVisible();

  await page.locator("[data-filter-fabric]").selectOption("EcoPak");
  await expect(page.locator("[data-listing-status]")).toHaveText("No packs match the selected filters.");
  await expect(page.locator('[data-list="builds"] [data-model]:visible')).toHaveCount(0);

  await page.locator("[data-filter-reset]").click();
  await expect(page.locator('[data-list="builds"] [data-model]:visible')).toHaveCount(4);

  // Sort comparison table numerically by Weight ascending, then descending.
  const weightHeader = page.locator('th[data-sort-key="weight"]');
  await weightHeader.locator("button").click();
  await expect(weightHeader).toHaveAttribute("aria-sort", "ascending");
  const rowsAsc = await page
    .locator("table[data-sortable] tbody tr")
    .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-model")));
  expect(rowsAsc).toEqual(["feather-18", "day-24", "trail-30", "haul-35"]);

  await weightHeader.locator("button").click();
  await expect(weightHeader).toHaveAttribute("aria-sort", "descending");
  const rowsDesc = await page
    .locator("table[data-sortable] tbody tr")
    .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-model")));
  expect(rowsDesc).toEqual(["haul-35", "trail-30", "day-24", "feather-18"]);
  expect(problems).toEqual([]);
});

test("controls are keyboard operable, respect reduced motion, fit 320 px, and pass axe WCAG 2.2 AA", async ({
  page,
}) => {
  const problems = await watchErrors(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${fixture.origin}/fixture-listing`, { waitUntil: "load" });
  // The boot snippet adds the controls module after the page has loaded and painted (ADR-0051); wait for it.
  await expect(page.locator('[data-controls="listing"]')).toBeVisible();
  // The listing island loads on first interaction.
  await page.locator("[data-sort-select]").focus();
  await expect(page.locator("[data-controls='listing'][data-ready]").first()).toBeAttached();

  // Reduced motion disables control button transitions.
  const transitionDuration = await page
    .locator('[data-theme-set="dark"]')
    .evaluate((el) => Number.parseFloat(getComputedStyle(el).transitionDuration));
  expect(transitionDuration).toBeLessThanOrEqual(0.001);

  // Keyboard focus & activation with visible focus ring.
  await page.locator('[data-theme-set="dark"]').focus();
  await page.keyboard.press("Tab"); // moves to Metric button with keyboard focus-visible
  const ring = await page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return false;
    const style = getComputedStyle(el);
    return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) >= 2;
  });
  expect(ring).toBe(true);

  await page.keyboard.press("Tab"); // Imperial button
  await page.keyboard.press("Enter");
  await expect(page.locator('[data-units-set="imperial"]')).toHaveAttribute("aria-pressed", "true");

  // Axe in default theme, dark override, and light override.
  for (const theme of ["system", "dark", "light"] as const) {
    await page.locator(`[data-theme-set="${theme}"]`).click();
    const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    expect(
      results.violations.map((v) => `${theme} ${v.id}: ${v.nodes.length}`),
      theme,
    ).toEqual([]);
  }

  // No sideways overflow at 320 px wide with controls shown.
  await page.setViewportSize({ width: 320, height: 640 });
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth).toBeLessThanOrEqual(320);
  expect(problems).toEqual([]);
});
