import type { ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const BAG = "/bags/aer-travel-pack-4-28l";

const CUTS: readonly (readonly [name: string, after: RegExp, last: string, bag?: string])[] = [
  ["the price", /class="price">[^<]*<\/span><\/span>/, ".buy .price"],
  ["the height line", /<span class="dim dh"[^>]*>/, ".v-fs .dh"],
  ["the front drawing", /<img [^>]*-front\.svg\?v=[0-9a-f]{6}"[^>]*>/, '.v-fs img[src*="-front.svg?v="]'],
  ["the front view", /<span class="vlab"[^>]*>Front<\/span><\/div>/, ".v-fs .vw:first-child .vlab"],
  ["the side drawing", /<img [^>]*-side\.svg\?v=[0-9a-f]{6}"[^>]*>/, '.v-fs img[src*="-side.svg?v="]'],
  ["the side view's width", /<span class="vlab"[^>]*>Side<\/span>/, ".v-fs .vw + .vw .vlab"],
  ["the back drawing beside photos", /<img [^>]*-back\.svg\?v=[0-9a-f]{6}"[^>]*>/, ".v-bi img", "/bags/matador-edx"],
];

const painted = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all([...document.querySelectorAll<HTMLImageElement>(".v-fs img")].map((img) => img.decode()));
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
        await page.locator(last).waitFor({ state: "attached" });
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
        await expect(page.locator(".card-head .buy")).toBeVisible();
        await expect(page.locator(".dviews.v-fs")).toBeVisible();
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
  await page.goto("/uhmwpe-backpacks", { waitUntil: "load" });
  const without = await page.locator("#packs .card").evaluateAll((cards) =>
    cards.flatMap((card) =>
      [".card-head > :first-child", ".buy", ".v-fs"]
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
    const link = page.locator(".bhero .thin a");
    await expect(link).toHaveText("UH");
    await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
    await frames();
    const shifts = await observeShifts(page);
    const cells = page.locator(".card-specs").first().locator(".specs:first-child > div");
    sendThrough("<div><dt>Weight</dt><dd>");
    await expect(link).toBeVisible();
    await expect(link).toHaveText("UHMWPE backpacks");
    await expect(cells).toHaveCount(2);
    await frames();
    expect.soft(await shifts.jsonValue(), "the introduction link").toEqual([]);
    // The first row grows from two cells to four before the checklist changes its columns.
    sendThrough("<div><dt>H × W × D</dt>");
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
    sendThrough("</dd></div>");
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

test("the listing's jump links stay still at 412 px when HTML pauses mid-link", { tag: "@phone-light" }, async ({
  context,
  baseURL,
}) => {
  if (!baseURL) throw new Error("no base URL");
  const cuts: readonly (readonly [link: string, prefix: string, href: string])[] = [
    ["Momentum Backpack 22L", "Mome", "#bag-alpaka-momentum-backpack"],
    ["City Pack Pro 2 20L", "City Pac", "#bag-aer-city-pack-pro-2-20l"],
  ];
  const response = await context.request.get("/uhmwpe-backpacks");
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
    (url) => url.origin === origin && url.pathname !== "/uhmwpe-backpacks",
    async (route) => {
      const { pathname, search } = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: new URL(pathname + search, baseURL).href }) });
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
        await page.goto(`${origin}/uhmwpe-backpacks`, { waitUntil: "commit" });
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
});
