import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";

test("an A4 portrait print of a bag page cuts nothing off", { tag: "@once" }, async ({ page }) => {
  test.setTimeout(90_000);
  // A4 less the browser's default margins.
  await page.setViewportSize({ width: 718, height: 1000 });
  await page.emulateMedia({ media: "print" });
  for (const { slug } of exportedModels()) {
    await page.goto(`/bags/${slug}`);
    const cut = await page.evaluate(() => {
      const clipped = [...document.querySelectorAll<HTMLElement>("body *")].filter((el) => {
        const { overflowX, overflowY } = getComputedStyle(el);
        // Visually hidden text and the skip link are boxes a few pixels wide on purpose.
        return (
          el.clientWidth > 4 &&
          ((overflowX !== "visible" && el.scrollWidth > el.clientWidth + 1) ||
            (overflowY !== "visible" && el.scrollHeight > el.clientHeight + 1))
        );
      });
      const wide = document.documentElement.scrollWidth > innerWidth ? ["page wider than the paper"] : [];
      return [...wide, ...clipped.map((el) => `${el.tagName} ${el.className}`)];
    });
    expect.soft(cut, slug).toEqual([]);
  }
});
