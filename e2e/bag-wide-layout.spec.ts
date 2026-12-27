import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { loadRenderer } from "../apps/web/build/static-site.ts";
import { bagLayout } from "../apps/web/src/drawing-scale.ts";
import type { BodyBox, Drawing, DrawingSet, View } from "../apps/web/src/drawings.ts";
import { baseDrop, bodyScale } from "../apps/web/src/drawings.ts";
import { CATALOGUE } from "../apps/web/test/fixtures.ts";
import { gotoReady } from "./ready.ts";

const REPO = fileURLToPath(new URL("../", import.meta.url));
const PATH = "/bags/wide-example";
/** A built bag page without photos, whose sheet holds the no-photo block, to hold the made-up wide bag. */
const SHELL = "/bags/aer-city-pack-2";

// Proportioned like a sling: a front and back twice as wide as tall, a side under half as wide.
const VIEWS = { front: [1860, 1000], side: [440, 1000], back: [1860, 1000], iso: [1500, 1100] } as const;
const DRAWING = Object.fromEntries(
  Object.entries(VIEWS).map(([view, [width, height]]) => [
    view,
    { src: `/drawings/synthetic/wide-${view}.svg`, width, height },
  ]),
) as Record<View, Drawing>;

// A short sling whose strap hangs far below the back's body, which stands from 39.8 to 275.2 units down its drawing.
const HANGING_BODIES = {
  front: [20, 280, [0, 0, 680, 300]],
  side: [40, 620, [0, 0, 600, 640]],
  back: [39.8, 275.2, [35, 251, 655, 385]],
} as const satisfies Record<string, BodyBox>;
const HANGING = (() => {
  const side = HANGING_BODIES.side;
  const frame = side[2][3] / (side[1] - side[0]);
  const view = (name: keyof typeof HANGING_BODIES) => {
    const box = HANGING_BODIES[name][2];
    const scale = name === "side" ? 1 : bodyScale(HANGING_BODIES, name, box, side[2]);
    const drop = baseDrop(HANGING_BODIES, name, box, side[2], scale);
    const src = `/drawings/synthetic/wide-${name}.svg`;
    return { src, width: box[2], height: box[3], scale: scale * frame, drop, below: box[3] - HANGING_BODIES[name][1] };
  };
  const iso = { src: "/drawings/synthetic/wide-iso.svg", width: 1500, height: 1100 };
  return { front: view("front"), side: view("side"), back: view("back"), iso } satisfies DrawingSet;
})();

