import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { drawingPaint } from "./drawing-paint.ts";

/**
 * Windows contrast themes (forced colours), and the hover rule on pressed toggles, in both colour schemes at desktop
 * and phone sizes (playwright.config.ts). Under forced colours the site theme can be switched by hand against the
 * contrast theme, so each check runs with both site themes.
 */

const LISTING = "/uhmwpe-backpacks";
const BAG = "/bags/aer-travel-pack-4-28l";
const NOTE = "/fabrics/dcf";
const SITE_THEMES = ["light", "dark"] as const;

const style = (target: Locator, property: string, pseudo?: string) =>
  target.evaluate((el, [name, part]) => getComputedStyle(el, part || null).getPropertyValue(name as string), [
    property,
    pseudo ?? "",
  ] as const);

/** The channels of a computed `rgb()` or `rgba()` colour; alpha is 1 when it is left out. */
function channels(colour: string): [number, number, number, number] {
  const parts = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1]?.split(/[ ,/]+/);
  if (!parts) throw new Error(`not an rgb colour: ${colour}`);
  const [r = 0, g = 0, b = 0, a = 1] = parts.map(Number);
  return [r, g, b, a];
}

/** WCAG contrast of two opaque colours. */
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

/** Opens a page with the site theme set by hand, once its controls (where it has any) are wired. */
async function open(page: Page, path: string, theme: (typeof SITE_THEMES)[number]): Promise<void> {
  await page.goto(path);
  await expect(page.locator('[data-controls="prefs"]').first()).toBeVisible();
  await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
}

/** A fill as painted over the page: Chromium's emulated `Highlight` is partly transparent. */
function over(fill: string, page: string): string {
  const [r, g, b, a] = channels(fill);
  const under = channels(page);
  const mix = [r, g, b].map((c, i) => Math.round(c * a + (under[i] as number) * (1 - a)));
  return `rgb(${mix.join(", ")})`;
}

/** The state shows: the chosen option's fill differs from another's, and its label reads on that fill. */
async function expectStateShown(on: Locator, off: Locator | string, what: string): Promise<void> {
  // The pointer rests nowhere near either, so neither carries a hover style.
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

/** Saved site colours never override a contrast theme's drawing palette. */
async function expectDrawingPalette(page: Page, images: Locator, what: string): Promise<void> {
  expect(await images.count(), what).toBeGreaterThan(0);
  const dark = await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches);
  const filters = await images.evaluateAll((els) => els.map((el) => getComputedStyle(el).filter));
  expect([...new Set(filters)], what).toEqual([dark ? "invert(1)" : "none"]);
  await drawingPaint(page, images.filter({ visible: true }).first());
}

test("forced colours keep pressed toggles and checked pills distinct from the others", async ({ page }) => {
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

    const chips = page.locator("[data-filter-class]");
    await chips.first().click();
    await expectStateShown(chips.first(), chips.nth(1), `${theme}: class chip`);
    await chips.first().click();

    const builds = page.locator(".card .bsw").first().locator(".pill");
    await expectStateShown(builds.first(), builds.nth(1), `${theme}: build pill`);

    // The views switch shows only where the card has one column.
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

test("forced colours keep the chart's marks and legend visible on the contrast theme", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  // `#map` uses `content-visibility: auto`: its switch transitions start once it is in view (#52), so bring it there
  // and give it a frame before waiting for them.
  const settle = async () => {
    await page.locator("#map").scrollIntoViewIfNeeded();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  };
  for (const theme of SITE_THEMES) {
    await open(page, LISTING, theme);
    const canvas = await style(page.locator("body"), "background-color");
    const canvasText = await systemColour(page, "CanvasText");
    for (const unit of ["metric", "imperial"] as const) {
      if (unit === "imperial") {
        await page.locator('[data-units-set="imperial"]').click();
        await settle();
      }
      // Every shown mark and line against the page the contrast theme paints, whichever site theme is chosen, in each
      // unit. The chart keeps the other unit's elements (`.u-i` in metric, `.u-m` in imperial) drawn but hidden for the
      // unit switch's crossfade, and fades out a slot's line where the unit showing has none (`no-m`, `no-i` on the
      // slot's own group, a direct child of the chart; the line's inner clip group never carries them), so skip them.
      const hidden = unit === "metric" ? "u-i" : "u-m";
      const ray = `.chart > g:not(.${unit === "metric" ? "no-m" : "no-i"}) .ray`;
      const grid = `.chart .grid:not(.${hidden})`;
      const painted: [string, string][] = [
        [".chart .ax", "stroke"],
        [ray, "stroke"],
        [grid, "stroke"],
        [".chart .leader", "stroke"],
        [".chart .lbl", "fill"],
        [`.chart .tick:not(.${hidden})`, "fill"],
        [`.chart .ray-l:not(.${hidden})`, "fill"],
        [".chart .vbar.c-structured", "stroke"],
        [".chart .vbar.c-ultralight", "stroke"],
        [".chart .dot.c-structured", "fill"],
        [".chart .dot.c-ultralight", "fill"],
        [".chart .dot.c-packable", "stroke"],
      ];
      // Text reads at 4.5:1 (WCAG 1.4.3); graphical marks at 3:1 (1.4.11).
      const text = new Set([".chart .lbl", `.chart .tick:not(.${hidden})`, `.chart .ray-l:not(.${hidden})`]);
      for (const [selector, property] of painted) {
        const what = `${theme}, ${unit}: ${selector}`;
        // Every match, not the first: a secondary build's dot (`dot-2`) is drawn fainter than its model's first.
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
          // The range bars are outlines only: a fill, drawn full strength, would swallow the dots they join.
          if (selector.includes(".vbar")) expect(mark.fill, `${what} #${i} fill`).toBe("none");
          if (selector === grid) {
            expect(mark.paint, `${what} grid colour`).toBe(canvasText);
            expect(mark.dash, `${what} grid dash`).not.toBe("none");
          }
          if (selector === ray) expect(Number.parseFloat(mark.opacity), `${what} ray opacity`).toBe(1);
          // Paint alpha, stroke/fill-opacity and element opacity all fade the mark over the page.
          const [r, g, b, a] = channels(mark.paint);
          const alpha = a * Number.parseFloat(mark.po) * Number.parseFloat(mark.opacity);
          const colour = over(`rgba(${r}, ${g}, ${b}, ${alpha})`, canvas);
          expect(contrast(colour, canvas), `${what} #${i} ${property}`).toBeGreaterThanOrEqual(
            text.has(selector) ? 4.5 : 3,
          );
        }
      }
    }
    // Back to metric, so the unit choice does not carry into the next theme's page.
    await page.locator('[data-units-set="metric"]').click();
    await settle();
    for (const c of ["structured", "ultralight"]) {
      const swatch = await style(page.locator(`.lg.c-${c}`), "background-color", "::before");
      expect(channels(swatch)[3], `${theme}: ${c} swatch is filled`).toBe(1);
      expect(contrast(swatch, canvas), `${theme}: ${c} swatch`).toBeGreaterThanOrEqual(3);
    }
    const ring = await style(page.locator(".lg.c-packable"), "border-top-color", "::before");
    expect(contrast(ring, canvas), `${theme}: packable swatch`).toBeGreaterThanOrEqual(3);
  }
});

