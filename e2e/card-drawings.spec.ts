import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { drawingViews } from "../apps/web/src/drawing-scale.ts";
import type { DrawingSet } from "../apps/web/src/drawings.ts";
import { FABRIC_PAGES } from "../apps/web/src/routes.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { inlineTableSheet } from "./comparison-fixture.ts";
import { recordedViews } from "./drawing-catalogue.ts";
import { cardPages, gotoReady } from "./ready.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const syntheticViews: DrawingSet = {
  front: { src: "/drawings/synthetic/sketch/front.svg", width: 70, height: 100 },
  side: { src: "/drawings/synthetic/sketch/side.svg", width: 50, height: 100 },
  back: { src: "/drawings/synthetic/sketch/back.svg", width: 70, height: 100 },
  iso: { src: "/drawings/synthetic/sketch/iso.svg", width: 90, height: 100 },
};

async function fixture(page: Page, count = 4, path = "/backpacks", measured = true, views = syntheticViews) {
  const base = CATALOGUE.models[0];
  if (!base) throw new Error("Missing synthetic model");
  const builds = base.builds.slice(0, 1);
  const model = {
    ...base,
    slug: "example-pack",
    builds: measured
      ? builds
      : builds.map((build) => ({ ...build, dimensionsMm: null, dimensionsInches: null, dimensionsSource: null })),
  };
  const drawing = { limit: 600, ...Object.fromEntries(drawingViews(views).slice(0, count)) } as DrawingSet;
  const sets = { [model.slug]: drawing };
  const { render } = await loadRenderer(`${REPO}apps/web/`);
  const props = { models: [model], drawings: sets };
  const body = render(
    path === "/backpacks"
      ? { kind: "backpacks", ...props }
      : { kind: "backpacks", ...props, fabric: FABRIC_PAGES[0], references: CATALOGUE.references },
  );
  await page.route("**/drawings/synthetic/**", (route) => {
    const drawing = drawingViews(syntheticViews)
      .map(([, view]) => view)
      .find((view) => route.request().url().endsWith(view.src));
    if (!drawing) throw new Error("Unknown synthetic drawing");
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${drawing.width} ${drawing.height}"><rect x="5" y="5" width="${drawing.width - 10}" height="${drawing.height - 10}" fill="none" stroke="black"/></svg>`,
    });
  });
  await page.route(`**${path}`, async (route) => {
    const response = await route.fetch();
    let html = (await response.text()).replace(/<body>[\s\S]*<\/body>/, () => `<body>${body}</body>`);
    const original = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    if (!original) throw new Error("Missing stylesheet");
    const css = inlineTableSheet();
    html = html.replace(original, css);
    const hash = createHash("sha256").update(css).digest("base64");
    const headers = response.headers();
    headers["content-security-policy"] =
      headers["content-security-policy"]?.replace(/style-src 'sha256-[^']+'/g, `style-src 'sha256-${hash}'`) ?? "";
    await route.fulfill({ response, headers, body: html });
  });
}

for (const path of ["/backpacks", "/backpacks/uhmwpe"]) {
  test(
    `a sketch without dimensions has four unobstructed views and no rules on ${path}`,
    { tag: "@light" },
    async ({ page }, info) => {
      const width = info.project.name.startsWith("phone") ? 390 : 1280;
      await page.setViewportSize({ width, height: 900 });
      await fixture(page, 4, path, false);
      await gotoReady(page, path);
      const draw = page.locator("li.card .draw");
      await expect(draw.locator(".fig-cap")).toHaveText("Sketch");
      await expect(draw.locator(".dim")).toHaveCount(0);
      await draw.scrollIntoViewIfNeeded();
      const strip = draw.locator(".drawing-strip");
      await expect(strip.locator("img")).toHaveCount(4);
      const layout = await strip.evaluate(async (el) => {
        const images = [...el.querySelectorAll("img")];
        await Promise.all(images.map((image) => image.decode()));
        const bounds = el.getBoundingClientRect();
        const boxes = images.map((image) => image.getBoundingClientRect());
        return {
          fits: el.scrollHeight === el.clientHeight && (innerWidth === 390 || el.scrollWidth === el.clientWidth),
          clear: boxes.every((box, i) => {
            const label = images[i]?.closest(".vw")?.querySelector(".vlab")?.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.height > 0 &&
              box.top >= bounds.top &&
              label &&
              box.bottom <= label.top &&
              label.bottom <= bounds.bottom &&
              boxes.every(
                (other) =>
                  other === box ||
                  box.right <= other.left ||
                  other.right <= box.left ||
                  box.bottom <= other.top ||
                  other.bottom <= box.top,
              )
            );
          }),
        };
      });
      expect(layout).toEqual({ fits: true, clear: true });
    },
  );
}

