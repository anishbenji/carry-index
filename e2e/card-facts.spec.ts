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

/** Switches a card through every version and back to the first: each shows exactly its own statements and sources. */
async function expectStatements(card: Locator, { builds, makerSays }: Model, sources: boolean) {
  for (const build of [...builds, ...builds.slice(0, 1)]) {
    await card.getByRole("radio", { name: build.shortName ?? build.name, exact: true }).check();
    const shown = await card.locator(".said li:visible").evaluateAll((items) =>
      items.map((item) => {
        const links = Array.from(item.querySelectorAll("a.ext"), (link) => link.getAttribute("href") ?? "");
        const copy = item.cloneNode(true) as Element;
        copy.querySelector(".sup")?.remove();
        return { text: copy.textContent ?? "", links };
      }),
    );
    const own = makerSays
      .filter((line) => line.appliesTo.includes(build.slug))
      .sort((a, b) => Number(a.notMaker ?? false) - Number(b.notMaker ?? false))
      .map((line) => ({
        text: line.text,
        links: sources ? line.sources.flatMap(({ url, archived }) => (archived ? [url, archived] : [url])) : [],
      }));
    const whole = (lines: typeof shown) =>
      JSON.stringify(lines.map(({ text, links }) => JSON.stringify([straight(text), links.sort()])).sort());
    // A boolean, so a failure in public CI logs never prints rendered catalogue text.
    expect(whole(shown) === whole(own), `${build.slug}'s statements${sources ? " and sources" : ""}`).toBe(true);
  }
}

for (const javaScriptEnabled of [true, false]) {
  test.describe(`version facts with scripts ${javaScriptEnabled ? "on" : "off"}`, () => {
    test.use({ javaScriptEnabled });

    test("a card shows only the selected version’s statements and sources", async ({ page }) => {
      const bag = exportedListing().find(({ builds, makerSays }) => {
        const own = makerSays.filter((line) => !builds.every(({ slug }) => line.appliesTo.includes(slug)));
        return (
          own.length < makerSays.length &&
          new Set(own.map((line) => builds.map(({ slug }) => line.appliesTo.includes(slug)).join())).size > 1
        );
      });
      const full = exportedModels().find((model) => model.slug === bag?.slug);
      if (!bag || !full) throw new Error("No listed bag has a shared maker statement and two on different versions");
      const card = page.locator(`#bag-${bag.slug}`);
      for (const path of await cardPages(page.request, "/backpacks/uhmwpe")) {
        await page.goto(path);
        if ((await card.count()) > 0) break;
      }
      await expectStatements(card, bag, false);
      await page.goto(`/bags/${bag.slug}`);
      await expectStatements(page.locator(".spec-sheet > .card"), full, true);
    });

    test("Civic 26L hip belt says No once, in words everyone gets", async ({ page }) => {
      let cards = 0;
      const lists = await cardPages(page.request, "/backpacks/uhmwpe");
      for (const path of ["/bags/evergoods-civic-travel-bag-26l", ...lists]) {
        await page.goto(path);
        const card = page.locator(
          path.startsWith("/bags/") ? ".spec-sheet > .card" : ".card#bag-evergoods-civic-travel-bag-26l",
        );
        if (lists.includes(path) && (await card.count()) === 0) continue;
        cards++;
        const panels = card.locator(".card-info > .bp");
        expect(await panels.count()).toBeGreaterThan(0);
        for (const panel of await panels.all()) {
          const belt = panel.locator(".card-checklist div").filter({ hasText: "Hip belt" }).locator("dd");
          await expect(belt).toHaveCount(1);
          await expect(belt).toHaveText("No our assessment");
          await expect(belt.locator('[aria-hidden="true"], .sr-only')).toHaveCount(0);
        }
      }
      expect(cards).toBe(2);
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

test("a long source name in a spec cell stays whole where the sheet has room for it, and never widens the page", {
  tag: "@once",
}, async ({ page }) => {
  await page.goto("/bags/almond-oak-25l-v2");
  const link = page.locator(".card-checklist .sub a").first();
  const lines = (name: string) =>
    link.evaluate((a, name) => {
      a.textContent = name;
      const word = document.createRange();
      word.selectNodeContents(a);
      return new Set([...word.getClientRects()].map((box) => Math.round(box.top))).size;
    }, name);
  const past = () =>
    page.evaluate(() => {
      const grid = document.querySelector(".card-checklist") as HTMLElement;
      return [document.documentElement.scrollWidth - innerWidth, grid.scrollWidth - grid.clientWidth];
    });
  for (const width of [320, 1100, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await lines("FilmPhotography.eu"), `lines at ${width} px`).toBe(1);
    expect(await past(), `overflow at ${width} px`).toEqual([0, 0]);
    expect(await lines("FilmPhotography".repeat(6)), `lines of an overlong name at ${width} px`).toBeGreaterThan(1);
    expect(await past(), `overflow of an overlong name at ${width} px`).toEqual([0, 0]);
  }
});

test("the bracket after an archived copy link stays beside its arrow at every phone width, and never widens the page", {
  tag: "@once",
}, async ({ page }) => {
  await page.goto("/bags/tortuga-travel-backpack-40l");
  const dropped: string[] = [];
  for (let width = 320; width <= 480; width += 5) {
    await page.setViewportSize({ width, height: 900 });
    const seen = await page.evaluate(() => {
      const copies = [...document.querySelectorAll("main a")].filter(
        (a) => a.textContent === "archived copy" && a.checkVisibility(),
      );
      const apart = copies.filter((a) => {
        const text = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        text.currentNode = a.lastChild as Node;
        let next = text.nextNode();
        while (next && !next.textContent?.includes(")")) next = text.nextNode();
        if (!next) return true;
        const bracket = document.createRange();
        bracket.setStart(next, next.textContent?.indexOf(")") ?? 0);
        bracket.setEnd(next, bracket.startOffset + 1);
        const link = [...a.getClientRects()].at(-1);
        return !link || bracket.getBoundingClientRect().top >= link.bottom - 4;
      }).length;
      return { copies: copies.length, apart, past: document.documentElement.scrollWidth - innerWidth };
    });
    expect(seen.copies, "archived copy links").toBeGreaterThan(0);
    if (seen.apart > 0 || seen.past > 0)
      dropped.push(`${width} px: ${seen.apart} apart, ${seen.past} px past the screen`);
  }
  expect(dropped).toEqual([]);
});
