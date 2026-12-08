import type { ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const BAG = "/bags/aer-travel-pack-4-28l";

/** Where the page is cut: just after each match, inside the spec card's price and drawings, with the last element sent. */
const CUTS: readonly (readonly [name: string, after: RegExp, last: string])[] = [
  ["the price", /class="price">[^<]*<\/span><\/span>/, ".buy .price"],
  ["the height line", /<span class="dim dh"[^>]*>/, ".v-fs .dh"],
  ["the front drawing", /<img [^>]*-front\.svg"[^>]*>/, '.v-fs img[src$="-front.svg"]'],
  ["the front view", /<span class="vlab"[^>]*>Front<\/span><\/div>/, ".v-fs .vw:first-child .vlab"],
  ["the side drawing", /<img [^>]*-side\.svg"[^>]*>/, '.v-fs img[src$="-side.svg"]'],
  ["the side view's width", /<span class="vlab"[^>]*>Side<\/span>/, ".v-fs .vw + .vw .vlab"],
];

/** Waits until the drawings received so far are decoded and two frames have been drawn. */
const painted = (page: Page) =>
  page.evaluate(async () => {
    await Promise.all([...document.querySelectorAll<HTMLImageElement>(".v-fs img")].map((img) => img.decode()));
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done))));
  });

for (const [width, height] of [
  [412, 823],
  [1350, 940],
] as const) {
  test(`at ${width} px nothing on a bag page moves when its HTML arrives in two pieces`, async ({
    context,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("no base URL");
    let cut = /^/;
    let rest = (): void => undefined;
    // Passes the site on, but holds the bag page after the cut until the test has seen the first piece painted.
    const server = createServer(async ({ url = "/" }, res: ServerResponse) => {
      const from = await fetch(new URL(url, baseURL));
      const body = Buffer.from(await from.arrayBuffer());
      for (const name of ["content-type", "content-security-policy"]) {
        const value = from.headers.get(name);
        if (value) res.setHeader(name, value);
      }
      if (url !== BAG) return void res.end(body);
      const html = body.toString();
      const found = cut.exec(html);
      if (!found) return void res.destroy(new Error(`no ${cut} on the page`));
      const at = found.index + found[0].length;
      res.write(html.slice(0, at));
      rest = () => res.end(html.slice(at));
    });
    await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      for (const [name, after, last] of CUTS) {
        cut = after;
        const page = await context.newPage();
        await page.setViewportSize({ width, height });
        await page.addInitScript(() => {
          const shifts: number[] = [];
          Object.assign(window, { shifts });
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries()) shifts.push((entry as PerformanceEntry & { value: number }).value);
          }).observe({ type: "layout-shift", buffered: true });
        });
        await page.goto(origin + BAG, { waitUntil: "commit" });
        await page.locator(last).waitFor({ state: "attached" });
        await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
        await painted(page);
        expect(await page.locator(".card-body .specs").count(), `${name}: the rest is held back`).toBe(0);
        rest();
        await page.waitForLoadState("load");
        await painted(page);
        const shifts = await page.evaluate(() => (window as unknown as { shifts: number[] }).shifts);
        expect.soft(shifts, `cut after ${name}`).toEqual([]);
        await expect(page.locator(".card-head .buy")).toBeVisible();
        await expect(page.locator(".dviews.v-fs")).toBeVisible();
        await page.close();
      }
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
}

test("every card shows its price and drawings once the listing has loaded", async ({ page }) => {
  await page.goto("/uhmwpe-backpacks", { waitUntil: "load" });
  const without = await page.locator("#packs .card").evaluateAll((cards) =>
    cards.flatMap((card) =>
      [".buy", ".v-fs"]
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
