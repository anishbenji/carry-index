import { expect, test } from "@playwright/test";
import baseline from "./card-original-citations.ts";

test("each original listing or bag-card citation remains on the bag page in its scope", async ({ page }) => {
  for (const [bag, groups] of Object.entries(baseline)) {
    await page.goto(`/bags/${bag}`);
    const actual = await page
      .locator(".specs a.ext, .reviews a.ext, .bag-refs a.ext, .pitch a.ext")
      .evaluateAll((links) =>
        links.map((link) => ({
          href: link.getAttribute("href"),
          version: link.closest("[data-bp]")?.getAttribute("data-bp") ?? "*",
          unit: link.closest(".u-m") ? "m" : link.closest(".u-i") ? "i" : "*",
        })),
      );
    for (const [scope, urls] of Object.entries(groups)) {
      const [version, unit] = scope.split(":");
      const inScope = actual.filter((link) => [version, "*"].includes(link.version) && [unit, "*"].includes(link.unit));
      expect(
        inScope.map(({ href }) => href),
        `${bag}, original pane and units ${scope}`,
      ).toEqual(expect.arrayContaining(urls));
    }
  }
});
