import type { ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import { ONE_PAGE_LIST } from "./one-page.ts";
import { onlySplit } from "./ready.ts";

const BAG = "/bags/aer-travel-pack-4-28l";

// One version and its own photos, so the page opens with photos beside all four drawings. A bag whose photos belong to
// another version than the one it opens on shows none.
const PHOTO_BAG = "/bags/tortuga-superlite-backpack";

const CUTS: readonly (readonly [name: string, after: RegExp, last: string, bag?: string])[] = [
  ["the price", /class="price">[^<]*<\/span><\/span>/, ".buy .price"],
  ["the first version's button", /<fieldset class="bsw">.*?<input [^>]*>/s, ".bsw input"],
  ["the height line", /<span class="dim dh[^"]*"[^>]*>/, ".view-front .dh"],
  ["the front drawing", /<img [^>]*-front\.svg\?v=[0-9a-f]{6}"[^>]*>/, ".view-front img"],
  ["the front view", /<div class="vw view-front">.*?<\/div>(?=<div class="vw )/s, ".view-front .vlab"],
  ["the side drawing", /<img [^>]*-side\.svg\?v=[0-9a-f]{6}"[^>]*>/, ".view-side img"],
  [
    "the side view's width",
    /<span class="vlab"[^>]*>(?:<svg[^>]*><\/svg>)?Side(?:<svg[^>]*><\/svg>)?<\/span>/,
    ".view-side .vlab",
  ],
  ["the back drawing beside photos", /<img [^>]*-back\.svg\?v=[0-9a-f]{6}"[^>]*>/, ".view-back img", PHOTO_BAG],
];

async function expectPhotoDrawn(page: Page): Promise<void> {
  const photo = page.locator(".photos img").first();
  await photo.scrollIntoViewIfNeeded({ timeout: 5000 });
  await expect(photo).toBeVisible();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
}

const painted = (page: Page) =>
  page.evaluate(async () => {
    const views = document.querySelectorAll<HTMLImageElement>(":is(.view-front, .view-side) img");
    await Promise.all([...views].map((img) => img.decode()));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))));
  });

const headingTop = (page: Page) =>
  page
    .locator(".card-head h3")
    .evaluate((h) => (h.getClientRects().length > 0 ? h.getBoundingClientRect().top : undefined));

for (const [width, height] of [
  [412, 823],
  [1350, 940],
] as const) {
  test(`at ${width} px nothing on a bag page moves when its HTML arrives in two pieces`, {
    tag: width < 700 ? "@phone-light" : "@once",
  }, async ({ context, baseURL }) => {
    if (!baseURL) throw new Error("no base URL");
    let cut = /^/;
    let path = BAG;
    const held: (() => void)[] = [];
    const server = createServer(async (_req, res: ServerResponse) => {
      const from = await fetch(new URL(path, baseURL));
      const html = await from.text();
      for (const name of ["content-type", "content-security-policy"]) {
        const value = from.headers.get(name);
        if (value) res.setHeader(name, value);
      }
      const found = cut.exec(html);
      if (!found) return void res.destroy(new Error(`no ${cut} on the page`));
      const at = found.index + found[0].length;
      res.write(html.slice(0, at));
      held.push(() => res.end(html.slice(at)));
    });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await context.route(
      (url) => url.origin === origin && url.pathname !== path,
      async (route) => {
        const { pathname, search } = new URL(route.request().url());
        await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, baseURL).href }) });
      },
    );
    try {
      for (const [name, after, last, bag = BAG] of CUTS) {
        if (bag !== BAG && width < 900) continue;
        cut = after;
        path = bag;
        const page = await context.newPage();
        await page.setViewportSize({ width, height });
        await page.addInitScript(() => {
          const shifts: string[] = [];
          Object.assign(window, { shifts });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) {
              const { value, sources } = entry as PerformanceEntry & {
                value: number;
                sources: { node: Node | null }[];
              };
              shifts.push(`${value}: ${sources.map(({ node }) => node?.textContent?.trim().slice(0, 40)).join(" | ")}`);
            }
          }).observe({ type: "layout-shift", buffered: true });
        });
        await page.goto(origin + path, { waitUntil: "commit" });
        await page.locator(last).last().waitFor({ state: "attached" });
        await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
        await painted(page);
        expect(await page.locator(".card-body .specs").count(), `${name}: the rest is held back`).toBe(0);
        // Chrome ignores layout shifts under 3 px, so measure the heading top directly too.
        const before = await headingTop(page);
        for (const sendRest of held.splice(0)) sendRest();
        await page.waitForLoadState("load");
        await painted(page);
        const shifts = await page.evaluate(() => (window as unknown as { shifts: string[] }).shifts);
        expect.soft(shifts, `cut after ${name}`).toEqual([]);
        if (before !== undefined) expect.soft(await headingTop(page), `the heading, cut after ${name}`).toBe(before);
        await expect(page.locator(".card-head h3")).toBeVisible();
        await expect(page.locator(".card-head .buy:visible")).toHaveCount(1);
        for (const view of ["front", "side"]) await expect(page.locator(`.view-${view} img`)).toBeVisible();
        if (path === PHOTO_BAG) await expectPhotoDrawn(page);
        await page.close();
      }
    } finally {
      await context.unrouteAll({ behavior: "ignoreErrors" });
      server.closeAllConnections();
      server.close();
    }
  });
}

