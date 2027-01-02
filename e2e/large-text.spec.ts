import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { KEEP_DRAWING } from "./launch.ts";
import { comparisonOf, gotoReady, inArchivo } from "./ready.ts";

// Stops Chromium on Linux rounding each letter to a whole pixel, which takes EMBERTEX from 104 px to 109 at 150% text.
test.use({ launchOptions: { args: ["--font-render-hinting=none", KEEP_DRAWING] } });

/** The site's font, and a wide stand-in for the system's, which a first visit keeps when the site's comes late. */
const FONTS = ["Archivo", 'Verdana, "DejaVu Sans", sans-serif'];

/** The reader's text size, set on the page's root as a browser extension or a reader's own style does. */
const textAt = (page: Page, size: string, font: string) =>
  page.evaluate(
    async ([size, font]) => {
      Object.assign(document.documentElement.style, { fontSize: size, fontFamily: font });
      await document.fonts.ready;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    },
    [size, font],
  );

for (const list of ["/backpacks", "/slings", "/pouches"])
  test(`the comparison table of ${list} keeps words whole in its Fabric column with large text on a phone`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    for (const width of [390, 412]) {
      await page.setViewportSize({ width, height: 844 });
      await gotoReady(page, await comparisonOf(page.request, list));
      await inArchivo(page);
      for (const font of FONTS)
        for (const size of ["150%", "200%"]) {
          await textAt(page, size, font);
          const cells = page.locator(".table-scroll tr > :nth-child(2)");
          await cells.first().scrollIntoViewIfNeeded();
          const split = await cells.evaluateAll((all) =>
            all.flatMap((cell) => {
              const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
              const range = document.createRange();
              const words: string[] = [];
              for (let node = texts.nextNode(); node; node = texts.nextNode()) {
                if (node.parentElement?.closest(".vh, .sr-only")) continue;
                for (const word of (node.textContent ?? "").matchAll(/\p{L}[\p{L}\p{M}]+/gu)) {
                  range.setStart(node, word.index);
                  range.setEnd(node, word.index + word[0].length);
                  if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1)
                    words.push(word[0]);
                }
              }
              return words;
            }),
          );
          expect([...new Set(split)], `${width} px at ${size} in ${font}`).toEqual([]);
        }
    }
  });

test("the home page's introduction and numbers stay on a phone's screen with large text", {
  tag: "@phone-light",
}, async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await gotoReady(page, "/");
    await inArchivo(page);
    for (const font of FONTS)
      for (const size of ["150%", "200%"]) {
        await textAt(page, size, font);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth);
        expect(wide, `${width} px at ${size} in ${font}`).toBe(width);
      }
  }
});

for (const list of ["/slings", "/duffels"])
  test(`every upright size line on ${list} keeps its true length with large text on a phone`, {
    tag: "@phone-light",
  }, async ({ page }) => {
    await page.route("**/drawings/**", (route) => route.abort());
    await gotoReady(page, list);
    await inArchivo(page);
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const font of FONTS)
        for (const size of ["100%", "200%"]) {
          await textAt(page, size, font);
          const found = await page.locator(".dh > span").evaluateAll((lines) =>
            lines
              .filter((line) => line.checkVisibility())
              .map((line) => {
                const box = line.getBoundingClientRect();
                // The strut is as long as the published size at the drawing's scale.
                const strut = line.querySelector(":scope > svg")?.getBoundingClientRect();
                const label = line.querySelector(":scope > span")?.getBoundingClientRect();
                if (!strut || !label) throw new Error("a line without its strut or label");
                return { over: Math.abs(box.height - strut.height), foot: Math.abs(box.bottom - label.bottom) };
              }),
          );
          const at = `${width} px at ${size} in ${font}`;
          expect(found.length, at).toBeGreaterThan(0);
          expect(Math.max(...found.map(({ over }) => over)), `${at}: length`).toBeLessThanOrEqual(0.5);
          expect(Math.max(...found.map(({ foot }) => foot)), `${at}: label from the line's foot`).toBeLessThanOrEqual(
            3,
          );
        }
    }
  });

test("the footer stays still when the units change, with large text", { tag: "@phone-light" }, async ({ page }) => {
  await gotoReady(page, "/");
  await inArchivo(page);
  const places = (units: string) =>
    page.evaluate((units) => {
      document.documentElement.dataset.units = units;
      const top = document.querySelector(".site-footer")?.getBoundingClientRect().top ?? Number.NaN;
      return [...document.querySelectorAll(".site-footer, .site-footer > *, .site-footer a")].map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y - top, width, height].map(Math.round);
      });
    }, units);
  for (const font of FONTS)
    for (const size of ["100%", "200%"]) {
      await textAt(page, size, font);
      // In steps, as the width at which only one of the two wordings fits follows the font.
      for (let width = 320; width <= 420; width += 5) {
        await page.setViewportSize({ width, height: 844 });
        expect(await places("imperial"), `${width} px at ${size} in ${font}`).toEqual(await places("metric"));
      }
    }
});

test("a sorted list's count keeps to one line on the narrowest phone", { tag: "@phone-light" }, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await gotoReady(page, "/slings?sort=weight-asc");
  await inArchivo(page);
  const count = page.locator("[data-count]");
  await expect(count).toContainText("lightest first");
  const rows = await count.evaluate(
    (el) => el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight),
  );
  expect(rows).toBeLessThan(1.5);
});

test("Clear filters lines up with the title above it where large text puts it on a line of its own", {
  tag: "@phone-light",
}, async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await gotoReady(page, "/slings?type=crossbody#map");
  await page.locator("#vplot [data-point]").first().waitFor();
  await inArchivo(page);
  const places = () =>
    page.locator("#vplot .plot-controls > div:first-child").evaluate((row) => {
      const [title, clear] = ["b", "button"].map((part) => row.querySelector(part)?.getBoundingClientRect());
      if (!title || !clear) throw new Error("no title or button");
      const em = Number.parseFloat(getComputedStyle(row).fontSize);
      return {
        under: clear.top >= title.bottom,
        indent: clear.left - title.left,
        gap: (clear.left - title.right) / em,
      };
    });
  await expect(page.locator("#vplot").getByRole("button", { name: "Clear filters" })).toBeVisible();
  const beside = await places();
  expect(beside.under).toBe(false);
  expect(beside.gap).toBeCloseTo(0.5, 1);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "200%";
  });
  const wrapped = await places();
  expect(wrapped.under).toBe(true);
  expect(Math.abs(wrapped.indent)).toBeLessThanOrEqual(0.5);
});
