import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import type { LighthousePage } from "../src/lighthouse.ts";
import {
  baseUrlFromArgs,
  evaluatePage,
  LIGHTHOUSE_PAGES,
  liveBuildProblems,
  loadedUrls,
  median,
  readRun,
  representativeRun,
  waitForOk,
} from "../src/lighthouse.ts";
import type { LiveEncoding, RawResponse } from "../src/live-size.ts";

const ORIGIN = "http://127.0.0.1:8828";
const FONT = `${ORIGIN}/assets/archivo-latin-abc123.woff2`;
const SCRIPT = `${ORIGIN}/assets/controls-abc123.js`;
const SKETCH = `${ORIGIN}/drawings/sample/sketch/sample-sketch-side.svg`;
/** The earliest renderer request, in trace microseconds: `network-requests`' clock origin. */
const NETWORK_START_TS = 5_000_000_000;

function page(name: string): LighthousePage {
  const found = LIGHTHOUSE_PAGES.find((p) => p.name === name);
  if (found === undefined) throw new Error(`no page ${name}`);
  return found;
}

interface Synthetic {
  performance?: number;
  accessibility?: number;
  seo?: number;
  cls?: number;
  tbt?: number;
  fcp?: number;
  tti?: number;
  /** The `server-response-time` audit's value, in ms. */
  serverResponse?: number;
  /** The LCP breakdown's subparts after the first byte, in ms: one is render delay; three are load delay, load time, render delay. */
  afterTtfb?: number[];
  /** The whole breakdown table, replacing the one `afterTtfb` builds. */
  subparts?: { subpart: string; duration: number }[];
  /** Observed LCP, in ms after the earliest renderer request (the requests' clock). */
  observedLcp?: number;
  /** How long after navigation start the earliest renderer request went out, in ms. */
  firstRequestAfterNavigation?: number;
  requests?: { url: string; resourceType: string; networkRequestTime: number }[];
  renderBlocking?: string[];
  /** The LCP element's snippet; a paragraph unless set. */
  snippet?: string;
  mainDocumentUrl?: string;
  finalDisplayedUrl?: string;
}

function breakdown(s: Synthetic): { subpart: string; duration: number }[] {
  if (s.subparts !== undefined) return s.subparts;
  const image = /^<img\b/.test(s.snippet ?? "");
  const after = s.afterTtfb ?? (image ? [10, 10, 20] : [40]);
  const names =
    after.length === 3 ? ["resourceLoadDelay", "resourceLoadDuration", "elementRenderDelay"] : ["elementRenderDelay"];
  if (after.length !== names.length) throw new Error("afterTtfb holds one or three subparts");
  return [
    { subpart: "timeToFirstByte", duration: 9 },
    ...after.map((duration, i) => ({ subpart: names[i] as string, duration })),
  ];
}