test("every card shows its name, price and drawings once the listing has loaded", { tag: "@light" }, async ({
  page,
}) => {
  await page.goto("/backpacks/uhmwpe", { waitUntil: "load" });
  const without = await page.locator("#packs .card").evaluateAll((cards) =>
    cards.flatMap((card) =>
      [".card-head > :first-child", ".buy", ".bsw > *", ".drawing-strip"]
        .filter((part) => {
          const parts = [...card.querySelectorAll(part)];
          return parts.length > 0 && parts.every((el) => getComputedStyle(el).display === "none");
        })
        .map((part) => `${card.querySelector("h3")?.textContent}: ${part}`),
    ),
  );
  expect(without).toEqual([]);
  expect(await page.locator("#packs .card").count()).toBeGreaterThan(0);
});

const observeShifts = (page: Page) =>
  page.evaluateHandle(() => {
    const values: number[] = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) values.push((entry as PerformanceEntry & { value: number }).value);
    }).observe({ type: "layout-shift", buffered: true });
    return values;
  });

test("the backpack introduction and first specs stay still as the HTML arrives", { tag: "@once" }, async ({
  page,
  baseURL,
}) => {
  if (!baseURL) throw new Error("no base URL");
  await page.setViewportSize({ width: 1280, height: 900 });
  const html = await (await page.request.get("/backpacks")).text();
  const response = Promise.withResolvers<ServerResponse>();
  const server = createServer((_req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.flushHeaders();
    response.resolve(res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await page.route(
      (url) => url.origin === origin && url.pathname !== "/backpacks",
      async (route) => {
        const { pathname, search } = new URL(route.request().url());
        await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, baseURL).href }) });
      },
    );
    await page.goto(`${origin}/backpacks`, { waitUntil: "commit" });
    const res = await response.promise;
    let at = 0;
    const sendThrough = (marker: string) => {
      const found = html.indexOf(marker, at);
      expect(found, marker).toBeGreaterThan(at);
      res.write(html.slice(at, found + marker.length));
      at = found + marker.length;
    };
    const frames = () =>
      page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))),
      );
    // The partial link and the complete link balance the paragraph at different words.
    sendThrough('<a href="/backpacks/uhmwpe">UH');
    const link = page.locator(".bhero .thin a").first();
    await expect(link).toHaveText("UH");
    await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
    await frames();
    const shifts = await observeShifts(page);
    const cells = page.locator(".card-specs").first().locator(".specs:first-child > div");
    // The page leaves out the end tags HTML makes optional, here `</dt>` and `</dd>`.
    sendThrough("<div><dt>Weight<dd>");
    await expect(link).toBeVisible();
    await expect(link).toHaveText("UHMWPE");
    await expect(cells).toHaveCount(2);
    await frames();
    expect.soft(await shifts.jsonValue(), "the introduction link").toEqual([]);
    // The first row grows from two cells to four before the checklist changes its columns.
    sendThrough("<div><dt>H × W × D");
    await expect(cells).toHaveCount(4);
    await frames();
    // The space after the height can move to another line as the width and depth arrive.
    const dimensions = cells.nth(3).locator("dd");
    sendThrough(' ×</span> <span class="nb">');
    await expect(dimensions).toHaveText(/× $/);
    await frames();
    sendThrough(" ×</span> ");
    await expect(dimensions).toHaveText(/×.*× $/);
    await frames();
    sendThrough("</div>");
    await expect(dimensions).toHaveText(/×.*× \S/);
    await frames();
    res.end(html.slice(at));
    await page.waitForLoadState("load");
    await expect(cells.first()).toBeVisible();
    await frames();
    expect(await shifts.jsonValue()).toEqual([]);
  } finally {
    await page.unrouteAll({ behavior: "wait" });
    server.closeAllConnections();
    server.close();
  }
});

