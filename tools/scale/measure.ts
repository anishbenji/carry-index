/**
 * Times `/backpacks` as a reader on a slow phone meets it, for one or more built copies, taking turns so that the
 * machine's own drift falls on all of them alike.
 *
 *   bun tools/scale/measure.ts [--runs 5] [--fast] <checkout> [<checkout> …]
 *
 * Slow 4G (1.6 Mbit/s down, 150 ms) and a processor slowed four times, 412 x 823, as the repository's own checks use.
 * `--fast` drops the network limit and keeps the processor's. Prints each figure's middle value and its range.
 */
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";
import { serve } from "./serve.ts";

const args = process.argv.slice(2);
const at = args.indexOf("--runs");
const runs = at < 0 ? 5 : Number(args.splice(at, 2)[1]);
const fast = args.includes("--fast");
const copies = args.filter((arg) => arg !== "--fast");
const results = new Map<string, Map<string, number[]>>();
const note = (copy: string, name: string, value: number) => {
  const of = results.get(name) ?? new Map<string, number[]>();
  results.set(name, of.set(copy, [...(of.get(copy) ?? []), value]));
};

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? "/opt/pw-browsers/chromium", args: ["--enable-precise-memory-info"] });
const sites = await Promise.all(copies.map(async (copy) => ({ copy, ...(await serve(join(resolve(copy), "apps/web/dist/client"))) })));

async function open(origin: string) {
  const context = await browser.newContext({ viewport: { width: 412, height: 823 }, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", fast
    ? { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }
    : { offline: false, latency: 150, downloadThroughput: 200_000, uploadThroughput: 93_750 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const seen = { requests: 0, bytes: 0, busy: 0, data: 0, last: Date.now() };
  const ours = new Map<string, string>();
  cdp.on("Network.requestWillBeSent", ({ requestId, request }) => {
    if (!request.url.startsWith(origin)) return;
    ours.set(requestId, request.url);
    seen.requests++; seen.busy++; seen.last = Date.now();
  });
  cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
    const url = ours.get(requestId);
    if (!url) return;
    seen.bytes += encodedDataLength; seen.busy--; seen.last = Date.now();
    if (url.endsWith(".json")) seen.data += encodedDataLength;
  });
  cdp.on("Network.loadingFailed", ({ requestId }) => { if (ours.has(requestId)) { seen.busy--; seen.last = Date.now(); } });
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const m = { lcp: 0, fcp: 0, cls: 0, long: [] as [number, number][] };
    w.m = m;
    new PerformanceObserver((l) => { for (const e of l.getEntries()) m.lcp = e.startTime; }).observe({ type: "largest-contentful-paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === "first-contentful-paint") m.fcp = e.startTime; }).observe({ type: "paint", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) m.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
    new PerformanceObserver((l) => { for (const e of l.getEntries()) m.long.push([e.startTime, e.duration]); }).observe({ type: "longtask", buffered: true });
    /** Runs `act` and resolves with the time until `done` holds and a frame showing it has been painted. */
    w.time = (act: () => void, done: () => boolean, most = 60_000) =>
      new Promise<number>((resolve) => {
        const start = performance.now();
        const look = () => {
          if (done()) requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - start)));
          else if (performance.now() - start > most) resolve(Number.NaN);
          else requestAnimationFrame(look);
        };
        act();
        look();
      });
  });
  const quiet = async (ms = 1200, most = 60_000) => {
    const start = Date.now();
    while ((seen.busy > 0 || Date.now() - seen.last < ms) && Date.now() - start < most) await page.waitForTimeout(100);
  };
  return { context, page, cdp, seen, quiet };
}
declare const m: { lcp: number; fcp: number; cls: number; long: [number, number][] };
declare const time: (act: () => void, done: () => boolean) => Promise<number>;
const blocking = (long: [number, number][]) => long.reduce((sum, [, ms]) => sum + Math.max(0, ms - 50), 0);

/** A finger rests on the button for 80 ms; the time runs from when it lifts. */
const pressFilter = async () => {
  const pills = [...document.querySelectorAll<HTMLButtonElement>("#cj-filter-fabric button:not([hidden])")];
  const pill = pills.find((each) => each.textContent?.startsWith("X-Pac")) as HTMLButtonElement;
  pill.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 80));
  return time(
    () => pill.click(),
    () => / of /.test(document.querySelector("[data-count]")?.textContent ?? "") && !!document.querySelector(".cards > li:first-child .card-body"),
  );
};
/** Until no card is only a kept place. */
const allIn = () => time(() => {}, () => !document.querySelector(".cards > li:not(:has(.card-body))"));
const sortBy = async () => {
  // The menu opens, and a second passes while the reader chooses.
  document.querySelector("#cj-sort")?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  await new Promise((resolve) => setTimeout(resolve, 1000));
  return time(
    () => {
      const select = document.querySelector("#cj-sort") as HTMLSelectElement;
      select.value = "capacity-desc";
      select.dispatchEvent(new Event("change"));
    },
    () => /largest first/.test(document.querySelector("[data-count]")?.textContent ?? "") && !!document.querySelector(".cards > li:first-child .card-body"),
  );
};
const groupsShown = () => time(() => {}, () => !!document.querySelector("#cj-filter-fabric button:not([hidden])"));