/** A synthetic LHR holding only the fields `readRun` reads, shaped as Lighthouse 13 writes them. */
function lhr(path: string, s: Synthetic = {}): unknown {
  const requests = s.requests ?? [
    { url: `${ORIGIN}${path}`, resourceType: "Document", networkRequestTime: 0 },
    { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    { url: SCRIPT, resourceType: "Script", networkRequestTime: 14 },
    { url: `${ORIGIN}/favicon.svg`, resourceType: "Other", networkRequestTime: 300 },
  ];
  const observedLcp = s.observedLcp ?? 60;
  const navigationOffset = s.firstRequestAfterNavigation ?? 0;
  return {
    requestedUrl: `${ORIGIN}${path}`,
    mainDocumentUrl: s.mainDocumentUrl ?? `${ORIGIN}${path}`,
    finalDisplayedUrl: s.finalDisplayedUrl ?? `${ORIGIN}${path}`,
    categories: {
      performance: { score: s.performance ?? 1 },
      accessibility: { score: s.accessibility ?? 1 },
      "best-practices": { score: 1 },
      seo: { score: s.seo ?? 1 },
    },
    audits: {
      "cumulative-layout-shift": { numericValue: s.cls ?? 0 },
      "total-blocking-time": { numericValue: s.tbt ?? 0 },
      "first-contentful-paint": { numericValue: s.fcp ?? 900 },
      interactive: { numericValue: s.tti ?? 1200 },
      "server-response-time": { numericValue: s.serverResponse ?? 20 },
      metrics: {
        details: {
          items: [
            {
              largestContentfulPaint: 800,
              timeToFirstByte: 450,
              observedLargestContentfulPaint: navigationOffset + observedLcp,
              observedLargestContentfulPaintTs: NETWORK_START_TS + observedLcp * 1000,
            },
          ],
        },
      },
      "network-requests": {
        details: { items: requests, debugData: { type: "debugdata", networkStartTimeTs: NETWORK_START_TS } },
      },
      "render-blocking-insight": {
        details: { type: "table", items: (s.renderBlocking ?? []).map((url) => ({ url })) },
      },
      "lcp-breakdown-insight": {
        details: {
          type: "list",
          items: [
            { type: "table", items: breakdown(s) },
            { type: "node", snippet: s.snippet ?? '<p class="lede">' },
          ],
        },
      },
    },
  };
}

const sketchSnippet =
  '<img src="/drawings/sample/sketch/sample-sketch-side.svg" width="670" height="922" alt="Sketch">';

describe("readRun", () => {
  it("reads the scores, CLS and TBT, and LCP minus TTFB as the breakdown's subparts after the first byte", () => {
    const run = readRun(lhr("/fabrics/ultra", { afterTtfb: [15, 25, 30] }));
    expect(run).toMatchObject({ performance: 1, accessibility: 1, cls: 0, tbt: 0, lcpAfterTtfb: 70 });
    expect(run).toMatchObject({ simulatedLcp: 800, simulatedTtfb: 450 });
  });

  it("counts the document and the font as needed, and lists every request that started before LCP", () => {
    const run = readRun(lhr("/fabrics/ultra"));
    expect(run.neededBeforeLcp).toEqual([
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document" },
      { url: FONT, resourceType: "Font" },
    ]);
    expect(run.startedBeforeLcp.map((r) => r.resourceType)).toEqual(["Document", "Font", "Script"]);
  });

  it("counts a render-blocking request as needed", () => {
    const run = readRun(lhr("/fabrics/ultra", { renderBlocking: [SCRIPT] }));
    expect(run.neededBeforeLcp.map((r) => r.url)).toContain(SCRIPT);
  });

  it("finds the LCP image from the breakdown's element and counts it as needed", () => {
    const requests = [
      { url: `${ORIGIN}/bags/x`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      {
        url: `${ORIGIN}/drawings/sample/sketch/sample-sketch-front.svg`,
        resourceType: "Image",
        networkRequestTime: 11,
      },
    ];
    const run = readRun(lhr("/bags/x", { requests, snippet: sketchSnippet }));
    expect(run.lcpImage).toBe(SKETCH);
    expect(run.neededBeforeLcp.map((r) => r.url)).toEqual([`${ORIGIN}/bags/x`, SKETCH]);
    expect(readRun(lhr("/bags/x")).lcpImage).toBeUndefined();
  });

  it("refuses a result it cannot read instead of passing it", () => {
    expect(() => readRun({ requestedUrl: ORIGIN, categories: {}, audits: {} })).toThrow(/audits.metrics/);
    expect(() => readRun({ runtimeError: { code: "NO_FCP", message: "no paint" } })).toThrow(/NO_FCP/);
    const noScore = lhr("/fabrics/ultra") as { categories: { seo: { score: unknown } } };
    noScore.categories.seo.score = null;
    expect(() => readRun(noScore)).toThrow(/categories.seo.score/);
    const noBreakdown = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
    delete noBreakdown.audits["lcp-breakdown-insight"];
    expect(() => readRun(noBreakdown)).toThrow(/lcp-breakdown-insight/);
  });

  it.each(["network-requests", "render-blocking-insight", "lcp-breakdown-insight"])(
    "refuses a result whose %s audit errored, instead of reading it as empty",
    (id) => {
      const errored = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
      errored.audits[id] = { scoreDisplayMode: "error", errorMessage: "x" };
      expect(() => readRun(errored)).toThrow(new RegExp(`audits\\.${id}.*error.*x`));
    },
  );

  it("refuses an audit that reports an error message even with details, and one with no details at all", () => {
    const withMessage = lhr("/fabrics/ultra") as { audits: Record<string, Record<string, unknown>> };
    (withMessage.audits["render-blocking-insight"] as Record<string, unknown>).errorMessage = "trace incomplete";
    expect(() => readRun(withMessage)).toThrow(/render-blocking-insight.*trace incomplete/);
    for (const id of ["network-requests", "render-blocking-insight", "lcp-breakdown-insight"]) {
      const noDetails = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
      noDetails.audits[id] = {};
      expect(() => readRun(noDetails), id).toThrow(new RegExp(`audits\\.${id}\\.details`));
    }
    const metricsErrored = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
    metricsErrored.audits.metrics = { scoreDisplayMode: "error", errorMessage: "no trace" };
    expect(() => readRun(metricsErrored)).toThrow(/audits\.metrics.*no trace/);
  });

  it("refuses a result whose network requests have no document row for the requested page", () => {
    const requests = [
      { url: `${ORIGIN}/fabrics/other`, resourceType: "Document", networkRequestTime: 0 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    ];
    expect(() => readRun(lhr("/fabrics/ultra", { requests }))).toThrow(/no Document request for/);
    expect(() => readRun(lhr("/fabrics/ultra", { requests: [] }))).toThrow(/no Document request for/);
  });

  it("refuses a run that Lighthouse ended on another page than the one requested", () => {
    // A redirect keeps a Document row for the requested URL, so that row alone does not prove which page was scored.
    const requests = [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
      { url: `${ORIGIN}/fabrics/dcf`, resourceType: "Document", networkRequestTime: 5 },
    ];
    const other = `${ORIGIN}/fabrics/dcf`;
    expect(() =>
      readRun(lhr("/fabrics/ultra", { requests, mainDocumentUrl: other, finalDisplayedUrl: other })),
    ).toThrow(/mainDocumentUrl .*\/fabrics\/dcf.* is not the requested .*\/fabrics\/ultra/);
    expect(() => readRun(lhr("/fabrics/ultra", { finalDisplayedUrl: other }))).toThrow(
      /finalDisplayedUrl .*\/fabrics\/dcf.* is not the requested .*\/fabrics\/ultra/,
    );
    const missing = lhr("/fabrics/ultra") as Record<string, unknown>;
    delete missing.mainDocumentUrl;
    expect(() => readRun(missing)).toThrow(/mainDocumentUrl is not a string/);
  });

  it("reads the lab server response from its own audit, and refuses a run where it is missing or errored", () => {
    expect(readRun(lhr("/fabrics/ultra", { serverResponse: 140 })).serverResponse).toBe(140);
    const missing = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
    delete missing.audits["server-response-time"];
    expect(() => readRun(missing)).toThrow(/audits\.server-response-time is not an object/);
    const errored = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
    errored.audits["server-response-time"] = { scoreDisplayMode: "error", errorMessage: "no timing found" };
    expect(() => readRun(errored)).toThrow(/server-response-time reported an error: no timing found/);
  });

  it("puts request starts and the largest paint on one clock before comparing them", () => {
    // The earliest request went out 50 ms after navigation start; LCP came 10 ms after it (60 ms after navigation),
    // and the font 50 ms after that request, so 40 ms after LCP. Read against the navigation-relative LCP, the
    // font's 50 ms would wrongly fall before the paint.
    const requests = [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
      { url: FONT, resourceType: "Font", networkRequestTime: 50 },
    ];
    const run = readRun(lhr("/fabrics/ultra", { requests, observedLcp: 10, firstRequestAfterNavigation: 50 }));
    expect(run.startedBeforeLcp.map((r) => r.resourceType)).toEqual(["Document"]);
    expect(run.neededBeforeLcp.map((r) => r.resourceType)).toEqual(["Document"]);
    const noClock = lhr("/fabrics/ultra") as { audits: { "network-requests": { details: Record<string, unknown> } } };
    delete noClock.audits["network-requests"].details.debugData;
    expect(() => readRun(noClock)).toThrow(/network-requests debugData/);
  });

  it.each([
    ["no element render delay", [{ subpart: "timeToFirstByte", duration: 9 }]],
    [
      "a second first-byte row",
      [
        { subpart: "timeToFirstByte", duration: 9 },
        { subpart: "timeToFirstByte", duration: 9 },
        { subpart: "elementRenderDelay", duration: 20 },
      ],
    ],
    [
      "two render delays",
      [
        { subpart: "timeToFirstByte", duration: 9 },
        { subpart: "elementRenderDelay", duration: 20 },
        { subpart: "elementRenderDelay", duration: 20 },
      ],
    ],
    [
      "a load delay without its load time",
      [
        { subpart: "timeToFirstByte", duration: 9 },
        { subpart: "resourceLoadDelay", duration: 20 },
        { subpart: "elementRenderDelay", duration: 20 },
      ],
    ],
    [
      "a subpart Lighthouse does not write",
      [
        { subpart: "timeToFirstByte", duration: 9 },
        { subpart: "elementRenderDelay", duration: 20 },
        { subpart: "somethingElse", duration: 20 },
      ],
    ],
  ])("refuses an LCP breakdown with %s instead of scoring what is left", (_, subparts) => {
    expect(() => readRun(lhr("/fabrics/ultra", { subparts }))).toThrow(/lcp-breakdown-insight/);
  });

  it("requires the image subparts when the largest paint is an image", () => {
    const subparts = [
      { subpart: "timeToFirstByte", duration: 9 },
      { subpart: "elementRenderDelay", duration: 20 },
    ];
    expect(() => readRun(lhr("/bags/x", { subparts, snippet: sketchSnippet }))).toThrow(
      /lcp-breakdown-insight.*resourceLoadDelay/,
    );
    expect(readRun(lhr("/bags/x", { snippet: sketchSnippet })).lcpAfterTtfb).toBe(40);
  });
});

describe("representativeRun", () => {
  const run = (fcp: number, tti: number): ReturnType<typeof readRun> => readRun(lhr("/fabrics/ultra", { fcp, tti }));

  it("picks the run closest to the median first contentful paint and time to interactive, as Lighthouse CI does", () => {
    expect(representativeRun([run(900, 1200), run(1000, 1400), run(950, 1300)])).toBe(2);
    // The median FCP is run 3's and the median TTI run 2's; run 2 is nearer both.
    expect(representativeRun([run(900, 1400), run(1000, 1200), run(950, 1100)])).toBe(1);
  });

  it("picks the earliest of runs equally close", () => {
    expect(representativeRun([run(900, 1200), run(900, 1200), run(900, 1200)])).toBe(0);
  });
});

describe("median", () => {
  it("is the middle value of three, whatever their order", () => {
    expect(median([20, 0, 5])).toBe(5);
    expect(median([0, 0, 30])).toBe(0);
  });
});

describe("evaluatePage", () => {
  const three = (path: string, s: Synthetic = {}): ReturnType<typeof readRun>[] =>
    [0, 1, 2].map(() => readRun(lhr(path, s)));

  it("passes a text-led content page inside every budget, printing each check's three runs", () => {
    const result = evaluatePage(page("fabric note"), three("/fabrics/ultra"));
    expect(result.failures).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.lines.join("\n")).toMatch(
      /pass LCP minus TTFB: 40 ms \(budget under 100 ms; runs 40 ms, 40 ms, 40 ms\)/,
    );
  });

  it("fails naming the page, the metric and the representative run, with the three runs, when that run is over budget", () => {
    // Run 1 is nearest the median paint and interactive times, so it is the run judged.
    const runs = [
      { tbt: 5, fcp: 950, tti: 1250 },
      { tbt: 0, fcp: 900, tti: 1200 },
      { tbt: 0, fcp: 1000, tti: 1300 },
    ].map((s) => readRun(lhr("/fabrics/ultra", s)));
    const result = evaluatePage(page("fabric note"), runs);
    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) total blocking time: 5 ms on representative run 1, budget 0 ms (runs 5 ms, 0 ms, 0 ms)",
    ]);
    expect(result.lines[0]).toBe(
      "lighthouse: fabric note (/fabrics/ultra), text-led, judged on run 1 of 3, the representative run (nearest the median first contentful paint and time to interactive)",
    );
  });

  it("passes when only a run other than the representative one is over budget", () => {
    const runs = [
      { tbt: 0, fcp: 900, tti: 1200 },
      { tbt: 0, fcp: 950, tti: 1250 },
      { tbt: 20, fcp: 1000, tti: 1300 },
    ].map((s) => readRun(lhr("/fabrics/ultra", s)));
    expect(evaluatePage(page("fabric note"), runs).ok).toBe(true);
  });

  it("fails when every run misses a different budget, though each budget's own median passes", () => {
    // Judged metric by metric on medians, these three runs would pass: each budget fails in one run only.
    const runs = [
      { accessibility: 0.98, fcp: 900, tti: 1200 },
      { seo: 0.92, fcp: 950, tti: 1250 },
      { cls: 0.02, fcp: 1000, tti: 1300 },
    ].map((s) => readRun(lhr("/fabrics/ultra", s)));
    expect(evaluatePage(page("fabric note"), runs).failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) SEO: 92 on representative run 2, budget 100 (runs 100, 92, 100)",
    ]);
  });

  it("holds the lab server response under 100 ms, apart from LCP minus TTFB", () => {
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { serverResponse: 99 })).ok).toBe(true);
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { serverResponse: 100 })).failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) server response: 100 ms on representative run 1, budget under 100 ms (runs 100 ms, 100 ms, 100 ms)",
    ]);
  });

  it("allows the listing under 50 ms of blocking time, but not 50", () => {
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { tbt: 49 })).ok).toBe(true);
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { tbt: 50 })).failures[0]).toMatch(
      /listing \(\/uhmwpe-backpacks\) total blocking time: 50 ms on representative run 1/,
    );
  });

  it("holds CLS at exactly 0 and the scores at 100, Performance at 95", () => {
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { cls: 0.0001 })).failures[0]).toMatch(
      /cumulative layout shift: 0.0001 on representative run 1/,
    );
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { accessibility: 0.99 })).failures[0]).toMatch(
      /Accessibility: 99 on representative run 1, budget 100/,
    );
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { performance: 0.95 })).ok).toBe(true);
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { performance: 0.94 })).failures[0]).toMatch(
      /Performance: 94 on representative run 1/,
    );
  });

  it("allows LCP minus TTFB under 100 ms on text-led pages and under 300 ms on image-led ones", () => {
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { afterTtfb: [100] })).failures).toEqual([
      "lighthouse: FAIL listing (/uhmwpe-backpacks) LCP minus TTFB: 100 ms on representative run 1, budget under 100 ms (runs 100 ms, 100 ms, 100 ms)",
    ]);
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { afterTtfb: [99] })).ok).toBe(true);
    const bagRequests = [
      { url: `${ORIGIN}/bags/aer-travel-pack-4-28l`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    ];
    const bag = (afterTtfb: number[]) =>
      three("/bags/aer-travel-pack-4-28l", { afterTtfb, snippet: sketchSnippet, requests: bagRequests });
    expect(evaluatePage(page("bag page"), bag([100, 100, 99])).ok).toBe(true);
    expect(evaluatePage(page("bag page"), bag([100, 100, 100])).failures[0]).toMatch(
      /LCP minus TTFB: 300 ms on representative run 1/,
    );
  });

  it("allows the page and the font on a text-led page, and fails a render-blocking request", () => {
    const result = evaluatePage(page("fabric note"), three("/fabrics/ultra", { renderBlocking: [SCRIPT] }));
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs: 3 on representative run 1, budget 2 or fewer (runs 3, 3, 3)",
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs other than the page, the font: 1 on representative run 1, budget 0 (runs 1, 1, 1)",
    ]);
  });

  it("does not count a deferred script, a favicon or another image that merely started before LCP", () => {
    const requests = [
      { url: `${ORIGIN}/bags/aer-travel-pack-4-28l`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      {
        url: `${ORIGIN}/drawings/sample/sketch/sample-sketch-front.svg`,
        resourceType: "Image",
        networkRequestTime: 11,
      },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
      { url: SCRIPT, resourceType: "Script", networkRequestTime: 13 },
      { url: `${ORIGIN}/favicon.svg`, resourceType: "Other", networkRequestTime: 14 },
    ];
    const result = evaluatePage(
      page("bag page"),
      three("/bags/aer-travel-pack-4-28l", { requests, snippet: sketchSnippet }),
    );
    expect(result.failures).toEqual([]);
    expect(result.lines.join("\n")).toMatch(
      /run 1 all requests started before LCP \(not a budget\): Document .*, Other /,
    );
  });

  it("fails an image-led page that needs a fourth request before LCP", () => {
    const requests = [
      { url: `${ORIGIN}/bags/aer-travel-pack-4-28l`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
      { url: SCRIPT, resourceType: "Script", networkRequestTime: 13 },
    ];
    const result = evaluatePage(
      page("bag page"),
      three("/bags/aer-travel-pack-4-28l", { requests, snippet: sketchSnippet, renderBlocking: [SCRIPT] }),
    );
    expect(result.failures).toEqual([
      "lighthouse: FAIL bag page (/bags/aer-travel-pack-4-28l) requests LCP needs: 4 on representative run 1, budget 3 or fewer (runs 4, 4, 4)",
      "lighthouse: FAIL bag page (/bags/aer-travel-pack-4-28l) requests LCP needs other than the page, the font and the LCP image: 1 on representative run 1, budget 0 (runs 1, 1, 1)",
    ]);
  });

  it("fails an image-led page whose largest paint is not an image, or an image it did not request before LCP", () => {
    const textLcp = evaluatePage(page("bag page"), three("/bags/aer-travel-pack-4-28l"));
    expect(textLcp.ok).toBe(false);
    expect(textLcp.failures).toEqual([
      "lighthouse: FAIL bag page (/bags/aer-travel-pack-4-28l) LCP image: runs 1, 2, 3 have no image as the largest paint among the requests started before it",
    ]);
    // The breakdown names the sketch, but no request for it started before LCP.
    const notRequested = evaluatePage(
      page("bag page"),
      three("/bags/aer-travel-pack-4-28l", { snippet: sketchSnippet }),
    );
    expect(notRequested.failures).toEqual([
      "lighthouse: FAIL bag page (/bags/aer-travel-pack-4-28l) LCP image: runs 1, 2, 3 have no image as the largest paint among the requests started before it",
    ]);
  });

  it("fails a text-led page whose largest paint is an image, since it needs a request beyond the page and the font", () => {
    const requests = [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    ];
    const result = evaluatePage(page("fabric note"), three("/fabrics/ultra", { requests, snippet: sketchSnippet }));
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs: 3 on representative run 1, budget 2 or fewer (runs 3, 3, 3)",
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs other than the page, the font: 1 on representative run 1, budget 0 (runs 1, 1, 1)",
    ]);
  });

  it("fails when a page has other than three runs", () => {
    const result = evaluatePage(page("listing"), three("/uhmwpe-backpacks").slice(0, 2));
    expect(result.failures).toEqual(["lighthouse: FAIL listing (/uhmwpe-backpacks): expected 3 runs, got 2"]);
  });
});