for (const [name, marker] of [
  ["height ruler", '<svg class="drawing-space"'],
  ["front placeholder", "<img "],
] as const) {
  test(`the first backpack drawing stays stable when HTML pauses after the ${name}`, { tag: "@once" }, async ({
    page,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("no base URL");
    await page.setViewportSize({ width: 1280, height: 900 });
    const response = await page.request.get("/backpacks");
    const html = await response.text();
    const front = html.indexOf('class="vw view-front"');
    const cut = html.indexOf(marker, front);
    expect(front).toBeGreaterThan(0);
    expect(cut).toBeGreaterThan(front);
    const release = Promise.withResolvers<void>();
    const server = createServer((_req, res) => {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.write(html.slice(0, cut));
      void release.promise.then(() => res.end(html.slice(cut)));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      await page.route(
        (url) => url.origin === origin && url.pathname !== "/backpacks",
        async (route) => {
          const { pathname } = new URL(route.request().url());
          await route.fulfill({ response: await route.fetch({ url: new URL(pathname, baseURL).href }) });
        },
      );
      await page.goto(`${origin}/backpacks`, { waitUntil: "commit" });
      const ruler = page.locator(".view-front .dh").first();
      await ruler.waitFor({ state: "attached" });
      await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
      await painted(page);
      await expect(page.locator(".view-side")).toHaveCount(0);
      const shifts = await observeShifts(page);
      release.resolve();
      await page.waitForLoadState("load");
      await expect(ruler).toBeVisible();
      await page
        .locator(".view-front img")
        .first()
        .evaluate(async (image) => {
          await (image as HTMLImageElement).decode();
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))));
        });
      expect(await shifts.jsonValue()).toEqual([]);
    } finally {
      release.resolve();
      await page.unrouteAll({ behavior: "wait" });
      server.closeAllConnections();
      server.close();
    }
  });
}

const LISTING = "/backpacks/uhmwpe";
type Cut = readonly [link: string, prefix: string, href: string];

test(
  "the listing's jump links stay still at 412 px when HTML pauses mid-link",
  { tag: "@phone-light" },
  ({ context }) =>
    expectStillJumpLinks(context, ONE_PAGE_LIST, [
      ["Momentum Backpack 22L", "Mome", "#bag-alpaka-momentum-backpack"],
      ["City Pack Pro 2 20L", "City Pac", "#bag-aer-city-pack-pro-2-20l"],
    ]),
);

// A list split into numbered pages links its sections alone, which wrap at this width.
test("the jump links of the published list's numbered pages stay still at 412 px when HTML pauses mid-link", {
  tag: "@phone-light",
}, async ({ context, request, baseURL }) => {
  await onlySplit(request, LISTING);
  await expectStillJumpLinks(context, new URL(LISTING, baseURL).href, [
    ["Fabrics", "Fab", "#fabric"],
    ["Comparison table", "Compar", `${LISTING}/compare`],
  ]);
});