for (let run = 0; run < runs; run++) {
  for (const { copy, origin } of run % 2 ? sites.toReversed() : sites) {
    // One visit that only reads: the first view, then everything the page fetches unasked.
    {
      const { context, page, cdp, seen, quiet } = await open(origin);
      await page.goto(`${origin}/backpacks`, { waitUntil: "load" });
      await page.waitForSelector("[data-facets-open]:visible");
      await quiet();
      const view = await page.evaluate(() => m);
      note(copy, "first paint, ms", view.fcp);
      note(copy, "LCP, ms", view.lcp);
      note(copy, "layout shift", view.cls);
      note(copy, "blocking time on load, ms", blocking(view.long));
      note(copy, "requests, nothing touched", seen.requests);
      note(copy, "KB, nothing touched", seen.bytes / 1000);
      note(copy, "of which data files, KB", seen.data / 1000);
      await cdp.send("HeapProfiler.collectGarbage");
      note(copy, "memory after load, MB", (await cdp.send("Runtime.getHeapUsage")).usedSize / 1e6);
      // The filters, with everything that comes unasked already here.
      const before = seen.bytes;
      await page.evaluate(() => (document.querySelector("[data-facets-open]") as HTMLButtonElement).click());
      note(copy, "open the filters to all groups shown, ms", await page.evaluate(groupsShown));
      await quiet(600);
      const tap = await page.evaluate(pressFilter);
      note(copy, "tap a fabric to result, ms", tap);
      note(copy, "tap a fabric to every card in, ms", tap + (await page.evaluate(allIn)));
      await quiet(600);
      note(copy, "change the sort to result, ms", await page.evaluate(sortBy));
      await quiet(600);
      note(copy, "layout shift, filters included", await page.evaluate(() => m.cls));
      note(copy, "KB for the filter and the sort", (seen.bytes - before) / 1000);
      await cdp.send("HeapProfiler.collectGarbage");
      note(copy, "memory after both, MB", (await cdp.send("Runtime.getHeapUsage")).usedSize / 1e6);
      await context.close();
    }
    // One who reads to the end of the page and touches nothing: drawings, airline results, the chart and what comes ahead.
    {
      const { context, page, seen, quiet } = await open(origin);
      await page.goto(`${origin}/backpacks`, { waitUntil: "load" });
      await page.waitForSelector("[data-facets-open]:visible");
      await page.evaluate(async () => {
        while (scrollY + innerHeight < document.body.scrollHeight - 2) {
          scrollBy({ top: innerHeight, behavior: "instant" });
          await new Promise((resolve) => setTimeout(resolve, 60));
        }
      });
      await quiet();
      note(copy, "KB, read to the end", seen.bytes / 1000);
      note(copy, "of which data files, read to the end, KB", seen.data / 1000);
      note(copy, "requests, read to the end", seen.requests);
      await context.close();
    }
    // One reader who goes straight for the filters.
    {
      const { context, page } = await open(origin);
      await page.goto(`${origin}/backpacks`, { waitUntil: "load" });
      await page.waitForSelector("[data-facets-open]:visible");
      note(copy, "early: filters open to groups, ms", await page.evaluate(() =>
        time(() => (document.querySelector("[data-facets-open]") as HTMLButtonElement).click(),
          () => !!document.querySelector("#cj-filter-fabric button:not([hidden])"))));
      // A second and a half to read the choices.
      await page.waitForTimeout(1500);
      note(copy, "early: tap a fabric 1.5 s later to result, ms", await page.evaluate(pressFilter));
      note(copy, "early: longest task, ms", await page.evaluate(() => Math.max(0, ...m.long.map(([, ms]) => ms))));
      await context.close();
    }
    // The chart and an airline result.
    {
      const { context, page, seen, quiet } = await open(origin);
      await page.goto(`${origin}/backpacks`, { waitUntil: "load" });
      await page.waitForSelector("[data-facets-open]:visible");
      await quiet();
      note(copy, "airline result, ms", await page.evaluate(() =>
        time(() => document.querySelector(".cards .af")?.scrollIntoView({ block: "center" }), () => !!document.querySelector(".cards .af h4"))));
      await quiet(600);
      const before = seen.bytes;
      const tasks = await page.evaluate(() => m.long.length);
      note(copy, "chart in view to ready, ms", await page.evaluate(() =>
        time(() => document.querySelector("#vplot")?.scrollIntoView(), () => !document.querySelector("#vplot picture"))));
      await quiet(600);
      note(copy, "chart, KB with nearby drawings", (seen.bytes - before) / 1000);
      note(copy, "chart, longest task, ms", await page.evaluate((n) => Math.max(0, ...m.long.slice(n).map(([, ms]) => ms)), tasks));
      await context.close();
    }
  }
}
await browser.close();
for (const { close } of sites) close();
const show = (value: number) => (Math.abs(value) >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(value ? 2 : 0));
console.log(`| ${runs} runs, middle (range) | ${copies.join(" | ")} |\n|${"---|".repeat(copies.length + 1)}`);
for (const [name, of] of results)
  console.log(`| ${name} | ${copies.map((copy) => {
    const values = (of.get(copy) ?? []).toSorted((a, b) => a - b);
    return `${show(values[values.length >> 1] ?? Number.NaN)} (${show(values[0] ?? Number.NaN)}–${show(values.at(-1) ?? Number.NaN)})`;
  }).join(" | ")} |`);
process.exit(0);
