/**
 * Whether a reader who scrolls as fast as a finger can ever sees an empty place, and what happens when files don't come.
 *
 *   bun tools/scale/popin.ts [--runs 5] <checkout> [<checkout> …]
 *
 * A phone (412 x 823) with its processor slowed four times, on Slow 4G. "Flick" scrolls 3 screens every 100 ms for 2.5 s from the
 * moment the result shows: about 25,000 px a second, faster than a hard flick. "Jump" goes straight to the end of the
 * list, as a dragged scroll bar does. The figures are the milliseconds an empty place was on screen, and how many.
 */
import { join, resolve } from "node:path";
import type { Page } from "@playwright/test";
import { chromium } from "@playwright/test";
import { serve } from "./serve.ts";

const args = process.argv.slice(2);
const at = args.indexOf("--runs");
const failuresOnly = args.includes("--failures");
if (failuresOnly) args.splice(args.indexOf("--failures"), 1);
const runs = at < 0 ? 5 : Number(args.splice(at, 2)[1]);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium" });
declare const flick: (jump: boolean) => Promise<{ empty: number; most: number }>;
declare const result: (act: () => void) => Promise<number>;

async function phone(origin: string) {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.flick = async (jump: boolean) => {
      let [empty, most, last] = [0, 0, performance.now()];
      const start = last;
      let step = start;
      if (jump) document.querySelector(".cards > li:last-child")?.scrollIntoView({ block: "end", behavior: "instant" });
      while (performance.now() - start < 2500) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        const seen = [...document.querySelectorAll(".cards > li:not(:has(.card-body))")].filter((li) => {
          const { top, bottom } = li.getBoundingClientRect();
          return bottom > 0 && top < innerHeight;
        }).length;
        if (seen) empty += now - last;
        most = Math.max(most, seen);
        last = now;
        if (!jump && now - step >= 100) {
          step = now;
          scrollBy({ top: innerHeight * 3, behavior: "instant" });
        }
      }
      return { empty: Math.round(empty), most };
    };
    /** Until the status says what was asked for and the first card is drawn. */
    w.result = (act: () => void) =>
      new Promise<number>((done) => {
        const first = document.querySelector(".cards > li")?.id;
        const words = document.querySelector("[data-count]")?.textContent;
        const start = performance.now();
        const look = () => {
          const count = document.querySelector("[data-count]")?.textContent ?? "";
          const drawn = !/ing…/.test(count) && (count !== words || document.querySelector(".cards > li")?.id !== first);
          if (drawn && document.querySelector(".cards > li:first-child .card-body"))
            requestAnimationFrame(() => setTimeout(() => done(performance.now() - start)));
          else if (performance.now() - start > 60_000) done(Number.NaN);
          else requestAnimationFrame(look);
        };
        act();
        look();
      });
  });
  await page.goto(`${origin}/backpacks`);
  await page.waitForSelector("[data-facets-open]:visible");
  return { context, page };
}
const filter = async (page: Page, wait = 1500) => {
  await page.evaluate(() => (document.querySelector("[data-facets-open]") as HTMLButtonElement).click());
  await page.waitForFunction(() => document.querySelector("#cj-filter-fabric button:not([hidden])"), undefined, { timeout: 60_000 });
  await page.waitForTimeout(wait);
  return page.evaluate(async () => {
    const pill = [...document.querySelectorAll<HTMLButtonElement>("#cj-filter-fabric button:not([hidden])")].find((b) => b.textContent?.startsWith("X-Pac")) as HTMLButtonElement;
    pill.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    return result(() => pill.click());
  });
};
const sort = (page: Page) =>
  page.evaluate(async () => {
    document.querySelector("#cj-sort")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return result(() => {
      const select = document.querySelector("#cj-sort") as HTMLSelectElement;
      select.value = "capacity-desc";
      select.dispatchEvent(new Event("change"));
    });
  });
