import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { drawingPaint } from "./drawing-paint.ts";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { onlySplit } from "./ready.ts";

const LISTING = "/backpacks/uhmwpe";
const BAG = "/bags/aer-travel-pack-4-28l";
const NOTE = "/fabrics/dcf";
const SITE_THEMES = ["light", "dark"] as const;

const style = (target: Locator, property: string, pseudo?: string) =>
  target.evaluate((el, [name, part]) => getComputedStyle(el, part || null).getPropertyValue(name as string), [
    property,
    pseudo ?? "",
  ] as const);

function channels(colour: string): [number, number, number, number] {
  const parts = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1]?.split(/[ ,/]+/);
  if (!parts) throw new Error(`not an rgb colour: ${colour}`);
  const [r = 0, g = 0, b = 0, a = 1] = parts.map(Number);
  return [r, g, b, a];
}

function contrast(a: string, b: string): number {
  const luminance = (colour: string) => {
    const [r, g, bl] = channels(colour)
      .slice(0, 3)
      .map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as [
      number,
      number,
      number,
    ];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

async function open(page: Page, path: string, theme: (typeof SITE_THEMES)[number]): Promise<void> {
  await page.goto(path);
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
}

function over(fill: string, page: string): string {
  const [r, g, b, a] = channels(fill);
  const under = channels(page);
  const mix = [r, g, b].map((c, i) => Math.round(c * a + (under[i] as number) * (1 - a)));
  return `rgb(${mix.join(", ")})`;
}

async function expectStateShown(on: Locator, off: Locator | string, what: string): Promise<void> {
  // Move pointer away so neither control carries a :hover style.
  await on.page().mouse.move(0, 0);
  const canvas = await style(on.page().locator("body"), "background-color");
  const fill = await style(on, "background-color");
  const painted = over(fill, canvas);
  expect(
    contrast(painted, over(typeof off === "string" ? off : await style(off, "background-color"), canvas)),
    `${what}: fill differs`,
  ).toBeGreaterThanOrEqual(3);
  expect(contrast(await style(on, "color"), painted), `${what}: label on fill`).toBeGreaterThanOrEqual(4.5);
  await on.hover();
  expect(await style(on, "background-color"), `${what}: fill under the pointer`).toBe(fill);
  expect(contrast(await style(on, "color"), painted), `${what}: label under the pointer`).toBeGreaterThanOrEqual(4.5);
}

async function expectDrawingPalette(page: Page, images: Locator, what: string): Promise<void> {
  expect(await images.count(), what).toBeGreaterThan(0);
  const dark = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const filters = await images.evaluateAll((els) => els.map((el) => getComputedStyle(el).filter));
  expect([...new Set(filters)], what).toEqual([dark ? "invert(1)" : "none"]);
  await drawingPaint(page, images.filter({ visible: true }).first());
}

test("forced colours keep pressed toggles and checked pills distinct from the others", { tag: "@desktop" }, async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  const viewport = page.viewportSize();
  for (const theme of SITE_THEMES) {
    if (viewport) await page.setViewportSize(viewport);
    await open(page, LISTING, theme);
    await expectStateShown(
      page.locator('[data-units-set="metric"]'),
      page.locator('[data-units-set="imperial"]'),
      `${theme}: units switch`,
    );

    await page.locator("[data-facets-open]").click();
    const chips = page
      .getByRole("group", { name: "Kind of pack" })
      .getByRole("button", { name: /^(Structured|Ultralight)/ });
    await chips.first().click();
    await expectStateShown(chips.first(), chips.nth(1), `${theme}: class chip`);
    await chips.first().click();

    const builds = page.locator(".card .bsw").first().locator(".pill");
    await expectStateShown(builds.first(), builds.nth(1), `${theme}: build pill`);

    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, BAG, theme);
    const views = page.locator(".vsw");
    await views.locator("input").uncheck();
    await page.mouse.move(0, 0);
    const unchecked = await style(views, "background-color");
    await views.locator("input").check();
    await expectStateShown(views, unchecked, `${theme}: views pill`);
  }
});

