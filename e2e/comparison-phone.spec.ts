import { expect, test } from "@playwright/test";
import { KEEP_DRAWING } from "./launch.ts";
import { comparisonOf, gotoReady, inArchivo } from "./ready.ts";

test.use({ launchOptions: { args: ["--font-render-hinting=none", KEEP_DRAWING] } });

for (const path of ["/backpacks/uhmwpe", "/backpacks"]) {
  for (const [width, fallback] of [
    [320, false],
    [320, true],
    [340, true],
    [360, false],
    [360, true],
    [390, false],
    [390, true],
    [430, false],
    [430, true],
  ] as const) {
    test(`${path} comparison keeps its phone columns readable at ${width} px${fallback ? " with a wide fallback font" : ""}`, {
      tag: "@phone-light",
    }, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      if (fallback) await page.route("**/assets/*.woff2", (route) => route.abort());
      await gotoReady(page, await comparisonOf(page.request, path));
      const table = page.locator(".table-scroll");
      if (fallback)
        await table.evaluate((box: HTMLElement) => {
          box.style.fontFamily = 'Verdana, "DejaVu Sans", sans-serif';
        });
      else await inArchivo(page);
      // A code as long as a fabric's name is likely to hold, added below the name so that is still checked.
      await table.evaluate((box) => {
        const fabric = box.querySelector("tbody td");
        if (!fabric) throw new Error("No Fabric column");
        const code = document.createElement("span");
        code.className = "long-word";
        code.textContent = "EPKX450RS";
        fabric.append(document.createElement("br"), code);
      });
      const failures: string[] = [];
      for (const units of ["metric", "imperial"]) {
        await page.locator(`[data-units-set="${units}"]`).click();
        await table.evaluate((box) => box.scrollIntoView({ block: "center", behavior: "instant" }));
        await page.evaluate(() => document.fonts.ready);
        const geometry = await table.evaluate((box) => {
          const frame = box.getBoundingClientRect();
          const weight = box.querySelector('thead th[data-sort-key="weight"]')?.getBoundingClientRect();
          if (!weight) throw new Error("No Weight column");
          const problems: string[] = [];
          for (const cell of box.querySelectorAll("th, td")) {
            const bounds = cell.getBoundingClientRect();
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            const range = document.createRange();
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const value = node.textContent ?? "";
              if (!value.trim() || node.parentElement?.closest(".vh, .sr-only")) continue;
              range.selectNodeContents(node);
              const fragments = [...range.getClientRects()];
              if (fragments.some(({ left, right }) => left < bounds.left - 1 || right > bounds.right + 1)) {
                problems.push(`column ${(cell as HTMLTableCellElement).cellIndex + 1}: overflows “${value.trim()}”`);
              }
              for (const match of value.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]+/gu)) {
                range.setStart(node, match.index);
                range.setEnd(node, match.index + match[0].length);
                if (new Set([...range.getClientRects()].map(({ top }) => top)).size > 1) {
                  problems.push(`column ${(cell as HTMLTableCellElement).cellIndex + 1}: splits “${match[0]}”`);
                }
              }
            }
          }
          return {
            scrollLeft: box.scrollLeft,
            right: frame.left + box.clientLeft + box.clientWidth,
            weightRight: weight.right,
            problems,
          };
        });
        expect(geometry.scrollLeft, units).toBe(0);
        expect(geometry.weightRight, units).toBeLessThanOrEqual(geometry.right);
        failures.push(...[...new Set(geometry.problems)].map((problem) => `${units}: ${problem}`));
      }
      expect(failures).toEqual([]);
    });
  }
}

test("a compact card shows only the current unit system’s conversion note", async ({ page }) => {
  await gotoReady(page, "/backpacks");
  const cards = page.locator("[data-facet-list]");
  await cards.evaluate((list) => {
    const card = list.querySelector("li");
    if (!card) throw new Error("No backpack card");
    const compact = document.createElement("ul");
    compact.className = "compact-versions";
    for (const [unit, from] of [
      ["u-m", "pounds"],
      ["u-i", "grams"],
    ]) {
      const note = document.createElement("span");
      note.className = `sub ${unit}`;
      note.textContent = `converted from the maker’s ${from}`;
      const item = document.createElement("li");
      item.append(note);
      compact.append(item);
    }
    card.append(compact);
  });
  const metric = cards.locator(".compact-versions .sub.u-m");
  const imperial = cards.locator(".compact-versions .sub.u-i");
  await page.locator('[data-units-set="metric"]').click();
  await expect(metric).toBeVisible();
  await expect(imperial).toBeHidden();
  await page.locator('[data-units-set="imperial"]').click();
  await expect(metric).toBeHidden();
  await expect(imperial).toBeVisible();
  const table = await comparisonOf(page.request, "/backpacks");
  if (table !== "/backpacks") await gotoReady(page, table);
  const key = page.locator("#table > p.lede");
  for (const [units, ratio] of [
    ["metric", "g/L"],
    ["imperial", "L/lb"],
  ]) {
    await page.locator(`[data-units-set="${units}"]`).click();
    await expect(key).toHaveText(
      `In the Weight, ${ratio} and Price columns, ● marks the best figure and ○ the weakest among versions still sold.`,
      {
        useInnerText: true,
      },
    );
  }
});