describe("baseUrlFromArgs", () => {
  const BUILT = "lighthouse-artifact/public-site";

  it("measures the sealed build locally with no argument, and a live origin only against the build named with it", () => {
    expect(baseUrlFromArgs([])).toEqual({ ok: true, live: undefined });
    expect(baseUrlFromArgs(["--base-url", "https://carryjournal.com", "--built", BUILT])).toEqual({
      ok: true,
      live: "https://carryjournal.com",
      built: BUILT,
    });
    expect(baseUrlFromArgs(["--base-url", "https://carryjournal.com/", "--built", BUILT])).toEqual({
      ok: true,
      live: "https://carryjournal.com",
      built: BUILT,
    });
  });

  it.each([
    [["--base-url=https://carryjournal.com"]],
    [["--base-url"]],
    [["https://carryjournal.com"]],
    [["--base-url", "https://carryjournal.com"]],
    [["--base-url", "https://carryjournal.com", "--built"]],
    [["--base-url", "https://carryjournal.com", "--built", ""]],
    [["--base-url", "https://carryjournal.com", "--built", BUILT, "--extra"]],
    [["--base-url", "https://carryjournal.com", "--extra", BUILT]],
    [["--built", BUILT, "--base-url", "https://carryjournal.com"]],
    [["--url", "https://carryjournal.com"]],
  ])("refuses %j with the usage line", (args) => {
    expect(baseUrlFromArgs(args)).toEqual({
      ok: false,
      error: "usage: lighthouse.ts [--base-url https://<host> --built <built site folder>]",
    });
  });

  it.each([
    "http://carryjournal.com",
    "https://carryjournal.com/bags",
    "https://carryjournal.com/?q=1",
    "https://carryjournal.com/#top",
    "https://user:pass@example.com",
    "https://user@example.com",
    "not a url",
  ])("refuses --base-url %s: only an https origin with no path", (value) => {
    const result = baseUrlFromArgs(["--base-url", value, "--built", BUILT]);
    expect(result).toEqual({
      ok: false,
      error: `lighthouse: --base-url must be an https origin with no path, got ${JSON.stringify(value)}`,
    });
  });

  it("makes the command exit with 2, before it serves or measures anything, on a bad argument", () => {
    const cli = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
    const bad = spawnSync("bun", [cli, "--base-url", "http://carryjournal.com", "--built", BUILT], {
      encoding: "utf8",
    });
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("--base-url must be an https origin with no path");
    expect(bad.stdout).toBe("");
    const unbuilt = spawnSync("bun", [cli, "--base-url", "https://carryjournal.com"], { encoding: "utf8" });
    expect(unbuilt.status).toBe(2);
    expect(unbuilt.stderr).toContain("usage: lighthouse.ts");
    expect(unbuilt.stdout).toBe("");
  });
});