async function expectStillJumpLinks(context: BrowserContext, list: string, cuts: readonly Cut[]): Promise<void> {
  const response = await context.request.get(list);
  const html = await response.text();
  const nav = html.indexOf('<nav class="jump"');
  expect(nav, "the listing's jump navigation").toBeGreaterThan(0);

  let splitAt = 0;
  const held: (() => void)[] = [];
  const server = createServer((_req, res: ServerResponse) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.flushHeaders();
    res.write(html.slice(0, splitAt));
    held.push(() => res.end(html.slice(splitAt)));
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await context.route(
    (url) => url.origin === origin && url.pathname !== "/backpacks/uhmwpe",
    async (route) => {
      const { pathname, search } = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, list).href }) });
    },
  );
  const twoFrames = (page: Page) =>
    page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  try {
    for (const [link, prefix, href] of cuts) {
      const marker = `>${link}</a>`;
      const found = html.indexOf(marker, nav);
      expect(found, `jump link ${link}`).toBeGreaterThan(nav);
      splitAt = found + 1 + prefix.length;

      const page = await context.newPage();
      await page.setViewportSize({ width: 412, height: 900 });
      await page.addInitScript(() => {
        const shifts: string[] = [];
        Object.assign(window, { shifts });
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            const { value, sources } = entry as PerformanceEntry & {
              value: number;
              sources: { node: Node | null }[];
            };
            shifts.push(`${value}: ${sources.map(({ node }) => node?.textContent?.trim().slice(0, 40)).join(" | ")}`);
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      try {
        await page.goto(`${origin}/backpacks/uhmwpe`, { waitUntil: "commit" });
        await page.locator(`.jump a[href="${href}"]`).waitFor({ state: "attached" });
        await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
        await twoFrames(page);
        expect(await page.locator("#fabric").count(), `${link}: the next section is held back`).toBe(0);
        await expect(page.locator(".jump")).toBeHidden();
        for (const sendRest of held.splice(0)) sendRest();
        await page.waitForLoadState("load");
        await twoFrames(page);
        const shifts = await page.evaluate(() => (window as unknown as { shifts: string[] }).shifts);
        expect.soft(shifts, `cut inside "${link}" after "${prefix}"`).toEqual([]);
        await expect(page.locator(".jump")).toBeVisible();
      } finally {
        for (const sendRest of held.splice(0)) sendRest();
        await page.close();
      }
    }
  } finally {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    server.closeAllConnections();
    server.close();
  }
}

// Where on the home page, the bag pages and the UHMWPE listing the HTML can pause and leave a part painted that what
// follows would move: the last element to wait for, the part that must show once the page is complete, and any image
// that must already be painted at the pause (the phone's largest element, which no rule may hold back).
const PAUSES: readonly (readonly [
  tag: "@once" | "@phone-light",
  path: string,
  name: string,
  after: string,
  last: string,
  shows: string,
  painted?: string,
])[] = [
  ["@once", "/", "the first line-up caption", '<span class="up">', ".line .up", ".line"],
  ["@once", BAG, "the spec sheet's empty heading", 'id="specH">', "#specH", "#specH"],
  ["@once", BAG, "the lede's weight", '· <span class="litres">', ".lede .litres", ".lede"],
  ["@once", BAG, "the first spec cells", "<div><dt>Weight</dt><dd>", ".specs > div + div dd", ".card-specs"],
  [
    "@once",
    BAG,
    "the first checklist cells",
    "<dt>Hidden pocket</dt><dd>",
    ".card-checklist div + div dd",
    ".card-specs",
  ],
  ["@phone-light", "/", "the start of the wordmark", 'aria-current="page">Ca', ".wordmark", ".topnav"],
  ["@phone-light", "/", "the introduction's link", '<p class="me">Hi, <a href="/about">', ".me a", ".me"],
  ["@phone-light", "/", "the start of a hero link", '<a href="/fabrics">Fabric g', '.go a[href="/fabrics"]', ".go"],
  [
    "@phone-light",
    PHOTO_BAG,
    "the drawings beside the photos",
    '<div class="vw view-back">',
    ".view-back",
    ".view-front",
  ],
  [
    "@phone-light",
    PHOTO_BAG,
    "the start of the drawings' caption",
    '<figcaption class="fig-cap">',
    ".draw > .fig-cap",
    ".view-front",
    '.view-front img[fetchpriority="high"]',
  ],
  ["@phone-light", BAG, "the start of the pitch's source", '28L">From ', ".pitch-by a", ".pitch"],
  [
    "@once",
    "/backpacks/uhmwpe",
    "the fabric introduction's third link",
    "ALPAKA Axodyne</a> and ",
    '.fabric-strip .lede a[href="/fabrics/uhmwpe#house"]',
    ".fabric-strip .lede",
  ],
];

for (const tag of ["@once", "@phone-light"] as const) {
  test(`nothing painted on the home page, a bag page or a listing moves when its HTML pauses (${tag.slice(1)})`, {
    tag,
  }, async ({ context, baseURL }) => {
    if (!baseURL) throw new Error("no base URL");
    let path = "/";
    let at = 0;
    const html = new Map<string, string>();
    const held: (() => void)[] = [];
    const server = createServer((_req, res: ServerResponse) => {
      const page = html.get(path) ?? "";
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.flushHeaders();
      res.write(page.slice(0, at));
      held.push(() => res.end(page.slice(at)));
    });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await context.route(
      (url) => url.origin === origin && url.pathname !== path,
      async (route) => {
        const { pathname, search } = new URL(route.request().url());
        await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, baseURL).href }) });
      },
    );
    // Images that have arrived are drawn and animations have ended, so only the HTML still to come can move anything.
    const settled = async (page: Page) => {
      await page.evaluate(async () => {
        // A lazy image loads only once it is laid out near the view; waiting on one that is not would never end.
        const shown = [...document.images].filter((img) => {
          const box = img.getBoundingClientRect();
          const near = box.top < innerHeight && box.left < innerWidth && box.right > 0;
          return img.loading !== "lazy" || (img.getClientRects().length > 0 && near);
        });
        await Promise.all(shown.map((img) => img.decode().catch(() => undefined)));
      });
      // Checked on every frame: `finished` settles only when Chromium draws one, and a page at rest may never do so.
      await page.waitForFunction(() =>
        document
          .getAnimations()
          .every((a) => a.playState === "finished" || (a instanceof CSSAnimation && a.animationName === "show")),
      );
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))),
      );
    };
    try {
      for (const [only, pagePath, name, after, last, shows, paintedFirst] of PAUSES) {
        if (only !== tag) continue;
        path = pagePath;
        if (!html.has(path)) html.set(path, await (await context.request.get(path)).text());
        const found = html.get(path)?.indexOf(after) ?? -1;
        expect(found, `${name} on ${path}`).toBeGreaterThan(0);
        at = found + after.length;
        const page = await context.newPage();
        try {
          await page.setViewportSize(tag === "@once" ? { width: 1280, height: 900 } : { width: 390, height: 844 });
          await page.goto(origin + path, { waitUntil: "commit" });
          // Not first paint: a held part may be all there is to paint, and the fallback would show it.
          await page.locator(last).last().waitFor({ state: "attached" });
          // Stop the five-second fallback, so nothing a rule holds back can show by waiting.
          await page.evaluate(() => {
            for (const a of document.getAnimations())
              if (a instanceof CSSAnimation && a.animationName === "show") a.pause();
          });
          await settled(page);
          expect(await page.locator(".site-footer").count(), `${name}: the rest is held back`).toBe(0);
          if (paintedFirst) {
            const shown = await page
              .locator(paintedFirst)
              .evaluate(
                (img: HTMLImageElement) =>
                  img.checkVisibility({ visibilityProperty: true }) && img.complete && img.naturalWidth > 0,
              );
            expect(shown, `${name}: the largest image paints at the pause`).toBe(true);
          }
          // Every box painted in view, with where it is: a shift under Chrome's 3 px threshold still counts here.
          const painted = await page.evaluateHandle(() =>
            [...document.body.querySelectorAll("*")].flatMap((el) => {
              const box = el.getBoundingClientRect();
              const inView = box.bottom > 0 && box.top < innerHeight && (box.width > 0 || box.height > 0);
              return inView && el.checkVisibility({ visibilityProperty: true })
                ? [{ el, x: box.left, y: box.top }]
                : [];
            }),
          );
          for (const sendRest of held.splice(0)) sendRest();
          await page.waitForLoadState("load");
          await expect(page.locator(".site-footer")).toBeAttached();
          // Toward a rule that hid it for good (the fallback is five seconds away).
          await expect(page.locator(shows).first(), `${name}: shown on the complete page`).toBeVisible({
            timeout: 1000,
          });
          await settled(page);
          const moved = await painted.evaluate((boxes) =>
            boxes.flatMap(({ el, x, y }) => {
              const box = el.getBoundingClientRect();
              const by = [box.left - x, box.top - y].map((d) => Math.round(d * 10) / 10);
              return by.some((d) => d !== 0) ? [`${el.tagName.toLowerCase()}.${el.classList} by ${by.join(", ")}`] : [];
            }),
          );
          expect.soft(moved, `paused after ${name} on ${path}`).toEqual([]);
          if (path === PHOTO_BAG) await expectPhotoDrawn(page);
        } finally {
          for (const sendRest of held.splice(0)) sendRest();
          await page.close();
        }
      }
    } finally {
      await context.unrouteAll({ behavior: "ignoreErrors" });
      server.closeAllConnections();
      server.close();
    }
  });
}

