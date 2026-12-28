import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { openingKey } from "../apps/web/src/drawing-sets.ts";
import { BODY_BOXES, DRAWINGS } from "../apps/web/src/drawings.ts";
import { CARDS_IN_HTML } from "../apps/web/src/routes.ts";
import { modelsByLightest } from "../apps/web/src/view.ts";
import { cardFigures } from "./card-figures.ts";
import { hasVolume } from "./charted-bags.ts";
import { cardDrawings, exportedModels } from "./drawing-catalogue.ts";
import { filteredByLightest } from "./filtered-order.ts";
import { cardPages, comparisonOf, watch } from "./ready.ts";

const shared = "/slings?type=sling&style=sacoche&sort=weight-desc#type=crossbody";
const normalized = "/slings?type=crossbody&style=sacoche&sort=weight-desc";

const bags = exportedModels().filter((m) => ["sling", "crossbody", "hip-pack"].includes(m.category));
const slings = bags.filter((m) => m.category === "sling");
const crossbodies = bags.filter((m) => m.category === "crossbody");
const sacoches = crossbodies.filter((m) => m.subStyles?.includes("sacoche"));
const weights = (model: (typeof bags)[number]) => model.builds.map((b) => b.weightGrams);
const allWeights = bags.flatMap(weights);
const cardsVisible = ".cards .card:visible";
// Past CARDS_IN_HTML bags the list is split into numbered pages, with its comparison on a page of its own.
const numbered = bags.length > CARDS_IN_HTML;

test("fabric cards hold their longest names at 320 px with 200% text, and the page never scrolls sideways", {
  tag: "@phone-light",
}, async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "the browser's text size is set through the Chromium DevTools protocol");
  await page.setViewportSize({ width: 320, height: 640 });
  await (await page.context().newCDPSession(page)).send("Page.setFontSizes", { fontSizes: { standard: 32 } });
  for (const path of ["/slings", "/pouches"]) {
    await page.goto(path);
    await page.evaluate(() => document.fonts.load("800 36px Archivo"));
    // The font is optional: a first visit can keep the fallback, the next one has it.
    await page.reload();
    const { over, width } = await page.locator(".fabric-grid").evaluate((grid) => ({
      over: [...grid.children]
        .filter((card) => card.getBoundingClientRect().right > grid.getBoundingClientRect().right + 0.5)
        .map((card) => card.querySelector("h3")?.textContent),
      width: document.documentElement.scrollWidth,
    }));
    expect(over, path).toEqual([]);
    expect(width, path).toBeLessThanOrEqual(320);
  }
});

async function expectModels(items: Locator, models: typeof bags, attribute = "data-model") {
  expect(models.length).toBeGreaterThan(0);
  // Waits for the bags, not their number: a filtered list can hold as many cards as the page it replaces.
  await expect
    .poll(() =>
      items.evaluateAll(
        (nodes, attr) => nodes.map((n) => n.getAttribute(attr) ?? "").sort((a, b) => a.localeCompare(b)),
        attribute,
      ),
    )
    .toEqual(models.map((m) => m.slug).sort((a, b) => a.localeCompare(b)));
}

/** These bags' cards, or the first page of them when the list is numbered and they need more than one. */
async function expectCards(page: Page, models: typeof bags) {
  const cards = page.locator(cardsVisible);
  if (!numbered || models.length <= CARDS_IN_HTML) return expectModels(cards, models);
  await expect(page.locator("[data-count]")).toContainText(
    models === bags ? `${bags.length} bags` : `${models.length} of ${bags.length} bags`,
  );
  const first = (models === bags ? modelsByLightest(models) : filteredByLightest(models)).slice(0, CARDS_IN_HTML);
  await expect
    .poll(() => cards.evaluateAll((all) => all.map((el) => el.getAttribute("data-model"))))
    .toEqual(first.map((m) => m.slug));
}