describe("liveBuildProblems", () => {
  const LIVE = "https://carryjournal.com";
  const hash = (text: string): string => createHash("sha256").update(text).digest("hex");
  const folders: string[] = [];
  const folder = (): string => {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-built-"));
    folders.push(dir);
    return dir;
  };
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  /** A built site holding the three measured pages, each with its own synthetic body. */
  function builtSite(): string {
    const dir = folder();
    for (const p of LIGHTHOUSE_PAGES) {
      const file = join(dir, `${p.path.slice(1)}.html`);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `<!doctype html><title>${p.name}</title>`);
    }
    return dir;
  }
  /** A fetch that serves each measured page's body from `bodies` (default: the built one), Brotli-encoded. */
  const served =
    (bodies: Record<string, string> = {}, status = 200) =>
    async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      const p = LIGHTHOUSE_PAGES.find((candidate) => `${LIVE}${candidate.path}` === url);
      if (p === undefined) throw new Error(`unexpected fetch ${url}`);
      const body = bodies[p.path] ?? `<!doctype html><title>${p.name}</title>`;
      return { status, contentEncoding: encoding, bytes: body.length, sha256: hash(body) };
    };

  it("finds nothing when every measured page is this build's file", async () => {
    expect(await liveBuildProblems(builtSite(), LIVE, served())).toEqual([]);
  });

  it("names each measured page whose live body is not this build's file: a newer release, for one", async () => {
    const problems = await liveBuildProblems(
      builtSite(),
      LIVE,
      served({ "/fabrics/ultra": "<!doctype html><title>a newer release</title>" }),
    );
    expect(problems).toEqual([`lighthouse: ${LIVE}/fabrics/ultra is not the built file fabrics/ultra.html`]);
  });

  it("refuses a page that does not answer 200, cannot be fetched, or has no built file", async () => {
    expect(await liveBuildProblems(builtSite(), LIVE, served({}, 404))).toEqual(
      LIGHTHOUSE_PAGES.map((p) => `lighthouse: ${LIVE}${p.path} answered HTTP 404, not 200`),
    );
    const down = async (): Promise<RawResponse> => {
      throw new Error("connection refused");
    };
    expect((await liveBuildProblems(builtSite(), LIVE, down))[0]).toBe(
      `lighthouse: ${LIVE}/uhmwpe-backpacks could not be fetched: connection refused`,
    );
    const empty = folder();
    expect((await liveBuildProblems(empty, LIVE, served()))[0]).toMatch(
      /^lighthouse: the built site has no uhmwpe-backpacks\.html to compare \/uhmwpe-backpacks with/,
    );
  });

  /** The bag page's sketch: drawings keep this URL from one release to the next. */
  const DRAWING = "/drawings/tp4/sketch/tp4-sketch-side.svg";
  const drawingBody = '<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>';
  /** `builtSite` with the bag page showing the sketch in an `img`, and the sketch's file beside it. */
  function builtSiteWithDrawing(): string {
    const dir = builtSite();
    const bag = LIGHTHOUSE_PAGES.find((p) => p.lead === "image") as LighthousePage;
    writeFileSync(
      join(dir, `${bag.path.slice(1)}.html`),
      `<!doctype html><title>${bag.name}</title><img src="${DRAWING}">`,
    );
    mkdirSync(join(dir, "drawings", "tp4", "sketch"), { recursive: true });
    writeFileSync(join(dir, DRAWING.slice(1)), drawingBody);
    return dir;
  }
  /**
   * A fetch serving every file of the built site at `dir` as built, except the paths in `bodies`; a path with
   * neither answers 404. Records every URL asked for in `asked`.
   */
  function servedFrom(dir: string, bodies: Record<string, string> = {}, asked: string[] = []) {
    return async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      asked.push(url);
      const path = new URL(url).pathname;
      let body = bodies[path];
      if (body === undefined) {
        for (const file of [path.slice(1), `${path.slice(1)}.html`]) {
          try {
            body = readFileSync(join(dir, file), "utf8");
            break;
          } catch {
            // Try the page's .html.
          }
        }
      }
      if (body === undefined) return { status: 404, contentEncoding: undefined, bytes: 0, sha256: hash("") };
      return { status: 200, contentEncoding: encoding, bytes: body.length, sha256: hash(body) };
    };
  }

  it("fails when every page is this build's but a drawing a page shows is a newer release's", async () => {
    const dir = builtSiteWithDrawing();
    const newer = servedFrom(dir, { [DRAWING]: '<svg viewBox="0 0 10 10"><path d="M0 0h9"/></svg>' });
    // Before the runs: the drawing the built page names.
    expect(await liveBuildProblems(dir, LIVE, newer)).toEqual([
      `lighthouse: ${LIVE}${DRAWING} is not the built file ${DRAWING.slice(1)}`,
    ]);
    // After the runs: the drawing Lighthouse loaded, even when no built page names it.
    const plain = builtSite();
    mkdirSync(join(plain, "drawings", "tp4", "sketch"), { recursive: true });
    writeFileSync(join(plain, DRAWING.slice(1)), drawingBody);
    const loaded = servedFrom(plain, { [DRAWING]: "<svg/>" });
    expect(await liveBuildProblems(plain, LIVE, loaded)).toEqual([]);
    expect(await liveBuildProblems(plain, LIVE, loaded, [`${LIVE}${DRAWING}`])).toEqual([
      `lighthouse: ${LIVE}${DRAWING} is not the built file ${DRAWING.slice(1)}`,
    ]);
  });

  it("passes when the pages and every file Lighthouse loaded are this build's, asking for each path once", async () => {
    const dir = builtSiteWithDrawing();
    writeFileSync(join(dir, "favicon.svg"), "<svg/>");
    const asked: string[] = [];
    const loaded = [
      `${LIVE}/uhmwpe-backpacks`,
      `${LIVE}${DRAWING}`,
      `${LIVE}${DRAWING}?v=2#side`,
      `${LIVE}/favicon.svg`,
      "https://elsewhere.example/font.woff2",
      "data:image/svg+xml,<svg/>",
    ];
    expect(await liveBuildProblems(dir, LIVE, servedFrom(dir, {}, asked), loaded)).toEqual([]);
    expect(asked).toEqual([
      `${LIVE}/uhmwpe-backpacks`,
      `${LIVE}/bags/aer-travel-pack-4-28l`,
      `${LIVE}${DRAWING}`,
      `${LIVE}/fabrics/ultra`,
      `${LIVE}/favicon.svg`,
    ]);
  });

  it("refuses a loaded file the build does not have, one that does not answer 200, and a path out of the build", async () => {
    const dir = builtSiteWithDrawing();
    const asked: string[] = [];
    const problems = await liveBuildProblems(dir, LIVE, servedFrom(dir, {}, asked), [
      `${LIVE}/drawings/gone.svg`,
      `${LIVE}/drawings/..%2F..%2Fsecret.txt`,
      `${LIVE}/drawings/%2e%2e%5csecret.txt`,
      `${LIVE}/fabrics/`,
    ]);
    expect(problems).toEqual([
      expect.stringMatching(
        /^lighthouse: the built site has no drawings\/gone\.svg to compare \/drawings\/gone\.svg with/,
      ),
      `lighthouse: ${LIVE}/drawings/..%2F..%2Fsecret.txt is not a path inside the built site, so it cannot be this build's`,
      `lighthouse: ${LIVE}/drawings/%2e%2e%5csecret.txt is not a path inside the built site, so it cannot be this build's`,
      `lighthouse: ${LIVE}/fabrics/ ends in a slash, which the edge redirects rather than serves, so it cannot be this build's`,
    ]);
    expect(asked.some((url) => url.includes("secret") || url.includes("gone"))).toBe(false);
    const missing = servedFrom(dir);
    const gone = async (url: string, encoding: LiveEncoding): Promise<RawResponse> =>
      url.endsWith(DRAWING)
        ? { status: 404, contentEncoding: undefined, bytes: 0, sha256: undefined }
        : missing(url, encoding);
    expect(await liveBuildProblems(dir, LIVE, gone)).toEqual([
      `lighthouse: ${LIVE}${DRAWING} answered HTTP 404, not 200`,
    ]);
  });
});

