import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/**
 * The listing's parts that are laid out late (`content-visibility` in `listing.css`) on the built site: where a jump
 * lands, and what is laid out when.
 *
 * The reserved heights are for text set as on phones and Macs, where letters sit at fractions of a pixel. Headless
 * Chromium on Linux rounds each letter's width to a whole pixel while it hints fonts, so lines wrap elsewhere and a card
 * is up to 120 px taller. Without hinting, a Linux runner wraps lines as the others do.
 */
test.use({ launchOptions: { args: ["--font-render-hinting=none"] } });

const LISTING = "/uhmwpe-backpacks";

test("jumping to the filters on a 390 px phone keeps them in place once the chart lays out", async ({ page }) => {
  // The chart must start below Chromium's look-ahead area to exercise the skipped-section jump.
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto(LISTING, { waitUntil: "load" });
  await inArchivo(page);
  const filters = page.locator(".listing-controls");
  await page.locator('.jump a[href="#packs"]').click({ trial: true });
  expect(await laidOut(page, "#map"), "#map is skipped at first").toBe(false);
  // Where the filters are on the page in the moment of the jump, and once #map has been on screen.
  // The chart's style is read there too: a frame later the browser lays it out anyway, being next to the screen.
  const { beforeY, chart } = await filters.evaluate((el) => {
    document.querySelector<HTMLElement>('.jump a[href="#packs"]')?.click();
    const map = document.querySelector("#map");
    return {
      beforeY: el.getBoundingClientRect().top + window.scrollY,
      chart: map && getComputedStyle(map).contentVisibility,
    };
  });
  expect(chart, "the jump turns #map's skipping off").toBe("visible");
  await expect(page).toHaveURL(/#packs$/);
  await page.locator("#map").scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await laidOut(page, "#map")).toBe(true);
  const afterY = await filters.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  expect(Math.abs(afterY - beforeY)).toBeLessThanOrEqual(1);
});

/**
 * Sets the page in Archivo. It is `font-display: optional` (ADR-0050): when it misses the first paint, as on some cold
 * first visits, the page keeps the system font and every text box has another height than the one reserved for it.
 */
const inArchivo = (page: Page) =>
  page.evaluate(async () => {
    const rule = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .find((found) => found instanceof CSSFontFaceRule);
    if (!(rule instanceof CSSFontFaceRule)) throw new Error("no @font-face rule on the page");
    const of = (name: string) => rule.style.getPropertyValue(name);
    const face = new FontFace("Archivo", of("src"), {
      weight: of("font-weight"),
      stretch: of("font-stretch"),
      display: "block",
    });
    document.fonts.add(await face.load());
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });

/**
 * Whether a section's whole heading comes to rest on screen. What nears the viewport is laid out in the frames after a
 * jump and moves the page, so within 5 s the heading must be in the upper half of the screen, and the section unmoved,
 * for 500 ms on end. The upper half and not the top, as the page ends before its last section can reach the top. The
 * section's empty top padding may scroll off. Returns "settled", or where the heading was last.
 */
const headingSettles = (page: Page, target: string) =>
  page.locator(target).evaluate(async (el) => {
    const heading = el.querySelector("h2");
    if (!heading) return "no heading";
    const text = document.createRange();
    text.selectNodeContents(heading);
    const start = performance.now();
    let last = Number.NaN;
    let since = start;
    while (performance.now() - start < 5000) {
      await new Promise((r) => requestAnimationFrame(r));
      const { top } = el.getBoundingClientRect();
      // The text's own box, which a line too long for the heading makes wider than the heading's.
      const box = text.getBoundingClientRect();
      const shown =
        box.height > 0 &&
        heading.scrollWidth <= heading.clientWidth &&
        box.top >= 0 &&
        box.left >= 0 &&
        box.bottom <= window.innerHeight / 2 &&
        box.right <= document.documentElement.clientWidth;
      if (!shown || top !== last) since = performance.now();
      last = top;
      if (performance.now() - since >= 500) return "settled";
    }
    const { top, bottom } = text.getBoundingClientRect();
    return `heading from ${top} to ${bottom} px`;
  });

/** Whether the browser has laid out what is inside an element that `content-visibility: auto` may skip. */
const laidOut = (page: Page, selector: string) =>
  page
    .locator(selector)
    .last()
    .evaluate((el) => el.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }));

