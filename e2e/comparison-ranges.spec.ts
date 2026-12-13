import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { comparisonFixture } from "./comparison-fixture.ts";
import { gotoReady } from "./ready.ts";

type PublicModel = (typeof CATALOGUE.models)[number];
type PublicBuild = PublicModel["builds"][number];

test("at 320 px, endpoint annotations and mixed currencies follow the figures in both units", async ({ page }) => {
  const [base, other] = CATALOGUE.models as [PublicModel, PublicModel];
  const original = base.builds[0] as PublicBuild;
  const a = {
    ...original,
    slug: "test-standard",
    shortName: "Standard",
    weightGrams: 800,
    gramsPerLitre: 26.7,
    imperialWeight: { pounds: 1.8, asPrinted: null, converted: false },
    listPrice: { amount: 250, currency: "USD" },
    opening: "Roll top",
    laptopInches: 15.5,
  };
  const b = {
    ...a,
    slug: "test-light",
    shortName: "Light",
    weightGrams: 805,
    gramsPerLitre: 26.8,
    imperialWeight: { pounds: 1.77, asPrinted: null, converted: true },
    converted: { ...a.converted, weight: true },
    listPrice: { amount: 220, currency: "CHF" },
    opening: "Clamshell",
    laptopInches: 16,
    priceSource: null,
    weightSource: null,
  };
  const model = {
    ...base,
    builds: [a, b, { ...b, slug: "test-unpriced", shortName: "Unpriced", listPrice: null }],
  };
  const model2 = { ...other, builds: [{ ...(other.builds[0] as PublicBuild), weightGrams: 801 }] };
  const { render } = await loadRenderer(fileURLToPath(new URL("../apps/web/", import.meta.url)));
  const body = render({
    kind: "listing",
    models: [model, model2],
    section: CATALOGUE.section,
    references: CATALOGUE.references,
    drawings: {},
  });

  // Use the site's actual CSS and controls with a synthetic catalogue containing states the live records do not have.
  const path = "/uhmwpe-backpacks";
  await page.setViewportSize({ width: 320, height: 900 });
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch();
    const html = (await response.text()).replace(/<body>[\s\S]*<\/body>/, () => `<body>${body}</body>`);
    await route.fulfill({ response, body: html });
  });
  await gotoReady(page, path);

  const row = page.locator(`#table tbody tr[data-model="${model.slug}"]`);
  const weight = row.locator("td").nth(2);
  const rate = row.locator("td").nth(3);
  const price = row.locator("td").nth(4);
  const verifyUnchanged = async () => {
    await expect(price.locator(".figure")).toHaveText(["$250", "CHF 220 unverified"]);
    await expect(price.locator(".priced")).toHaveText("2 of 3 priced");
    await expect(row.locator("td").nth(1)).toHaveText("30 L");
    await expect(row.locator("td").nth(7)).toHaveText("15.5″ / 16″");
    await expect(row.locator("td").nth(8)).toHaveText("Roll top / Clamshell");
  };
  await expect(weight.locator(".u-m .best")).toHaveText("●800 (best)");
  await expect(weight.locator(".u-m .worst")).toHaveText("○805 g converted unverified (weakest)");
  await expect(rate.locator(".u-m .best")).toHaveText("●26.7 (best)");
  await verifyUnchanged();

  await page.getByRole("button", { name: "Imperial", exact: true }).click();
  await expect(weight.locator(".u-m")).toBeHidden();
  await expect(weight.locator(".u-i .worst")).toBeVisible();
  await expect(weight.locator(".u-i .worst")).toHaveText("○1.77 lb converted unverified (weakest)");
  await expect(weight.locator(".u-i")).toHaveText("○1.77 lb converted unverified (weakest) – ●1.8 lb (best)");
  await expect(weight.locator(".u-i .best")).toHaveText("●1.8 lb (best)");
  await expect(rate.locator(".u-i .best")).toHaveText("●17.0 L/lb (best)");
  await verifyUnchanged();
});

test("the comparison table keeps the deciding grams in lowercase on a wide screen", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await comparisonFixture(page, "/uhmwpe-backpacks");
  await gotoReady(page, "/uhmwpe-backpacks");
  await page.getByRole("button", { name: "Imperial", exact: true }).click();
  const note = page.locator("#table tr[data-model=fold] .u-i").getByText("(520 g each)", { exact: true });
  await expect(note).toBeVisible();
  await expect(note).toHaveCSS("text-transform", "none");
});
