import type { ServerResponse } from "node:http";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";

const BAG = "/bags/aer-travel-pack-4-28l";

/** Where the page is cut: just after the first match of each, inside the spec card's price and drawings. */
const CUTS: Readonly<Record<string, RegExp>> = {
  "the price": /class="price">[^<]*<\/span><\/span>/,
  "the height line": /<span class="dim dh"[^>]*>/,
  "the front drawing": /<img [^>]*-front\.svg"[^>]*>/,
  "the front view": /<span class="vlab"[^>]*>Front<\/span><\/div>/,
  "the side drawing": /<img [^>]*-side\.svg"[^>]*>/,
  "the side view's width": /<span class="vlab"[^>]*>Side<\/span>/,
};

for (const [width, height] of [
  [412, 823],
  [1350, 940],
] as const) {
  test(`at ${width} px nothing on a bag page moves when its HTML arrives in two pieces`, async ({
    browser,
    baseURL,
  }) => {
    if (!baseURL) throw new Error("no base URL");
    let cut = /^/;
    let rest: (() => void) | undefined;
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
      for (const [name, at] of Object.entries(CUTS)) {
        cut = at;
        rest = undefined;
        const page = await browser.newPage({ viewport: { width, height } });
        await page.goto(origin + BAG, { waitUntil: "commit" });
        await page.waitForFunction(
          () =>
            document.querySelector(".card-head .price") &&
            performance.getEntriesByName("first-contentful-paint").length,
        );
        const frames = () =>
          page.evaluate(
            () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done)))),
          );
        await frames();
        expect(await page.locator(".card-body .specs").count(), `${name}: the rest is held back`).toBe(0);
        rest?.();
        await page.waitForLoadState("load");
        await frames();
        const shifts = await page.evaluate(
          () =>
            new Promise<number[]>((done) => {
              new PerformanceObserver((list) =>
                done(list.getEntries().map((entry) => (entry as PerformanceEntry & { value: number }).value)),
              ).observe({ type: "layout-shift", buffered: true });
              setTimeout(() => done([]), 100);
            }),
        );
        expect(shifts, `cut after ${name}`).toEqual([]);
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
  const without = await page
    .locator("#packs .card")
    .evaluateAll((cards) =>
      cards.flatMap((card) =>
        [".buy", ".v-fs"]
          .filter((part) => [...card.querySelectorAll(part)].every((el) => getComputedStyle(el).display === "none"))
          .map((part) => `${card.querySelector("h3")?.textContent}: ${part}`),
      ),
    );
  expect(without).toEqual([]);
  expect(await page.locator("#packs .card").count()).toBeGreaterThan(0);
});