for (const { width, units, target, above } of [
  { width: 320, units: "metric", target: "#table", above: "#packs .card:not(:last-child)" },
  { width: 1024, units: "metric", target: "#table", above: "#packs .card:not(:last-child)" },
  { width: 390, units: "metric", target: "#about", above: ".table-scroll" },
  { width: 1024, units: "metric", target: "#about", above: "#packs .card:not(:last-child)" },
  { width: 1280, units: "imperial", target: "#about", above: "#packs .card:not(:last-child)" },
]) {
  test(`a first jump to ${target} at ${width} px (${units}) lands on its heading and stays there`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((value) => localStorage.setItem("cj-units", value), units);
    await page.goto(LISTING, { waitUntil: "load" });
    await inArchivo(page);
    await page.locator(`.jump a[href="${target}"]`).click({ trial: true });
    expect(await laidOut(page, above), `${above} is skipped at first`).toBe(false);

    // Where the jump lands, read before the next frame is drawn.
    const top = () => page.locator(target).evaluate((el) => el.getBoundingClientRect().top);
    const landed = await page.locator(target).evaluate((el) => {
      document.querySelector<HTMLElement>(`.jump a[href="#${el.id}"]`)?.click();
      return el.getBoundingClientRect().top;
    });
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    expect(await headingSettles(page, target), "the heading is on screen and still").toBe("settled");
    expect(await laidOut(page, above), `${above} is laid out by the jump`).toBe(true);
    expect(Math.abs((await top()) - landed)).toBeLessThanOrEqual(1);
  });
}

test("a first jump to #table at 320 px shows its heading when the page keeps the system font", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.route("**/*.woff2", (route) => route.abort());
  await page.goto(LISTING, { waitUntil: "load" });
  expect(await laidOut(page, "#packs .card:not(:last-child)"), "the cards above are skipped at first").toBe(false);
  await page.locator('.jump a[href="#table"]').click();
  expect(await headingSettles(page, "#table")).toBe("settled");
});

test("the last card shown is laid out at 320 px, also after a filter moves hidden cards to the end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(LISTING, { waitUntil: "load" });
  await inArchivo(page);
  expect(await laidOut(page, "#packs .card")).toBe(true);
  await page.locator("[data-filter-class]").first().click();
  await expect(page.locator("#packs .card[hidden]").first()).toBeAttached();
  await expect(page.locator("#packs .card").last()).toBeHidden();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect.poll(() => laidOut(page, "#packs .card:not([hidden])")).toBe(true);
  await page.locator('.jump a[href="#table"]').click();
  expect(await headingSettles(page, "#table")).toBe("settled");
});

test("the comparison table is no tab stop on a wide screen when it is taller than the height reserved for it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/*.woff2", (route) => route.abort());
  await page.goto(LISTING, { waitUntil: "load" });
  await expect(page.locator(".table-scroll")).not.toHaveAttribute("tabindex");
  // The browser may or may not have sized the skipped table when the controls measure its box, so make every such
  // reading size it first. Then reserve far too little, so that the controls measure the box again.
  const overflow = await page.locator(".table-scroll").evaluate(async (el) => {
    const height = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")?.get;
    const readings: boolean[] = [];
    Object.defineProperty(el, "scrollHeight", {
      get: () => {
        el.querySelector("table")?.getBoundingClientRect();
        const value: number = height?.call(el);
        readings.push(el.scrollWidth <= el.clientWidth && value > el.clientHeight);
        return value;
      },
    });
    el.style.contentVisibility = "auto";
    el.style.containIntrinsicBlockSize = "200px";
    for (let frame = 0; frame < 120 && readings.length === 0; frame++) {
      await new Promise((r) => requestAnimationFrame(r));
    }
    await new Promise((r) => requestAnimationFrame(r));
    return readings;
  });
  expect(overflow.length, "the controls measured the box again").toBeGreaterThan(0);
  expect(overflow, "its width fits and it is taller than its reserved height").not.toContain(false);
  expect(await laidOut(page, ".table-scroll")).toBe(false);
  await expect(page.locator(".table-scroll")).not.toHaveAttribute("tabindex");
});

test("what follows #about stays within 24 px once #about is laid out at 1,024 px", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto(LISTING, { waitUntil: "load" });
  await inArchivo(page);
  const below = () =>
    page.evaluate(() => {
      const top = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().top ?? Number.NaN;
      return top(".titleblock") - top("#about");
    });
  expect(await laidOut(page, "#about"), "#about is skipped at first").toBe(false);
  const reserved = await below();
  await page.locator("#about").evaluate((el) => {
    el.style.contentVisibility = "visible";
  });
  expect(await laidOut(page, "#about")).toBe(true);
  expect(Math.abs((await below()) - reserved)).toBeLessThanOrEqual(24);
});