test("Type applies the whole shared selection, including on reload and Back", async ({ page }) => {
  const errors = await watch(page);
  await page.goto(shared);
  await expect(page).toHaveURL(normalized);
  const cards = page.locator(cardsVisible);
  await expectModels(cards, sacoches);
  for (const model of sacoches) {
    const [figures] = await cardFigures(page.locator(`${cardsVisible}[data-model="${model.slug}"]`));
    expect(figures?.grams.toSorted((a, b) => a - b)).toEqual(weights(model).toSorted((a, b) => a - b));
  }
  await expect(page.locator("[data-count]")).toContainText(`${sacoches.length} of ${bags.length} bags`);
  await page.locator("#vplot").scrollIntoViewIfNeeded();
  const charted = bags.filter(hasVolume);
  await expectModels(page.locator("#vplot [data-point]"), charted, "data-m");
  await expectModels(
    page.locator("#vplot [data-dim]"),
    charted.filter((m) => !sacoches.includes(m)),
    "data-m",
  );
  if (!numbered) {
    await expectModels(page.locator("#table tr[data-model]:visible"), sacoches);
    await expect(page.locator("#table table")).toHaveAttribute("data-mark-filtered", "");
    await page.locator("#table").scrollIntoViewIfNeeded();
    await expect(page.locator("#table [data-controls=listing][data-ready]").first()).toBeVisible();
    await expect(page.locator("#table tr[data-model]:visible .mk")).toHaveCount(0);
  }
  await page.reload();
  await expectModels(cards, sacoches);
  await page.getByRole("link", { name: "Show all", exact: true }).click();
  await expectCards(page, bags);
  await page.goBack();
  await expect(page).toHaveURL(normalized);
  await expectModels(cards, sacoches);
  expect(errors).toEqual([]);
});

test("direct Type links, keyboard reset and ordinary anchors", async ({ page }) => {
  await page.goto("/slings?type=sling#packs");
  await expectCards(page, slings);
  await expect(page).toHaveURL("/slings?type=sling#packs");
  await expect(page.locator("[data-count]")).toHaveText(
    `${slings.length} of ${bags.length} bags · Weight: lightest first${numbered && slings.length > CARDS_IN_HTML ? ` · Page 1 of ${Math.ceil(slings.length / CARDS_IN_HTML)}` : ""}`,
  );
  await expect(page.locator("#packs")).toBeInViewport();
  expect(await page.locator("#packs").evaluate((el) => Math.abs(el.getBoundingClientRect().top))).toBeLessThanOrEqual(
    1,
  );
  await page.getByRole("button", { name: "Filter and sort", exact: true }).click();
  const type = page.getByLabel("Type", { exact: true });
  await expect(type).toHaveValue("sling");
  await type.press("a");
  await expectCards(page, bags);
  await expect(page).toHaveURL("/slings#packs");
  await type.selectOption("crossbody");
  await expect(page).toHaveURL("/slings?type=crossbody#packs");
  await expectModels(page.locator(cardsVisible), crossbodies);
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
    .analyze();
  expect(results.violations).toEqual([]);
});