/** The wide bag's rules: the bag sheet's `--wide-bag` block, as `src/bag.css` writes it, which only wide pages get. */
function wideBlock(): string {
  const css = readFileSync(`${REPO}apps/web/src/bag.css`, "utf8");
  const open = /@supports\s*\(\s*--wide-bag\s*:\s*1\s*\)\s*\{/.exec(css);
  if (!open) throw new Error("bag.css has no --wide-bag block");
  let depth = 1;
  let at = open.index + open[0].length;
  for (; depth > 0; at++) depth += css[at] === "{" ? 1 : css[at] === "}" ? -1 : 0;
  return css.slice(open.index + open[0].length, at - 1);
}

async function wideFixture(page: Page, drawing: Record<View, Drawing> = DRAWING) {
  const base = CATALOGUE.models[0];
  if (!base) throw new Error("Missing synthetic model");
  const model = { ...base, slug: "wide-example", name: "Wide Example", photos: [] };
  if (!bagLayout(drawing, true).wide) throw new Error("the made-up bag is not wide");
  const { render } = await loadRenderer(`${REPO}apps/web/`);
  const body = render({ kind: "bag", model, drawing, references: CATALOGUE.references });
  await page.route("**/drawings/synthetic/**", (route) => {
    const url = route.request().url();
    const { width, height } = Object.values(drawing).find((view) => url.endsWith(view.src)) ?? { width: 1, height: 1 };
    return route.fulfill({
      contentType: "image/svg+xml",
      body: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect x="5" y="5" width="${width - 10}" height="${height - 10}" fill="none" stroke="black"/></svg>`,
    });
  });
  await page.route(`**${PATH}`, async (route) => {
    const response = await route.fetch({ url: new URL(SHELL, route.request().url()).href });
    if (!response.ok()) throw new Error(`no built bag page at ${SHELL} to hold the made-up bag`);
    let html = (await response.text()).replace(/<body>[\s\S]*?(?=<template>|<\/body>)/, () => `<body>${body}`);
    const css = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    if (!css?.includes(".solo")) throw new Error(`${SHELL}'s sheet has no rules for a panel without photos`);
    const styled = css + wideBlock();
    html = html.replace(css, styled);
    const hash = createHash("sha256").update(styled).digest("base64");
    const headers = response.headers();
    headers["content-security-policy"] = (headers["content-security-policy"] ?? "").replace(
      /style-src ([^;]*)/,
      (_, sources) => `style-src ${sources} 'sha256-${hash}'`,
    );
    await route.fulfill({ response, headers, body: html });
  });
}

/** Each view the page shows: its name, its painted box and its box's intended width, and its width line's top. */
function shown(draw: Element) {
  return [...draw.querySelectorAll(".dviews .vw")]
    .map((vw) => {
      const img = vw.querySelector("img") as HTMLImageElement;
      const zoom = (img as HTMLElement & { currentCSSZoom: number }).currentCSSZoom;
      const box = img.getBoundingClientRect();
      return {
        view: /wide-(\w+)\.svg/.exec(img.getAttribute("src") ?? "")?.[1] ?? "",
        visible: img.checkVisibility({ visibilityProperty: true }),
        width: box.width,
        intended: Number(img.getAttribute("width")) * zoom,
        lineTop: vw.querySelector(".dw")?.getBoundingClientRect().top ?? Number.NaN,
        top: box.top,
        bottom: box.bottom,
      };
    })
    .filter((view) => view.visible);
}

test("a strap that hangs below the back's body stays clear of the width line, its body level with the side's", {
  tag: "@once",
}, async ({ page }) => {
  await wideFixture(page, HANGING);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await gotoReady(page, PATH);
    const draw = page.locator("div.card .draw");
    await draw
      .locator("img:visible")
      .evaluateAll((els) => Promise.all(els.map((el) => (el as HTMLImageElement).decode())));
    const views = await draw.evaluate(shown);
    const [side, back] = ["side", "back"].map((name) => views.find((view) => view.view === name));
    if (!side || !back) throw new Error(`${width} px: no side or back shown`);
    const body = (view: typeof side, [top, bottom, [, , , units]]: BodyBox) => {
      const px = (view.bottom - view.top) / units;
      return { base: view.top + bottom * px, height: (bottom - top) * px };
    };
    const [sideBody, backBody] = [body(side, HANGING_BODIES.side), body(back, HANGING_BODIES.back)];
    expect(back.bottom - backBody.base, `${width} px: the strap hangs`).toBeGreaterThan(20);
    expect.soft(back.lineTop, `${width} px: the width line under the strap`).toBeGreaterThan(back.bottom);
    expect.soft(Math.abs(sideBody.base - backBody.base), `${width} px: one base line`).toBeLessThanOrEqual(0.5);
    expect.soft(Math.abs(sideBody.height - backBody.height), `${width} px: one scale`).toBeLessThanOrEqual(1);
    expect.soft(Math.abs(side.lineTop - back.lineTop), `${width} px: lines level`).toBeLessThanOrEqual(0.5);
  }
});

for (const root of [16, 32]) {
  test(`at ${root} px text a wide bag shows its front, then its side and back on one base line, or its ¾ alone`, {
    tag: "@once",
  }, async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: root } });
    await wideFixture(page);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await gotoReady(page, PATH);
      await expect(page.locator("html")).toHaveCSS("font-size", `${root}px`);
      const draw = page.locator("div.card .draw");
      await expect(draw).toHaveClass(/\bwide-bag\b/);
      for (const checked of [false, true]) {
        await page.locator(".draw .vsw input").setChecked(checked);
        await draw
          .locator("img:visible")
          .evaluateAll((els) => Promise.all(els.map((el) => (el as HTMLImageElement).decode())));
        const at = `${width} px ${root} px text${checked ? " switched" : ""}`;
        const views = await draw.evaluate(shown);
        expect(
          views.map((view) => view.view),
          `${at}: views shown`,
        ).toEqual(checked ? ["iso"] : ["front", "side", "back"]);
        for (const view of views.filter((v) => v.view !== "iso"))
          expect.soft(Math.abs(view.width - view.intended), `${at}: ${view.view} width`).toBeLessThanOrEqual(0.5);
        if (!checked) {
          const [front, side, back] = views as [(typeof views)[number], (typeof views)[number], (typeof views)[number]];
          expect
            .soft(front.bottom, `${at}: the front on its own row`)
            .toBeLessThanOrEqual(Math.min(side.top, back.top));
          expect
            .soft(Math.abs(side.bottom - back.bottom), `${at}: side and back on one base line`)
            .toBeLessThanOrEqual(0.5);
          expect
            .soft(Math.abs(side.lineTop - back.lineTop), `${at}: side and back lines level`)
            .toBeLessThanOrEqual(0.5);
        }
        expect
          .soft(await page.evaluate(() => document.documentElement.scrollWidth), `${at}: no sideways scroll`)
          .toBe(width);
      }
    }
  });
}

test("a wide bag's ¾ viewer, opened on a desktop and closed in a phone-width window, gives focus to a control shown", {
  tag: "@once",
}, async ({ page }) => {
  await wideFixture(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await gotoReady(page, PATH);
  await page.locator(".draw .v-bi a[data-viewer]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Below 900 px the switch shows the front, side and back, so the ¾ that opened the viewer is hidden.
  await page.setViewportSize({ width: 390, height: 900 });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  // The dialog's close event, which moves focus, fires a task after it hides.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        return {
          inDialog: Boolean(el?.closest("dialog")),
          shown: Boolean(el && el !== document.body && el.checkVisibility({ visibilityProperty: true })),
        };
      }),
    )
    .toEqual({ inDialog: false, shown: true });
});
