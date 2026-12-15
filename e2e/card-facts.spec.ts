import { expect, test } from "@playwright/test";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { bagPageFixture, comparisonFixture } from "./comparison-fixture.ts";

const PITCH_TEXT = "Trail calls it the 520 g pack built for fast trips.";
const PITCH_URL = "https://trail.example.com/products/trail-20l";

function pitchModel(): (typeof CATALOGUE.models)[number] {
  const base = CATALOGUE.models[1];
  const build = base?.builds[0];
  if (!base || !build) throw new Error("Missing synthetic single-build model");
  return {
    ...base,
    slug: "trail-pitch",
    brand: "Trail",
    name: "Trail 20L",
    pitch: { text: PITCH_TEXT, source: { name: "Trail", title: null, url: PITCH_URL } },
    builds: [
      {
        ...build,
        slug: "trail-20l",
        name: "Trail 20L",
        weightGrams: 520,
        weightSource: { name: "Trail", url: PITCH_URL, checked: "2026-12-01" },
        converted: { weight: false, dimensions: false },
        imperialWeight: { pounds: 1.15, asPrinted: null, converted: false },
      },
    ],
  };
}

test("the pitch appears once and keeps its printed figures when units change", async ({ page }) => {
  const fixture = pitchModel();
  await comparisonFixture(page, "/uhmwpe-backpacks", [fixture]);
  await bagPageFixture(page, fixture);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/uhmwpe-backpacks");
  const model = page.locator("#bag-trail-pitch");
  const pitch = model.locator(".pitch");
  await expect(pitch).toHaveCount(1);
  await expect(page.locator(".card .pitch a")).toHaveCount(0);
  await expect(page.locator(".card .pitch-by")).toHaveCount(0);
  await expect(pitch).toHaveText(PITCH_TEXT);
  const weight = model.locator(".specs div", { has: page.locator("dt", { hasText: /^Weight$/ }) }).locator("dd");
  await expect(weight).toHaveText("520 g");
  await page.locator('[data-units-set="imperial"]').click();
  await expect(weight).toHaveText("1.15 lb");
  await expect(pitch).toHaveText(PITCH_TEXT);

  await model.locator(".card-link").click();
  const bagPitch = page.locator(".spec-sheet .pitch");
  await expect(bagPitch).toHaveCount(1);
  await expect(bagPitch.getByRole("link", { name: /^From Trail’s product page for/ })).toHaveCount(1);
  await expect(bagPitch.getByRole("link", { name: /^From Trail’s product page for/ })).toHaveAttribute(
    "href",
    PITCH_URL,
  );
  await expect(bagPitch).toContainText("520 g");
  const overflow = await bagPitch.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