const turn = async (page: Page, wait: number) => {
  await page.evaluate(() => document.querySelector("[data-pages]")?.scrollIntoView({ block: "center", behavior: "instant" }));
  await page.waitForTimeout(wait);
  return page.evaluate(async () => {
    const link = document.querySelector("[data-pages] a[href$='page/2']") as HTMLAnchorElement;
    link.dispatchEvent(new TouchEvent("touchstart", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 80));
    return result(() => link.click());
  });
};
const CASES: Record<string, (page: Page) => Promise<[ms: number, seen: { empty: number; most: number }]>> = {
  "fabric chosen after reading for 8 s, flick": async (page) => { await page.waitForTimeout(8000); return [await filter(page), await page.evaluate(() => flick(false))]; },
  "fabric chosen as soon as it can be, flick": async (page) => [await filter(page, 300), await page.evaluate(() => flick(false))],
  "fabric chosen, jump to the end": async (page) => { await page.waitForTimeout(8000); return [await filter(page), await page.evaluate(() => flick(true))]; },
  "sort by size after 8 s, flick": async (page) => { await page.waitForTimeout(8000); await page.evaluate(() => (document.querySelector("[data-facets-open]") as HTMLButtonElement).click()); await page.waitForTimeout(1500); return [await sort(page), await page.evaluate(() => flick(false))]; },
  "page 2, 1 s after reaching the links, flick": async (page) => { await page.waitForTimeout(4000); return [await turn(page, 1000), await page.evaluate(() => flick(false))]; },
  "page 2, at once, flick": async (page) => { await page.waitForTimeout(4000); return [await turn(page, 0), await page.evaluate(() => flick(false))]; },
};
const middle = (values: number[]) => { const v = values.toSorted((a, b) => a - b); return `${Math.round(v[v.length >> 1] ?? NaN)} (${Math.round(v[0] ?? NaN)}–${Math.round(v.at(-1) ?? NaN)})`; };
const sites = await Promise.all(args.map(async (copy) => ({ copy, ...(await serve(join(resolve(copy), "apps/web/dist/client"))) })));
for (const [name, act] of failuresOnly ? [] : Object.entries(CASES)) {
  console.log(name);
  for (const { copy, origin } of sites) {
    const times: number[] = [], empty: number[] = [], most: number[] = [];
    for (let run = 0; run < runs; run++) {
      const { context, page } = await phone(origin);
      const [ms, seen] = await act(page);
      times.push(ms); empty.push(seen.empty); most.push(seen.most);
      await context.close();
    }
    console.log(`  ${copy}: result ${middle(times)} ms; empty place on screen ${middle(empty)} ms, at most ${Math.max(...most)}`);
  }
}
console.log("files that don't come");
for (const { copy, origin } of sites) {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, ignoreHTTPSErrors: true });
  for (const [what, pattern] of [["every card file fails", /\/assets\/(?:cards?-|later-data)/], ["the index fails", /\/assets\/(?:list-[0-9a-f]{8}|later-index)/]] as const) {
    const page = await context.newPage();
    await page.route(pattern, (route) => route.abort());
    await page.goto(`${origin}/backpacks`);
    await page.waitForSelector("[data-facets-open]:visible");
    await page.waitForTimeout(500);
    const say = () => page.evaluate(() => {
      const count = document.querySelector("[data-count]");
      return `“${count?.textContent}”, button “${[...(count?.parentElement?.querySelectorAll("button") ?? [])].filter((b) => b.checkVisibility()).map((b) => b.textContent)}”, ${document.querySelectorAll(".cards > li .card-body").length} full cards, ${document.querySelectorAll(".cards > li:not(:has(.card-body))").length} empty`;
    });
    await page.locator(`[data-pages] a[href$="/page/2"]`).click();
    await page.waitForTimeout(1500);
    console.log(`  ${copy}: ${what}, page 2: ${await say()}`);
    await page.unroute(pattern);
    await page.getByRole("button", { name: /^(?:Try again|Reload)/ }).first().click().catch(() => console.log("    no button"));
    await page.waitForTimeout(1500);
    console.log(`    then Try again: ${await say()}, at ${new URL(page.url()).pathname}`);
    await page.close();
  }
}
console.log("one card file of a fabric's result fails, and data saver");
for (const { copy, origin } of sites) {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  await page.goto(`${origin}/backpacks`);
  await page.waitForSelector("[data-facets-open]:visible");
  let seen = 0;
  await page.route(/\/assets\/cards?-/, (route) => (++seen === 6 ? route.abort() : route.continue()));
  await page.locator("[data-facets-open]").click();
  await page.locator("#cj-filter-fabric button", { hasText: "X-Pac" }).click();
  await page.waitForTimeout(2500);
  const say = () => page.evaluate(() => `“${document.querySelector("[data-count]")?.textContent}”, ${document.querySelectorAll(".cards > li .card-body").length} full cards, ${document.querySelectorAll(".cards > li:not(:has(.card-body))").length} empty`);
  console.log(`  ${copy}: ${await say()}`);
  const again = page.getByRole("button", { name: /^(?:Try again|Reload)/ }).first();
  if (await again.isVisible()) {
    await again.click();
    await page.waitForTimeout(1500);
    console.log(`    then Try again: ${await say()}`);
  }
  await context.close();
  const saver = await browser.newContext({ viewport: { width: 412, height: 823 }, ignoreHTTPSErrors: true });
  await saver.addInitScript(() => Object.defineProperty(Navigator.prototype, "connection", { get: () => ({ saveData: true }) }));
  const thrifty = await saver.newPage();
  const asked: string[] = [];
  thrifty.on("request", (request) => { if (/\/assets\/(?:cards?-|list-[0-9a-f]{8}|later-)/.test(request.url())) asked.push(request.url()); });
  await thrifty.goto(`${origin}/backpacks`);
  await thrifty.waitForTimeout(1500);
  for (let i = 0; i < 40; i++) { await thrifty.evaluate(() => scrollBy({ top: 900, behavior: "instant" })); await thrifty.waitForTimeout(30); }
  await thrifty.waitForTimeout(800);
  console.log(`    data saver: ${asked.length} list files asked for by a reader who only scrolls`);
  await thrifty.locator(`[data-pages] a[href$="/page/2"]`).click();
  await thrifty.waitForTimeout(1500);
  console.log(`    data saver, page 2: ${await thrifty.evaluate(() => document.querySelector("[data-count]")?.textContent)}, ${asked.length} files`);
  await saver.close();
}
await browser.close();
process.exit(0);
