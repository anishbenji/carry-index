import { expect, test } from "@playwright/test";

test("the pitch appears once and keeps its printed figures when units change", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/uhmwpe-backpacks");
  const model = page.locator("#bag-db-weigh-lighter-hugger-30l");
  const pitch = model.locator(".pitch");
  await expect(pitch).toHaveCount(1);
  await expect(page.locator(".card .pitch a")).toHaveCount(0);
  await expect(page.locator(".card .pitch-by")).toHaveCount(0);
  await expect(pitch).toContainText("520 g");
  const before = await pitch.textContent();
  const weight = model.locator(".specs div", { has: page.locator("dt", { hasText: /^Weight$/ }) }).locator("dd");
  await expect(weight).toHaveText("520 g");
  await page.locator('[data-units-set="imperial"]').click();
  await expect(weight).toHaveText("1.15 lb");
  await expect(pitch).toHaveText(before ?? "");

  await model.locator(".card-link").click();
  const bagPitch = page.locator(".spec-sheet .pitch");
  await expect(bagPitch).toHaveCount(1);
  await expect(bagPitch.getByRole("link", { name: /^From Db Journey’s product page for/ })).toHaveCount(1);
  await expect(bagPitch.getByRole("link", { name: /^From Db Journey’s product page for/ })).toHaveAttribute(
    "href",
    "https://dbjourney.com/en-us/products/weigh-lighter-hugger-backpack-30l-weigh-darker",
  );
  await expect(bagPitch).toContainText("520 g");
  const overflow = await bagPitch.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

test("Evergoods bag pitch names the product page once", async ({ page }) => {
  await page.goto("/bags/evergoods-civic-travel-bag-26l");
  const attribution = page.locator(".spec-sheet .pitch-by a").first();
  await expect(attribution).toHaveText("From the Evergoods product page");
  await expect(page.getByRole("link", { name: /^From the Evergoods product page for/ })).toHaveCount(1);
});
