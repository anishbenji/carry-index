import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { LighthousePage } from "../src/lighthouse.ts";
import { baseUrlFromArgs, evaluatePage, LIGHTHOUSE_PAGES, median, readRun } from "../src/lighthouse.ts";

const ORIGIN = "http://127.0.0.1:8828";
const FONT = `${ORIGIN}/assets/archivo-latin-abc123.woff2`;
const SCRIPT = `${ORIGIN}/assets/controls-abc123.js`;
const SKETCH = `${ORIGIN}/drawings/sample/sketch/sample-sketch-side.svg`;

function page(name: string): LighthousePage {
  const found = LIGHTHOUSE_PAGES.find((p) => p.name === name);
  if (found === undefined) throw new Error(`no page ${name}`);
  return found;
}

interface Synthetic {
  performance?: number;
  accessibility?: number;
  cls?: number;
  tbt?: number;
  /** The LCP breakdown's subparts after the first byte, in ms. */
  afterTtfb?: number[];
  observedLcp?: number;
  requests?: { url: string; resourceType: string; networkRequestTime: number }[];
  renderBlocking?: string[];
  /** The LCP element's snippet; a paragraph unless set. */
  snippet?: string;
}

/** A synthetic LHR holding only the fields `readRun` reads, shaped as Lighthouse 13 writes them. */
function lhr(path: string, s: Synthetic = {}): unknown {
  const requests = s.requests ?? [
    { url: `${ORIGIN}${path}`, resourceType: "Document", networkRequestTime: 0 },
    { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    { url: SCRIPT, resourceType: "Script", networkRequestTime: 14 },
    { url: `${ORIGIN}/favicon.svg`, resourceType: "Other", networkRequestTime: 300 },
  ];
  const afterTtfb = s.afterTtfb ?? [40];
  return {
    requestedUrl: `${ORIGIN}${path}`,
    categories: {
      performance: { score: s.performance ?? 1 },
      accessibility: { score: s.accessibility ?? 1 },
      "best-practices": { score: 1 },
      seo: { score: 1 },
    },
    audits: {
      "cumulative-layout-shift": { numericValue: s.cls ?? 0 },
      "total-blocking-time": { numericValue: s.tbt ?? 0 },
      metrics: {
        details: {
          items: [
            { largestContentfulPaint: 800, timeToFirstByte: 450, observedLargestContentfulPaint: s.observedLcp ?? 60 },
          ],
        },
      },
      "network-requests": { details: { items: requests } },
      "render-blocking-insight": {
        details: { type: "table", items: (s.renderBlocking ?? []).map((url) => ({ url })) },
      },
      "lcp-breakdown-insight": {
        details: {
          type: "list",
          items: [
            {
              type: "table",
              items: [
                { subpart: "timeToFirstByte", duration: 9 },
                ...afterTtfb.map((duration, i) => ({ subpart: `part${i}`, duration })),
              ],
            },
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

  it("fails naming the page and the metric, with the three runs, when the median is over budget", () => {
    const runs = [5, 0, 20].map((tbt) => readRun(lhr("/fabrics/ultra", { tbt })));
    const result = evaluatePage(page("fabric note"), runs);
    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) total blocking time: median 5 ms, budget 0 ms (runs 5 ms, 0 ms, 20 ms)",
    ]);
  });

  it("passes when only one run of three is over budget", () => {
    const runs = [0, 0, 20].map((tbt) => readRun(lhr("/fabrics/ultra", { tbt })));
    expect(evaluatePage(page("fabric note"), runs).ok).toBe(true);
  });

  it("allows the listing under 50 ms of blocking time, but not 50", () => {
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { tbt: 49 })).ok).toBe(true);
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { tbt: 50 })).failures[0]).toMatch(
      /listing \(\/uhmwpe-backpacks\) total blocking time: median 50 ms/,
    );
  });

  it("holds CLS at exactly 0 and the scores at 100, Performance at 95", () => {
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { cls: 0.0001 })).failures[0]).toMatch(
      /cumulative layout shift: median 0.0001/,
    );
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { accessibility: 0.99 })).failures[0]).toMatch(
      /Accessibility: median 99, budget 100/,
    );
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { performance: 0.95 })).ok).toBe(true);
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { performance: 0.94 })).failures[0]).toMatch(
      /Performance: median 94/,
    );
  });

  it("allows LCP minus TTFB under 100 ms on text-led pages and under 300 ms on image-led ones", () => {
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { afterTtfb: [100] })).failures).toEqual([
      "lighthouse: FAIL listing (/uhmwpe-backpacks) LCP minus TTFB: median 100 ms, budget under 100 ms (runs 100 ms, 100 ms, 100 ms)",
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
    expect(evaluatePage(page("bag page"), bag([100, 100, 100])).failures[0]).toMatch(/LCP minus TTFB: median 300 ms/);
  });

  it("allows the page and the font on a text-led page, and fails a render-blocking request", () => {
    const result = evaluatePage(page("fabric note"), three("/fabrics/ultra", { renderBlocking: [SCRIPT] }));
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs: median 3, budget 2 or fewer (runs 3, 3, 3)",
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs other than the page, the font: median 1, budget 0 (runs 1, 1, 1)",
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
      "lighthouse: FAIL bag page (/bags/aer-travel-pack-4-28l) requests LCP needs: median 4, budget 3 or fewer (runs 4, 4, 4)",
      "lighthouse: FAIL bag page (/bags/aer-travel-pack-4-28l) requests LCP needs other than the page, the font and the LCP image: median 1, budget 0 (runs 1, 1, 1)",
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
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs: median 3, budget 2 or fewer (runs 3, 3, 3)",
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs other than the page, the font: median 1, budget 0 (runs 1, 1, 1)",
    ]);
  });

  it("fails when a page has other than three runs", () => {
    const result = evaluatePage(page("listing"), three("/uhmwpe-backpacks").slice(0, 2));
    expect(result.failures).toEqual(["lighthouse: FAIL listing (/uhmwpe-backpacks): expected 3 runs, got 2"]);
  });
});

describe("baseUrlFromArgs", () => {
  it("measures the sealed build locally with no argument, and the origin of an https URL with --base-url", () => {
    expect(baseUrlFromArgs([])).toEqual({ ok: true, live: undefined });
    expect(baseUrlFromArgs(["--base-url", "https://carryjournal.com"])).toEqual({
      ok: true,
      live: "https://carryjournal.com",
    });
    expect(baseUrlFromArgs(["--base-url", "https://carryjournal.com/"])).toEqual({
      ok: true,
      live: "https://carryjournal.com",
    });
  });

  it.each([
    [["--base-url=https://carryjournal.com"]],
    [["--base-url"]],
    [["https://carryjournal.com"]],
    [["--base-url", "https://carryjournal.com", "--extra"]],
    [["--url", "https://carryjournal.com"]],
  ])("refuses %j with the usage line", (args) => {
    expect(baseUrlFromArgs(args)).toEqual({ ok: false, error: "usage: lighthouse.ts [--base-url https://<host>]" });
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
    const result = baseUrlFromArgs(["--base-url", value]);
    expect(result).toEqual({
      ok: false,
      error: `lighthouse: --base-url must be an https origin with no path, got ${JSON.stringify(value)}`,
    });
  });

  it("makes the command exit with 2, before it serves or measures anything, on a bad argument", () => {
    const cli = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
    const result = spawnSync("bun", [cli, "--base-url", "http://carryjournal.com"], { encoding: "utf8" });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("--base-url must be an https origin with no path");
    expect(result.stdout).toBe("");
  });
});
