import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { comparisonFixture, comparisonModels } from "./comparison-fixture.ts";
import { approvedViews } from "./drawing-catalogue.ts";
import { backpackCards, measureDrawingLoads } from "./drawing-scroll.ts";
import { gotoReady, paged } from "./ready.ts";

/** The addresses a card gives its approved drawings, all of which it must have. */
function approvedSources(card: { id: string; views: string[] }): string[] {
  return approvedViews(card.id.replace(/^bag-/, "")).map((file) => {
    const src = card.views.find((view) => view.split("?")[0] === file);
    if (!src) throw Error(`${card.id} lacks an approved drawing`);
    return src;
  });
}

async function drawingPair(page: Page, filter = false) {
  const [lead, ...rest] = await backpackCards(page);
  const later = rest.find((card) => !filter || card.litres !== lead?.litres);
  if (!lead || !later?.front) throw Error("Missing backpack drawings");
  // The first card's last two approved views: its back and ¾, unless the owner approved fewer views.
  const [heldPath, lastPath] = approvedSources(lead).slice(-2);
  if (!heldPath || !lastPath) throw Error("The first card has fewer than two approved drawings");
  return {
    first: `#${lead.id}`,
    heldPath,
    lastPath,
    laterViews: approvedViews(later.id.replace(/^bag-/, "")),
    target: `#${later.id}`,
    next: `#${later.id} .draw img`,
    nextPath: later.front.slice(0, later.front.lastIndexOf("/") + 1),
    litres: later.litres,
  };
}

for (const action of ["load", "error", "nearby", "jump", "filter", "sort", "fallback"]) {
  test(`later backpack drawings wait for the first card until ${action}`, { tag: "@light" }, async ({ page }, info) => {
    await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
    const { first, target, next, heldPath, lastPath, laterViews, nextPath, litres } = await drawingPair(
      page,
      action === "filter",
    );
    const blocked = Promise.withResolvers<void>();
    const later: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes(nextPath)) later.push(request.url());
    });
    if (action === "error") await page.route(lastPath, () => {});
    await page.route(heldPath, async (route) => {
      await blocked.promise;
      if (action === "error") await route.abort();
      else await route.continue();
    });
    // A list split into pages applies a shared address's filter or sort as it loads, so there the reader makes the
    // choice in the panel instead of applying a shared one.
    const chosen = action === "filter" || action === "sort";
    const split = chosen && (await paged(page.request, "/backpacks"));
    const shared = chosen && !split;
    const query = !shared ? "" : action === "filter" ? `?volume=${litres}-${litres}` : "?sort=weight-desc";
    await gotoReady(page, `/backpacks${query}`);
    const list = page.locator("[data-facet-list]");
    const images = page.locator(next);
    try {
      const held = page.locator(`${first} .draw img[src="${heldPath}"]`);
      await expect(held).toBeVisible();
      await expect(held).toHaveJSProperty("fetchPriority", "high", { timeout: 1500 });
      for (const image of await page.locator(`${first} .draw img`).all())
        await expect(image).toHaveJSProperty("loading", "eager");
      await expect(images).toHaveCount(laterViews.length);
      const views = await images.evaluateAll((all) => all.map((img) => img.getAttribute("src")?.split("?")[0]));
      expect(new Set(views)).toEqual(new Set(laterViews));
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
      } else if (chosen) {
        if (shared) await page.locator("[data-facets-apply]").click();
        else {
          await page.locator("[data-facets-open]").click();
          if (action === "filter") {
            await page.locator("#volume-from").fill(String(litres));
            await page.locator("#volume-to").fill(String(litres));
          } else await page.getByLabel("Sort", { exact: true }).selectOption("weight-desc");
          await page.locator("#volume-to").press("Enter");
        }
        if (action === "filter") await expect(page.locator(first)).toBeHidden();
        else await expect(list.locator("li").first()).not.toHaveId(first.slice(1));
      } else blocked.resolve();
      // Sorted, a list split into pages may move that card to another page: then the card now second waited too.
      const moved = action === "sort" && split && (await page.locator(target).count()) === 0;
      const shown = moved ? list.locator(":scope > li").nth(1).locator(".draw img") : images;
      await expect(shown.first()).toBeVisible();
    } finally {
      blocked.resolve();
    }
  });
}

test("a direct link to the last backpack bypasses a stalled first card", { tag: "@light" }, async ({ page }) => {
  const [first, ...later] = await backpackCards(page);
  const last = later.at(-1);
  const held = first && approvedSources(first).at(-1);
  if (!held || !last) throw Error("Missing first or last backpack");
  await page.route(held, () => {});
  await gotoReady(page, `/backpacks#${last.id}`);
  await expect(page.locator(`#${last.id} .draw img`).first()).toBeInViewport({ timeout: 3000 });
});

test("returning to a scrolled listing releases later drawings", { tag: "@light" }, async ({ page }) => {
  const { heldPath, next, target } = await drawingPair(page);
  await gotoReady(page, "/backpacks");
  const later = page.locator(next).first();
  await page.locator(target).scrollIntoViewIfNeeded();
  await expect(later).toBeVisible();
  await later.evaluate((img) => img.scrollIntoView({ block: "center" }));
  await expect(later).toBeInViewport();
  await page.goto("/bags");
  await page.route(heldPath, () => {});
  await page.goBack();
  await page.locator('[data-controls="prefs"]').first().waitFor();
  await expect(later).toBeInViewport({ timeout: 3000 });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("later backpack drawings have no gate", { tag: "@light" }, async ({ page }) => {
    const { next } = await drawingPair(page);
    await page.goto("/backpacks");
    await expect(page.locator(next).first()).toBeVisible();
  });
});

