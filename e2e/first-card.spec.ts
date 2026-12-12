import { expect, test } from "@playwright/test";
import { gotoReady } from "./ready.ts";

const next = "#bag-db-weigh-lighter-hugger-30l .draw img";
const first = "#bag-matador-edx";

for (const action of ["load", "error", "nearby", "jump", "filter", "sort", "fallback"]) {
  test(`later backpack drawings wait for the first card until ${action}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const blocked = Promise.withResolvers<void>();
    const later: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/drawings/wlh30/")) later.push(request.url());
    });
    // An error must release the row even when another image never settles.
    if (action === "error") await page.route("**/edx-sketch-iso.svg", () => {});
    await page.route("**/edx-sketch-back.svg", async (route) => {
      await blocked.promise;
      if (action === "error") await route.abort();
      else await route.continue();
    });
    const query = action === "filter" ? "?volume=30-34" : action === "sort" ? "?sort=weight-desc" : "";
    await gotoReady(page, `/backpacks${query}`);
    const list = page.locator("[data-facet-list]");
    const images = page.locator(next);
    try {
      await expect(page.locator(`${first} .view-back img`)).toBeVisible();
      await expect(images).toHaveCount(4);
      expect(await images.first().isVisible()).toBe(false);
      expect(later).toEqual([]);
      const fallback = await list.evaluateHandle((el) =>
        el.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === "backpack-drawings-shown"),
      );
      await fallback.evaluate((a) => a?.pause());
      if (action === "fallback") {
        expect(await fallback.evaluate((a) => a?.effect?.getTiming().delay)).toBe(5000);
        await fallback.evaluate((a) => a?.finish());
      } else if (action === "nearby" || action === "jump") {
        await images.first().evaluate((img, nearby) => {
          const card = img.closest("li");
          if (!card) throw Error("Missing later card");
          scrollBy(0, card.getBoundingClientRect().top - (nearby ? innerHeight + 50 : 0));
        }, action === "nearby");
      } else if (query) {
        await page.locator("[data-facets-apply]").click();
        if (action === "filter") await expect(page.locator(first)).toBeHidden();
        else await expect(list.locator("li").first()).not.toHaveId("bag-matador-edx");
      } else blocked.resolve();
      await expect(images.first()).toBeVisible();
    } finally {
      blocked.resolve();
    }
  });
}

test("a direct link to a later backpack bypasses a stalled first card", async ({ page }) => {
  await page.route("**/edx-sketch-back.svg", () => {});
  await gotoReady(page, "/backpacks#bag-ula-dragonfly-30l");
  await expect(page.locator("#bag-ula-dragonfly-30l .draw img").first()).toBeInViewport({ timeout: 3000 });
});

test("returning to a scrolled listing releases later drawings", async ({ page }) => {
  await gotoReady(page, "/backpacks");
  const later = page.locator(next).first();
  await page.locator("#bag-db-weigh-lighter-hugger-30l").scrollIntoViewIfNeeded();
  await expect(later).toBeVisible();
  await later.evaluate((img) => img.scrollIntoView({ block: "center" }));
  await expect(later).toBeInViewport();
  await page.goto("/bags");
  await page.route("**/edx-sketch-back.svg", () => {});
  await page.goBack();
  await page.locator('[data-controls="prefs"]').first().waitFor();
  await expect(later).toBeInViewport({ timeout: 3000 });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("later backpack drawings have no gate", async ({ page }) => {
    await page.goto("/backpacks");
    await expect(page.locator(next).first()).toBeVisible();
  });
});
