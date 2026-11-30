import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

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
async function expectStateShown(on: Locator, off: Locator, what: string): Promise<void> {
  // The pointer rests nowhere near either, so neither carries a hover style.
  await on.page().mouse.move(0, 0);
  const canvas = await style(on.page().locator("body"), "background-color");
  const fill = await style(on, "background-color");
  const painted = over(fill, canvas);
  expect(
    contrast(painted, over(await style(off, "background-color"), canvas)),
    `${what}: fill differs`,
  ).toBeGreaterThanOrEqual(3);
  expect(contrast(await style(on, "color"), painted), `${what}: label on fill`).toBeGreaterThanOrEqual(4.5);
  await on.hover();
  expect(await style(on, "background-color"), `${what}: fill under the pointer`).toBe(fill);
  expect(contrast(await style(on, "color"), painted), `${what}: label under the pointer`).toBeGreaterThanOrEqual(4.5);
}

/** Each image sits on an opaque white tile, undimmed and uninverted, so its dark lines show on any contrast theme. */
async function expectOpaqueTiles(images: Locator, what: string): Promise<void> {
  expect(await images.count(), what).toBeGreaterThan(0);
  const tiles = await images.evaluateAll((els) =>
    els.map((el) => {
      const s = getComputedStyle(el);
      return `${s.backgroundColor} ${s.filter}`;
    }),
  );
  expect([...new Set(tiles)], what).toEqual(["rgb(255, 255, 255) none"]);
}

test("forced colours keep pressed toggles and checked pills distinct from the others", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  for (const theme of SITE_THEMES) {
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

    const views = page.locator(".vsw");
    await views.first().locator("input").check();
    await expectStateShown(views.first(), views.nth(1), `${theme}: views pill`);
  }
});

test("forced colours give every drawing and figure an opaque tile", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  for (const theme of SITE_THEMES) {
    await open(page, LISTING, theme);
    await expectOpaqueTiles(page.locator(".draw img"), `${theme}: listing drawings`);
    await open(page, BAG, theme);
    await expectOpaqueTiles(page.locator(".draw img"), `${theme}: bag drawings`);
    await page.goto(NOTE);
    await page.evaluate((value) => document.documentElement.setAttribute("data-theme", value), theme);
    await expectOpaqueTiles(page.locator("main figure img"), `${theme}: note figures`);
  }
});

test("forced colours keep the chart's marks and legend visible on the contrast theme", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  for (const theme of SITE_THEMES) {
    await open(page, LISTING, theme);
    const canvas = await style(page.locator("body"), "background-color");
    // Every mark and line against the page the contrast theme paints, whichever site theme is chosen.
    const painted: [string, string][] = [
      [".chart .ax", "stroke"],
      [".chart .ray", "stroke"],
      [".chart .grid", "stroke"],
      [".chart .lbl", "fill"],
      [".chart .tick", "fill"],
      [".chart .ray-l", "fill"],
      [".chart .dot.c-structured", "fill"],
      [".chart .dot.c-ultralight", "fill"],
      [".chart .dot.c-packable", "stroke"],
    ];
    for (const [selector, property] of painted) {
      const mark = page.locator(selector).first();
      // An element's own opacity fades its stroke or fill too, so the colour is measured as painted over the page.
      const [r, g, b] = channels(await style(mark, property));
      const alpha = Number.parseFloat(await style(mark, "opacity"));
      const colour = over(`rgba(${r}, ${g}, ${b}, ${alpha})`, canvas);
      expect(contrast(colour, canvas), `${theme}: ${selector} ${property}`).toBeGreaterThanOrEqual(3);
    }
    for (const c of ["structured", "ultralight"]) {
      const swatch = await style(page.locator(`.lg.c-${c}`), "background-color", "::before");
      expect(channels(swatch)[3], `${theme}: ${c} swatch is filled`).toBe(1);
      expect(contrast(swatch, canvas), `${theme}: ${c} swatch`).toBeGreaterThanOrEqual(3);
    }
    const ring = await style(page.locator(".lg.c-packable"), "border-top-color", "::before");
    expect(contrast(ring, canvas), `${theme}: packable swatch`).toBeGreaterThanOrEqual(3);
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