test("forced colours paint drawing lines in the contrast theme despite either saved site theme", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  for (const theme of SITE_THEMES) {
    await open(page, LISTING, theme);
    await expectDrawingPalette(page, page.locator(".draw img"), `${theme}: listing drawings`);
    await open(page, BAG, theme);
    await expectDrawingPalette(page, page.locator(".draw img"), `${theme}: bag drawings`);
    await page.goto(NOTE);
    await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
    await expectDrawingPalette(page, page.locator("main figure img"), `${theme}: note figures`);
  }
});

test("forced colours keep the chart's marks and legend visible on the contrast theme", { tag: "@desktop" }, async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  // The chart uses content-visibility: auto; scroll it into view and wait a frame before awaiting transitions.
  const settle = async () => {
    await page.locator("#map").scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    // Checked on every frame: `finished` settles only when Chromium draws one, and a page at rest may never do so.
    await page.waitForFunction(() => document.getAnimations().every((a) => a.playState === "finished"));
  };
  for (const theme of SITE_THEMES) {
    await open(page, "/pouches", theme);
    const canvas = await style(page.locator("body"), "background-color");
    const canvasText = await systemColour(page, "CanvasText");
    for (const unit of ["metric", "imperial"] as const) {
      if (unit === "imperial") {
        await page.locator('[data-units-set="imperial"]').click();
        await settle();
      }
      const hidden = unit === "metric" ? "u-i" : "u-m";
      const ray = `.chart > g:not(.${unit === "metric" ? "no-m" : "no-i"}) .ray`;
      const grid = `.chart .grid:not(.${hidden})`;
      const painted: [string, string][] = [
        [".chart .ax", "stroke"],
        [ray, "stroke"],
        [grid, "stroke"],
        [".chart .lbl", "fill"],
        [`.chart .tick:not(.${hidden})`, "fill"],
        [`.chart .ray-l:not(.${hidden})`, "fill"],
        [".chart .vbar.c-structured", "stroke"],
        [".chart .dot.c-structured", "fill"],
      ];
      const text = new Set([".chart .lbl", `.chart .tick:not(.${hidden})`, `.chart .ray-l:not(.${hidden})`]);
      for (const [selector, property] of painted) {
        const what = `${theme}, ${unit}: ${selector}`;
        const marks = await page.locator(selector).evaluateAll(
          (els, name) =>
            els.map((el) => {
              const s = getComputedStyle(el);
              const po = name === "stroke" ? s.strokeOpacity : name === "fill" ? s.fillOpacity : "1";
              return { paint: s.getPropertyValue(name), fill: s.fill, opacity: s.opacity, po, dash: s.strokeDasharray };
            }),
          property,
        );
        expect(marks.length, `${what} drawn`).toBeGreaterThan(0);
        for (const [i, mark] of marks.entries()) {
          if (selector.includes(".vbar")) expect(mark.fill, `${what} #${i} fill`).toBe("none");
          if (selector === grid) {
            expect(mark.paint, `${what} grid colour`).toBe(canvasText);
            expect(mark.dash, `${what} grid dash`).not.toBe("none");
          }
          if (selector === ray) {
            expect(Number.parseFloat(mark.opacity), `${what} ray opacity`).toBe(1);
            expect(mark.paint, `${what} ray colour`).toBe(canvasText);
          }
          const [r, g, b, a] = channels(mark.paint);
          const alpha = a * Number.parseFloat(mark.po) * Number.parseFloat(mark.opacity);
          const colour = over(`rgba(${r}, ${g}, ${b}, ${alpha})`, canvas);
          expect(contrast(colour, canvas), `${what} #${i} ${property}`).toBeGreaterThanOrEqual(
            text.has(selector) ? 4.5 : 3,
          );
        }
      }
    }
    await page.locator('[data-units-set="metric"]').click();
    await settle();
    const swatch = await style(page.locator(".legend .lg.c-structured"), "background-color", "::before");
    expect(channels(swatch)[3], `${theme}: structured swatch is filled`).toBe(1);
    expect(contrast(swatch, canvas), `${theme}: structured swatch`).toBeGreaterThanOrEqual(3);
    // These lists load their chart, over lines the page draws, each with a stylesheet of its own.
    for (const path of ["/backpacks", LISTING]) {
      await open(page, path, theme);
      const rays = await page
        .locator(".chart > g:not(.no-m) .ray")
        .evaluateAll((els) => els.map((el) => getComputedStyle(el).stroke));
      expect(rays.length, `${theme}: ${path} rays drawn`).toBeGreaterThan(0);
      for (const paint of rays) expect(paint, `${theme}: ${path} ray colour`).toBe(canvasText);
      await page.locator("#vplot").scrollIntoViewIfNeeded();
      await page.locator("#vplot [data-point]").first().waitFor();
      const marks = await page.locator("#vplot").evaluate((plot) => ({
        dots: [...plot.querySelectorAll(".build-dot")].map((dot) => {
          const { fill, stroke } = getComputedStyle(dot);
          return [fill, stroke].filter((paint) => paint.startsWith("rgb"));
        }),
        key: [...plot.querySelectorAll("small span")].map((entry) => [getComputedStyle(entry, "::before").color]),
      }));
      for (const [what, paints] of Object.entries(marks)) {
        // A list of one fabric has no fabric colours in its key.
        if (what === "key" && path === LISTING) expect(paints).toEqual([]);
        else expect(paints.length, `${theme}: ${path} ${what} drawn`).toBeGreaterThan(0);
        for (const paint of paints)
          expect(
            Math.max(...paint.map((colour) => contrast(over(colour, canvas), canvas))),
            `${theme}: ${path} ${what} ${paint}`,
          ).toBeGreaterThanOrEqual(3);
      }
    }
  }
});