test("a clipped perspective starts without a sideways swipe before the fallback", { tag: "@phone-light" }, async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  const { next } = await drawingPair(page);
  await page.goto("/backpacks");
  const card = page.locator("[data-facet-list] > .card").first();
  const real = card.locator(".draw img");
  await expect(real).toHaveCount(approvedViews((await card.getAttribute("data-model")) ?? "").length);
  for (const image of await real.all()) {
    await image.scrollIntoViewIfNeeded();
    await expect.poll(() => image.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
  await expect(page.locator(next).first()).toBeVisible();
  // A made-up first card whose four square views are wider than the strip, so its ¾ starts past the edge whichever bag
  // the real list opens with. The list opens with its lightest bag.
  const packs = comparisonModels();
  const lead = packs.find((pack) => pack.slug === "daily");
  const later = packs.find((pack) => pack.slug === "travel");
  if (!lead || !later) throw Error("Missing synthetic packs");
  const drawingOf = (slug: string) => {
    const view = (name: string) => ({ src: `/drawings/synthetic/${slug}-${name}.svg`, width: 1000, height: 1000 });
    return { front: view("front"), side: view("side"), back: view("back"), iso: view("iso") };
  };
  const drawings = { [lead.slug]: drawingOf(lead.slug), [later.slug]: drawingOf(later.slug) };
  await comparisonFixture(page, "/backpacks", [lead, later], drawings);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000"><path d="M0 0h1000v1000H0z"/></svg>';
  await page.route("**/drawings/synthetic/**", async (route) => {
    // The ¾ arrives only once the page has asked for it early: a strip never swiped would leave it lazy.
    if (
      route
        .request()
        .url()
        .endsWith(drawings[lead.slug]?.iso.src ?? "")
    )
      await page.waitForFunction(
        () => document.querySelector<HTMLImageElement>("[data-facet-list] > .card .view-iso img")?.loading === "eager",
      );
    await route.fulfill({ contentType: "image/svg+xml", body: svg });
  });
  await gotoReady(page, "/backpacks");
  await expect(card).toHaveAttribute("data-model", lead.slug);
  const iso = card.locator(".view-iso img");
  await expect(iso).not.toBeInViewport();
  await expect
    .poll(() => iso.evaluate((img) => (img as HTMLImageElement).naturalWidth), { timeout: 3000 })
    .toBeGreaterThan(0);
  await expect(page.locator("[data-facet-list] > .card").nth(1).locator(".draw img").first()).toBeVisible();
});

test("the scroll check counts a hidden drawing whose reserved space is visible", { tag: "@once" }, async ({ page }) => {
  await page.setContent(
    '<ul><li class="card"><div class="draw drawing-strip"><div class="im" style="width:100px;height:100px"><img hidden src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E" alt=""></div></div></li></ul>',
  );
  const img = page.locator("img");
  await img.evaluate((el) => (el as HTMLImageElement).decode());
  expect((await measureDrawingLoads(page)).hiddenInView).toEqual([await img.getAttribute("src")]);
});

test("finishing the first card while leaving does not start the next card's downloads", { tag: "@light" }, async ({
  page,
}) => {
  const { first, next, heldPath, nextPath } = await drawingPair(page);
  const back = Promise.withResolvers<void>();
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(nextPath)) requests.push(request.url());
  });
  await page.route(heldPath, async (route) => {
    await back.promise;
    await route.continue();
  });
  await gotoReady(page, "/backpacks");
  await expect(page.locator(next).first()).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload")));
  back.resolve();
  await page.locator(`${first} .draw img`).evaluateAll(async (images) => {
    await Promise.all(images.map((img) => (img as HTMLImageElement).decode()));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  expect(await page.locator(next).first().isVisible()).toBe(false);
  expect(requests).toEqual([]);
});

test("a page brought back from memory shows the later cards' drawings at once", { tag: "@light" }, async ({ page }) => {
  const { next, heldPath } = await drawingPair(page);
  await page.route(heldPath, () => {});
  await gotoReady(page, "/backpacks");
  await expect(page.locator(next).first()).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload")));
  const shown = await page.evaluate((selector) => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    return getComputedStyle(document.querySelector(selector) as Element).display !== "none";
  }, next);
  expect(shown).toBe(true);
});

test("the last backpack card is laid out with or without the drawing signal", { tag: "@light" }, async ({ page }) => {
  await gotoReady(page, "/backpacks");
  await expect(page.locator("html")).toHaveAttribute("data-drawings", "1");
  const last = page.locator("[data-facet-list] > .card").last();
  await expect(last).toHaveCSS("content-visibility", "visible");
  // Take the signal away rather than racing it: the page is then styled as it is before the signal arrives.
  await page.evaluate(() => document.documentElement.removeAttribute("data-drawings"));
  expect(await last.evaluate((card) => getComputedStyle(card).contentVisibility)).toBe("visible");
});
