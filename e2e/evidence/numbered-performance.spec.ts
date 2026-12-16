import { expect, test } from "@playwright/test";
import { buildLargeSite } from "../large-list-site.ts";

test("80 backpacks, ready 20–24 L filter on a throttled phone", { tag: "@phone-light" }, async ({ page }) => {
  test.setTimeout(120000);
  const site = buildLargeSite(80);
  try {
    await site.serve(page);
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await page.setViewportSize({ width: 390, height: 844 });
    const samples: number[] = [];
    for (let run = 0; run < 5; run++) {
      const data = page.waitForResponse(/later-data-/);
      await page.goto("/backpacks");
      await (await data).finished();
      await page.locator("[data-facets-open]").click();
      const filter = page.locator('[data-volume="20-24"]');
      await expect(filter).toHaveAttribute("aria-pressed", "false");
      await filter.scrollIntoViewIfNeeded();
      samples.push(
        await filter.evaluate(
          (el) =>
            new Promise<number>((resolve) => {
              requestAnimationFrame(() => {
                const start = performance.now();
                (el as HTMLButtonElement).click();
                requestAnimationFrame(() => resolve(performance.now() - start));
              });
            }),
        ),
      );
      await expect(page).toHaveURL(/volume=20-24/);
    }
    console.log("80 bags, 4× CPU, filter ms", samples, "median", samples.toSorted((a, b) => a - b)[2]);
  } finally {
    site.remove();
  }
});
