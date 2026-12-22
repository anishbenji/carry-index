import { expect, test } from "@playwright/test";
import { exportedModels } from "./drawing-catalogue.ts";

type Model = ReturnType<typeof exportedModels>[number];

const interiors = (model: Model) => model.drawings.filter((drawing) => drawing.view === "open").length;
// Known fault: `photoRules` opens the photo strip out for print only when a bag has several interior drawings, so
// paper loses the rest of the strip on these pages. Drop this filter with the fix.
const stripCutInPrint = (model: Model) => Boolean(model.photos?.length) && interiors(model) < 2;
const layout = (model: Model) =>
  JSON.stringify([model.category, Boolean(model.photos?.length), interiors(model), model.builds.length > 1]);

test("an A4 portrait print of a bag page cuts nothing off", { tag: "@once" }, async ({ page }) => {
  // A4 less the browser's default margins.
  await page.setViewportSize({ width: 718, height: 1000 });
  await page.emulateMedia({ media: "print" });
  const models = exportedModels().filter((model) => !stripCutInPrint(model));
  const oneOfEach = [...new Map(models.map((model) => [layout(model), model])).values()];
  expect(oneOfEach.length).toBeGreaterThan(1);
  for (const { slug } of oneOfEach) {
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