test("sort alone waits for Apply and the names on the graph stay separate", async ({ page }) => {
  await page.goto("/slings?sort=weight-desc");
  const first = page.locator(".card").first();
  expect(Math.min(...allWeights)).toBeLessThan(Math.max(...allWeights));
  // A numbered list applies a shared sort at once, because each of its pages has an address.
  if (!numbered) {
    expect(Math.min(...((await cardFigures(first))[0]?.grams ?? []))).toBe(Math.min(...allWeights));
    await page.getByRole("button", { name: "Apply shared filters and sort" }).click();
  }
  // Descending order uses the heavy end of the range.
  await expect
    .poll(async () => Math.max(...((await cardFigures(first))[0]?.grams ?? [])))
    .toBe(Math.max(...allWeights));
  const firstSlug = await first.getAttribute("data-model");
  const heaviest = bags.find((m) => m.slug === firstSlug);
  if (!heaviest) throw new Error(`Unknown first bag: ${firstSlug}`);
  expect(Math.max(...weights(heaviest))).toBe(Math.max(...allWeights));
  expect(Math.min(...((await cardFigures(first))[0]?.grams ?? []))).toBe(Math.min(...weights(heaviest)));
  await page.emulateMedia({ forcedColors: "active" });
  await page.locator("#vplot").scrollIntoViewIfNeeded();
  for (const units of ["Metric", "Imperial"]) {
    await page.getByRole("button", { name: units, exact: true }).click();
    // The redraw that puts the unit on the axis also places the names for it.
    await expect(page.locator("#vplot svg.chart text").first()).toHaveText(units === "Metric" ? "g" : "lb");
    const names = await page.locator("#vplot [data-m]:has(text)").evaluateAll((bags) =>
      bags.map((bag) => ({
        slug: (bag as SVGElement).dataset.m,
        lines: [...bag.querySelectorAll("text")].map((line) => line.getBoundingClientRect().toJSON()),
      })),
    );
    // Bags whose marks sit close together, each with its name: the first two on a wide screen, the last two on a phone.
    for (const slug of ["bellroy-venture-ready-sling-2-5l", "bellroy-venture-ready-sling-4l", "osprey-daylite-sling"])
      expect(
        names.map((bag) => bag.slug),
        units,
      ).toContain(slug);
    // Every pair, so the closest two are always among them, whichever bags are added.
    let closest = Number.POSITIVE_INFINITY;
    const overlapping: string[] = [];
    for (const [i, a] of names.entries())
      for (const b of names.slice(i + 1))
        for (const p of a.lines)
          for (const q of b.lines) {
            const [x, y] = [Math.max(p.left - q.right, q.left - p.right), Math.max(p.top - q.bottom, q.top - p.bottom)];
            if (x < 0 && y < 0) overlapping.push(`${a.slug} / ${b.slug}`);
            closest = Math.min(closest, Math.hypot(Math.max(x, 0), Math.max(y, 0)));
          }
    expect(overlapping).toEqual([]);
    expect(closest, "two names sit close together").toBeLessThan(15);
  }
});