for (const width of [320, 390, 800, 1024]) {
  test(`#about reserves space as makers are added at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(LISTING, { waitUntil: "load" });
    await inArchivo(page);

    const about = page.locator("#about");
    const realCount = await about.locator(".refs > li").count();
    expect(realCount, `Makers list at ${width} px`).toBeGreaterThan(0);
    const measurements = await about.evaluate((original, maxCount) => {
      const following = document.querySelector(".titleblock");
      if (!following) throw new Error("No title block after #about");

      const measure = (section: HTMLElement) => {
        const { top, height } = section.getBoundingClientRect();
        return {
          height,
          below: following.getBoundingClientRect().top - top,
          laidOut: section.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }),
        };
      };

      let section = original;
      return Array.from({ length: maxCount }, (_, index) => {
        const count = index + 1;
        // The intrinsic size can remember a previous layout. A fresh section has no remembered height.
        const fresh = original.cloneNode(true) as HTMLElement;
        const list = fresh.querySelector(".refs");
        if (!list) throw new Error("No Makers list");
        fresh.style.setProperty("--maker-count", String(count));
        const items = Array.from({ length: count }, (_, index) => {
          const item = document.createElement("li");
          const link = document.createElement("a");
          link.href = "https://example.com/";
          link.textContent = `Example Maker ${index + 1}`;
          item.append(link);
          return item;
        });
        list.replaceChildren(...items);
        section.replaceWith(fresh);
        section = fresh;

        const reserved = measure(section);
        section.style.contentVisibility = "visible";
        const shown = measure(section);
        return { count, reserved, shown };
      });
    }, realCount + 8);

    for (const [index, { count, reserved, shown }] of measurements.entries()) {
      const caseName = `${count} makers at ${width} px`;
      expect(reserved.laidOut, `#about starts skipped with ${caseName}`).toBe(false);
      expect(shown.laidOut, `#about lays out with ${caseName}`).toBe(true);
      expect(Math.abs(shown.below - reserved.below), `shift with ${caseName}`).toBeLessThanOrEqual(24);

      const previous = measurements[index - 1];
      if (previous) {
        const reservedGrowth = reserved.height - previous.reserved.height;
        const shownGrowth = shown.height - previous.shown.height;
        expect(
          Math.abs(shownGrowth - reservedGrowth),
          `reserved height growth from ${previous.count} to ${caseName}`,
        ).toBeLessThanOrEqual(1);
      }
    }
  });
}

// Include both sides of the mobile cap and every previously measured desktop wrapping edge.
const TABLE_RANGE_EDGES = [
  320, 390, 699, 700, 899, 900, 1070, 1071, 1081, 1082, 1099, 1100, 1120, 1121, 1125, 1126, 1130, 1131, 1136, 1137,
  1149, 1160, 1178, 1279, 1280, 1440, 1920,
] as const;

for (const [units, font] of [
  ["metric", "Archivo"],
  ["imperial", "Archivo"],
  ["metric", "system font"],
  ["imperial", "system font"],
] as const) {
  test(`what follows .table-scroll stays in place at every range edge in ${font} (${units})`, async ({ page }) => {
    await page.setViewportSize({ width: TABLE_RANGE_EDGES[0], height: 900 });
    await page.addInitScript((value) => localStorage.setItem("cj-units", value), units);
    if (font === "system font") await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(LISTING, { waitUntil: "load" });
    if (font === "Archivo") await inArchivo(page);
    expect(await page.locator("html").getAttribute("data-units")).toBe(units === "imperial" ? units : null);

    const over: string[] = [];
    for (const width of TABLE_RANGE_EDGES) {
      await page.setViewportSize({ width, height: 900 });
      const { reserved, shown } = await page.evaluate(() => {
        const original = document.querySelector<HTMLElement>(".table-scroll");
        const following = document.querySelector<HTMLElement>("#about");
        if (!original || !following) throw new Error("Missing .table-scroll or #about");

        const measure = (box: HTMLElement) => {
          const { top } = box.getBoundingClientRect();
          return {
            below: following.getBoundingClientRect().top - top,
            laidOut: box.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }),
          };
        };

        // Clone fresh so `auto` cannot carry a remembered layout height from the previous width.
        const fresh = original.cloneNode(true) as HTMLElement;
        fresh.style.removeProperty("content-visibility");
        original.replaceWith(fresh);

        const reserved = measure(fresh);
        fresh.style.contentVisibility = "visible";
        const shown = measure(fresh);
        return { reserved, shown };
      });

      const capped = width < 700;
      expect(reserved.laidOut, `.table-scroll initially laid out at ${width} px (${units})`).toBe(!capped);
      expect(shown.laidOut, `.table-scroll lays out at ${width} px (${units})`).toBe(true);
      const shift = shown.below - reserved.below;
      if (Math.abs(shift) > (capped ? 24 : 0)) {
        over.push(`${width} px (${units}): ${shift.toFixed(1)} px`);
      }
    }
    expect(over, "shifts beyond 24 px on narrow screens or any shift on wider screens").toEqual([]);
  });
}

for (const width of [390, 700, 1100, 1280]) {
  test(`a first jump to #about at ${width} px settles when the page keeps the system font`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(LISTING, { waitUntil: "load" });
    expect(await laidOut(page, ".table-scroll"), "only the capped table is skipped at first").toBe(width >= 700);
    await page.locator('.jump a[href="#about"]').click();
    await expect(page).toHaveURL(/#about$/);
    expect(await headingSettles(page, "#about")).toBe("settled");
    expect(await laidOut(page, ".table-scroll"), ".table-scroll is laid out by the jump").toBe(true);
  });
}