async function insetBands(target: Locator): Promise<{ edge: string; inner: string } | null> {
  const shadow = await style(target, "box-shadow");
  const bands = /^(rgba?\([^)]+\)) 0px 0px 0px 1\.5px inset, (rgba?\([^)]+\)) 0px 0px 0px 3px inset$/.exec(shadow);
  return bands ? { edge: bands[1] as string, inner: bands[2] as string } : null;
}

async function insetRing(target: Locator): Promise<string | null> {
  return (await insetBands(target))?.inner ?? null;
}

const systemColour = (page: Page, keyword: string) =>
  page.evaluate((value) => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.setProperty("forced-color-adjust", "none");
    probe.style.color = value;
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, keyword);

for (const [path, where] of [
  [ONE_PAGE_LIST, ""],
  [LISTING, " on the published list's numbered pages"],
] as const) {
  test(`forced colours mark pressed toggles and checked pills by shape when Highlight matches the page${where}`, {
    tag: "@desktop",
  }, async ({ page, request }) => {
    if (path === LISTING) await onlySplit(request, LISTING);
    await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    const viewport = page.viewportSize();
    for (const theme of SITE_THEMES) {
      if (viewport) await page.setViewportSize(viewport);
      await open(page, path, theme);
      await page.locator("[data-facets-open]").click();
      const chips = page
        .getByRole("group", { name: "Kind of pack" })
        .getByRole("button", { name: /^(Structured|Ultralight)/ });
      await chips.first().click();
      if (path === LISTING) await expect(page.locator("[data-count]")).toHaveText(/^\d+ of \d+ /);
      else await expect(page.locator(".card").filter({ visible: false }).first()).toBeAttached();
      const shown = await page.locator(".card:visible:has(.bsw)").evaluateAll((els) => els.map((el) => el.id));
      const builds = page.locator(`#${shown[0]} .bsw .pill`);
      await page.mouse.move(0, 0);
      const pairs: [Locator, Locator, "ButtonText" | "CanvasText", string][] = [
        [
          page.locator('[data-units-set="metric"]'),
          page.locator('[data-units-set="imperial"]'),
          "ButtonText",
          "units switch",
        ],
        [chips.first(), chips.nth(1), "ButtonText", "class chip"],
        [builds.first(), builds.nth(1), "CanvasText", "build pill"],
      ];
      for (const [on, off, keyword, what] of pairs) {
        const ring = await insetRing(on);
        expect(ring, `${theme}: ${what} ring`).toBe(await systemColour(page, keyword));
        expect(ring, `${theme}: ${what} ring is not Highlight`).not.toBe(await systemColour(page, "Highlight"));
        expect(await insetRing(off), `${theme}: ${what} unchosen has no ring`).toBeNull();
        const highlightText = await systemColour(page, "HighlightText");
        expect((await insetBands(on))?.edge, `${theme}: ${what} edge band`).toBe(highlightText);
        expect(
          contrast(highlightText, await systemColour(page, "Highlight")),
          `${theme}: ${what} edge band on Highlight`,
        ).toBeGreaterThanOrEqual(3);
        // Playwright cannot customize forced-colors palettes; substitute Canvas/ButtonFace for Highlight to test low-contrast themes.
        for (const match of ["Canvas", "ButtonFace"]) {
          await on.evaluate((el: HTMLElement, value) => {
            el.style.setProperty("background-color", value, "important");
            el.style.setProperty("border-color", value, "important");
          }, match);
          const fill = await style(on, "background-color");
          expect(fill, `${theme}: ${what} fill replaced by ${match}`).toBe(await systemColour(page, match));
          const kept = await insetRing(on);
          expect(kept, `${theme}: ${what} ring with Highlight = ${match}`).not.toBeNull();
          expect(
            contrast(kept as string, over(fill, await style(page.locator("body"), "background-color"))),
            `${theme}: ${what} ring on ${match}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
      await chips.first().click();
      await page.setViewportSize({ width: 390, height: 844 });
      await open(page, BAG, theme);
      const views = page.locator(".vsw");
      const toggle = views.locator("input");
      await toggle.uncheck();
      expect(await insetRing(views)).toBeNull();
      await toggle.check();
      await page.mouse.move(0, 0);
      expect(await insetRing(views)).toBe(await systemColour(page, "CanvasText"));
      const highlightText = await systemColour(page, "HighlightText");
      expect((await insetBands(views))?.edge).toBe(highlightText);
      expect(contrast(highlightText, await systemColour(page, "Highlight"))).toBeGreaterThanOrEqual(3);
      for (const match of ["Canvas", "ButtonFace"]) {
        await views.evaluate((el: HTMLElement, value) => {
          el.style.setProperty("background-color", value, "important");
          el.style.setProperty("border-color", value, "important");
        }, match);
        const fill = await style(views, "background-color");
        expect(fill).toBe(await systemColour(page, match));
        const ring = await insetRing(views);
        expect(ring).not.toBeNull();
        expect(
          contrast(ring as string, over(fill, await style(page.locator("body"), "background-color"))),
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });
}

test("a pressed toggle keeps its label at AA contrast against its fill under the pointer", { tag: "@desktop" }, async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(LISTING);
  const metric = page.locator('[data-units-set="metric"]');
  await expect(metric).toBeVisible();
  await page.locator("[data-facets-open]").click();
  const chip = page.getByRole("button", { name: /^Structured \(/ });
  await chip.click();
  for (const toggle of [metric, chip]) {
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(0, 0);
    const fill = await style(toggle, "background-color");
    await toggle.hover();
    expect(await style(toggle, "background-color")).toBe(fill);
    expect(channels(fill)[3]).toBe(1);
    expect(contrast(await style(toggle, "color"), fill)).toBeGreaterThanOrEqual(4.5);
  }
});

test("forced colours keep the focus ring on a pressed toggle and a checked pill at 3:1 against the page", {
  tag: "@desktop",
}, async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  for (const theme of SITE_THEMES) {
    await open(page, LISTING, theme);
    const canvas = await style(page.locator("body"), "background-color");
    const targets: [Locator, string][] = [
      [page.locator('.control-group button[aria-pressed="true"]').first(), "pressed toggle"],
      [page.locator(".card .bsw").first().locator(".pill:has(input:checked) input"), "checked pill"],
    ];
    for (const [target, what] of targets) {
      // Trigger keyboard modality so Chromium draws :focus-visible on focus.
      await page.keyboard.press("Shift");
      await target.focus();
      expect(await target.evaluate((el) => el.matches(":focus-visible")), `${theme}: ${what} focus-visible`).toBe(true);
      expect(await style(target, "outline-style"), `${theme}: ${what} outline`).not.toBe("none");
      const ring = await style(target, "outline-color");
      expect(contrast(over(ring, canvas), canvas), `${theme}: ${what} ring against the page`).toBeGreaterThanOrEqual(3);
    }
  }
});
