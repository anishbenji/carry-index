import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { baseAlignCss, listingGeometryCss } from "../apps/web/build/drawings.ts";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { drawingScaleCss, drawingScales } from "../apps/web/src/drawing-scale.ts";
import type { DrawingSet } from "../apps/web/src/drawings.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { gotoReady } from "./ready.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const syntheticViews: DrawingSet = {
  front: { src: "/drawings/synthetic/sketch/front.svg", width: 70, height: 100 },
  side: { src: "/drawings/synthetic/sketch/side.svg", width: 50, height: 100 },
  back: { src: "/drawings/synthetic/sketch/back.svg", width: 70, height: 100 },
  iso: { src: "/drawings/synthetic/sketch/iso.svg", width: 90, height: 100 },
};

async function fixture(page: Page, count = 4) {
  const base = CATALOGUE.models[0];
  if (!base) throw new Error("Missing synthetic model");
  const model = { ...base, slug: "example-pack", builds: base.builds.slice(0, 1) };
  const drawing = Object.fromEntries(Object.entries(syntheticViews).slice(0, count)) as DrawingSet;
  const sets = { [model.slug]: drawing };
  const { render } = await loadRenderer(`${REPO}apps/web/`);
  const body = render({ kind: "backpacks", models: [model], drawings: sets, treatment: "compact" });
  await page.route("**/drawings/synthetic/**", (route) => {
    const drawing = Object.values(syntheticViews).find((view) => route.request().url().endsWith(view.src));
    if (!drawing) throw new Error("Unknown synthetic drawing");
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${drawing.width} ${drawing.height}"><rect x="5" y="5" width="${drawing.width - 10}" height="${drawing.height - 10}" fill="none" stroke="black"/></svg>`,
    });
  });
  await page.route("**/backpacks", async (route) => {
    const response = await route.fetch();
    let html = (await response.text()).replace(/<body>[\s\S]*<\/body>/, () => `<body>${body}</body>`);
    const original = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    if (!original) throw new Error("Missing stylesheet");
    const css =
      original +
      baseAlignCss(sets) +
      drawingScaleCss(drawingScales([model], sets)) +
      listingGeometryCss([model], sets, drawingScales([model], sets));
    html = html.replace(original, css);
    const hash = createHash("sha256").update(css).digest("base64");
    const headers = response.headers();
    headers["content-security-policy"] =
      headers["content-security-policy"]?.replace(/style-src 'sha256-[^']+'/g, `style-src 'sha256-${hash}'`) ?? "";
    await route.fulfill({ response, headers, body: html });
  });
}

test("a card with only the first pair still shows both drawings", async ({ page }) => {
  await fixture(page, 2);
  await gotoReady(page, "/backpacks");
  const images = page.locator("li.card .draw img");
  await expect(images).toHaveCount(2);
  for (const image of await images.all()) await expect(image).toBeVisible();
});

for (const width of [1024, 1100, 1280, 1440]) {
  test(`at ${width}px an odd drawing is centred and drawings can outgrow top-aligned text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await fixture(page, 3);
    await gotoReady(page, "/backpacks");
    const card = page.locator("li.card");
    await card.scrollIntoViewIfNeeded();
    const images = card.locator(".draw img");
    await expect(images).toHaveCount(3);
    const geometry = await card.evaluate((el) => {
      const draw = el.querySelector(".draw");
      const text = el.querySelector(".compact-versions");
      const body = el.querySelector(".card-body");
      if (!draw || !text || !body) throw new Error("Missing card columns");
      const panel = draw.getBoundingClientRect();
      const positions = [...draw.querySelectorAll("img")].map((img) => img.getBoundingClientRect().toJSON());
      return {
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
    expect(
      Math.abs((back.left + back.right) / 2 - (geometry.panel.left + geometry.panel.right) / 2),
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
    const box = page.getByRole("region", { name: /Drawings/ });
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
    }));
    expect(before.totalHeight).toBe(before.height);
    expect(before.totalWidth).toBeGreaterThan(before.width);
    expect(before.snap).toContain("x");
    expect(before.scrollbar).toBe("none");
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

test("drawing space stays fixed while a cold card loads over slow 4G", async ({ page, context }) => {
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

test("no-script cards retain every drawing and their horizontal phone strip", async ({ browser }, testInfo) => {
  const context = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 900 },
    colorScheme: testInfo.project.use.colorScheme ?? "light",
  });
  const page = await context.newPage();
  await page.goto("/backpacks#bag-matador-edx");
  const card = page.locator("#bag-matador-edx");
  await expect(card.locator("img")).toHaveCount(4);
  for (const image of await card.locator("img").all()) await expect(image).toBeVisible();
  const strip = card.locator(".drawing-strip");
  await expect(strip).toHaveAttribute("tabindex", "0");
  expect(await strip.evaluate((el) => el.scrollWidth > el.clientWidth && el.scrollHeight === el.clientHeight)).toBe(
    true,
  );
  await context.close();
});