test("the fabric introduction on each backpack listing stays hidden until it is complete and shows while the fabric cards arrive, and on the UHMWPE backpacks list it stays still", {
  tag: "@once",
}, async ({ context, baseURL }) => {
  if (!baseURL) throw new Error("no base URL");
  let path = "";
  let response = Promise.withResolvers<ServerResponse>();
  const server = createServer((req, res: ServerResponse) => {
    // A page being closed can request its last images here unrouted; only the listing itself is held.
    if (req.url?.split("?")[0] !== path) return void res.writeHead(404).end();
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.flushHeaders();
    response.resolve(res);
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await context.route(
    (url) => url.origin === origin && url.pathname !== path,
    async (route) => {
      const { pathname, search } = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, baseURL).href }) });
    },
  );
  const frames = (page: Page) =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))),
    );
  try {
    // The introduction follows the cards. Open its fragment to measure shifts in view.
    for (const [listing, inLede, widths, onScreen] of [
      ["/backpacks/uhmwpe", "ALPAKA Axodyne</a> and ", [1280, 1350], true],
      ["/backpacks", "fabric construction</a> and ", [1280], false],
    ] as const) {
      path = listing;
      const html = await (await context.request.get(listing)).text();
      for (const width of widths) {
        const name = `${listing} at ${width} px`;
        response = Promise.withResolvers();
        const page = await context.newPage();
        let res: ServerResponse | undefined;
        try {
          await page.setViewportSize({ width, height: 900 });
          await page.addInitScript(() => {
            const shifts: string[] = [];
            Object.assign(window, { shifts });
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) {
                const { value, sources } = entry as PerformanceEntry & {
                  value: number;
                  sources: { node: Node | null }[];
                };
                shifts.push(
                  `${value}: ${sources.map(({ node }) => node?.textContent?.trim().slice(0, 40)).join(" | ")}`,
                );
              }
            }).observe({ type: "layout-shift", buffered: true });
          });
          await page.goto(origin + listing, { waitUntil: "commit" });
          res = await response.promise;
          let at = 0;
          const sendThrough = (marker: string) => {
            const found = html.indexOf(marker, at);
            expect(found, `${name}: ${marker}`).toBeGreaterThan(at);
            res?.write(html.slice(at, found + marker.length));
            at = found + marker.length;
          };
          // `text-wrap: pretty` balances the part that has arrived at other words than the whole paragraph.
          sendThrough(inLede);
          const lede = page.locator(".fabric-strip .lede");
          await lede.waitFor({ state: "attached" });
          await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
          if (onScreen) await lede.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
          // Stop the five-second fallback, so the introduction can show only because what follows it has arrived.
          await page.evaluate(() => {
            for (const a of document.getAnimations())
              if (a instanceof CSSAnimation && a.animationName === "show") a.pause();
          });
          await frames(page);
          await expect.soft(lede, `${name}: hidden until it is complete`).toBeHidden({ timeout: 1000 });
          if (onScreen)
            expect(
              await lede.evaluate((el) => el.getBoundingClientRect().top < innerHeight),
              `${name}: on screen`,
            ).toBe(true);
          // Into the second card, so the fabric grid is still open.
          sendThrough('<div class="fab-card">');
          sendThrough('<div class="fab-card">');
          await expect(page.locator(".fabric-grid .fab-card")).toHaveCount(2);
          await expect.soft(lede, `${name}: shown while the fabric cards arrive`).toBeVisible({ timeout: 1000 });
          res.end(html.slice(at));
          await page.waitForLoadState("load");
          await frames(page);
          if (onScreen) {
            const shifts = await page.evaluate(() => (window as unknown as { shifts: string[] }).shifts);
            expect.soft(shifts, name).toEqual([]);
          }
        } finally {
          res?.end();
          await page.close();
        }
      }
    }
  } finally {
    await context.unrouteAll({ behavior: "ignoreErrors" });
    server.closeAllConnections();
    server.close();
  }
});