/** The colours of a control's two-band inset ring (the 1.5 px edge band, then the 3 px one), or null when it has none. */
async function insetBands(target: Locator): Promise<{ edge: string; inner: string } | null> {
  const shadow = await style(target, "box-shadow");
  const bands = /^(rgba?\([^)]+\)) 0px 0px 0px 1\.5px inset, (rgba?\([^)]+\)) 0px 0px 0px 3px inset$/.exec(shadow);
  return bands ? { edge: bands[1] as string, inner: bands[2] as string } : null;
}

/** The colour of the 3 px band of a control's inset ring, the one in the theme's text colour, or null. */
async function insetRing(target: Locator): Promise<string | null> {
  return (await insetBands(target))?.inner ?? null;
}

/** What a system colour keyword resolves to under the emulated contrast theme. */
const systemColour = (page: Page, keyword: string) =>
  page.evaluate((value) => {
    const probe = document.body.appendChild(document.createElement("span"));
    probe.style.setProperty("forced-color-adjust", "none");
    probe.style.color = value;
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, keyword);

test("forced colours mark pressed toggles and checked pills by shape when Highlight matches the page", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  const viewport = page.viewportSize();
  for (const theme of SITE_THEMES) {
    if (viewport) await page.setViewportSize(viewport);
    await open(page, LISTING, theme);
    const chips = page.locator("[data-filter-class]");
    await chips.first().click();
    // The chip hides and reorders cards once the listing script has loaded; the pills are then taken from cards it
    // leaves shown, held by id.
    await expect(page.locator(".card").filter({ visible: false }).first()).toBeAttached();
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
      // The edge band is HighlightText, which the theme pairs with Highlight, so the ring shows on the fill even where
      // the text colour is close to Highlight.
      const highlightText = await systemColour(page, "HighlightText");
      expect((await insetBands(on))?.edge, `${theme}: ${what} edge band`).toBe(highlightText);
      expect(
        contrast(highlightText, await systemColour(page, "Highlight")),
        `${theme}: ${what} edge band on Highlight`,
      ).toBeGreaterThanOrEqual(3);
      // Playwright cannot set a contrast theme's palette, so the chosen control's Highlight fill and border are
      // replaced here by what they would resolve to in a theme where Highlight equals the page or button colour.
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
    // The filter is remembered, so release it before leaving the listing.
    await chips.first().click();
    // The views switch shows only where the card has one column.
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

test("a pressed toggle keeps its label at AA contrast against its fill under the pointer", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(LISTING);
  const metric = page.locator('[data-units-set="metric"]');
  await expect(metric).toBeVisible();
  const chip = page.locator("[data-filter-class]").first();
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

test("forced colours keep the focus ring on a pressed toggle and a checked pill at 3:1 against the page", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  for (const theme of SITE_THEMES) {
    await open(page, LISTING, theme);
    const canvas = await style(page.locator("body"), "background-color");
    const targets: [Locator, string][] = [
      [page.locator('.control-group button[aria-pressed="true"]').first(), "pressed toggle"],
      [page.locator(".card .bsw").first().locator(".pill:has(input:checked) input"), "checked pill"],
    ];
    for (const [target, what] of targets) {
      // A key press first, so the browser treats the focus as keyboard focus and draws :focus-visible.
      await page.keyboard.press("Shift");
      await target.focus();
      expect(await target.evaluate((el) => el.matches(":focus-visible")), `${theme}: ${what} focus-visible`).toBe(true);
      expect(await style(target, "outline-style"), `${theme}: ${what} outline`).not.toBe("none");
      const ring = await style(target, "outline-color");
      expect(contrast(over(ring, canvas), canvas), `${theme}: ${what} ring against the page`).toBeGreaterThanOrEqual(3);
    }
  }
});
