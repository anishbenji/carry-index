import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { backpackCards, measureDrawingLoads } from "./drawing-scroll.ts";
import { gotoReady, paged } from "./ready.ts";

async function drawingPair(page: Page, filter = false) {
  const [lead, ...rest] = await backpackCards(page);
  const later = rest.find((card) => !filter || card.litres !== lead?.litres);
  if (!lead?.back || !lead.iso || !later?.front) throw Error("Missing backpack drawings");
  return {
    first: `#${lead.id}`,
    backPath: lead.back,
    isoPath: lead.iso,
    target: `#${later.id}`,
    next: `#${later.id} .draw img`,
    nextPath: later.front.slice(0, later.front.lastIndexOf("/") + 1),
    litres: later.litres,
  };
}

for (const action of ["load", "error", "nearby", "jump", "filter", "sort", "fallback"]) {
  test(`later backpack drawings wait for the first card until ${action}`, { tag: "@light" }, async ({ page }, info) => {
    await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
    const { first, target, next, backPath, isoPath, nextPath, litres } = await drawingPair(page, action === "filter");
    const blocked = Promise.withResolvers<void>();
    const later: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes(nextPath)) later.push(request.url());
    });
    if (action === "error") await page.route(isoPath, () => {});
    await page.route(backPath, async (route) => {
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
      await expect(page.locator(`${first} .view-back img`)).toBeVisible();
      await expect(page.locator(`${first} .view-back img`)).toHaveJSProperty("fetchPriority", "high", {
        timeout: 1500,
      });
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
  if (!first?.back || !last) throw Error("Missing first or last backpack");
  await page.route(first.back, () => {});
  await gotoReady(page, `/backpacks#${last.id}`);
  await expect(page.locator(`#${last.id} .draw img`).first()).toBeInViewport({ timeout: 3000 });
});

test("returning to a scrolled listing releases later drawings", { tag: "@light" }, async ({ page }) => {
  const { backPath, next, target } = await drawingPair(page);
  await gotoReady(page, "/backpacks");
  const later = page.locator(next).first();
  await page.locator(target).scrollIntoViewIfNeeded();
  await expect(later).toBeVisible();
  await later.evaluate((img) => img.scrollIntoView({ block: "center" }));
  await expect(later).toBeInViewport();
  await page.goto("/bags");
  await page.route(backPath, () => {});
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
  // At 390 px a first card with a narrow front, side and back leaves a few pixels of its ¾ in the strip; at 320 px,
  // the narrowest width the site supports, the ¾ starts past the strip's edge.
  await page.setViewportSize({ width: 320, height: 900 });
  const { first, next, isoPath } = await drawingPair(page);
  await page.route(isoPath, async (route) => {
    await page.waitForFunction(
      (selector) => document.querySelector<HTMLImageElement>(selector)?.loading === "eager",
      `${first} .view-iso img`,
    );
    await route.continue();
  });
  await gotoReady(page, "/backpacks");
  const iso = page.locator(`${first} .view-iso img`);
  await expect(iso).not.toBeInViewport();
  await expect
    .poll(() => iso.evaluate((img) => (img as HTMLImageElement).naturalWidth), { timeout: 3000 })
    .toBeGreaterThan(0);
  await expect(page.locator(next).first()).toBeVisible();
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
  const { first, next, backPath, nextPath } = await drawingPair(page);
  const back = Promise.withResolvers<void>();
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes(nextPath)) requests.push(request.url());
  });
  await page.route(backPath, async (route) => {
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
  const { next, backPath } = await drawingPair(page);
  await page.route(backPath, () => {});
  await gotoReady(page, "/backpacks");
  await expect(page.locator(next).first()).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload")));
  const shown = await page.evaluate((selector) => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    return getComputedStyle(document.querySelector(selector) as Element).display !== "none";
  }, next);
  expect(shown).toBe(true);
});

test("a fresh backpacks visit lays out the last card before the drawing signal", { tag: "@light" }, async ({
  page,
}) => {
  const font = Promise.withResolvers<void>();
  await page.route("**/*.woff2", async (route) => {
    await font.promise;
    await route.continue();
  });
  const last = page.locator("[data-facet-list] > .card").last();
  try {
    await page.goto("/backpacks", { waitUntil: "domcontentloaded" });
    // Read together, without a retry: waiting would let the signal arrive first.
    expect(
      await last.evaluate((card) => [
        document.documentElement.hasAttribute("data-drawings"),
        getComputedStyle(card).contentVisibility,
      ]),
    ).toEqual([false, "visible"]);
  } finally {
    font.resolve();
  }
  await expect(page.locator("html")).toHaveAttribute("data-drawings", "1");
  await expect(last).toHaveCSS("content-visibility", "visible");
});