test("a card with only the first pair still shows both drawings", { tag: "@light" }, async ({ page }) => {
  await fixture(page, 2);
  await gotoReady(page, "/backpacks");
  const images = page.locator("li.card .draw img");
  await expect(images).toHaveCount(2);
  for (const image of await images.all()) await expect(image).toBeVisible();
});

test("front straps that hang below the body clear the row's width lines", { tag: "@light" }, async ({ page }, info) => {
  const phone = info.project.name.startsWith("phone");
  // The back hangs by less than the front, so the phone strip needs the front's room for every view.
  const below = { front: 12, side: 0, back: 2 };
  await fixture(page, 4, "/backpacks", true, {
    ...syntheticViews,
    front: { ...syntheticViews.front, below: below.front },
    back: { ...syntheticViews.front, src: "/drawings/synthetic/sketch/back.svg", below: below.back },
  });
  for (const width of phone ? [320, 390] : [1280]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoReady(page, "/backpacks");
    const strip = page.locator("li.card .drawing-strip");
    await strip.scrollIntoViewIfNeeded();
    const row = await strip.evaluate((el, below) => {
      const rect = (selector: string) => {
        const found = el.querySelector(selector);
        if (!found) throw new Error(`Missing ${selector}`);
        return found.getBoundingClientRect();
      };
      const view = (name: "front" | "side" | "back") => {
        const image = rect(`.view-${name} img`);
        return {
          foot: image.bottom,
          base: image.bottom - (below[name] / 100) * image.height,
          line: rect(`.view-${name} .dw`).top,
        };
      };
      return { front: view("front"), side: view("side"), back: view("back") };
    }, below);
    const gap = (view: typeof row.front) => Math.abs(view.line - view.foot - 10);
    expect(row.front.foot - row.side.foot, "the made-up straps hang under the row's bodies").toBeGreaterThan(5);
    expect(gap(row.front), `${width} px: 10 px under the straps`).toBeLessThanOrEqual(1);
    // Each view's own px are whole ones, so two bodies can end up to a pixel apart.
    expect(Math.abs(row.side.base - row.front.base), "front and side bodies share a base").toBeLessThanOrEqual(1);
    expect(row.side.line, "front and side lines share a height").toBeCloseTo(row.front.line, 1);
    if (phone) {
      expect(Math.abs(row.back.base - row.front.base), "the back shares the strip's base").toBeLessThanOrEqual(1);
      expect(row.back.line, "the back's line shares the strip's height").toBeCloseTo(row.front.line, 1);
    } else {
      expect(gap(row.back), "the back's own 10 px").toBeLessThanOrEqual(1);
    }
  }
});

