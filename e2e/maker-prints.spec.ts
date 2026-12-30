import { expect, test } from "@playwright/test";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { bagPageFixture } from "./comparison-fixture.ts";
import { exportedModels } from "./drawing-catalogue.ts";

test("what the maker prints follows its own version and unit system, and fits at 320 px", async ({ page }) => {
  const base = CATALOGUE.models[0];
  const [heavy, light] = base?.builds ?? [];
  if (!base || !heavy || !light) throw new Error("Missing synthetic two-version model");
  const source = { name: "Example Maker", url: "https://www.example.com/us/products/pack", checked: "2026-12-30" };
  const model: (typeof CATALOGUE.models)[number] = {
    ...base,
    builds: [
      { ...heavy, makerPrintsWeight: { figure: "2.47 lb", usPage: true, source } },
      { ...light, makerPrintsSize: { figure: "47.6 × 27.5 × 15.2 cm", source } },
    ],
  };
  // A bag sold in several versions, whose page ships the rules that switch between them.
  await bagPageFixture(page, model, exportedModels().find(({ builds }) => builds.length > 1)?.slug);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto(`/bags/${base.slug}`);
  const notes = page.locator(".specs .sub:visible", { hasText: /^its (US )?page/ });
  const shown = {
    Heavy: { imperial: "its US page prints 2.47 lb" },
    Light: { metric: "its page prints 47.6 × 27.5 × 15.2 cm" },
  };
  for (const units of ["metric", "imperial"] as const) {
    await page.locator(`[data-units-set="${units}"]`).click();
    for (const version of ["Heavy", "Light", "Heavy"] as const) {
      await page.getByRole("radio", { name: version, exact: true }).check();
      const text = (shown[version] as Partial<Record<typeof units, string>>)[units];
      await expect(notes).toHaveText(text ? [text] : [], { useInnerText: false });
      for (const width of [320, 360, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await page
          .locator(".specs:visible > div")
          .evaluateAll((cells) => cells.some((cell) => cell.scrollWidth > cell.clientWidth + 1));
        expect(overflow).toBe(false);
        // The link and its arrow are one line: a balanced pair of lines would otherwise break between them.
        expect(await notes.locator("a").evaluateAll((links) => links.map((a) => a.getClientRects().length))).toEqual(
          text ? [1] : [],
        );
      }
    }
  }
});
