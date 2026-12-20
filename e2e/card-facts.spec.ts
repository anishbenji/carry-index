import type { Locator } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { bagPageFixture, comparisonFixture } from "./comparison-fixture.ts";
import { exportedListing, exportedModels } from "./drawing-catalogue.ts";
import { cardPages } from "./ready.ts";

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
        productUrl: PITCH_URL,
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
  await comparisonFixture(page, "/backpacks/uhmwpe", [fixture]);
  await bagPageFixture(page, fixture);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/backpacks/uhmwpe");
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
  await expect(bagPitch.getByRole("link", { name: /^From Trail for/ })).toHaveCount(1);
  await expect(bagPitch.getByRole("link", { name: /^From Trail for/ })).toHaveAttribute("href", PITCH_URL);
  await expect(bagPitch).toContainText("520 g");
  const overflow = await bagPitch.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

type Model = ReturnType<typeof exportedModels>[number];
const straight = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim();

/** The maker's statements that only some versions carry. */
const ownLines = (builds: Model["builds"], lines: Model["makerSays"]) =>
  lines.filter((line) => !builds.every(({ slug }) => line.appliesTo.includes(slug)));

/** The statements a card shows, without their source links. */
const statements = async (card: Locator) =>
  (
    await card.locator(".maker-says li:visible").evaluateAll((items) =>
      items.map((item) => {
        const copy = item.cloneNode(true) as Element;
        copy.querySelector(".sup")?.remove();
        return copy.textContent ?? "";
      }),
    )
  ).map(straight);

/** Switches a card through every version and back to the first, and checks each shows its own statements only. */
async function expectStatements(card: Locator, { builds, makerSays }: Model) {
  for (const build of [...builds, ...builds.slice(0, 1)]) {
    await card.getByRole("radio", { name: build.shortName ?? build.name, exact: true }).check();
    const own = makerSays.filter((line) => line.appliesTo.includes(build.slug)).map((line) => straight(line.text));
    // A boolean, so a failure in public CI logs never prints rendered catalogue text.
    expect((await statements(card)).sort().join("\n") === own.sort().join("\n"), `${build.slug}'s statements`).toBe(
      true,
    );
  }
}

for (const javaScriptEnabled of [true, false]) {
  test.describe(`version facts with scripts ${javaScriptEnabled ? "on" : "off"}`, () => {
    test.use({ javaScriptEnabled });

    test("a card shows only the selected version’s statements and sources", async ({ page }) => {
      const bag = exportedListing().find(
        ({ builds, makerSays }) =>
          makerSays.some((line) => builds.every(({ slug }) => line.appliesTo.includes(slug))) &&
          new Set(ownLines(builds, makerSays).map((line) => line.appliesTo.join())).size > 1,
      );
      const full = exportedModels().find((model) => model.slug === bag?.slug);
      if (!bag || !full) throw new Error("No listed bag has a shared maker statement and two on different versions");
      const card = page.locator(`#bag-${bag.slug}`);
      for (const path of await cardPages(page.request, "/backpacks/uhmwpe")) {
        await page.goto(path);
        if ((await card.count()) > 0) break;
      }
      await expectStatements(card, bag);
      await page.goto(`/bags/${bag.slug}`);
      const sheet = page.locator(".spec-sheet > .card");
      await expectStatements(sheet, full);
      const own = ownLines(full.builds, full.makerSays);
      expect(own.length).toBeGreaterThan(1);
      for (const line of own) {
        const version = full.builds.find((build) => line.appliesTo.includes(build.slug));
        if (!version) throw new Error(`${full.slug}: a statement on no version`);
        await sheet.getByRole("radio", { name: version.shortName ?? version.name, exact: true }).check();
        const at = (await statements(sheet)).indexOf(straight(line.text));
        const links = sheet.locator(".maker-says li:visible").nth(at).locator("a.ext");
        const hrefs = await links.evaluateAll((all) => all.map((link) => link.getAttribute("href")));
        expect(hrefs.length).toBe(line.sources.length);
        expect(new Set(hrefs)).toEqual(new Set(line.sources.map((source) => source.url)));
      }
    });

    test("Civic 26L hip belt has a visible cross and a spoken answer", async ({ page }) => {
      for (const path of ["/bags/evergoods-civic-travel-bag-26l", "/backpacks/uhmwpe"]) {
        await page.goto(path);
        const card = page.locator(
          path.startsWith("/bags/") ? ".spec-sheet > .card" : "#bag-evergoods-civic-travel-bag-26l",
        );
        const panels = card.locator(".card-info > .bp");
        expect(await panels.count()).toBeGreaterThan(0);
        for (const panel of await panels.all()) {
          const belt = panel.locator(".card-checklist div").filter({ hasText: "Hip belt" }).locator("dd");
          await expect(belt).toHaveCount(1);
          await expect(belt.locator('[aria-hidden="true"]')).toHaveText("✕");
          await expect(belt.locator(".sr-only")).toHaveText("No");
          await expect(belt).toContainText("our assessment");
        }
      }
    });
  });
}

test("a discontinued pack links both cards to the offer and credits its earlier pitch separately", async ({ page }) => {
  const model = pitchModel();
  const archived = `https://web.archive.org/web/20230924065313/${PITCH_URL}`;
  const earlier = `https://web.archive.org/web/20220926065313/${PITCH_URL}`;
  if (!model.pitch) throw Error("missing pitch");
  model.pitch.source.url = earlier;
  model.builds = model.builds.map((build) => ({
    ...build,
    productUrl: null,
    listPrice: null,
    priceSource: null,
    discontinued: { archived, lastSeen: "2023-09-24" },
  }));
  await comparisonFixture(page, "/backpacks", [model]);
  await bagPageFixture(page, model);
  for (const path of ["/backpacks", "/bags/trail-pitch"]) {
    await page.goto(path);
    const buy = page.locator(".buy");
    await expect(buy).toContainText("Discontinued");
    await expect(buy.locator(".price")).toHaveCount(0);
    await expect(buy.getByRole("link", { name: "Archived product page: Trail 20L" })).toHaveAttribute("href", archived);
    await expect(buy.getByText("Last seen for sale 24 Sep 2023")).toHaveCount(path === "/backpacks" ? 0 : 1);
  }
  await expect(page.locator(".pitch-by a")).toHaveAttribute("href", earlier);
});