for (const width of [1024, 1100, 1280, 1440]) {
  test(`at ${width}px an odd drawing stands under the front and drawings can outgrow top-aligned text`, {
    tag: "@once",
  }, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await fixture(page, 3);
    await gotoReady(page, "/backpacks");
    const card = page.locator("li.card");
    await card.scrollIntoViewIfNeeded();
    const images = card.locator(".draw img");
    await expect(images).toHaveCount(3);
    const geometry = await card.evaluate((el) => {
      const draw = el.querySelector(".draw");
      const text = el.querySelector(".card-info");
      const body = el.querySelector(".card-body");
      if (!draw || !text || !body) throw new Error("Missing card columns");
      for (const more of text.querySelectorAll(":scope > :not(.bp), .bp > :not(.card-specs)")) more.remove();
      const panel = draw.getBoundingClientRect();
      const positions = [...draw.querySelectorAll("img")].map((img) => img.getBoundingClientRect().toJSON());
      const row = draw.querySelector(".dviews");
      if (!row) throw new Error("Missing the drawings' first row");
      const { left, right } = row.getBoundingClientRect();
      const { paddingLeft, paddingRight } = getComputedStyle(row);
      return {
        middle: (left + Number.parseFloat(paddingLeft) + right - Number.parseFloat(paddingRight)) / 2,
        panel: panel.toJSON(),
        positions,
        text: text.getBoundingClientRect().toJSON(),
        body: body.getBoundingClientRect().toJSON(),
        scrollHeight: draw.scrollHeight,
        clientHeight: draw.clientHeight,
        scrollWidth: draw.scrollWidth,
        clientWidth: draw.clientWidth,
      };
    });
    const [front, side, back] = geometry.positions;
    if (!front || !side || !back) throw new Error("Missing positions");
    expect(front.right).toBeLessThanOrEqual(side.left);
    expect(back.top).toBeGreaterThan(front.bottom);
    expect(Math.abs((back.left + back.right) / 2 - (front.left + front.right) / 2)).toBeLessThanOrEqual(1);
    // A row's padding is wider on the left, where the height lines hang.
    expect(
      Math.abs((front.left + side.right) / 2 - geometry.middle),
      "the rows together stay in the middle of the row's padding",
    ).toBeLessThanOrEqual(1);
    expect(geometry.panel.height).toBeGreaterThan(geometry.text.height + 100);
    expect(geometry.scrollHeight).toBeLessThanOrEqual(geometry.clientHeight);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth);
    expect(geometry.body.bottom).toBeGreaterThanOrEqual(geometry.panel.bottom - 1);
    expect(Math.abs(geometry.body.top - geometry.text.top)).toBeLessThanOrEqual(32);
    for (const box of geometry.positions) {
      expect(box.left).toBeGreaterThanOrEqual(geometry.panel.left);
      expect(box.right).toBeLessThanOrEqual(geometry.panel.right);
      expect(box.bottom).toBeLessThanOrEqual(geometry.panel.bottom);
    }
  });
}

for (const width of [320, 360, 390, 430]) {
  test(`at ${width}px every drawing is in one keyboard-reachable horizontal strip`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await fixture(page);
    await gotoReady(page, "/backpacks");
    const box = page.getByRole("group", { name: /Drawings/ });
    await expect(box).toHaveAttribute("tabindex", "0");
    const imgs = box.locator("img");
    await expect(imgs).toHaveCount(4);
    const before = await box.evaluate((el) => ({
      left: el.scrollLeft,
      height: el.clientHeight,
      totalHeight: el.scrollHeight,
      width: el.clientWidth,
      totalWidth: el.scrollWidth,
      snap: getComputedStyle(el).scrollSnapType,
      scrollbar: getComputedStyle(el).scrollbarWidth,
      mouse: matchMedia("(pointer: fine)").matches,
    }));
    expect(before.totalHeight).toBe(before.height);
    expect(before.totalWidth).toBeGreaterThan(before.width);
    expect(before.snap).toContain("x");
    // A mouse has no swipe, so it keeps a thin bar (ADR-0061).
    expect(before.scrollbar).toBe(before.mouse ? "thin" : "none");
    const positions = await imgs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top));
    const bottoms = await imgs.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().bottom));
    expect(Math.max(...positions)).toBeLessThan(Math.min(...bottoms));
    await box.focus();
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => box.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before.left);
    await imgs.last().scrollIntoViewIfNeeded();
    await expect(imgs.last()).toBeInViewport();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

test("drawing space stays fixed while a cold card loads over slow 4G", { tag: "@phone-light" }, async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 150,
    downloadThroughput: 200000,
    uploadThroughput: 93750,
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    let cls = 0;
    new PerformanceObserver((list) => {
      for (const item of list.getEntries()) {
        const shift = item as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!shift.hadRecentInput) cls += shift.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    Object.defineProperty(window, "__d237Cls", { get: () => cls });
  });
  await gotoReady(page, "/backpacks#bag-matador-edx");
  const card = page.locator("#bag-matador-edx");
  const before = await card.boundingBox();
  await card.locator("img").evaluateAll(async (images) => {
    for (const image of images) {
      const img = image as HTMLImageElement;
      img.loading = "eager";
      await img.decode();
    }
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  const after = await card.boundingBox();
  expect(after?.height).toBe(before?.height);
  expect(await page.evaluate(() => (window as unknown as { __d237Cls: number }).__d237Cls)).toBe(0);
});

test(
  "no-script cards retain every drawing and their horizontal phone strip",
  { tag: "@phone-light" },
  async ({ browser }, testInfo) => {
    const { deviceScaleFactor, hasTouch, isMobile, colorScheme } = testInfo.project.use;
    const context = await browser.newContext({
      javaScriptEnabled: false,
      viewport: { width: 390, height: 900 },
      colorScheme: colorScheme ?? "light",
      ...(deviceScaleFactor !== undefined ? { deviceScaleFactor } : {}),
      ...(hasTouch !== undefined ? { hasTouch } : {}),
      ...(isMobile !== undefined ? { isMobile } : {}),
    });
    const page = await context.newPage();
    await page.goto("/backpacks#bag-matador-edx");
    const card = page.locator("#bag-matador-edx");
    await expect(card.locator("img")).toHaveCount(4);
    for (const image of await card.locator("img").all()) await expect(image).toBeVisible();
    const strip = card.locator(".drawing-strip");
    await expect(strip).toHaveAttribute("tabindex", "0");
    await expect(strip).toHaveAccessibleName("Drawings of the EDX");
    expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth && el.scrollHeight === el.clientHeight)).toBe(
      true,
    );
    await context.close();
  },
);