test("the aliases carry the query through a temporary redirect", async ({ page, request }) => {
  const slash = await request.get("/slings/?sort=weight-desc", { maxRedirects: 0 });
  expect(slash.status()).toBe(307);
  expect(slash.headers().location).toMatch(/\/slings\?sort=weight-desc$/);
  for (const [path, type] of [
    ["/crossbodies", "crossbody"],
    ["/crossbodies/", "crossbody"],
    ["/hip-packs", "hip-pack"],
    ["/hip-packs/", "hip-pack"],
  ]) {
    const response = await request.get(`${path}?sort=weight-desc`, { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toMatch(new RegExp(`/slings\\?sort=weight-desc#type=${type}$`));
    await page.goto(`${path}?sort=weight-desc`);
    await expect(page).toHaveURL(`/slings?type=${type}&sort=weight-desc`);
  }
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("all cards and the comparison remain available", async ({ page }) => {
    const query = shared.slice("/slings".length);
    const found: string[] = [];
    for (const path of await cardPages(page.request, "/slings")) {
      await page.goto(path + query);
      found.push(...(await page.locator(cardsVisible).evaluateAll((all) => all.map((el) => el.id))));
      await expect(page.locator("[data-facets]")).toBeHidden();
    }
    expect(found).toHaveLength(bags.length);
    expect(new Set(found)).toEqual(new Set(bags.map((m) => `bag-${m.slug}`)));
    await page.goto((await comparisonOf(page.request, "/slings")) + query);
    await expectModels(page.locator("#table tr[data-model]:visible"), bags);
  });
});

test("each card paints its listing views with rulers and a reachable final view", async ({ page }) => {
  const drawn = bags
    .map((model) => ({
      model,
      views: cardDrawings(model.slug).filter((d) => ["front", "side", "back", "three-quarter"].includes(d.view)),
    }))
    .filter((b) => b.views.length);
  expect(drawn.some((b) => b.views.some((d) => d.view === "front" || d.view === "back"))).toBe(true);
  const seen: (string | undefined)[] = [];
  const listed: string[] = [];
  for (const path of await cardPages(page.request, "/slings")) {
    await page.goto(path);
    listed.push(...(await page.locator(cardsVisible).evaluateAll((all) => all.map((el) => el.id))));
    // In page order: a jump over cards not yet laid out moves the view again once they are.
    const slugs = await page
      .locator(".drawing-strip")
      .evaluateAll((all) => all.map((el) => el.closest<HTMLElement>(".card")?.dataset.model));
    seen.push(...slugs);
    for (const slug of slugs) {
      const bag = drawn.find(({ model }) => model.slug === slug);
      const expected = bag?.views ?? [];
      const strip = page.locator(`.card[data-model="${slug}"] .drawing-strip`);
      await strip.scrollIntoViewIfNeeded();
      const boxes = BODY_BOXES[(bag && DRAWINGS[openingKey(bag.model)]) ?? ""];
      const measured = expected.filter((d) => d.view === "front" || d.view === "back");
      // A view drawn at an angle has both its lines turned; every other has one height line beside the row.
      const tilted = measured.filter((d) => boxes?.[d.view as "front" | "back"]?.[3] !== undefined).length;
      if (measured.length > tilted) await expect(strip.locator(".dh:visible").first()).toBeVisible();
      await expect(strip.locator(".tilt-line .dw:visible")).toHaveCount(2 * tilted);
      await expect(strip.locator(".dw:not(.tilt-line *)")).toHaveCount(
        expected.filter((d) => d.view !== "three-quarter").length - tilted,
      );
      const views = strip.locator("img");
      await expect(views).toHaveCount(expected.length);
      for (const image of await views.all()) {
        // To the view's own resting place in the strip: a shorter scroll snaps back to the view before.
        await image.evaluate(async (el) => {
          el.closest(".vw")?.scrollIntoView({ behavior: "instant", block: "nearest", inline: "start" });
          if (el instanceof HTMLImageElement) await el.decode();
        });
        await expect(image).toBeInViewport();
        const past = () =>
          image.evaluate((el) => {
            const { left, right } = el.getBoundingClientRect();
            return Math.max(-left, right - innerWidth);
          });
        // The strip snaps to a view a moment after a scroll.
        await expect.poll(past, `${slug}: the drawing shows whole`).toBeLessThanOrEqual(0.5);
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
  expect(listed).toHaveLength(bags.length);
  expect(new Set(listed)).toEqual(new Set(bags.map((m) => `bag-${m.slug}`)));
  expect(seen).toHaveLength(drawn.length);
  expect(new Set(seen)).toEqual(new Set(drawn.map(({ model }) => model.slug)));
});

for (const width of [320, 390, 1280]) {
  test(`shared Type leaves every jump link where it was at ${width}px when controls arrive after paint`, async ({
    page,
  }) => {
    test.skip(numbered, "a numbered list has no jump links to its bags");
    await page.setViewportSize({ width, height: 900 });
    const gate = Promise.withResolvers<void>();
    await page.route("**/listing-controls-*.js", async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.goto("/slings?type=sling", { waitUntil: "domcontentloaded" });
    const links = page.locator(".bhero .jump li");
    const places = () =>
      links.evaluateAll((items) =>
        items.map((li) => {
          const { left, top } = li.getBoundingClientRect();
          return [
            li.textContent,
            Math.round(left + scrollX),
            Math.round(top + scrollY),
            !li.hasAttribute("hidden"),
          ] as const;
        }),
      );
    const before = await places();
    gate.resolve();
    await expectCards(page, slings);
    const after = await places();
    expect(after.some(([, , , shown]) => !shown)).toBe(true);
    expect(after.filter(([, , , shown]) => shown)).toEqual(
      before.filter((_, i) => after[i]?.[3]).map(([text, left, top]) => [text, left, top, true]),
    );
  });
}

for (const { width, hash } of [320, 390, 1280].flatMap((width) =>
  ["#map", "#%6dap"].map((hash) => ({ width, hash })),
)) {
  test(`shared Type keeps ${hash} in place at ${width}px when controls arrive after paint`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const gate = Promise.withResolvers<void>();
    await page.route("**/listing-controls-*.js", async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.goto(`/slings?type=sling${hash}`, { waitUntil: "domcontentloaded" });
    const section = page.locator("#map");
    await expect(section).toBeInViewport();
    const before = await section.evaluate(async (el) => {
      await document.fonts.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      let shift = 0;
      const record = (entries: PerformanceEntry[]) => {
        for (const entry of entries) shift += (entry as PerformanceEntry & { value: number }).value;
      };
      const observer = new PerformanceObserver((list) => record(list.getEntries()));
      observer.observe({ type: "layout-shift" });
      Object.assign(window, {
        readShift: () => {
          record(observer.takeRecords());
          return shift;
        },
      });
      return el.getBoundingClientRect().top;
    });
    gate.resolve();
    await expectCards(page, slings);
    await expect(page).toHaveURL(`/slings?type=sling${hash}`);
    const after = await section.evaluate(async (el) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return {
        top: el.getBoundingClientRect().top,
        shift: (window as unknown as { readShift: () => number }).readShift(),
      };
    });
    expect.soft(Math.abs(after.top - before)).toBeLessThanOrEqual(1);
    expect(after.shift).toBe(0);
    await expect(section).toBeInViewport();
  });
}

/** The fabrics of the hip packs, in the key's order. The whole list has one more between two of them. */
const HIP_PACK_FABRICS = ["Nylon", "X-Pac", "ECOPAK", "Canvas"];

for (const width of [390, 1280]) {
  test(`the graph's key closes up the fabrics a Type leaves out at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const key = page.locator("#vplot small span:visible");
    const closedUp = async () => {
      await expect(key).toHaveText(HIP_PACK_FABRICS);
      const boxes = await key.evaluateAll((spans) => spans.map((el) => el.getBoundingClientRect().toJSON()));
      for (const [i, box] of boxes.slice(1).entries()) {
        expect(box.top).toBe(boxes[i].top);
        expect(box.left - boxes[i].right).toBeLessThan(20);
      }
    };
    await page.goto("/slings?type=hip-pack#map");
    await closedUp();
    // Chosen by hand from the whole list, the same Type gives the same key.
    await page.goto("/slings");
    const all = await page.locator("#vplot small span").allTextContents();
    const between = all.slice(all.indexOf("Nylon"), all.indexOf("Canvas"));
    expect(between.filter((name) => !HIP_PACK_FABRICS.includes(name))).toContain("UHMWPE");
    await page.locator("[data-facets-open]").click();
    await page.locator("#cj-type").selectOption("hip-pack");
    await page.locator("#map").scrollIntoViewIfNeeded();
    await closedUp();
  });

  test(`the graph waits for the cards a shared Type needs at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const gate = Promise.withResolvers<void>();
    await page.route("**/later-*.json", async (route) => {
      await gate.promise;
      await route.continue();
    });
    await page.goto("/slings?type=hip-pack#map");
    await expect(page.locator("[data-count]")).toHaveText("Loading…");
    await page.evaluate(async () => {
      for (let frame = 0; frame < 10; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    // Its first draw has the Type applied, so nothing in its key moves.
    await expect(page.locator("#vplot picture")).toBeAttached();
    expect(
      await page.evaluate(() => performance.getEntriesByType("resource").map(({ name }) => name)),
    ).not.toContainEqual(expect.stringMatching(/weight-chart-.*\.js/));
    gate.resolve();
    await expect(page.locator("#vplot small span:visible")).toHaveText(HIP_PACK_FABRICS);
  });

  test(`the graph's key shows without its live chart at ${width}px`, async ({ browser, page, baseURL }) => {
    const spans = "#vplot small span:visible";
    const plain = await browser.newPage({
      javaScriptEnabled: false,
      baseURL: baseURL ?? "",
      viewport: { width, height: 900 },
    });
    await plain.goto("/slings?type=hip-pack#map");
    const all = await plain.locator(spans).allTextContents();
    await plain.close();
    expect(all).toEqual(expect.arrayContaining(["Nylon", "UHMWPE", "Canvas"]));

    await page.setViewportSize({ width, height: 900 });
    let failed = 0;
    await page.route("**/weight-chart-*.json", (route) => {
      failed++;
      return route.abort();
    });
    await page.goto("/slings?type=hip-pack#map");
    await expect.poll(() => failed).toBe(2);
    await expect(page.locator(spans)).toHaveCount(0);
    // The five seconds, without waiting for them.
    await page.evaluate(() => {
      for (const animation of document.getAnimations())
        if (animation instanceof CSSAnimation && animation.animationName === "show") animation.finish();
    });
    await expect(page.locator(spans)).toHaveText(all);
  });
}
