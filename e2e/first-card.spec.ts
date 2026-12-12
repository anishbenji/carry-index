import { expect, test } from "@playwright/test";
import { scrollDrawings } from "./drawing-scroll.ts";
import { gotoReady } from "./ready.ts";

const next = "#bag-db-weigh-lighter-hugger-30l .draw img";
const first = "#bag-matador-edx";

for (const action of ["load", "error", "nearby", "jump", "filter", "sort", "fallback"]) {
  test(`later backpack drawings wait for the first card until ${action}`, async ({ page }, info) => {
    await page.setViewportSize({ width: info.project.name.startsWith("phone") ? 390 : 1280, height: 900 });
    const blocked = Promise.withResolvers<void>();
    const later: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/drawings/wlh30/")) later.push(request.url());
    });
    // An error must release the row even when another image never settles.
    if (action === "error") await page.route("**/edx-sketch-iso.svg", () => {});
    await page.route("**/edx-sketch-back.svg", async (route) => {
      await blocked.promise;
      if (action === "error") await route.abort();
      else await route.continue();
    });
    const query = action === "filter" ? "?volume=30-34" : action === "sort" ? "?sort=weight-desc" : "";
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
      } else if (query) {
        await page.locator("[data-facets-apply]").click();
        if (action === "filter") await expect(page.locator(first)).toBeHidden();
        else await expect(list.locator("li").first()).not.toHaveId("bag-matador-edx");
      } else blocked.resolve();
      await expect(images.first()).toBeVisible();
    } finally {
      blocked.resolve();
    }
  });
}

test("a direct link to a later backpack bypasses a stalled first card", async ({ page }) => {
  await page.route("**/edx-sketch-back.svg", () => {});
  await gotoReady(page, "/backpacks#bag-ula-dragonfly-30l");
  await expect(page.locator("#bag-ula-dragonfly-30l .draw img").first()).toBeInViewport({ timeout: 3000 });
});

test("returning to a scrolled listing releases later drawings", async ({ page }) => {
  await gotoReady(page, "/backpacks");
  const later = page.locator(next).first();
  await page.locator("#bag-db-weigh-lighter-hugger-30l").scrollIntoViewIfNeeded();
  await expect(later).toBeVisible();
  await later.evaluate((img) => img.scrollIntoView({ block: "center" }));
  await expect(later).toBeInViewport();
  await page.goto("/bags");
  await page.route("**/edx-sketch-back.svg", () => {});
  await page.goBack();
  await page.locator('[data-controls="prefs"]').first().waitFor();
  await expect(later).toBeInViewport({ timeout: 3000 });
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("later backpack drawings have no gate", async ({ page }) => {
    await page.goto("/backpacks");
    await expect(page.locator(next).first()).toBeVisible();
  });
});

test("a clipped perspective starts without a sideways swipe before the fallback", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  // Model a browser that defers a horizontally clipped lazy image until explicitly requested.
  await page.route("**/edx-sketch-iso.svg", async (route) => {
    await page.waitForFunction(
      () => document.querySelector<HTMLImageElement>("#bag-matador-edx .view-iso img")?.loading === "eager",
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

test("the scroll check counts a hidden drawing whose reserved space is visible", async ({ page }) => {
  await page.setContent(
    '<ul><li class="card"><div class="draw drawing-strip"><div class="im" style="width:100px;height:100px"><img hidden src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E" alt=""></div></div></li></ul>',
  );
  const img = page.locator("img");
  await img.evaluate((el) => (el as HTMLImageElement).decode());
  expect((await scrollDrawings(page)).blank).toEqual([await img.getAttribute("src")]);
});

test("finishing the first card while leaving does not start the next card's downloads", async ({ page }) => {
  const back = Promise.withResolvers<void>();
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/drawings/wlh30/")) requests.push(request.url());
  });
  await page.route("**/edx-sketch-back.svg", async (route) => {
    await back.promise;
    await route.continue();
  });
  await gotoReady(page, "/backpacks");
  await expect(page.locator(next).first()).toBeHidden();
  // Keep the old document alive while the last image decodes, as during a slow navigation.
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload")));
  back.resolve();
  await page.locator(`${first} .draw img`).evaluateAll(async (images) => {
    await Promise.all(images.map((img) => (img as HTMLImageElement).decode()));
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  expect(await page.locator(next).first().isVisible()).toBe(false);
  expect(requests).toEqual([]);
});

test("a page brought back from memory shows the later cards' drawings at once", async ({ page }) => {
  // The first card never finishes, so only the return itself or the five-second fallback can show them.
  await page.route("**/edx-sketch-back.svg", () => {});
  await gotoReady(page, "/backpacks");
  await expect(page.locator(next).first()).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeunload")));
  const shown = await page.evaluate((selector) => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    return getComputedStyle(document.querySelector(selector) as Element).display !== "none";
  }, next);
  expect(shown).toBe(true);
});

test("a fresh backpacks visit starts only the first back view before load and defers the last layout", async ({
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
    const back = page.locator(`${first} .view-back img`);
    await expect.poll(() => back.evaluate((img) => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    const early = await page.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((entry) => entry.name.includes("/drawings/"))
        .map((entry) => entry.name),
    );
    expect(early).toEqual([await back.evaluate((img) => (img as HTMLImageElement).src)]);
    await expect(last).toHaveCSS("content-visibility", "auto");
  } finally {
    font.resolve();
  }
  await expect(last).toHaveCSS("content-visibility", "visible");
});