for (const width of [1280, 390])
  for (const javaScriptEnabled of [true, false]) {
    test(`at ${width}px named drawing groups stay keyboard accessible with scripts=${javaScriptEnabled}`, async ({
      browser,
      baseURL,
    }, info) => {
      const context = await browser.newContext({
        javaScriptEnabled,
        viewport: { width, height: 900 },
        colorScheme: info.project.use.colorScheme ?? "light",
        ...(baseURL ? { baseURL } : {}),
      });
      const page = await context.newPage();
      if (!javaScriptEnabled)
        await page.route("**/*", (route) =>
          route.request().resourceType() === "script" ? route.abort() : route.continue(),
        );
      if (javaScriptEnabled) {
        await gotoReady(page, "/backpacks#bag-matador-edx");
      } else await page.goto("/backpacks#bag-matador-edx");
      const card = page.locator("#bag-matador-edx"),
        strip = card.locator(".drawing-strip");
      await card.scrollIntoViewIfNeeded();
      await expect(strip).toHaveRole("group");
      await expect(strip).toHaveAccessibleName("Drawings of the EDX");
      await expect(page.locator('.drawing-strip[role="group"][aria-label]')).toHaveCount(
        await page.locator(".drawing-strip").count(),
      );
      await expect(page.locator('.drawing-strip[role="region"]')).toHaveCount(0);
      if (!javaScriptEnabled) {
        await expect(strip).toHaveAttribute("aria-label", "Drawings of the EDX");
        await expect(strip).toHaveAttribute("tabindex", "0");
        await strip.focus();
        await expect(strip).toBeFocused();
      } else if (width === 390) {
        await expect(strip).toHaveAttribute("role", "group");
        await expect(strip).toHaveAttribute("aria-label", "Drawings of the EDX");
        await expect(strip).toHaveAttribute("tabindex", "0");
        await strip.focus();
        const before = await strip.evaluate((el) => el.scrollLeft);
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
        const overflows = await page
          .locator(".drawing-strip")
          .evaluateAll((boxes) => boxes.filter((box) => box.scrollWidth > box.clientWidth).length);
        await expect(page.locator(".drawing-strip[tabindex]")).toHaveCount(overflows);
      } else {
        await expect(page.locator(".drawing-strip[tabindex]")).toHaveCount(0);
        if (width === 1280) {
          await card.locator(".card-link").focus();
          await strip.evaluate((el) => el.focus());
          await expect(strip).not.toBeFocused();
        }
      }
      if (width === 390 && !javaScriptEnabled) {
        await card.locator(".card-link").focus();
        for (let i = 0; i < 8 && !(await strip.evaluate((el) => el === document.activeElement)); i++)
          await page.keyboard.press("Tab");
        await expect(strip).toBeFocused();
        const before = await strip.evaluate((el) => el.scrollLeft);
        await page.keyboard.press("ArrowRight");
        await expect.poll(() => strip.evaluate((el) => el.scrollLeft)).toBeGreaterThan(before);
      }
      let auditContext: Awaited<ReturnType<typeof browser.newContext>> | undefined;
      let auditPage = page;
      if (!javaScriptEnabled) {
        // Axe needs JS callbacks; block page scripts via CSP instead of javaScriptEnabled: false.
        auditContext = await browser.newContext({
          viewport: { width, height: 900 },
          colorScheme: info.project.use.colorScheme ?? "light",
          ...(baseURL ? { baseURL } : {}),
        });
        auditPage = await auditContext.newPage();
        await auditPage.route("**/*", async (route) => {
          if (route.request().resourceType() === "script") return route.abort();
          if (!route.request().isNavigationRequest()) return route.continue();
          const response = await route.fetch();
          const headers = response.headers();
          headers["content-security-policy"] =
            headers["content-security-policy"]?.replace(/script-src [^;]*/, "script-src 'none'") ?? "script-src 'none'";
          return route.fulfill({ response, headers });
        });
        await auditPage.goto("/backpacks#bag-matador-edx");
        const hash = (html: string) => createHash("sha256").update(html).digest("hex");
        expect(hash(await auditPage.locator("body").innerHTML())).toBe(hash(await page.locator("body").innerHTML()));
        await expect(auditPage.locator("html")).not.toHaveAttribute("data-js");
        await expect(auditPage.locator('[data-controls="prefs"]').first()).toBeHidden();
      }
      const axe = await new AxeBuilder({ page: auditPage }).analyze();
      if (process.env.D237_EVIDENCE_DIR)
        writeFileSync(
          join(process.env.D237_EVIDENCE_DIR, `axe-${width}-scripts-${javaScriptEnabled}-${info.project.name}.json`),
          JSON.stringify(axe.violations, null, 2),
        );
      await info.attach("drawing-landmarks-axe", {
        body: JSON.stringify({
          width,
          javaScriptEnabled,
          regions: await page.locator('.drawing-strip[role="region"]').count(),
          violations: axe.violations,
        }),
        contentType: "application/json",
      });
      expect(axe.violations).toEqual([]);
      await auditContext?.close();
      await context.close();
    });
  }