describe("loadedUrls", () => {
  it("lists what each run loaded before its largest paint, and its LCP image", () => {
    const bag = page("bag page").path;
    const run = readRun(
      lhr(bag, {
        snippet: sketchSnippet,
        requests: [
          { url: `${ORIGIN}${bag}`, resourceType: "Document", networkRequestTime: 0 },
          { url: FONT, resourceType: "Font", networkRequestTime: 12 },
          { url: SKETCH, resourceType: "Image", networkRequestTime: 20 },
          { url: `${ORIGIN}/favicon.svg`, resourceType: "Other", networkRequestTime: 30 },
        ],
      }),
    );
    expect(new Set(loadedUrls([run, run]))).toEqual(
      new Set([`${ORIGIN}${bag}`, FONT, SKETCH, `${ORIGIN}/favicon.svg`]),
    );
  });
});

describe("waitForOk", () => {
  /** A clock that moves only when a probe or a pause spends time. */
  function stalledServer(answersAfterMs = Number.POSITIVE_INFINITY) {
    let now = 0;
    const timeouts: number[] = [];
    const deps = {
      now: () => now,
      probe: async (_url: string, timeoutMs: number) => {
        timeouts.push(timeoutMs);
        if (now >= answersAfterMs) return true;
        // Accepts the connection but never sends headers: the probe spends its whole timeout.
        now += timeoutMs;
        throw new Error("timed out");
      },
      sleep: async (ms: number) => {
        now += ms;
      },
      check: () => {},
    };
    return { deps, timeouts, elapsed: () => now };
  }

  it("gives up at the deadline when every probe stalls, never a multiple of it", async () => {
    const server = stalledServer();
    expect(await waitForOk("http://127.0.0.1:8828/", 60, server.deps)).toBe(false);
    expect(server.elapsed()).toBe(60_000);
    expect(Math.max(...server.timeouts)).toBe(5000);
    const short = stalledServer();
    expect(await waitForOk("http://127.0.0.1:8828/", 7, short.deps)).toBe(false);
    // 5 s probe, 1 s pause, then a probe cut to the 1 s left.
    expect(short.timeouts).toEqual([5000, 1000]);
    expect(short.elapsed()).toBe(7000);
  });

  it("returns as soon as the page answers, and stops at once when told to", async () => {
    const server = stalledServer(12_000);
    expect(await waitForOk("http://127.0.0.1:8828/", 60, server.deps)).toBe(true);
    expect(server.elapsed()).toBe(12_000);
    const exited = stalledServer();
    let checks = 0;
    exited.deps.check = () => {
      checks += 1;
      if (checks === 3) throw new Error("the local server exited with 1 before it answered");
    };
    await expect(waitForOk("http://127.0.0.1:8828/", 60, exited.deps)).rejects.toThrow("the local server exited");
    expect(exited.elapsed()).toBe(6000);
  });
});
