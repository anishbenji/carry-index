import type { Locator, Page, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { laterCardsIn } from "./ready.ts";

const background = (button: Locator) => button.evaluate((el) => getComputedStyle(el).backgroundColor);

test("the units switch shows a saved choice before its script runs", { tag: "@once" }, async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("cj-units", "imperial"));
  const held: (() => void)[] = [];
  await page.route(/\/assets\/[^/]*controls[^/]*\.js$/, async (route) => {
    await new Promise<void>((resolve) => held.push(resolve));
    await route.continue();
  });
  const metric = page.locator('[data-units-set="metric"]');
  const imperial = page.locator('[data-units-set="imperial"]');
  for (const forcedColors of ["none", "active"] as const) {
    await page.emulateMedia({ forcedColors, reducedMotion: "reduce" });
    await page.goto("/backpacks");
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await expect(imperial).toHaveAttribute("aria-pressed", "false");
    const before = { metric: await background(metric), imperial: await background(imperial) };

    for (const release of held.splice(0)) release();
    await expect(imperial).toHaveAttribute("aria-pressed", "true");
    await expect(metric).toHaveAttribute("aria-pressed", "false");
    expect(before.imperial, forcedColors).not.toBe(before.metric);
    expect({ metric: await background(metric), imperial: await background(imperial) }, forcedColors).toEqual(before);
  }
});

const top = (control: Locator) => control.evaluate((el) => el.getBoundingClientRect().top);

/** Puts a control mid-screen, presses it, and returns how far it moved once the list has settled. */
async function movedBy(page: Page, control: Locator): Promise<number> {
  await control.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const before = await top(control);
  await control.click();
  await expect(control).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-count]")).toHaveText(/^\d+ of /);
  await laterCardsIn(page);
  return Math.abs((await top(control)) - before);
}

for (const path of ["/backpacks", "/backpacks/uhmwpe", "/bags"]) {
  test(`${path}: a filter stays under the finger that presses it`, { tag: "@phone-light" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const open = async () => {
      await page.goto(path);
      await page.locator("[data-facets-open]").click();
    };
    await open();
    const style = page.getByRole("group", { name: "Style", exact: true }).getByRole("button");
    // The later cards bring the other groups.
    await expect(style.first()).toBeVisible();
    // Volume leads, so no group that shrinks or arrives late sits above it.
    await expect(page.locator(".facets fieldset").first()).toHaveAttribute("data-volume-group", "");
    const volumes = page.locator("[data-volume]:visible");
    expect(await volumes.count()).toBeGreaterThan(1);
    expect(await movedBy(page, volumes.first()), "volume").toBeLessThanOrEqual(1);

    await page.goto("about:blank");
    await open();
    expect(await movedBy(page, style.first()), "style").toBeLessThanOrEqual(1);
  });
}

test("a filter pressed while the later cards load stays put, and their arrival leaves a reader who scrolled on alone", {
  tag: "@phone-light",
}, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const held = Promise.withResolvers<Route>();
  await page.route("**/assets/later-data-*.json", held.resolve);
  await page.goto("/backpacks");
  // Only the page's own scrolling counts here, not the browser's.
  await page.evaluate(() => document.documentElement.style.setProperty("overflow-anchor", "none"));
  await page.locator("[data-facets-open]").click();
  const daypack = page.getByRole("button", { name: /^Daypack \(/ });
  await daypack.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const before = await top(daypack);
  await daypack.click();
  await expect(daypack).toHaveAttribute("aria-pressed", "true");
  expect(Math.abs((await top(daypack)) - before), "while loading").toBeLessThanOrEqual(1);

  await page.evaluate(() => scrollBy({ top: 1000, behavior: "instant" }));
  const place = await page.evaluate(() => scrollY);
  await (await held.promise).continue();
  await laterCardsIn(page);
  await expect(page.locator("[data-count]")).toHaveText(/^\d+ of /);
  expect(await page.evaluate(() => scrollY), "after they arrive").toBe(place);
});
