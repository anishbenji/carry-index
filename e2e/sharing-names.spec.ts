import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { drawCard, sharingCards } from "../apps/web/build/sharing.ts";
import { sitePages } from "../apps/web/build/site.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";

const app = fileURLToPath(new URL("../apps/web/", import.meta.url));

/** The sharing card of a bag with this name, a volume and a weight. */
function bagCard(name: string) {
  const [model] = CATALOGUE.models;
  if (!model) throw new Error("fixture has no model");
  const iso = { src: "/drawings/x/sketch/x-sketch-iso.svg", width: 100, height: 100 };
  const pages = sitePages(
    { ...CATALOGUE, models: [{ ...model, name }], listing: [] },
    { [model.slug]: { front: iso, side: iso, iso } },
  ).filter(({ page }) => page.kind === "bag");
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"/>';
  const [card] = sharingCards(app, pages, new Map([[iso.src, svg]])).cards;
  if (!card) throw new Error("no bag card");
  return card;
}

test("a bag name is set at the first size that fits its sharing picture, and one that never fits stops the build", {
  tag: "@once",
}, async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 630 });
  const size = async (name: string) => {
    await drawCard(page, bagCard(name));
    return page.locator("h1").evaluate((title) => getComputedStyle(title).fontSize);
  };
  expect(await size("Pack 30L")).toBe("96px");
  expect(await size("Max Backpack 30L")).toBe("80px");
  expect(await size("Maximum Momentum Commuter Women")).toBe("64px");
  const endless = bagCard("Example Travel Backpack ".repeat(6).trim());
  await expect(drawCard(page, endless)).rejects.toThrow(`${endless.page}: vertical overflow`);
});