// At 700 px the last bag card is taller than its reserved height, so drawing it late would move the notes.
for (const width of [700, 1280]) {
  test(`at ${width} px the fabric cards painted while the rest of the grid arrives stay in place`, {
    tag: "@once",
  }, async ({ page, baseURL }) => {
    if (!baseURL) throw new Error("no base URL");
    const html = await (await page.request.get("/backpacks/uhmwpe")).text();
    const grid = html.indexOf('<div class="fabric-grid');
    const second = html.indexOf('<div class="fab-card', html.indexOf('<div class="fab-card', grid) + 1);
    const cut = html.indexOf('<div class="fab-card', second + 1);
    expect(grid, "the fabric grid").toBeGreaterThan(0);
    expect(cut, "a third fabric card").toBeGreaterThan(second);
    const release = Promise.withResolvers<void>();
    const server = createServer((req, res: ServerResponse) => {
      if (req.url?.split("?")[0] !== "/backpacks/uhmwpe") return void res.writeHead(404).end();
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.write(html.slice(0, cut));
      void release.promise.then(() => res.end(html.slice(cut)));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      await page.route(
        (url) => url.origin === origin && url.pathname !== "/backpacks/uhmwpe",
        async (route) => {
          const { pathname, search } = new URL(route.request().url());
          await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, baseURL).href }) });
        },
      );
      await page.setViewportSize({ width, height: 1150 });
      const frames = () =>
        page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))),
        );
      await page.goto(`${origin}/backpacks/uhmwpe`, { waitUntil: "commit" });
      const cards = page.locator(".fabric-grid > *");
      await expect(cards).toHaveCount(2);
      await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
      await cards.nth(1).evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
      await frames();
      await expect(cards.nth(1)).toBeInViewport();
      const shifts = await observeShifts(page);
      release.resolve();
      await page.waitForLoadState("load");
      await expect(cards).toHaveCount(3);
      await frames();
      expect(await shifts.jsonValue()).toEqual([]);
    } finally {
      release.resolve();
      await page.unrouteAll({ behavior: "wait" });
      server.closeAllConnections();
      server.close();
    }
  });
}
