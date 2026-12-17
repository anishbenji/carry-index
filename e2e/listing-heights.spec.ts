import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

// Disable font hinting so Linux headless Chromium wraps text at subpixel widths like macOS/phones.
test.use({ launchOptions: { args: ["--font-render-hinting=none"] } });

const LISTING = "/uhmwpe-backpacks";

test("jumping to the filters on a 390 px phone keeps them in place once the chart lays out", {
  tag: "@phone-light",
}, async ({ page }) => {
  // Safari's viewport on a 390 x 844 phone with its bars showing. Chromium lays out a skipped section once it is
  // within about one and a half viewports, so a taller viewport can reach #map before the jump and test nothing.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto(LISTING, { waitUntil: "load" });
  await inArchivo(page);
  const filters = page.locator(".listing-controls");
  await page.locator('.jump a[href="#packs"]').click({ trial: true });
  expect(await laidOut(page, "#map"), "#map is skipped at first").toBe(false);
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

// Archivo is font-display: optional; warm it so reserved heights match webfont metrics, not fallback.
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

const laidOut = (page: Page, selector: string) =>
  page
    .locator(selector)
    .last()
    .evaluate((el) => el.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }));

for (const { width, units, target, above } of [
  { width: 320, units: "metric", target: "#table", above: "#packs .card:not(:last-child)" },
  { width: 1024, units: "metric", target: "#table", above: "#packs .card:not(:last-child)" },
  { width: 320, units: "metric", target: "#about", above: ".table-scroll" },
  { width: 390, units: "metric", target: "#about", above: ".table-scroll" },
  { width: 1024, units: "metric", target: "#about", above: "#packs .card:not(:last-child)" },
  { width: 1280, units: "imperial", target: "#about", above: "#packs .card:not(:last-child)" },
]) {
  test(`a first jump to ${target} at ${width} px (${units}) lands on its heading and stays there`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript((value) => localStorage.setItem("cj-units", value), units);
    await page.goto(LISTING, { waitUntil: "load" });
    await inArchivo(page);
    await page.locator(`.jump a[href="${target}"]`).click({ trial: true });
    expect(await laidOut(page, above), `${above} is skipped at first`).toBe(false);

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

for (const { width, target, above } of [
  { width: 320, target: "#table", above: "#packs .card:not(:last-child)" },
  { width: 320, target: "#about", above: ".table-scroll" },
  { width: 1024, target: "#about", above: "#packs .card:not(:last-child)" },
]) {
  test(`a first jump to ${target} at ${width} px shows its heading when the page keeps the system font`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(LISTING, { waitUntil: "load" });
    expect(await laidOut(page, above), `${above} is skipped at first`).toBe(false);
    const landed = await page.locator(target).evaluate((el) => {
      document.querySelector<HTMLElement>(`.jump a[href="#${el.id}"]`)?.click();
      return el.getBoundingClientRect().top;
    });
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    expect(await headingSettles(page, target)).toBe("settled");
    expect(await laidOut(page, above), `${above} is laid out by the jump`).toBe(true);
    const settled = await page.locator(target).evaluate((el) => el.getBoundingClientRect().top);
    expect(Math.abs(settled - landed)).toBeLessThanOrEqual(1);
  });
}

test("the last card shown is laid out at 320 px, also after a filter moves hidden cards to the end", {
  tag: "@phone-light",
}, async ({ page }) => {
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

test("the comparison table is no tab stop on a wide screen when it is taller than the height reserved for it", {
  tag: "@once",
}, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/*.woff2", (route) => route.abort());
  await page.goto(LISTING, { waitUntil: "load" });
  await expect(page.locator(".table-scroll")).not.toHaveAttribute("tabindex");
  const overflow = await page.locator(".table-scroll").evaluate(async (el) => {
    const height = Object.getOwnPropertyDescriptor(Element.prototype, "scrollHeight")?.get;
    const readings: boolean[] = [];
    Object.defineProperty(el, "scrollHeight", {
      get: () => {
        // Forces layout: the browser may not have sized the skipped table yet.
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

const layoutAboveAbout = (page: Page, jump = false) =>
  page.evaluate((jump) => {
    if (jump) document.querySelector<HTMLAnchorElement>('.jump a[href="#about"]')?.click();
    return [...document.querySelectorAll("#map, #packs .card, .table-scroll")].map((el) => {
      const { top, height } = el.getBoundingClientRect();
      return { top: top + window.scrollY, height };
    });
  }, jump);

for (const font of ["Archivo", "system"]) {
  test(`jumping to #about with the ${font} font keeps the layout above it stable`, { tag: "@once" }, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 900 });
    if (font === "system") await page.route("**/*.woff2", (route) => route.abort());
    await page.goto(LISTING, { waitUntil: "load" });
    if (font === "Archivo") await inArchivo(page);
    const above = "#packs .card:not(:last-child)";
    expect(await laidOut(page, above)).toBe(false);

    const landed = await layoutAboveAbout(page, true);
    await expect(page).toHaveURL(/#about$/);
    expect(await headingSettles(page, "#about")).toBe("settled");

    await page.locator(above).last().scrollIntoViewIfNeeded();
    await expect.poll(() => laidOut(page, above)).toBe(true);
    const settled = await layoutAboveAbout(page);
    expect(settled).toHaveLength(landed.length);
    for (const [index, box] of landed.entries()) {
      const actual = settled[index];
      if (!actual) throw new Error(`block ${index + 1} is missing after the jump`);
      expect(Math.abs(actual.top - box.top), `block ${index + 1} top`).toBeLessThanOrEqual(1);
      expect(Math.abs(actual.height - box.height), `block ${index + 1} height`).toBeLessThanOrEqual(1);
    }
  });
}

for (const width of [1024, 1280]) {
  test(`Makers uses two columns at ${width} px`, { tag: "@once" }, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(LISTING);
    await expect(page.locator("#about ul.refs")).toHaveCSS("column-count", "2");
  });
}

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
  test(`what follows .table-scroll stays in place at every range edge in ${font} (${units})`, { tag: "@once" }, async ({
    page,
  }) => {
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

        // Clone fresh so content-visibility: auto cannot reuse a remembered layout height from the previous width.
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
  test(`a first jump to #about at ${width} px settles when the page keeps the system font`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ page }) => {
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

// Each side of every band where #map's reserve changes (listing.css), and common screens.
const MAP_WIDTHS = {
  phones: {
    tag: "@phone-light",
    widths: [320, 340, 359, 360, 363, 364, 375, 376, 377, 384, 390, 393, 402, 412, 414, 420, 421, 428, 430, 440],
  },
  "wider screens": { tag: "@once", widths: [600, 617, 618, 700, 768, 900, 1000, 1035, 1036, 1100, 1180, 1280, 1440] },
} as const;

for (const [where, { tag, widths }] of Object.entries(MAP_WIDTHS)) {
  test(`#map's reserved height stays within 3 px of its drawn height on ${where}`, { tag }, async ({ page }) => {
    const off: string[] = [];
    for (const units of ["metric", "imperial"] as const) {
      for (const path of [LISTING, "/backpacks"]) {
        await page.setViewportSize({ width: widths[0], height: 900 });
        await page.goto(path, { waitUntil: "load" });
        if (units === "imperial") {
          await page.evaluate(() => localStorage.setItem("cj-units", "imperial"));
          await page.goto(path, { waitUntil: "load" });
        }
        expect(await page.locator("html").getAttribute("data-units")).toBe(units === "imperial" ? "imperial" : null);
        await inArchivo(page);

        for (const width of widths) {
          await page.setViewportSize({ width, height: 900 });
          const { contentVisibility, reserved, drawn } = await page.evaluate(() => {
            const map = document.querySelector<HTMLElement>("#map");
            if (!map) throw new Error("Missing #map");
            const style = getComputedStyle(map);
            const contentVisibility = style.contentVisibility;
            const match = /([0-9.]+)px/.exec(style.containIntrinsicBlockSize);
            if (!match) throw new Error(`Unexpected contain-intrinsic-block-size: ${style.containIntrinsicBlockSize}`);
            const reserved = Number.parseFloat(match[1] ?? "0");
            map.style.contentVisibility = "visible";
            const chrome =
              Number.parseFloat(style.paddingTop) +
              Number.parseFloat(style.paddingBottom) +
              Number.parseFloat(style.borderTopWidth) +
              Number.parseFloat(style.borderBottomWidth);
            const drawn = map.getBoundingClientRect().height - chrome;
            map.style.removeProperty("content-visibility");
            return { contentVisibility, reserved, drawn };
          });
          expect(contentVisibility, `${path} (${units}) at ${width} px`).toBe("auto");
          if (Math.abs(drawn - reserved) > 3) {
            off.push(`${path} (${units}) at ${width} px: reserved ${reserved} px, drawn ${drawn.toFixed(1)} px`);
          }
        }
      }
    }
    expect(off, "#map height differences beyond 3 px").toEqual([]);
  });
}