for (const path of ["/backpacks", "/backpacks/uhmwpe"]) {
  test(`drawing strips are measured only once drawn, and are tab stops only while they scroll, on ${path}`, {
    tag: "@once",
  }, async ({ page }) => {
    test.setTimeout(120000);
    await page.addInitScript(() => {
      const width = Object.getOwnPropertyDescriptor(Element.prototype, "scrollWidth");
      const early: string[] = [];
      Object.assign(window, { early });
      Object.defineProperty(Element.prototype, "scrollWidth", {
        configurable: true,
        get() {
          if (this.matches(".drawing-strip") && !this.checkVisibility({ contentVisibilityAuto: true }))
            early.push(this.closest(".card")?.id);
          return width?.get?.call(this);
        },
      });
    });
    const cards = page.locator("li.card");
    const visitAll = async (scrolls: boolean) => {
      const all = await cards.all();
      expect(all.length).toBeGreaterThan(1);
      for (const card of all) {
        await card.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
        const strip = card.locator(".drawing-strip");
        // Three views or more always pass a phone's width; two can fit.
        const pair = recordedViews((await card.getAttribute("data-model")) ?? "").length === 2;
        if (scrolls && !(pair && (await strip.evaluate((el) => el.scrollWidth <= el.clientWidth))))
          await expect(strip).toHaveAttribute("tabindex", "0");
        else await expect(strip).not.toHaveAttribute("tabindex");
      }
    };
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoReady(page, path);
    await visitAll(false);
    await page.setViewportSize({ width: 390, height: 900 });
    await visitAll(true);
    await page.setViewportSize({ width: 1280, height: 900 });
    await visitAll(false);
    expect(await page.evaluate(() => (window as unknown as { early: string[] }).early)).toEqual([]);
  });

  test(`a drawing strip drawn again at the same size has the right tab stop on ${path}`, { tag: "@once" }, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 900 });
    await gotoReady(page, path);
    const cards = page.locator("li.card");
    const [scrolls, fits] = [cards.nth(1), cards.nth(2)];
    const show = (card: Locator) => card.evaluate((el) => el.scrollIntoView({ block: "start", behavior: "instant" }));
    const drawn = (card: Locator) =>
      card.evaluate((el) => el.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }));
    await fits.evaluate((el) => {
      for (const view of [...el.querySelectorAll(".vw")].slice(1)) view.remove();
    });
    const check = async () => {
      await show(scrolls);
      await expect(scrolls.locator(".drawing-strip")).toHaveAttribute("tabindex", "0");
      await show(fits);
      await expect(fits.locator(".drawing-strip")).not.toHaveAttribute("tabindex");
    };
    await check();
    for (const width of [390, 1280]) {
      await show(cards.last());
      await expect.poll(() => drawn(scrolls)).toBe(false);
      await expect.poll(() => drawn(fits)).toBe(false);
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => scrolls.locator(".drawing-strip").getAttribute("tabindex"))
        .toBe(width === 390 ? "0" : null);
      await page.setViewportSize({ width: 390, height: 900 });
      await show(cards.last());
      await expect.poll(() => drawn(scrolls)).toBe(false);
      await check();
    }
  });

  test(`a card still arriving on a visit to a bag waits on screen, not in print, on ${path}`, {
    tag: "@light",
  }, async ({ page }) => {
    await page.route(`**${path}`, async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const cards = [...html.matchAll(/<li class="card"/g)].map((match) => match.index);
      await route.fulfill({ response, body: html.slice(0, (cards[3] ?? 0) + 2000) });
    });
    await page.goto(`${path}#bag-matador-edx`);
    const cards = page.locator("li.card");
    await expect(cards).toHaveCount(4);
    await expect(cards.nth(2)).toHaveCSS("visibility", "visible");
    await expect(cards.last()).toHaveCSS("visibility", "hidden", { timeout: 2000 });
    await page.emulateMedia({ media: "print" });
    await expect(cards.last()).toHaveCSS("visibility", "visible", { timeout: 1000 });
    await page.emulateMedia({ media: "screen" });
    await expect(cards.last()).toHaveCSS("visibility", "hidden", { timeout: 2000 });
    const timing = await cards.last().evaluate((el) => {
      const animations = el.getAnimations();
      const anim = animations[0];
      const t = anim?.effect?.getTiming();
      const c = anim?.effect?.getComputedTiming();
      const playState = anim?.playState;
      const playbackRate = anim?.playbackRate;
      if (anim) anim.currentTime = 5000;
      return {
        count: animations.length,
        playState,
        playbackRate,
        delay: t?.delay,
        duration: t?.duration,
        endTime: typeof c?.endTime === "number" ? c.endTime : Number.NaN,
      };
    });
    expect(timing.count).toBe(1);
    expect(timing.playState).toBe("running");
    expect(timing.playbackRate).toBe(1);
    expect(timing.delay).toBe(5000);
    expect(timing.duration).toBe(0);
    expect(timing.endTime).toBeLessThanOrEqual(5000);
    await expect(cards.last()).toHaveCSS("visibility", "visible", { timeout: 2000 });
  });

  test(`tabbing quickly through a wide ${path} never stops on a drawing strip`, { tag: "@once" }, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoReady(page, path);
    const cards = page.locator("li.card");
    const focused = () =>
      page.evaluate(() => ({
        strip: document.activeElement?.matches(".drawing-strip") ?? false,
        card: document.activeElement?.closest(".card")?.id ?? "",
      }));
    for (const [key, start, end] of [
      ["Tab", cards.first(), cards.last()],
      ["Shift+Tab", cards.last(), cards.first()],
    ] as const) {
      const last = await end.getAttribute("id");
      await start.locator("a, button, summary").first().focus();
      const stops: string[] = [];
      let at = await focused();
      for (let i = 0; i < 600 && at.card !== last; i++) {
        await page.keyboard.press(key);
        at = await focused();
        if (at.strip) stops.push(at.card);
      }
      expect(at.card).toBe(last);
      expect(stops).toEqual([]);
    }
  });
}

for (const path of ["/backpacks", "/backpacks/uhmwpe"])
  test(`at a very small text size the drawings on a wide ${path} stay inside their column`, { tag: "@once" }, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.enable");
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: 9 } });
    for (const address of await cardPages(page.request, path)) {
      await gotoReady(page, address);
      await expect(page.locator("html")).toHaveCSS("font-size", "9px");
      const cards = page.locator("li.card:has(.drawing-strip)");
      expect(await cards.count()).toBeGreaterThan(0);
      for (const card of await cards.all()) {
        await card.scrollIntoViewIfNeeded();
        const past = await card.locator(".draw").evaluate((column) => {
          const box = column.getBoundingClientRect();
          return [...column.querySelectorAll(".im")].map((el) => el.getBoundingClientRect().right - box.right);
        });
        expect(past.length).toBeGreaterThan(0);
        for (const distance of past) expect(distance).toBeLessThanOrEqual(0.5);
      }
    }
  });
