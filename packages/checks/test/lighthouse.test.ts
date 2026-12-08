import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { headerNames, headerValues, REQUIRED_HEADERS } from "../../deploy/src/headers.ts";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import type { LighthousePage, LocalServer, PairedStage, Side } from "../src/lighthouse.ts";
import {
  answersOk,
  baseUrlFromArgs,
  chromeFlags,
  collectArgs,
  collectFailureLines,
  collectRuns,
  comparePage,
  confirmsSlower,
  evaluatePage,
  LIGHTHOUSE_CONFIG,
  LIGHTHOUSE_PAGES,
  lhciEnv,
  liveBuildProblems,
  loadBaseSite,
  loadedRequests,
  logTail,
  MAX_PAIRS,
  median,
  pageUnchangedFromBase,
  pairedLines,
  pairingPlan,
  parseLighthouseArgs,
  portIsFree,
  printable,
  readRun,
  receivedBodyProblems,
  redactUrls,
  representativeRun,
  runPairedStage,
  runsByPage,
  STAGE_1_DEADLINE_MS,
  safeUrl,
  settledVerdict,
  speedBudgetMode,
  startServer,
  stopServers,
  summaryText,
  tearDown,
  WITHHELD_PATH,
  waitForOk,
  warningAnnotation,
} from "../src/lighthouse.ts";
import { RECORDED_HEADERS, RESPONSE_BODIES_AUDIT } from "../src/lighthouse-audit.ts";
import lighthouseConfig, {
  BoundedRobotsTxt,
  fetchRobotsTxt,
  LIGHTHOUSE_DIR,
  LOAD_MAX_BYTES,
  NoSourceMaps,
  RESPONSE_MAX_BYTES,
  ROBOTS_TXT_MAX_BYTES,
  WITHOUT_WORKERS,
} from "../src/lighthouse-config.ts";
import type { LiveEncoding, RawResponse } from "../src/live-size.ts";
import { LIVE_FRESH_WINDOW_MS, LIVE_REQUEST_TIMEOUT_MS, LIVE_RETRY_DELAY_MS, liveClock } from "../src/live-size.ts";
import type { SiteSnapshot } from "../src/site-fingerprint.ts";
import { MAX_BASE_SITE_BYTES, serializeSiteSnapshot } from "../src/site-fingerprint.ts";

const ORIGIN = "http://127.0.0.1:8828";
const FONT = `${ORIGIN}/assets/archivo-latin-abc123.woff2`;
const SCRIPT = `${ORIGIN}/assets/controls-abc123.js`;
const SKETCH = `${ORIGIN}/drawings/sample/sketch/sample-sketch-side.svg`;
/** The earliest renderer request, in trace microseconds: `network-requests`' clock origin. */
const NETWORK_START_TS = 5_000_000_000;
/** The decoded body size every synthetic request reports unless it sets its own. */
const SIZE = 1000;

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
  /** The `network-requests` rows; `statusCode` is 200 and `resourceSize` is `SIZE` unless set. */
  requests?: {
    url: string;
    resourceType: string;
    networkRequestTime: number;
    statusCode?: number;
    resourceSize?: number;
    finished?: boolean;
  }[];
  renderBlocking?: string[];
  /** The LCP element's snippet; a paragraph unless set. */
  snippet?: string;
  mainDocumentUrl?: string;
  finalDisplayedUrl?: string;
  /** The response bodies the run received; each request's URL with `EMPTY_SHA256` unless set, with `SENT` unless set. */
  bodies?: (({ url: string; sha256: string } | { url: string; error: string }) & {
    headers?: Record<string, string[]>;
  })[];
  /** `configSettings.onlyCategories`; the gate's four unless set. */
  onlyCategories?: string[];
  /** The document responses and their headers; the page's own with `SENT` unless set. */
  documents?: { url: string; headers: Record<string, string[]> }[];
  /** The robots.txt Lighthouse scored; 200 with `ROBOTS_TXT` unless set. */
  robotsTxt?: { status: number | null; sha256: string | null };
}

/** The SHA-256 of an empty body, the synthetic default. */
const EMPTY_SHA256 = createHash("sha256").update("").digest("hex");
/** The robots.txt every synthetic built site holds and every synthetic run scored unless set. */
const ROBOTS_TXT = "User-agent: *\nAllow: /\n";
const ROBOTS_SHA256 = createHash("sha256").update(ROBOTS_TXT).digest("hex");
/** A `_headers` like the site's: X-Robots-Tag only on workers.dev hosts. */
const HEADERS = [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "https://:subdomain.workers.dev/*",
  "  X-Robots-Tag: noindex",
  "",
].join("\n");
/** The headers `HEADERS` has the server send a page on 127.0.0.1 or example.com, as the gatherer records them. */
const SENT = { "x-content-type-options": ["nosniff"] };
/** A font on another origin, which a run asked for and Chromium's egress rules refused. */
const FOREIGN_FONT = "https://fonts.example.com/font.woff2";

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
    configSettings: { onlyCategories: s.onlyCategories ?? ["performance", "accessibility", "best-practices", "seo"] },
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
        details: {
          items: requests.map((request) => ({ statusCode: 200, resourceSize: SIZE, ...request })),
          debugData: { type: "debugdata", networkStartTimeTs: NETWORK_START_TS },
        },
      },
      [RESPONSE_BODIES_AUDIT]: {
        details: {
          type: "debugdata",
          items: (s.bodies ?? requests.map((request) => ({ url: request.url, sha256: EMPTY_SHA256 }))).map((body) => ({
            headers: SENT,
            ...body,
          })),
          documents: s.documents ?? [{ url: `${ORIGIN}${path}`, headers: SENT }],
          robotsTxt: s.robotsTxt ?? { status: 200, sha256: ROBOTS_SHA256 },
        },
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
    const gate = { onlyCategories: ["performance", "accessibility", "best-practices", "seo"] };
    expect(() => readRun({ configSettings: gate, requestedUrl: ORIGIN, categories: {}, audits: {} })).toThrow(
      /audits.metrics/,
    );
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
    ).toThrow(/mainDocumentUrl is not the requested .*\/fabrics\/ultra: redirected off the measured page/);
    expect(() => readRun(lhr("/fabrics/ultra", { finalDisplayedUrl: other }))).toThrow(
      /finalDisplayedUrl is not the requested .*\/fabrics\/ultra: redirected off the measured page/,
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

describe("readRun on the run's config and response bodies", () => {
  it("refuses a run Lighthouse ran with other categories than the gate's four, as its default config would", () => {
    for (const onlyCategories of [
      ["performance", "accessibility", "best-practices", "seo", "agentic-browsing"],
      ["performance", "accessibility", "seo"],
    ]) {
      expect(() => readRun(lhr("/fabrics/ultra", { onlyCategories }))).toThrow(/not only performance/);
    }
    const unset = lhr("/fabrics/ultra") as { configSettings?: unknown };
    delete unset.configSettings;
    expect(() => readRun(unset)).toThrow(/configSettings/);
  });

  it("reads each response body's SHA-256, or why the run has none, with the response's recorded headers", () => {
    const sha256 = createHash("sha256").update("<svg/>").digest("hex");
    const corp = { "cross-origin-resource-policy": ["same-origin"] };
    const run = readRun(
      lhr("/fabrics/ultra", {
        bodies: [
          { url: FONT, sha256, headers: corp },
          { url: SCRIPT, error: "No resource with given identifier" },
        ],
      }),
    );
    expect(run.bodies).toEqual([
      { url: FONT, sha256, headers: corp },
      { url: SCRIPT, error: "No resource with given identifier", headers: SENT },
    ]);
  });

  it("refuses a response without its headers, or with one the gate's gatherer never records", () => {
    const sha256 = EMPTY_SHA256;
    const unheaded = [{ url: FONT, sha256, headers: undefined as unknown as Record<string, string[]> }];
    expect(() => readRun(lhr("/fabrics/ultra", { bodies: unheaded }))).toThrow(/item 0 headers/);
    const cookie = [{ url: FONT, sha256, headers: { "set-cookie": ["synthetic=fixture-marker"] } }];
    expect(() => readRun(lhr("/fabrics/ultra", { bodies: cookie }))).toThrow(
      /item 0 header set-cookie is not one the gate records/,
    );
    const page = `${ORIGIN}/fabrics/ultra`;
    const authorization = [{ url: page, headers: { ...SENT, authorization: ["Bearer synthetic"] } }];
    expect(() => readRun(lhr("/fabrics/ultra", { documents: authorization }))).toThrow(
      /document 0 header authorization is not one the gate records/,
    );
  });

  it("refuses a run without its response bodies, or with one it cannot read", () => {
    const missing = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
    delete missing.audits[RESPONSE_BODIES_AUDIT];
    expect(() => readRun(missing)).toThrow(new RegExp(RESPONSE_BODIES_AUDIT));
    const errored = lhr("/fabrics/ultra") as { audits: Record<string, Record<string, unknown>> };
    (errored.audits[RESPONSE_BODIES_AUDIT] as Record<string, unknown>).errorMessage =
      "Required CarryResponseBodies gatherer did not run";
    expect(() => readRun(errored)).toThrow(/reported an error/);
    for (const body of [{ url: FONT }, { url: FONT, sha256: "abc" }, { sha256: EMPTY_SHA256 }]) {
      expect(() => readRun(lhr("/fabrics/ultra", { bodies: [body as { url: string; sha256: string }] }))).toThrow(
        new RegExp(`${RESPONSE_BODIES_AUDIT} item 0`),
      );
    }
  });

  it("reads each document's headers and the robots.txt the SEO score read", () => {
    const page = `${ORIGIN}/fabrics/ultra`;
    const headers = { "x-robots-tag": ["noindex", "nofollow"], "strict-transport-security": ["max-age=1"] };
    const run = readRun(
      lhr("/fabrics/ultra", { documents: [{ url: page, headers }], robotsTxt: { status: 404, sha256: null } }),
    );
    expect(run.documents).toEqual([{ url: page, headers }]);
    expect(run.robotsTxt).toEqual({ status: 404, sha256: null });
    expect(readRun(lhr("/fabrics/ultra", { robotsTxt: { status: null, sha256: null } })).robotsTxt.status).toBeNull();
  });

  it("refuses a run without the page's document response or the robots.txt it scored", () => {
    expect(() => readRun(lhr("/fabrics/ultra", { documents: [] }))).toThrow(/no document response for/);
    expect(() => readRun(lhr("/fabrics/ultra", { documents: [{ url: `${ORIGIN}/fabrics`, headers: SENT }] }))).toThrow(
      /no document response for/,
    );
    const noRobots = lhr("/fabrics/ultra") as { audits: Record<string, { details: Record<string, unknown> }> };
    delete (noRobots.audits[RESPONSE_BODIES_AUDIT] as { details: Record<string, unknown> }).details.robotsTxt;
    expect(() => readRun(noRobots)).toThrow(/robotsTxt/);
    const badTag = [{ url: `${ORIGIN}/fabrics/ultra`, headers: { "x-robots-tag": [1] as unknown as string[] } }];
    expect(() => readRun(lhr("/fabrics/ultra", { documents: badTag }))).toThrow(/x-robots-tag 0/);
    const badHeaders = [
      { url: `${ORIGIN}/fabrics/ultra`, headers: ["nosniff"] as unknown as Record<string, string[]> },
    ];
    expect(() => readRun(lhr("/fabrics/ultra", { documents: badHeaders }))).toThrow(/document 0 headers/);
    // Recorded lower case, so a name in another case was not recorded by the gate's gatherer.
    const upper = [{ url: `${ORIGIN}/fabrics/ultra`, headers: { "X-Robots-Tag": ["noindex"] } }];
    expect(() => readRun(lhr("/fabrics/ultra", { documents: upper }))).toThrow(/not lower case/);
    expect(() =>
      readRun(lhr("/fabrics/ultra", { robotsTxt: { status: 200, sha256: 7 as unknown as string } })),
    ).toThrow(/robotsTxt sha256/);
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

describe("runsByPage", () => {
  /** A run of `path` collected at `fetchTime`, with its own first paint, time to interactive and server response. */
  const report = (name: string, fetchTime: string, fcp: number, tti: number, serverResponse: number) => ({
    name,
    lhr: { ...(lhr("/fabrics/ultra", { fcp, tti, serverResponse }) as object), fetchTime },
  });
  // Runs 1 and 2 tie as the nearest the median; run 1 has a 99 ms server response, run 2 a 101 ms one.
  const first = report("lhr-3000.json", "2026-12-03T10:00:00.000Z", 900, 1200, 99);
  const second = report("lhr-2000.json", "2026-12-03T10:00:10.000Z", 900, 1200, 101);
  const third = report("lhr-1000.json", "2026-12-03T10:00:20.000Z", 1500, 1900, 50);

  it("orders each page's runs by collection time, so a tie on the representative run never depends on file order", () => {
    for (const reports of [
      [first, second, third],
      [third, second, first],
      [second, third, first],
    ]) {
      const runs = runsByPage(reports).get(`${ORIGIN}/fabrics/ultra`) ?? [];
      expect(runs.map((run) => run.serverResponse)).toEqual([99, 101, 50]);
      expect(representativeRun(runs)).toBe(0);
      expect(evaluatePage(page("fabric note"), runs).ok).toBe(true);
    }
  });

  it("orders runs collected at the same time by file name, and refuses a report without a time or a URL", () => {
    const same = "2026-12-03T10:00:00.000Z";
    const runs = runsByPage([
      report("lhr-b.json", same, 900, 1200, 101),
      report("lhr-a.json", same, 900, 1200, 99),
    ]).get(`${ORIGIN}/fabrics/ultra`);
    expect(runs?.map((run) => run.serverResponse)).toEqual([99, 101]);
    expect(() => runsByPage([{ name: "lhr-x.json", lhr: lhr("/fabrics/ultra") }])).toThrow(
      "lhr-x.json has no fetchTime",
    );
    const noUrl = { ...(first.lhr as object), requestedUrl: 1 };
    expect(() => runsByPage([{ name: "lhr-y.json", lhr: noUrl }])).toThrow("lhr-y.json has no requested URL");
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

  it("allows only the page's own document: an eager iframe's document before LCP cannot take the font's place", () => {
    // A text-led page with no early font: the page and the iframe fit the two-request limit, so only the main
    // document rule catches it.
    const requests = [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
      { url: `${ORIGIN}/embed`, resourceType: "Document", networkRequestTime: 10 },
      { url: SCRIPT, resourceType: "Script", networkRequestTime: 14 },
    ];
    const result = evaluatePage(page("fabric note"), three("/fabrics/ultra", { requests }));
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs other than the page, the font: 1 on representative run 1, budget 0 (runs 1, 1, 1)",
    ]);
    // The control: the same page without the iframe passes.
    const alone = evaluatePage(
      page("fabric note"),
      three("/fabrics/ultra", { requests: requests.filter((r) => r.url !== `${ORIGIN}/embed`) }),
    );
    expect(alone.failures).toEqual([]);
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
  const BAD_BASE_URL = "lighthouse: --base-url must be an https origin with no credentials, path, query, or fragment";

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
  ])("refuses --base-url %s: only an https origin with no credentials, path, query or fragment", (value) => {
    const result = baseUrlFromArgs(["--base-url", value, "--built", BUILT]);
    expect(result).toEqual({ ok: false, error: BAD_BASE_URL });
  });

  it("never repeats a refused --base-url, so credentials or a token in it stay out of the logs", () => {
    for (const value of [
      "https://user:s3cr3t@example.com",
      "https://carryjournal.com/?token=xyz",
      "http://user:s3cr3t@example.com/bags?token=xyz#s3cr3t",
    ]) {
      const result = baseUrlFromArgs(["--base-url", value, "--built", BUILT]);
      expect(result.ok).toBe(false);
      const error = result.ok ? "" : result.error;
      for (const secret of ["s3cr3t", "token", "xyz", "user"]) expect(error).not.toContain(secret);
    }
  });

  it("makes the command exit with 2, before it serves, measures or loads Playwright, on a bad argument", () => {
    const cli = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
    // Loading Playwright took this test past its deadline on a cold CI runner (#52), so a load fails the command.
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-no-playwright-"));
    const noPlaywright = join(dir, "no-playwright.ts");
    writeFileSync(
      noPlaywright,
      `import { plugin } from "bun";
plugin({
  name: "no-playwright",
  setup(build) {
    build.onLoad({ filter: /[\\\\/]node_modules[\\\\/](@playwright[\\\\/]test|playwright(-core)?)[\\\\/]/ }, () => {
      throw new Error("lighthouse.ts loaded Playwright before it checked its arguments");
    });
  },
});
`,
    );
    const run = (args: string[]) => spawnSync("bun", ["--preload", noPlaywright, cli, ...args], { encoding: "utf8" });
    try {
      const probe = spawnSync("bun", ["--preload", noPlaywright, "-e", 'await import("@playwright/test")'], {
        encoding: "utf8",
      });
      expect(probe.status, "the preload must refuse Playwright, or this test proves nothing").not.toBe(0);
      expect(probe.stderr).toContain("loaded Playwright before it checked its arguments");
      const bad = run(["--base-url", "http://carryjournal.com", "--built", BUILT]);
      expect(bad.status).toBe(2);
      expect(bad.stderr).toBe(`${BAD_BASE_URL}\n`);
      expect(bad.stdout).toBe("");
      const secret = run(["--base-url", "https://user:s3cr3t@example.com/?token=xyz", "--built", BUILT]);
      expect(secret.status).toBe(2);
      expect(secret.stderr).toBe(`${BAD_BASE_URL}\n`);
      expect(`${secret.stdout}${secret.stderr}`).not.toMatch(/s3cr3t|token|xyz/);
      const unbuilt = run(["--base-url", "https://carryjournal.com"]);
      expect(unbuilt.status).toBe(2);
      expect(unbuilt.stderr).toContain("usage: lighthouse.ts");
      expect(unbuilt.stdout).toBe("");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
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

  it("stops at once when interrupted, sending no further probe and passing nothing", async () => {
    const stop = new AbortController();
    const asked: string[] = [];
    const interrupting = async (url: string): Promise<RawResponse> => {
      asked.push(url);
      // Ctrl-C arrives while this probe is in flight, which then fails as `rawFetch` fails it: with the reason.
      stop.abort(new Error("stopped by SIGINT"));
      throw stop.signal.reason;
    };
    await expect(liveBuildProblems(builtSite(), LIVE, interrupting, [], stop.signal)).rejects.toThrow(
      "stopped by SIGINT",
    );
    expect(asked).toEqual([`${LIVE}${LIGHTHOUSE_PAGES[0]?.path}`]);
    // A probe that succeeds just as the interrupt lands still ends the check, before the next probe.
    const late = new AbortController();
    const lateAsked: string[] = [];
    const succeeding = async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      lateAsked.push(url);
      late.abort(new Error("stopped by SIGTERM"));
      return served()(url, encoding);
    };
    await expect(liveBuildProblems(builtSite(), LIVE, succeeding, [], late.signal)).rejects.toThrow(
      "stopped by SIGTERM",
    );
    expect(lateAsked).toHaveLength(1);
    const already = new AbortController();
    already.abort(new Error("stopped by SIGINT"));
    const none: string[] = [];
    await expect(
      liveBuildProblems(builtSite(), LIVE, servedFrom(builtSite(), {}, none), [], already.signal),
    ).rejects.toThrow("stopped by SIGINT");
    expect(none).toEqual([]);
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
    expect((await liveBuildProblems(empty, LIVE, served()))[0]).toBe(
      `lighthouse: ${LIVE}/uhmwpe-backpacks is not a file of the built site (no uhmwpe-backpacks.html), so it cannot be this build's`,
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
    expect(await liveBuildProblems(plain, LIVE, loaded, [{ url: `${LIVE}${DRAWING}` }])).toEqual([
      `lighthouse: ${LIVE}${DRAWING} is not the built file ${DRAWING.slice(1)}`,
    ]);
  });

  it("passes when the pages and every file Lighthouse loaded are this build's, asking for each path once", async () => {
    const dir = builtSiteWithDrawing();
    writeFileSync(join(dir, "favicon.svg"), "<svg/>");
    const asked: string[] = [];
    // A fragment is never sent, so it names the same file; a query string would not (see below).
    const loaded = [
      `${LIVE}/uhmwpe-backpacks`,
      `${LIVE}${DRAWING}`,
      `${LIVE}${DRAWING}#side`,
      `${LIVE}/favicon.svg`,
      "https://elsewhere.example.com/font.woff2",
      "data:image/svg+xml,<svg/>",
    ].map((url) => ({ url }));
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
    const problems = await liveBuildProblems(
      dir,
      LIVE,
      servedFrom(dir, {}, asked),
      [
        `${LIVE}/drawings/gone.svg`,
        `${LIVE}/drawings/..%2F..%2Fsecret.txt`,
        `${LIVE}/drawings/%2e%2e%5csecret.txt`,
        `${LIVE}/fabrics/`,
      ].map((url) => ({ url })),
    );
    // None of these paths is the build's, so none is named: the measured site chose them.
    expect(problems).toEqual([
      `lighthouse: ${LIVE}${WITHHELD_PATH} is not a file of the built site, so it cannot be this build's`,
      `lighthouse: ${LIVE}${WITHHELD_PATH} is not a path inside the built site, so it cannot be this build's`,
      `lighthouse: ${LIVE}${WITHHELD_PATH} is not a path inside the built site, so it cannot be this build's`,
      `lighthouse: ${LIVE}${WITHHELD_PATH} ends in a slash, which the edge redirects rather than serves, so it cannot be this build's`,
    ]);
    expect(problems.join("\n")).not.toMatch(/gone|secret|fabrics/);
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

  describe("waiting for the new files before the runs", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const STALE = "<svg/>";
    const notBuilt = `lighthouse: ${LIVE}${DRAWING} is not the built file ${DRAWING.slice(1)}`;
    /** Serves the build at `dir`, but the drawing as `stale` gives it until `freshAfterMs` from now. */
    function staleUntil(
      dir: string,
      freshAfterMs: number,
      asked: string[],
      stale = servedFrom(dir, { [DRAWING]: STALE }),
    ) {
      const start = performance.now();
      const fresh = servedFrom(dir);
      return async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
        asked.push(url);
        return url.endsWith(DRAWING) && performance.now() - start < freshAfterMs
          ? stale(url, encoding)
          : fresh(url, encoding);
      };
    }
    const drawings = (asked: string[]): number => asked.filter((url) => url.endsWith(DRAWING)).length;

    it("passes once an edge that served the old drawing serves the new one, asking again for that file only", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const start = performance.now();
      const fetch = staleUntil(dir, 2 * LIVE_RETRY_DELAY_MS, asked);
      const result = liveBuildProblems(dir, LIVE, fetch, [], undefined, liveClock);
      await vi.runAllTimersAsync();
      expect(await result).toEqual([]);
      expect(performance.now() - start).toBe(2 * LIVE_RETRY_DELAY_MS);
      expect(drawings(asked)).toBe(3);
      expect(asked).toHaveLength(LIGHTHOUSE_PAGES.length + 3);
    });

    it("waits for a new file an edge does not have yet (a 404)", async () => {
      const dir = builtSiteWithDrawing();
      const missing = async (): Promise<RawResponse> => ({
        status: 404,
        contentEncoding: undefined,
        bytes: 0,
        sha256: undefined,
      });
      const fetch = staleUntil(dir, LIVE_RETRY_DELAY_MS, [], missing);
      const result = liveBuildProblems(dir, LIVE, fetch, [], undefined, liveClock);
      await vi.runAllTimersAsync();
      expect(await result).toEqual([]);
    });

    it("fails with the same line when the old drawing is served to the end of the window", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const start = performance.now();
      const fetch = staleUntil(dir, Number.POSITIVE_INFINITY, asked);
      const result = liveBuildProblems(dir, LIVE, fetch, [], undefined, liveClock);
      await vi.runAllTimersAsync();
      expect(await result).toEqual([notBuilt]);
      expect(performance.now() - start).toBe(LIVE_FRESH_WINDOW_MS - LIVE_RETRY_DELAY_MS);
      expect(drawings(asked)).toBe(LIVE_FRESH_WINDOW_MS / LIVE_RETRY_DELAY_MS);
    });

    /** Every file stale, each reply taking `replyMs`; resolves to the URLs asked for, the problems and the time spent. */
    async function allStale(replyMs: number): Promise<{ asked: string[]; problems: string[]; spent: number }> {
      const asked: string[] = [];
      const start = performance.now();
      const old = async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
        asked.push(url);
        await new Promise((done) => setTimeout(done, replyMs));
        return { status: 200, contentEncoding: encoding, bytes: 3, sha256: hash("old") };
      };
      const result = liveBuildProblems(builtSiteWithDrawing(), LIVE, old, [], undefined, liveClock);
      await vi.runAllTimersAsync();
      return { asked, problems: await result, spent: performance.now() - start };
    }

    it("starts no repeat request after the window, however many files are stale, and names each file once", async () => {
      const { asked, problems, spent } = await allStale(LIVE_REQUEST_TIMEOUT_MS);
      const files = new Set(asked).size;
      expect(files).toBe(LIGHTHOUSE_PAGES.length + 1);
      expect(asked.length).toBeGreaterThan(files);
      expect(new Set(problems).size).toBe(files);
      expect(problems).toHaveLength(files);
      expect(spent).toBeLessThanOrEqual(LIVE_FRESH_WINDOW_MS + LIVE_REQUEST_TIMEOUT_MS);
    });

    it("adds nothing to a first round that already took the whole window", async () => {
      const files = LIGHTHOUSE_PAGES.length + 1;
      const { asked, problems, spent } = await allStale(LIVE_FRESH_WINDOW_MS / files);
      expect(asked).toHaveLength(files);
      expect(problems).toHaveLength(files);
      expect(spent).toBe(LIVE_FRESH_WINDOW_MS);
    });

    it("fits the workflow step: the window, its last request and the runs", () => {
      const workflow = readFileSync(new URL("../../../.github/workflows/deploy-public.yml", import.meta.url), "utf8");
      const step = /timeout-minutes:\s*(\d+)\s*\n\s*run: bun run lighthouse /.exec(workflow);
      expect(step, "the live Lighthouse step and its timeout-minutes").not.toBeNull();
      // The longest of 25 deploys' steps up to 7 Dec 2026, which had no wait, took 161 s.
      const withoutWait = 200_000;
      expect(LIVE_FRESH_WINDOW_MS + LIVE_REQUEST_TIMEOUT_MS + withoutWait).toBeLessThan(Number(step?.[1]) * 60_000);
    });

    it("does not delay a site that already serves the build", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const result = await liveBuildProblems(dir, LIVE, servedFrom(dir, {}, asked), [], undefined, liveClock);
      expect(result).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
      expect(asked).toHaveLength(LIGHTHOUSE_PAGES.length + 1);
    });

    it("fails at once on a drawing that differs after the runs, where no clock is given", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const fetch = staleUntil(dir, LIVE_RETRY_DELAY_MS, asked);
      expect(await liveBuildProblems(dir, LIVE, fetch, [{ url: `${LIVE}${DRAWING}` }])).toEqual([notBuilt]);
      expect(vi.getTimerCount()).toBe(0);
      expect(drawings(asked)).toBe(1);
    });

    it.each([0, LIGHTHOUSE_PAGES.length - 1])(
      "does not wait when page %i failed for a reason waiting cannot mend, and names the stale file too",
      async (index) => {
        const dir = builtSiteWithDrawing();
        const asked: string[] = [];
        const stale = staleUntil(dir, Number.POSITIVE_INFINITY, asked);
        const broken = `${LIVE}${LIGHTHOUSE_PAGES[index]?.path}`;
        const fetch = async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
          if (url === broken) throw new Error("connection refused");
          return stale(url, encoding);
        };
        const problems = await liveBuildProblems(dir, LIVE, fetch, [], undefined, liveClock);
        expect(new Set(problems)).toEqual(
          new Set([`lighthouse: ${broken} could not be fetched: connection refused`, notBuilt]),
        );
        expect(problems).toHaveLength(2);
        expect(drawings(asked)).toBe(1);
      },
    );

    it("stops during the pause when interrupted, asking for nothing more", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const stop = new AbortController();
      const fetch = staleUntil(dir, Number.POSITIVE_INFINITY, asked);
      const result = liveBuildProblems(dir, LIVE, fetch, [], stop.signal, liveClock);
      const rejected = expect(result).rejects.toThrow("stopped by SIGINT");
      await vi.advanceTimersByTimeAsync(LIVE_RETRY_DELAY_MS / 2);
      expect(drawings(asked)).toBe(1);
      stop.abort(new Error("stopped by SIGINT"));
      await rejected;
      expect(vi.getTimerCount()).toBe(0);
      expect(drawings(asked)).toBe(1);
    });
  });
});

describe("liveBuildProblems on what the runs loaded", () => {
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  const hash = (text: string): string => createHash("sha256").update(text).digest("hex");
  const listing = page("listing").path;
  /** The listing's deferred controls script: the page imports it after its largest paint. */
  const CONTROLS = "/assets/controls-abcd1234.js";
  const controlsBody = "export const controls = 1;";
  /** A built site of the three measured pages and the controls script. */
  function built(): string {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-loaded-"));
    folders.push(dir);
    for (const p of LIGHTHOUSE_PAGES) {
      const file = join(dir, `${p.path.slice(1)}.html`);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `<!doctype html><title>${p.name}</title>`);
    }
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, CONTROLS.slice(1)), controlsBody);
    return dir;
  }
  /**
   * A run of the listing at `ORIGIN` as `readRun` reads it: the document, then the controls script 240 ms after the
   * largest paint, each with its built size unless `controls` says otherwise.
   */
  function listingRun(dir: string, controls: { url?: string; statusCode?: number; resourceSize?: number } = {}) {
    const run = readRun(
      lhr(listing, {
        requests: [
          {
            url: `${ORIGIN}${listing}`,
            resourceType: "Document",
            networkRequestTime: 0,
            resourceSize: statSync(join(dir, `${listing.slice(1)}.html`)).size,
          },
          {
            url: `${ORIGIN}${CONTROLS}`,
            resourceType: "Script",
            networkRequestTime: 300,
            resourceSize: statSync(join(dir, CONTROLS.slice(1))).size,
            ...controls,
          },
        ],
      }),
    );
    expect(run.startedBeforeLcp.map((request) => request.resourceType)).toEqual(["Document"]);
    return run;
  }
  /**
   * A live origin serving the built site at `dir` by exact URL, query string and all: `bodies` replaces a URL's
   * body, and a URL with neither answers 404. Records every URL asked for in `asked`.
   */
  function origin(dir: string, bodies: Record<string, string> = {}, asked: string[] = []) {
    return async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      asked.push(url);
      const path = new URL(url).pathname;
      let body = bodies[url.slice(ORIGIN.length)];
      for (const file of [path.slice(1), `${path.slice(1)}.html`]) {
        if (body !== undefined || new URL(url).search !== "") break;
        try {
          body = readFileSync(join(dir, file), "utf8");
        } catch {
          // Try the page's .html.
        }
      }
      if (body === undefined) return { status: 404, contentEncoding: undefined, bytes: 0, sha256: hash("") };
      return { status: 200, contentEncoding: encoding, bytes: body.length, sha256: hash(body) };
    };
  }

  it("passes a clean build, checking the controls script a run requested after its largest paint", async () => {
    const dir = built();
    const asked: string[] = [];
    const runs = [listingRun(dir), listingRun(dir), listingRun(dir)];
    expect(await liveBuildProblems(dir, ORIGIN, origin(dir, {}, asked), loadedRequests(runs))).toEqual([]);
    expect(asked.filter((url) => url === `${ORIGIN}${CONTROLS}`)).toHaveLength(1);
  });

  it("fails when the controls script a run requested after its largest paint is not this build's", async () => {
    const dir = built();
    // A newer release's script, the same length as the built one.
    const newer = origin(dir, { [CONTROLS]: "export const controls = 2;" });
    expect(await liveBuildProblems(dir, ORIGIN, newer, loadedRequests([listingRun(dir)]))).toEqual([
      `lighthouse: ${ORIGIN}${CONTROLS} is not the built file assets/controls-abcd1234.js`,
    ]);
  });

  it("fails a same-origin file a run requested with a query string, whatever the bare path serves", async () => {
    const dir = built();
    const asked: string[] = [];
    // `?v=old` selects other bytes on this origin; the bare path is the built file.
    const live = origin(dir, { [`${CONTROLS}?v=old`]: "export const old = 1;" }, asked);
    for (const query of ["?v=old", "?"]) {
      const run = listingRun(dir, { url: `${ORIGIN}${CONTROLS}${query}` });
      const problems = await liveBuildProblems(dir, ORIGIN, live, loadedRequests([run]));
      expect(problems).toEqual([
        `lighthouse: ${ORIGIN}${CONTROLS} carries a query string, which no file of this build is served under, so it cannot be this build's`,
      ]);
      expect(problems.join("\n")).not.toContain("v=old");
    }
    expect(asked.some((url) => url.includes("?"))).toBe(false);
  });

  it("fails a same-origin file that did not answer a run 200, though the live site answers 200 now", async () => {
    const dir = built();
    for (const statusCode of [404, -1]) {
      const run = listingRun(dir, { statusCode });
      expect(await liveBuildProblems(dir, ORIGIN, origin(dir), loadedRequests([run, run]))).toEqual([
        `lighthouse: ${ORIGIN}${CONTROLS} answered a run HTTP ${statusCode}, not 200`,
      ]);
    }
  });

  it("fails a same-origin file a run loaded at another size than its built file, though the live one matches now", async () => {
    const dir = built();
    const run = listingRun(dir, { resourceSize: controlsBody.length + 1 });
    expect(await liveBuildProblems(dir, ORIGIN, origin(dir), loadedRequests([run]))).toEqual([
      `lighthouse: a run loaded ${ORIGIN}${CONTROLS} as ${controlsBody.length + 1} bytes, not the ${controlsBody.length} of the built file assets/controls-abcd1234.js`,
    ]);
  });

  it("fails a built page that names a same-origin file with a query string", async () => {
    const dir = built();
    writeFileSync(join(dir, `${listing.slice(1)}.html`), `<!doctype html><script src="${CONTROLS}?v=1"></script>`);
    expect(await liveBuildProblems(dir, ORIGIN, origin(dir))).toEqual([
      `lighthouse: ${ORIGIN}${CONTROLS} carries a query string, which no file of this build is served under, so it cannot be this build's`,
    ]);
  });
});

describe("receivedBodyProblems", () => {
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  const hash = (text: string): string => createHash("sha256").update(text).digest("hex");
  const bag = page("bag page").path;
  const DRAWING = "/drawings/tp4/sketch/tp4-sketch-side.svg";
  const drawingBody = '<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>';
  /** One coordinate digit off: the same length as `drawingBody`, other bytes. */
  const driftedBody = '<svg viewBox="0 0 10 10"><path d="M0 0h19"/></svg>';
  const CONTROLS = "/assets/controls-abcd1234.js";
  const controlsBody = "export const controls = 1;";
  /** A built site of the three measured pages, the bag page showing the drawing, and the controls script. */
  function built(): string {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-bodies-"));
    folders.push(dir);
    for (const p of LIGHTHOUSE_PAGES) {
      const file = join(dir, `${p.path.slice(1)}.html`);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(
        file,
        p.path === bag ? `<!doctype html><img src="${DRAWING}">` : `<!doctype html><title>${p.name}</title>`,
      );
    }
    mkdirSync(join(dir, "drawings", "tp4", "sketch"), { recursive: true });
    writeFileSync(join(dir, DRAWING.slice(1)), drawingBody);
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, CONTROLS.slice(1)), controlsBody);
    writeFileSync(join(dir, "robots.txt"), ROBOTS_TXT);
    writeFileSync(join(dir, "_headers"), HEADERS);
    return dir;
  }
  const fileBody = (dir: string, path: string): string =>
    readFileSync(
      join(dir, LIGHTHOUSE_PAGES.some((p) => p.path === path) ? `${path.slice(1)}.html` : path.slice(1)),
      "utf8",
    );
  /** The headers the built `_headers` at `dir` has the asset server send with `url`, as the gatherer records them. */
  function served(dir: string, url: string): Record<string, string[]> {
    const text = readFileSync(join(dir, "_headers"), "utf8");
    return Object.fromEntries(
      headerNames(text).flatMap((name) => {
        if (!(RECORDED_HEADERS as readonly string[]).includes(name)) return [];
        const values = headerValues(text, url, name);
        return values.length === 0 ? [] : [[name, values]];
      }),
    );
  }
  /**
   * A run of the bag page: the document, the drawing as its largest paint, the controls script after it, and a
   * font on another origin that Chromium's egress rules refused (no response); each row with its built file's status
   * and size, and the body Chromium received as the built file unless `bodies` replaces it (a string: that body;
   * undefined: none kept), with the headers the built `_headers` sends.
   */
  function bagRun(dir: string, bodies: Record<string, string | { error: string } | undefined> = {}) {
    const rows = [
      { path: bag, resourceType: "Document", networkRequestTime: 0 },
      { path: DRAWING, resourceType: "Image", networkRequestTime: 20 },
      { path: CONTROLS, resourceType: "Script", networkRequestTime: 300 },
    ];
    const received = rows.flatMap(({ path }) => {
      const body = path in bodies ? bodies[path] : fileBody(dir, path);
      if (body === undefined) return [];
      const url = `${ORIGIN}${path}`;
      const headers = served(dir, url);
      return [typeof body === "string" ? { url, headers, sha256: hash(body) } : { url, headers, error: body.error }];
    });
    return readRun(
      lhr(bag, {
        snippet: `<img src="${DRAWING}">`,
        requests: [
          ...rows.map(({ path, ...row }) => ({
            url: `${ORIGIN}${path}`,
            ...row,
            resourceSize: Buffer.byteLength(fileBody(dir, path)),
          })),
          { url: FOREIGN_FONT, resourceType: "Font", networkRequestTime: 12, statusCode: -1, resourceSize: 0 },
        ],
        bodies: received,
      }),
    );
  }
  /** The origin answering every probe with the built file, as it does before and after the runs. */
  const probes =
    (dir: string) =>
    async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      const body = fileBody(dir, new URL(url).pathname);
      return { status: 200, contentEncoding: encoding, bytes: body.length, sha256: hash(body) };
    };

  it("passes when every same-origin body each run received is its built file's, byte for byte", () => {
    const dir = built();
    expect(receivedBodyProblems(dir, ORIGIN, [bagRun(dir), bagRun(dir), bagRun(dir)])).toEqual([]);
  });

  it("fails a drawing a run received one digit off, at the built size, though the probes before and after match", async () => {
    const dir = built();
    expect(driftedBody.length).toBe(drawingBody.length);
    const runs = [bagRun(dir), bagRun(dir, { [DRAWING]: driftedBody }), bagRun(dir)];
    // The live site's checks see the built file before and after, and the built size in every run.
    expect(await liveBuildProblems(dir, ORIGIN, probes(dir), loadedRequests(runs))).toEqual([]);
    expect(receivedBodyProblems(dir, ORIGIN, runs)).toEqual([
      `lighthouse: a run received ${ORIGIN}${DRAWING} with a body that is not the built file ${DRAWING.slice(1)}`,
    ]);
  });

  it("fails the page or the controls script a run received as another build's", () => {
    const dir = built();
    const runs = [bagRun(dir, { [bag]: "<!doctype html><img src=x>", [CONTROLS]: "export const controls = 2;" })];
    expect(receivedBodyProblems(dir, ORIGIN, runs)).toEqual([
      `lighthouse: a run received ${ORIGIN}${bag} with a body that is not the built file ${bag.slice(1)}.html`,
      `lighthouse: a run received ${ORIGIN}${CONTROLS} with a body that is not the built file ${CONTROLS.slice(1)}`,
    ]);
  });

  it("fails a same-origin request whose body the run did not keep or could not read: unverified is not verified", () => {
    const dir = built();
    expect(receivedBodyProblems(dir, ORIGIN, [bagRun(dir, { [DRAWING]: undefined })])).toEqual([
      `lighthouse: a run kept no response body for ${ORIGIN}${DRAWING}, so it cannot be verified as the built file ${DRAWING.slice(1)}`,
    ]);
    const unread = bagRun(dir, { [CONTROLS]: { error: "No resource with given identifier found" } });
    expect(receivedBodyProblems(dir, ORIGIN, [bagRun(dir), unread])).toEqual([
      `lighthouse: a run's response body for ${ORIGIN}${CONTROLS} could not be read (No resource with given identifier found), so it cannot be verified as the built file ${CONTROLS.slice(1)}`,
    ]);
  });

  it("checks a body only the gatherer saw, and refuses a same-origin body the build has no file for", () => {
    const dir = built();
    const run = bagRun(dir);
    run.bodies.push({ url: `${ORIGIN}/favicon.svg`, sha256: hash("<svg/>"), headers: SENT });
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([
      `lighthouse: ${ORIGIN}${WITHHELD_PATH} is not a file of the built site, so it cannot be this build's`,
    ]);
    writeFileSync(join(dir, "favicon.svg"), "<svg/>");
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([]);
    run.bodies.push({ url: `${ORIGIN}/favicon.svg`, sha256: hash("<svg></svg>"), headers: SENT });
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([
      `lighthouse: a run received ${ORIGIN}/favicon.svg with a body that is not the built file favicon.svg`,
    ]);
  });

  it("passes a run whose SEO score read the built robots.txt and the X-Robots-Tag the built _headers sends", () => {
    const dir = built();
    const run = bagRun(dir);
    expect(run.robotsTxt).toEqual({ status: 200, sha256: hash(ROBOTS_TXT) });
    expect(run.documents).toEqual([{ url: `${ORIGIN}${bag}`, headers: SENT }]);
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([]);
    // A rule for the page's path sends the header, and the run carried it, spaced otherwise around its commas.
    writeFileSync(join(dir, "_headers"), `${HEADERS}/bags/*\n  X-Robots-Tag: noarchive, nosnippet\n`);
    run.documents = [{ url: `${ORIGIN}${bag}`, headers: { ...SENT, "x-robots-tag": ["noarchive ,\tnosnippet"] } }];
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([]);
  });

  it("fails an X-Robots-Tag whose directives or lines came in another order, as a crawler's prefix scopes them", () => {
    const dir = built();
    writeFileSync(join(dir, "_headers"), `${HEADERS}/bags/*\n  X-Robots-Tag: noindex, ExampleBot: nosnippet\n`);
    const changed = `lighthouse: a run received ${ORIGIN}${bag} with an X-Robots-Tag value other than the built _headers sends, so its SEO score is not this build's`;
    const carried = (values: string[]) => {
      const run = bagRun(dir);
      run.documents = [{ url: `${ORIGIN}${bag}`, headers: { ...SENT, "x-robots-tag": values } }];
      return receivedBodyProblems(dir, ORIGIN, [run]);
    };
    expect(carried(["noindex, ExampleBot: nosnippet"])).toEqual([]);
    // Every crawler but ExampleBot may index the page.
    expect(carried(["ExampleBot: nosnippet, noindex"])).toEqual([changed]);
    // Two lines: Lighthouse reads `noindex` on its own line as every crawler's.
    expect(carried(["ExampleBot: nosnippet", "noindex"])).toEqual([changed]);
    expect(carried(["noindex", "ExampleBot: nosnippet"])).toEqual([changed]);
  });

  it("passes the one comma-joined X-Robots-Tag the asset server sends for two matching rules, and only that", () => {
    const dir = built();
    writeFileSync(
      join(dir, "_headers"),
      `${HEADERS}/bags/*\n  X-Robots-Tag: noarchive\n/bags/aer-*\n  X-Robots-Tag: ExampleBot: nosnippet\n`,
    );
    const changed = `lighthouse: a run received ${ORIGIN}${bag} with an X-Robots-Tag value other than the built _headers sends, so its SEO score is not this build's`;
    const carried = (values: string[]) => {
      const run = bagRun(dir);
      run.documents = [{ url: `${ORIGIN}${bag}`, headers: { ...SENT, "x-robots-tag": values } }];
      return receivedBodyProblems(dir, ORIGIN, [run]);
    };
    expect(carried(["noarchive, ExampleBot: nosnippet"])).toEqual([]);
    // Two fields: Lighthouse reads `noarchive` on its own line, not scoped as the joined one is.
    expect(carried(["noarchive", "ExampleBot: nosnippet"])).toEqual([changed]);
    expect(carried(["ExampleBot: nosnippet, noarchive"])).toEqual([changed]);
    expect(carried(["noarchive, ExampleBot: nosnippet", "noindex"])).toEqual([changed]);
    expect(carried(["noarchive"])).toEqual([changed]);
  });

  it("fails a run whose SEO score read a robots.txt other than the built one, or one that did not answer 200", () => {
    const dir = built();
    const changed = bagRun(dir);
    changed.robotsTxt = { status: 200, sha256: hash("User-agent: *\nDisallow: /\n") };
    expect(receivedBodyProblems(dir, ORIGIN, [bagRun(dir), changed])).toEqual([
      "lighthouse: a run's SEO score read a robots.txt that is not the built file robots.txt",
    ]);
    const missing = bagRun(dir);
    missing.robotsTxt = { status: 404, sha256: hash("not found") };
    const unfetched = bagRun(dir);
    unfetched.robotsTxt = { status: null, sha256: null };
    expect(receivedBodyProblems(dir, ORIGIN, [missing, unfetched])).toEqual([
      "lighthouse: a run's SEO score read a robots.txt that answered HTTP 404, not 200",
      "lighthouse: a run's SEO score read a robots.txt that answered no response, not 200",
    ]);
    rmSync(join(dir, "robots.txt"));
    expect(receivedBodyProblems(dir, ORIGIN, [bagRun(dir)])).toEqual([
      `lighthouse: ${ORIGIN}/robots.txt is not a file of the built site (no robots.txt), so it cannot be this build's`,
    ]);
  });

  it("fails a page whose X-Robots-Tag is not the one the built _headers sends it, a newer release's for one", () => {
    const dir = built();
    const tagged = bagRun(dir);
    tagged.documents = [{ url: `${ORIGIN}${bag}`, headers: { ...SENT, "x-robots-tag": ["noindex"] } }];
    expect(receivedBodyProblems(dir, ORIGIN, [tagged])).toEqual([
      `lighthouse: a run received ${ORIGIN}${bag} with an X-Robots-Tag header the built _headers does not send, so its SEO score is not this build's`,
    ]);
    writeFileSync(join(dir, "_headers"), `${HEADERS}/bags/*\n  X-Robots-Tag: noarchive\n`);
    const untagged = bagRun(dir);
    expect(receivedBodyProblems(dir, ORIGIN, [untagged, tagged])).toEqual([
      `lighthouse: a run received ${ORIGIN}${bag} without the X-Robots-Tag header the built _headers sends, so its SEO score is not this build's`,
      `lighthouse: a run received ${ORIGIN}${bag} with an X-Robots-Tag value other than the built _headers sends, so its SEO score is not this build's`,
    ]);
  });

  /** The site's own security headers, as its built `_headers` sets them on every path. */
  const SECURITY: Record<string, string> = {
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Content-Security-Policy": "default-src 'none'; img-src 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
  };
  const SECURITY_HEADERS = [
    "/*",
    ...Object.entries(SECURITY).map(([name, value]) => `  ${name}: ${value}`),
    "https://:subdomain.workers.dev/*",
    "  X-Robots-Tag: noindex",
    "/assets/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
  ].join("\n");
  /** The headers Chromium received with each document: every one `SECURITY_HEADERS` sets on it, lower case. */
  const securityReceived = (): Record<string, string[]> =>
    Object.fromEntries(Object.entries(SECURITY).map(([name, value]) => [name.toLowerCase(), [value]]));

  it("passes a page that carried every header the built _headers sets on it, whatever else the edge added", () => {
    const dir = built();
    writeFileSync(join(dir, "_headers"), SECURITY_HEADERS);
    const run = bagRun(dir);
    run.documents = [
      {
        url: `${ORIGIN}${bag}`,
        headers: { ...securityReceived(), "cache-control": ["public, max-age=0, must-revalidate"], server: ["x"] },
      },
    ];
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([]);
  });

  it("fails a live page the edge served without Strict-Transport-Security, or with another value of any header", () => {
    const dir = built();
    writeFileSync(join(dir, "_headers"), SECURITY_HEADERS);
    const live = "https://example.com";
    const run = bagRun(dir);
    run.documents = [{ url: `${live}${bag}`, headers: securityReceived() }];
    expect(receivedBodyProblems(dir, live, [run]).filter((line) => /header/i.test(line))).toEqual([]);
    const stripped = securityReceived();
    delete stripped["strict-transport-security"];
    run.documents = [{ url: `${live}${bag}`, headers: stripped }];
    expect(receivedBodyProblems(dir, live, [run])).toContain(
      `lighthouse: a run received ${live}${bag} without the Strict-Transport-Security header the built _headers sends, so the result is not this build's`,
    );
    const weakened = { ...securityReceived(), "content-security-policy": ["default-src *"] };
    run.documents = [{ url: `${live}${bag}`, headers: weakened }];
    expect(receivedBodyProblems(dir, live, [run])).toContain(
      `lighthouse: a run received ${live}${bag} with a Content-Security-Policy value other than the built _headers sends, so the result is not this build's`,
    );
    // A second value the edge appended changes what the browser enforces as much as a replaced one.
    const doubled = { ...securityReceived(), "referrer-policy": ["strict-origin-when-cross-origin", "unsafe-url"] };
    run.documents = [{ url: `${live}${bag}`, headers: doubled }];
    expect(receivedBodyProblems(dir, live, [run])).toContain(
      `lighthouse: a run received ${live}${bag} with a Referrer-Policy value other than the built _headers sends, so the result is not this build's`,
    );
    // Only HTTP's own whitespace (space, tab) around a value is padding: a no-break space makes it another value.
    const padded = { ...securityReceived(), "cross-origin-opener-policy": [" \tsame-origin\t "] };
    run.documents = [{ url: `${live}${bag}`, headers: padded }];
    expect(receivedBodyProblems(dir, live, [run]).filter((line) => /header|value/i.test(line))).toEqual([]);
    const nbsp = { ...securityReceived(), "cross-origin-opener-policy": ["same-origin\u00a0"] };
    run.documents = [{ url: `${live}${bag}`, headers: nbsp }];
    expect(receivedBodyProblems(dir, live, [run])).toContain(
      `lighthouse: a run received ${live}${bag} with a Cross-Origin-Opener-Policy value other than the built _headers sends, so the result is not this build's`,
    );
    const tagged = { ...securityReceived(), "x-robots-tag": ["noindex\u00a0"] };
    writeFileSync(join(dir, "_headers"), `${SECURITY_HEADERS}/bags/*\n  X-Robots-Tag: noindex\n`);
    run.documents = [{ url: `${live}${bag}`, headers: tagged }];
    expect(receivedBodyProblems(dir, live, [run])).toContain(
      `lighthouse: a run received ${live}${bag} with an X-Robots-Tag value other than the built _headers sends, so its SEO score is not this build's`,
    );
  });

  it("never copies a live header's value into a diagnostic: the edge's answer may carry a credential", () => {
    const dir = built();
    writeFileSync(join(dir, "_headers"), `${SECURITY_HEADERS}/bags/*\n  X-Robots-Tag: noarchive\n`);
    const live = "https://example.com";
    const run = bagRun(dir);
    run.documents = [
      {
        url: `${live}${bag}`,
        headers: {
          ...securityReceived(),
          "content-security-policy": ["default-src 'none'; report-uri https://example.com/r?token=s3cr3t-csp"],
          "x-robots-tag": ["noindex, token=s3cr3t-tag"],
        },
      },
    ];
    const problems = receivedBodyProblems(dir, live, [run]);
    expect(problems).toEqual(
      expect.arrayContaining([
        `lighthouse: a run received ${live}${bag} with a Content-Security-Policy value other than the built _headers sends, so the result is not this build's`,
        `lighthouse: a run received ${live}${bag} with an X-Robots-Tag value other than the built _headers sends, so its SEO score is not this build's`,
      ]),
    );
    for (const leak of ["s3cr3t", "token", "report-uri", "noindex"]) expect(problems.join("\n")).not.toContain(leak);
  });

  it("fails a local page served without a header the built _headers sets, the local server sending them all", () => {
    const dir = built();
    writeFileSync(join(dir, "_headers"), SECURITY_HEADERS);
    const run = bagRun(dir);
    const stripped = securityReceived();
    delete stripped["cross-origin-opener-policy"];
    run.documents = [{ url: `${ORIGIN}${bag}`, headers: stripped }];
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([
      `lighthouse: a run received ${ORIGIN}${bag} without the Cross-Origin-Opener-Policy header the built _headers sends, so the result is not this build's`,
    ]);
  });

  it("fails a drawing the edge served without Cross-Origin-Resource-Policy, though its bytes and the page's headers are intact", () => {
    const dir = built();
    writeFileSync(join(dir, "_headers"), SECURITY_HEADERS);
    const run = bagRun(dir);
    run.documents = [{ url: `${ORIGIN}${bag}`, headers: securityReceived() }];
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([]);
    const drawing = run.bodies.find((body) => body.url === `${ORIGIN}${DRAWING}`);
    expect(drawing?.headers).toEqual(securityReceived());
    if (drawing === undefined) return;
    drawing.headers = securityReceived();
    delete drawing.headers["cross-origin-resource-policy"];
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([
      `lighthouse: a run received ${ORIGIN}${DRAWING} without the Cross-Origin-Resource-Policy header the built _headers sends, so the result is not this build's`,
    ]);
    // A script's Cache-Control is the build's too, under its own rule.
    drawing.headers = securityReceived();
    const controls = run.bodies.find((body) => body.url === `${ORIGIN}${CONTROLS}`);
    expect(controls?.headers["cache-control"]).toEqual(["public, max-age=31536000, immutable"]);
    if (controls === undefined) return;
    controls.headers = { ...controls.headers, "cache-control": ["no-store"] };
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([
      `lighthouse: a run received ${ORIGIN}${CONTROLS} with a Cache-Control value other than the built _headers sends, so the result is not this build's`,
    ]);
  });

  it("reads X-Robots-Tag on documents only: the SEO score reads the page's", () => {
    const dir = built();
    const run = bagRun(dir);
    const drawing = run.bodies.find((body) => body.url === `${ORIGIN}${DRAWING}`);
    if (drawing === undefined) throw new Error("no drawing");
    drawing.headers = { ...drawing.headers, "x-robots-tag": ["noindex"] };
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([]);
  });

  it("fails a built _headers that sets a header the gate does not record: no run could show it arrived", () => {
    const dir = built();
    writeFileSync(join(dir, "_headers"), `${HEADERS}/*\n  X-Frame-Options: DENY\n`);
    expect(receivedBodyProblems(dir, ORIGIN, [bagRun(dir)])).toEqual([
      "lighthouse: the built _headers sets X-Frame-Options, which the gate does not record, so no run can show it arrived",
    ]);
  });

  it("fails a run that got a response from another origin: Chromium's egress rules did not hold", () => {
    const dir = built();
    const run = bagRun(dir);
    run.loaded.push({ url: "https://user:secr3t@example.org/beacon?token=leak123#frag", status: 204, size: 0 });
    run.bodies.push({ url: "http://127.0.0.1:9999/x?q=1", sha256: hash(""), headers: {} });
    run.documents.push({ url: "https://example.net/frame", headers: {} });
    const problems = receivedBodyProblems(dir, ORIGIN, [run]);
    expect(problems).toEqual([
      `lighthouse: a run got a response from https://example.org${WITHHELD_PATH}, outside ${ORIGIN}, so Chromium's egress rules did not hold`,
      `lighthouse: a run got a response from http://127.0.0.1:9999${WITHHELD_PATH}, outside ${ORIGIN}, so Chromium's egress rules did not hold`,
      `lighthouse: a run got a response from https://example.net${WITHHELD_PATH}, outside ${ORIGIN}, so Chromium's egress rules did not hold`,
    ]);
    for (const leak of ["secr3t", "token", "leak123", "frag", "beacon"])
      expect(problems.join("\n")).not.toContain(leak);
    // A request the rules refused got no response (-1), and a data: URL never leaves Chromium.
    const refused = bagRun(dir);
    refused.loaded.push({ url: "data:image/png;base64,AAAA", status: 200, size: 4 });
    expect(receivedBodyProblems(dir, ORIGIN, [refused])).toEqual([]);
  });
});

describe("collectArgs", () => {
  it("runs every Lighthouse with the gate's config, locally and live, whatever Chromium flags follow", () => {
    for (const [base, flags] of [
      [ORIGIN, []],
      ["https://example.com", ["--settings.chromeFlags=--no-sandbox"]],
    ] as const) {
      const args = collectArgs(base, flags);
      expect(args).toContain(`--settings.configPath=${LIGHTHOUSE_CONFIG}`);
      expect(args.slice(0, 3)).toEqual(["collect", "--no-lighthouserc", "--numberOfRuns=3"]);
      expect(args.filter((arg) => arg.startsWith("--url="))).toEqual(
        LIGHTHOUSE_PAGES.map((p) => `--url=${base}${p.path}`),
      );
      expect(args.slice(args.length - flags.length)).toEqual(flags);
    }
    expect(statSync(LIGHTHOUSE_CONFIG).isFile()).toBe(true);
  });

  it("turns Lighthouse's error reporting off as a boolean, so a saved Sentry opt-in is never used", () => {
    // Parsed as Lighthouse CI parses its arguments: `--settings.enableErrorReporting=false` would be the string
    // "false", which Lighthouse reads as on.
    const lhciRequire = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
    const yargs = lhciRequire("yargs") as (args: string[]) => { parse(): { settings: Record<string, unknown> } };
    for (const flags of [[], ["--settings.chromeFlags=--no-sandbox"]]) {
      expect(yargs(collectArgs(ORIGIN, flags)).parse().settings.enableErrorReporting).toBe(false);
    }
    expect(lighthouseConfig.settings.enableErrorReporting).toBe(false);
  });

  it("opts out of Lighthouse CI's lighthouserc discovery, as the pinned Lighthouse CI checks for it", () => {
    const lhciRequire = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
    const { hasOptedOutOfRcDetection } = lhciRequire("@lhci/utils/src/lighthouserc.js") as {
      hasOptedOutOfRcDetection: (argv: string[], env: Record<string, string>) => boolean;
    };
    expect(hasOptedOutOfRcDetection(["node", "lhci", ...collectArgs(ORIGIN, [])], {})).toBe(true);
    expect(hasOptedOutOfRcDetection(["node", "lhci", "collect", `--url=${ORIGIN}/`], {})).toBe(false);
  });
});

describe("lhciEnv", () => {
  const inherited = {
    PATH: "/usr/bin:/bin",
    HOME: "/home/runner",
    TMPDIR: "/tmp/x",
    LANG: "en_GB.UTF-8",
    LC_ALL: "en_GB.UTF-8",
    XDG_RUNTIME_DIR: "/run/user/1001",
    DISPLAY: ":99",
    CI: "true",
    NODE_EXTRA_CA_CERTS: "/etc/ssl/extra.pem",
    CHROME_PATH: "/opt/other-chrome",
    LHCI_COLLECT__METHOD: "psi",
    LHCI_COLLECT__SETTINGS__CHROME_FLAGS: "--no-proxy-server",
    LHCI_CONFIG: "/elsewhere/lighthouserc.json",
    LHCI_NO_LIGHTHOUSERC: "",
    LHCITEST_MOCK_LHR: "{}",
    LIGHTHOUSE_CHROMIUM_PATH: "/opt/old-chromium",
    NODE_OPTIONS: "--require /tmp/hook.js",
    HTTPS_PROXY: "http://proxy.example.com:3128",
    HEADLESS: "1",
    DEBUG: "*",
    DEPLOY_SECRET: "example",
    LC: "not a locale variable",
    UNSET: undefined,
  };

  it("passes on only what Node and Chromium need, and the Chromium the gate chose", () => {
    expect(lhciEnv(inherited, "/opt/chrome")).toEqual({
      PATH: "/usr/bin:/bin",
      HOME: "/home/runner",
      TMPDIR: "/tmp/x",
      LANG: "en_GB.UTF-8",
      LC_ALL: "en_GB.UTF-8",
      XDG_RUNTIME_DIR: "/run/user/1001",
      DISPLAY: ":99",
      CI: "true",
      NODE_EXTRA_CA_CERTS: "/etc/ssl/extra.pem",
      CHROME_PATH: "/opt/chrome",
    });
  });

  it("leaves Lighthouse CI no LHCI option to read, so its parsed collect options are the arguments alone", () => {
    const lhciRequire = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
    const yargs = lhciRequire("yargs") as (args: string[]) => {
      env(prefix: string): { parse(): Record<string, unknown> };
    };
    const parse = (env: Record<string, string | undefined>): Record<string, unknown> => {
      const saved = { ...process.env };
      try {
        for (const key of Object.keys(process.env)) delete process.env[key];
        Object.assign(process.env, env);
        return yargs(collectArgs(ORIGIN, [])).env("LHCI").parse();
      } finally {
        for (const key of Object.keys(process.env)) delete process.env[key];
        Object.assign(process.env, saved);
      }
    };
    // As Lighthouse CI reads its environment (yargs `.env("LHCI")`), an inherited variable becomes an option...
    expect(parse(inherited).collect).toEqual({ method: "psi", settings: { chromeFlags: "--no-proxy-server" } });
    // ...and none survives the gate's environment.
    const parsed = parse(lhciEnv(inherited, "/opt/chrome"));
    expect(parsed.collect).toBeUndefined();
    expect(parsed.config).toBeUndefined();
  });
});

/** Lighthouse's own config resolution (`core/config/config.js`), from the Lighthouse Lighthouse CI runs. */
async function resolvedConfig(): Promise<{
  settings: Record<string, unknown>;
  artifacts: { id: string; gatherer: { instance: unknown }; dependencies?: Record<string, { id: string }> }[];
  audits: { implementation: { meta: { id: string } } }[];
}> {
  const { initializeConfig } = (await import(pathToFileURL(join(LIGHTHOUSE_DIR, "core/config/config.js")).href)) as {
    initializeConfig: (mode: string, config: unknown, flags: unknown) => Promise<{ resolvedConfig: never }>;
  };
  return (await initializeConfig("navigation", lighthouseConfig, { configPath: LIGHTHOUSE_CONFIG })).resolvedConfig;
}

describe("the Lighthouse config, as Lighthouse resolves it", () => {
  it("limits Lighthouse to the four categories the gate reads, so no agentic gatherer fetches beyond the origin", async () => {
    const resolved = await resolvedConfig();
    expect(resolved.settings.onlyCategories).toEqual(["performance", "accessibility", "best-practices", "seo"]);
    expect(resolved.settings.onlyAudits).toEqual([RESPONSE_BODIES_AUDIT]);
    expect(resolved.settings.enableErrorReporting).toBe(false);
    const audits = resolved.audits.map((a) => a.implementation.meta.id);
    expect(audits).toContain(RESPONSE_BODIES_AUDIT);
    expect(audits).toContain("is-crawlable");
    expect(audits.filter((id) => id.startsWith("agentic"))).toEqual([]);
    expect(resolved.artifacts.map((a) => a.id)).toEqual(expect.arrayContaining(["CarryResponseBodies", "RobotsTxt"]));
  });

  it("gathers source maps with a gatherer that fetches nothing, which the gatherers needing them depend on", async () => {
    const resolved = await resolvedConfig();
    const sourceMaps = resolved.artifacts.find((a) => a.id === "SourceMaps");
    expect(sourceMaps?.gatherer.instance).toBeInstanceOf(NoSourceMaps);
    expect(resolved.artifacts.find((a) => a.id === "TraceElements")?.dependencies?.SourceMaps).toEqual({
      id: "SourceMaps",
    });
  });

  it("finds no source maps without a single request, where Lighthouse's own gatherer fetches what a script names", async () => {
    const asked: string[] = [];
    const context = {
      driver: {
        fetcher: {
          fetchResource: async (url: string) => {
            asked.push(url);
            return { status: 200, content: '{"version":3,"sources":[],"mappings":""}' };
          },
        },
        defaultSession: {
          sendCommand: async (method: string) => {
            asked.push(method);
            return {};
          },
        },
      },
      dependencies: {
        Scripts: [{ scriptId: "1", name: `${ORIGIN}/assets/controls.js`, sourceMapURL: "https://example.com/x.map" }],
      },
    };
    const gatherer = (await resolvedConfig()).artifacts.find((a) => a.id === "SourceMaps")?.gatherer.instance as {
      getArtifact(context: unknown): Promise<unknown>;
    };
    expect(await gatherer.getArtifact(context)).toEqual([]);
    expect(asked).toEqual([]);
    // The same context does record a fetch: Lighthouse's own gatherer asks for the map the script names.
    const LighthouseSourceMaps = (
      (await import(pathToFileURL(join(LIGHTHOUSE_DIR, "core/gather/gatherers/source-maps.js")).href)) as {
        default: new () => { getArtifact(context: unknown): Promise<unknown> };
      }
    ).default;
    await new LighthouseSourceMaps().getArtifact(context);
    expect(asked).toEqual(["https://example.com/x.map"]);
  });
});

describe("the response bodies gatherer", () => {
  interface Gatherer {
    startInstrumentation(context: unknown): Promise<void>;
    stopInstrumentation(context: unknown): void;
    getArtifact(context: unknown): Promise<{ bodies: unknown[]; documents: unknown[] }>;
  }
  /** The page's own CDP session, and a dedicated worker's, as Lighthouse's `TargetManager` tags their events. */
  const PAGE = "page-session";
  const WORKER = "worker-session";
  /**
   * The `CarryResponseBodies` gatherer Lighthouse runs, on a fake driver: a page session that records each command,
   * and a target manager that emits each event as coming from the session named (the page's unless set).
   */
  async function gathering(): Promise<{
    emit: (event: string, params: unknown, sessionId?: string) => void;
    /** Each command sent after the instrumentation started, by method. */
    sent: string[];
    /** Each command with its parameters, in the order sent, the instrumentation's own two first. */
    params: { method: string; params: unknown }[];
    listening: () => number;
    artifact: () => Promise<{ bodies: unknown[]; documents: unknown[] }>;
  }> {
    const gatherer = (await resolvedConfig()).artifacts.find((a) => a.id === "CarryResponseBodies")?.gatherer
      .instance as Gatherer;
    const listeners = new Set<(event: unknown) => void>();
    const sent: string[] = [];
    const params: { method: string; params: unknown }[] = [];
    const context = {
      driver: {
        defaultSession: {
          id: () => PAGE,
          sendCommand: async (method: string, commandParams: unknown) => {
            sent.push(method);
            params.push({ method, params: commandParams });
            return { body: "", base64Encoded: false };
          },
        },
        targetManager: {
          on: (_event: string, listener: (event: unknown) => void) => listeners.add(listener),
          off: (_event: string, listener: (event: unknown) => void) => listeners.delete(listener),
        },
      },
    };
    await gatherer.startInstrumentation(context);
    sent.length = 0;
    return {
      emit: (method, eventParams, sessionId = PAGE) => {
        for (const listener of listeners) listener({ method, params: eventParams, sessionId });
      },
      sent,
      params,
      listening: () => listeners.size,
      artifact: async () => {
        gatherer.stopInstrumentation(context);
        return gatherer.getArtifact(context);
      },
    };
  }
  const response = (requestId: string, headers: Record<string, string> = {}, type = "Document") => ({
    requestId,
    type,
    response: { url: `${ORIGIN}/${requestId}`, headers },
  });

  it("records only the headers the gate compares, of every response: never a cookie or a credential", async () => {
    const { emit, artifact } = await gathering();
    const headers = {
      "Set-Cookie": "synthetic=fixture-marker; Secure; HttpOnly\nsecond=fixture-marker",
      Authorization: "Bearer fixture-marker",
      "X-Fixture-Marker": "fixture-marker",
      ...JSON.parse('{"Constructor":"fixture-marker","__proto__":"fixture-marker"}'),
      "Cross-Origin-Resource-Policy": "same-origin",
      "X-Robots-Tag": "noindex\nnofollow",
    };
    emit("Network.responseReceived", response("page", headers));
    emit("Network.responseReceived", response("drawing.svg", headers, "Image"));
    for (const id of ["page", "drawing.svg"]) emit("Network.loadingFinished", { requestId: id });
    const recorded = { "cross-origin-resource-policy": ["same-origin"], "x-robots-tag": ["noindex", "nofollow"] };
    const gathered = await artifact();
    expect(gathered).toEqual({
      bodies: [
        { url: `${ORIGIN}/page`, headers: recorded, sha256: createHash("sha256").update("").digest("hex") },
        { url: `${ORIGIN}/drawing.svg`, headers: recorded, sha256: createHash("sha256").update("").digest("hex") },
      ],
      documents: [{ url: `${ORIGIN}/page`, headers: recorded }],
    });
    const audit = (await resolvedConfig()).audits.find((a) => a.implementation.meta.id === RESPONSE_BODIES_AUDIT)
      ?.implementation as unknown as { audit(artifacts: unknown): unknown };
    const result = audit.audit({ CarryResponseBodies: gathered, RobotsTxt: { status: 404, content: null } });
    for (const text of [JSON.stringify(gathered), JSON.stringify(result)]) {
      expect(text).toContain("same-origin");
      expect(text).not.toMatch(/fixture-marker|cookie|authorization|constructor|__proto__/i);
    }
  });

  it("records only names the gate reads, so the gate's list is the deploy gate's and every one the site sets", () => {
    expect(RECORDED_HEADERS).toEqual(expect.arrayContaining([...REQUIRED_HEADERS, "x-robots-tag"]));
    const site = readFileSync(fileURLToPath(new URL("../../../apps/web/public/_headers", import.meta.url)), "utf8");
    expect(headerNames(site).length).toBeGreaterThan(REQUIRED_HEADERS.length);
    expect(RECORDED_HEADERS).toEqual(expect.arrayContaining(headerNames(site)));
  });

  it("has every frame run the worker guard before the navigation, and the guard removes the worker APIs", async () => {
    const { params } = await gathering();
    // Chromium runs a script added this way only while the Page domain is on.
    expect(params).toEqual([
      { method: "Page.enable", params: {} },
      { method: "Page.addScriptToEvaluateOnNewDocument", params: { source: WITHOUT_WORKERS } },
    ]);
    // A window's globals as Chromium defines them: interfaces and the getter configurable, so deletable.
    class Navigator {
      get serviceWorker(): object {
        return {};
      }
    }
    const window = createContext({
      Navigator,
      navigator: new Navigator(),
      ServiceWorkerContainer: class {},
      ServiceWorkerRegistration: class {},
      ServiceWorker: class {},
      SharedWorker: class {},
      Worker: class {},
    });
    runInContext(WITHOUT_WORKERS, window);
    expect(
      runInContext(
        '[typeof navigator.serviceWorker, "serviceWorker" in navigator, typeof ServiceWorkerContainer, typeof ServiceWorkerRegistration, typeof ServiceWorker, typeof SharedWorker, typeof Worker]',
        window,
      ),
    ).toEqual(["undefined", false, "undefined", "undefined", "undefined", "undefined", "function"]);
  });

  it("fails the artifact when Chromium refuses the worker guard: a page that could start a worker is not measured", async () => {
    const gatherer = (await resolvedConfig()).artifacts.find((a) => a.id === "CarryResponseBodies")?.gatherer
      .instance as Gatherer;
    const refusing = {
      driver: {
        defaultSession: {
          id: () => PAGE,
          sendCommand: async () => {
            throw new Error("Page.addScriptToEvaluateOnNewDocument refused");
          },
        },
        targetManager: { on: () => {}, off: () => {} },
      },
    };
    await expect(gatherer.startInstrumentation(refusing)).rejects.toThrow(/refused/);
  });

  it("closes a service or shared worker as it attaches, before Lighthouse resumes it, and fails the run", async () => {
    for (const type of ["service_worker", "shared_worker"]) {
      const { emit, params, artifact } = await gathering();
      emit("Target.attachedToTarget", {
        sessionId: "w",
        targetInfo: { targetId: "w-1", type },
        waitingForDebugger: true,
      });
      expect(params.slice(2)).toEqual([{ method: "Target.closeTarget", params: { targetId: "w-1" } }]);
      await expect(artifact()).rejects.toThrow(
        `the measured load was not bounded: a ${type.replace("_", " ")} started, and Lighthouse counts none of its downloads`,
      );
    }
    // The workers and frames Lighthouse instruments are counted, not closed.
    const { emit, params, artifact } = await gathering();
    for (const type of ["worker", "iframe"]) {
      emit("Target.attachedToTarget", {
        sessionId: type,
        targetInfo: { targetId: type, type },
        waitingForDebugger: true,
      });
    }
    expect(params.slice(2)).toEqual([]);
    await expect(artifact()).resolves.toEqual({ bodies: [], documents: [] });
  });

  it("allows each response up to the site's own file cap and the whole load up to its total cap", async () => {
    expect(RESPONSE_MAX_BYTES).toBe(MAX_FILE_BYTES);
    const { emit, sent, artifact } = await gathering();
    for (const id of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
      emit("Network.responseReceived", response(id));
      emit("Network.dataReceived", { requestId: id, dataLength: RESPONSE_MAX_BYTES / 2, encodedDataLength: 0 });
      emit("Network.dataReceived", { requestId: id, dataLength: 0, encodedDataLength: RESPONSE_MAX_BYTES / 2 });
      emit("Network.loadingFinished", { requestId: id });
    }
    expect(8 * RESPONSE_MAX_BYTES).toBe(LOAD_MAX_BYTES);
    expect(sent).not.toContain("Page.stopLoading");
    expect((await artifact()).bodies).toHaveLength(8);
  });

  it("stops the page and leaves it as soon as one response passes the file cap, and fails the run", async () => {
    const { emit, sent, params, artifact } = await gathering();
    emit("Network.responseReceived", response("big"));
    emit("Network.dataReceived", { requestId: "big", dataLength: RESPONSE_MAX_BYTES, encodedDataLength: 0 });
    expect(sent).toEqual([]);
    emit("Network.dataReceived", { requestId: "big", dataLength: 1, encodedDataLength: 1 });
    // No worker or frame loaded anything, yet the document's scripts could still start more loads: it is ended too.
    expect(params.slice(2)).toEqual([
      { method: "Page.stopLoading", params: {} },
      { method: "Page.navigate", params: { url: "about:blank" } },
    ]);
    emit("Network.dataReceived", { requestId: "big", dataLength: 1, encodedDataLength: 1 });
    expect(sent).toEqual(["Page.stopLoading", "Page.navigate"]);
    await expect(artifact()).rejects.toThrow(`a response passed ${RESPONSE_MAX_BYTES} bytes`);
  });

  it("stops the page and leaves it as soon as the whole load passes its total cap, and fails the run", async () => {
    const { emit, sent, artifact } = await gathering();
    for (const id of ["a", "b", "c", "d", "e", "f", "g", "h", "i"]) {
      emit("Network.responseReceived", response(id));
      emit("Network.dataReceived", { requestId: id, dataLength: RESPONSE_MAX_BYTES, encodedDataLength: 0 });
    }
    expect(sent).toEqual(["Page.stopLoading", "Page.navigate"]);
    await expect(artifact()).rejects.toThrow(`the load passed ${LOAD_MAX_BYTES} bytes`);
  });

  /** A response a dedicated worker's session received. */
  const workerResponse = (requestId: string) => ({
    requestId,
    type: "Fetch",
    response: { url: `${ORIGIN}/worker-${requestId}`, headers: {} },
  });

  it("listens to every target Lighthouse attaches to, and stops listening when the load ends", async () => {
    const { listening, artifact } = await gathering();
    expect(listening()).toBe(1);
    await artifact();
    expect(listening()).toBe(0);
  });

  it("stops a worker's download past the file cap: stops the page, leaves it so the worker ends, and fails the run", async () => {
    const { emit, sent, artifact } = await gathering();
    emit("Network.responseReceived", workerResponse("1"), WORKER);
    emit("Network.dataReceived", { requestId: "1", dataLength: RESPONSE_MAX_BYTES, encodedDataLength: 0 }, WORKER);
    expect(sent).toEqual([]);
    emit("Network.dataReceived", { requestId: "1", dataLength: 1, encodedDataLength: 0 }, WORKER);
    expect(sent).toEqual(["Page.stopLoading", "Page.navigate"]);
    emit("Network.dataReceived", { requestId: "1", dataLength: 1, encodedDataLength: 0 }, WORKER);
    expect(sent).toEqual(["Page.stopLoading", "Page.navigate"]);
    await expect(artifact()).rejects.toThrow(`a response passed ${RESPONSE_MAX_BYTES} bytes`);
  });

  it("counts the page's and every worker's bytes toward one load cap", async () => {
    const { emit, sent, artifact } = await gathering();
    for (const id of ["a", "b", "c", "d", "e", "f", "g"]) {
      emit("Network.responseReceived", response(id));
      emit("Network.dataReceived", { requestId: id, dataLength: RESPONSE_MAX_BYTES, encodedDataLength: 0 });
    }
    emit("Network.responseReceived", workerResponse("1"), WORKER);
    emit("Network.dataReceived", { requestId: "1", dataLength: RESPONSE_MAX_BYTES, encodedDataLength: 0 }, WORKER);
    expect(sent).toEqual([]);
    emit("Network.responseReceived", response("z"));
    emit("Network.dataReceived", { requestId: "z", dataLength: 1, encodedDataLength: 0 });
    // The page passed the cap, and a worker had loaded too: stopping the page alone would leave it downloading.
    expect(sent).toEqual(["Page.stopLoading", "Page.navigate"]);
    await expect(artifact()).rejects.toThrow(`the load passed ${LOAD_MAX_BYTES} bytes`);
  });

  it("leaves the page once, when the page passes a cap, though a worker's bytes arrive after", async () => {
    const { emit, sent, artifact } = await gathering();
    emit("Network.responseReceived", response("big"));
    emit("Network.dataReceived", { requestId: "big", dataLength: RESPONSE_MAX_BYTES + 1, encodedDataLength: 0 });
    expect(sent).toEqual(["Page.stopLoading", "Page.navigate"]);
    emit("Network.dataReceived", { requestId: "1", dataLength: 1, encodedDataLength: 0 }, WORKER);
    expect(sent).toEqual(["Page.stopLoading", "Page.navigate"]);
    await expect(artifact()).rejects.toThrow(`a response passed ${RESPONSE_MAX_BYTES} bytes`);
  });

  it("keeps a worker's request apart from the page's with the same ID, and lists its body as unverified", async () => {
    const { emit, sent, artifact } = await gathering();
    const share = (RESPONSE_MAX_BYTES * 3) / 4;
    emit("Network.responseReceived", response("1"));
    emit("Network.responseReceived", workerResponse("1"), WORKER);
    // Together these pass the file cap; as two responses neither does.
    emit("Network.dataReceived", { requestId: "1", dataLength: share, encodedDataLength: 0 });
    emit("Network.dataReceived", { requestId: "1", dataLength: share, encodedDataLength: 0 }, WORKER);
    // The worker's request ends in failure; the page's, which the worker's must not overwrite, finishes.
    emit("Network.loadingFailed", { requestId: "1" }, WORKER);
    emit("Network.loadingFinished", { requestId: "1" });
    expect(sent).toEqual([]);
    expect((await artifact()).bodies).toEqual([
      { url: `${ORIGIN}/1`, headers: {}, sha256: createHash("sha256").update("").digest("hex") },
      { url: `${ORIGIN}/worker-1`, headers: {}, error: "its load failed" },
    ]);
    expect(sent).toEqual(["Network.getResponseBody"]);
    const finished = await gathering();
    finished.emit("Network.responseReceived", workerResponse("1"), WORKER);
    finished.emit("Network.loadingFinished", { requestId: "1" }, WORKER);
    expect((await finished.artifact()).bodies).toEqual([
      {
        url: `${ORIGIN}/worker-1`,
        headers: {},
        error: "a worker or frame loaded it, and the gate reads only the page's own bodies",
      },
    ]);
    // Its body is in the worker's session, never asked of the page's.
    expect(finished.sent).toEqual([]);
  });

  it("relies on Lighthouse's target manager tagging each target's events with its session", async () => {
    const { TargetManager } = (await import(
      pathToFileURL(join(LIGHTHOUSE_DIR, "core/gather/driver/target-manager.js")).href
    )) as {
      TargetManager: new (
        cdp: unknown,
      ) => {
        on(event: string, listener: (event: unknown) => void): void;
        _getProtocolEventListener(type: string, sessionId: string): (method: string, params: unknown) => void;
      };
    };
    const manager = new TargetManager({});
    const events: unknown[] = [];
    manager.on("protocolevent", (event) => events.push(event));
    manager._getProtocolEventListener("worker", WORKER)("Network.dataReceived", { requestId: "1" });
    expect(events).toEqual([
      { method: "Network.dataReceived", params: { requestId: "1" }, targetType: "worker", sessionId: WORKER },
    ]);
  });
});

/** A server on 127.0.0.1 answering every request with `handle`, and the paths it was asked for. */
async function serve(
  handle: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ origin: string; asked: string[]; close: () => Promise<void> }> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? "");
    handle(request, response);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    asked,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

describe("the robots.txt the SEO score reads, fetched bounded", () => {
  const servers: { close: () => Promise<void> }[] = [];
  afterAll(async () => {
    for (const server of servers) await server.close();
  });
  async function site(handle: Parameters<typeof serve>[0]): ReturnType<typeof serve> {
    const server = await serve(handle);
    servers.push(server);
    return server;
  }

  it("returns a small robots.txt's status and exact text, from the page's own origin", async () => {
    const server = await site((request, response) => {
      if (request.url === "/robots.txt") response.writeHead(200, { "content-type": "text/plain" }).end(ROBOTS_TXT);
      else response.writeHead(404).end("not found");
    });
    expect(await fetchRobotsTxt(`${server.origin}/fabrics/ultra`)).toEqual({ status: 200, content: ROBOTS_TXT });
    expect(server.asked).toEqual(["/robots.txt"]);
    const exact = "x".repeat(ROBOTS_TXT_MAX_BYTES);
    const full = await site((_request, response) => response.writeHead(200).end(exact));
    expect(await fetchRobotsTxt(`${full.origin}/`)).toEqual({ status: 200, content: exact });
    const missing = await site((_request, response) => response.writeHead(404).end("not found"));
    expect(await fetchRobotsTxt(`${missing.origin}/`)).toEqual({ status: 404, content: "not found" });
  });

  it("refuses a redirect without following it", async () => {
    const server = await site((request, response) => {
      if (request.url === "/robots.txt") response.writeHead(302, { location: "/elsewhere.txt" }).end();
      else response.writeHead(200).end(ROBOTS_TXT);
    });
    const result = await fetchRobotsTxt(`${server.origin}/fabrics/ultra`);
    expect(result).toMatchObject({ status: null, content: null });
    expect(result.errorMessage).toMatch(/redirect/);
    expect(server.asked).toEqual(["/robots.txt"]);
  });

  it("stops reading a robots.txt over 64 KiB at the limit, though the site never stops sending", async () => {
    let sent = 0;
    let closed = false;
    const chunk = Buffer.alloc(16 * 1024, "a");
    const server = await site((_request, response) => {
      response.writeHead(200, { "content-type": "text/plain" });
      response.on("close", () => {
        closed = true;
      });
      const pump = (): void => {
        while (!closed) {
          sent += chunk.length;
          if (!response.write(chunk)) {
            response.once("drain", pump);
            return;
          }
        }
      };
      pump();
    });
    const result = await fetchRobotsTxt(`${server.origin}/`);
    expect(result).toMatchObject({ status: null, content: null });
    expect(result.errorMessage).toMatch(/over 65536 bytes/);
    await expect.poll(() => closed).toBe(true);
    // Only what the sockets buffered beyond the limit was ever sent; an endless body was never read whole.
    expect(sent).toBeLessThan(16 * 1024 * 1024);
    const over = await site((_request, response) => response.writeHead(200).end("x".repeat(ROBOTS_TXT_MAX_BYTES + 1)));
    expect((await fetchRobotsTxt(`${over.origin}/`)).content).toBeNull();
  });

  it("gives up on a robots.txt that never finishes, within its time", async () => {
    const server = await site((_request, response) => {
      response.writeHead(200);
      response.write("User-agent: *\n");
    });
    const result = await fetchRobotsTxt(`${server.origin}/`, 200);
    expect(result).toMatchObject({ status: null, content: null });
    expect(result.errorMessage).toMatch(/time|abort/i);
  });

  it("is the RobotsTxt gatherer Lighthouse runs, asking only the origin Lighthouse was told to measure", async () => {
    const resolved = await resolvedConfig();
    const robots = resolved.artifacts.find((a) => a.id === "RobotsTxt")?.gatherer.instance;
    expect(robots).toBeInstanceOf(BoundedRobotsTxt);
    const server = await site((_request, response) => response.writeHead(200).end(ROBOTS_TXT));
    const elsewhere = await site((_request, response) => response.writeHead(200).end(ROBOTS_TXT));
    const gatherer = robots as BoundedRobotsTxt;
    const context = (requestedUrl: string | undefined, finalDisplayedUrl: string) => ({
      baseArtifacts: { URL: { requestedUrl, finalDisplayedUrl } },
    });
    expect(await gatherer.getArtifact(context(`${server.origin}/bags/x`, `${server.origin}/bags/x`))).toEqual({
      status: 200,
      content: ROBOTS_TXT,
    });
    // The displayed page is the measured site's to choose; the requested URL is the gate's. A page shown on any other
    // origin (another port here), or Chromium's error page after a failed load, is never fetched from.
    for (const shown of [`${elsewhere.origin}/bags/x`, "chrome-error://chromewebdata/"]) {
      const refused = await gatherer.getArtifact(context(`${server.origin}/bags/x`, shown));
      expect(refused).toMatchObject({ status: null, content: null });
      expect(refused.errorMessage).toMatch(/not on the measured origin/);
    }
    expect(await gatherer.getArtifact(context(undefined, `${server.origin}/bags/x`))).toMatchObject({
      status: null,
      content: null,
    });
    expect(server.asked).toEqual(["/robots.txt"]);
    expect(elsewhere.asked).toEqual([]);
  });
});

describe("diagnostics name what the measured site controls with its control characters escaped", () => {
  const SITE = "https://example.com";
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  /** The three measured pages, built. */
  function built(): string {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-escape-"));
    folders.push(dir);
    for (const p of LIGHTHOUSE_PAGES) {
      const file = join(dir, `${p.path.slice(1)}.html`);
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `<!doctype html><title>${p.name}</title>`);
    }
    writeFileSync(join(dir, "robots.txt"), ROBOTS_TXT);
    return dir;
  }
  const serves =
    (dir: string) =>
    async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      const body = readFileSync(join(dir, `${new URL(url).pathname.slice(1)}.html`), "utf8");
      return {
        status: 200,
        contentEncoding: encoding,
        bytes: body.length,
        sha256: createHash("sha256").update(body).digest("hex"),
      };
    };
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the characters this test looks for.
  const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

  it("withholds a missing same-origin request path, an encoded line break in it too, so it neither leaks nor forges a workflow command", async () => {
    const dir = built();
    const forged = [`${SITE}/%0a::error::forged`, `${SITE}/drawings/%0d%0a::error::forged.svg`];
    const problems = await liveBuildProblems(
      dir,
      SITE,
      serves(dir),
      forged.map((url) => ({ url, status: 200, size: 1 })),
    );
    expect(problems).toEqual(
      forged.map(
        () => `lighthouse: ${SITE}${WITHHELD_PATH} is not a file of the built site, so it cannot be this build's`,
      ),
    );
    for (const problem of problems) {
      expect(problem).not.toMatch(CONTROL);
      expect(problem).not.toContain("forged");
    }
  });

  it("breaks every workflow command marker, the legacy ##[ form mid-line too, so no URL forges an annotation", async () => {
    const dir = built();
    const forged = [`${SITE}/%23%23%5Berror%5Dforged`, `${SITE}/::error::forged`, `${SITE}/x%20%23%23[warning]forged`];
    const problems = await liveBuildProblems(
      dir,
      SITE,
      serves(dir),
      forged.map((url) => ({ url, status: 200, size: 1 })),
    );
    expect(problems).toHaveLength(3);
    for (const problem of problems) {
      expect(problem).not.toContain("::");
      expect(problem).not.toContain("##[");
      expect(problem).not.toContain("forged");
    }
  });

  it("escapes them in the response body check and in a page's result lines too", () => {
    const dir = built();
    const run = readRun(
      lhr("/fabrics/ultra", {
        requests: [
          { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
          { url: `${ORIGIN}/a\nb`, resourceType: "Font", networkRequestTime: 10 },
        ],
        // The error is Chromium's, read for a file of the build, so it is printed: escaped.
        bodies: [{ url: `${ORIGIN}/fabrics/ultra`, error: "gone\r\n::error::forged" }],
      }),
    );
    const lines = [
      ...receivedBodyProblems(dir, ORIGIN, [run]),
      ...evaluatePage(page("fabric note"), [run, run, run]).lines,
    ];
    expect(lines.some((line) => line.includes(":\\u003aerror:\\u003aforged"))).toBe(true);
    for (const line of lines) {
      expect(line).not.toMatch(CONTROL);
      expect(line).not.toContain("::");
    }
  });

  it("writes each control character as its \\u escape, and leaves printable text alone", () => {
    expect(printable("a\nb\r\tc\u0000\u007f\u0085\u2028é %0a")).toBe(
      "a\\u000ab\\u000d\\u0009c\\u0000\\u007f\\u0085\\u2028é %0a",
    );
    expect(printable(printable("a\nb"))).toBe(printable("a\nb"));
  });

  it("writes :: as :\\u003a and ##[ as #\\u0023[, wherever they stand, and stays idempotent", () => {
    expect(printable("::error::forged")).toBe(":\\u003aerror:\\u003aforged");
    expect(printable("ok ##[error]forged")).toBe("ok #\\u0023[error]forged");
    expect(printable(decodeURIComponent("%23%23%5Berror%5Dforged"))).toBe("#\\u0023[error]forged");
    for (const text of [":::x", "::::", "###[x", "a\n::error::b ##[group]c", "https://example.com/a"]) {
      const once = printable(text);
      expect(once).not.toContain("::");
      expect(once).not.toContain("##[");
      expect(printable(once)).toBe(once);
    }
    expect(printable("https://example.com/a")).toBe("https://example.com/a");
  });

  /** A redirect target carrying credentials, a token and a fragment, none of which may reach a log. */
  const SECRET_URL = "https://user:secr3t@example.com/callback?token=leak123#frag";
  const LEAKS = ["secr3t", "token", "leak123", "frag", "callback"];
  const leaks = (text: string): string[] => LEAKS.filter((leak) => text.includes(leak));

  it("names a URL by its origin, and by its path only when the gate asks for it or the build has it, or as invalid", () => {
    expect(safeUrl(SECRET_URL)).toBe(`https://example.com${WITHHELD_PATH}`);
    expect(safeUrl("http://127.0.0.1:8828/a?b#c")).toBe(`http://127.0.0.1:8828${WITHHELD_PATH}`);
    expect(safeUrl("http://127.0.0.1:8828/fabrics/ultra?b#c")).toBe("http://127.0.0.1:8828/fabrics/ultra");
    expect(safeUrl("https://example.com/robots.txt")).toBe("https://example.com/robots.txt");
    expect(safeUrl("data:text/html,secret")).toBe("data:");
    expect(safeUrl("not a url")).toBe("<invalid url>");
    expect(safeUrl("https://example.com/::error::x")).toBe(`https://example.com${WITHHELD_PATH}`);
    const dir = built();
    writeFileSync(join(dir, "favicon.svg"), "<svg/>");
    expect(safeUrl("https://example.com/favicon.svg?v=1", dir)).toBe("https://example.com/favicon.svg");
    expect(safeUrl("https://example.com/favicon.svg")).toBe(`https://example.com${WITHHELD_PATH}`);
    expect(safeUrl("https://example.com/session/opaque-s3cr3t", dir)).toBe(`https://example.com${WITHHELD_PATH}`);
    expect(safeUrl("https://example.com/..%2Frobots.txt", dir)).toBe(`https://example.com${WITHHELD_PATH}`);
  });

  it("cuts down every URL in free text, a quote or bracket inside it included, up to the next whitespace", () => {
    const text = `failed: "${SECRET_URL}" then <https://example.com/a"?token=leak123> and (https://example.com/b'#frag)`;
    const cut = redactUrls(text);
    expect(leaks(cut)).toEqual([]);
    expect(cut).toContain(`https://example.com${WITHHELD_PATH}`);
    expect(redactUrls("no url here")).toBe("no url here");
    expect(redactUrls(`on ${ORIGIN}/uhmwpe-backpacks failed`)).toBe(`on ${ORIGIN}/uhmwpe-backpacks failed`);
  });

  it("never shows a redirect target, its path, credentials, query or fragment", () => {
    for (const key of ["mainDocumentUrl", "finalDisplayedUrl"]) {
      let thrown = "";
      try {
        readRun(lhr("/fabrics/ultra", { [key]: SECRET_URL }));
      } catch (error) {
        thrown = (error as Error).message;
      }
      expect(thrown).toBe(
        `lighthouse result: ${key} is not the requested ${ORIGIN}/fabrics/ultra: redirected off the measured page`,
      );
      expect(leaks(thrown)).toEqual([]);
    }
    const run = readRun(
      lhr("/fabrics/ultra", {
        requests: [
          { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
          { url: SECRET_URL, resourceType: "Font", networkRequestTime: 10 },
        ],
      }),
    );
    const lines = evaluatePage(page("fabric note"), [run, run, run], built()).lines;
    expect(lines.some((line) => line.includes(`Font https://example.com${WITHHELD_PATH}`))).toBe(true);
    expect(leaks(lines.join("\n"))).toEqual([]);
  });

  /** A same-origin path carrying an opaque credential, which the measured site could redirect to or load. */
  const OPAQUE = "/session/opaque-s3cr3t-4f9a";

  it("names a request in a page's result lines by its path only when it is a file of the build", () => {
    const dir = built();
    mkdirSync(join(dir, "assets"), { recursive: true });
    writeFileSync(join(dir, FONT.slice(ORIGIN.length + 1)), "font");
    const run = readRun(
      lhr("/fabrics/ultra", {
        requests: [
          { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
          { url: FONT, resourceType: "Font", networkRequestTime: 10 },
          { url: `${ORIGIN}${OPAQUE}`, resourceType: "Document", networkRequestTime: 11 },
        ],
      }),
    );
    const lines = evaluatePage(page("fabric note"), [run, run, run], dir).lines.join("\n");
    expect(lines).toContain(`Font ${FONT}`);
    expect(lines).toContain(`Document ${ORIGIN}${WITHHELD_PATH}`);
    expect(lines).not.toContain("opaque");
    // With no build to look in, only the gate's own paths are named.
    expect(evaluatePage(page("fabric note"), [run, run, run]).lines.join("\n")).not.toContain("archivo");
  });

  it("never names a same-origin path outside the build that a run was redirected to or loaded", async () => {
    const dir = built();
    const run = readRun(
      lhr("/fabrics/ultra", {
        requests: [
          {
            url: `${ORIGIN}/fabrics/ultra`,
            resourceType: "Document",
            networkRequestTime: 0,
            resourceSize: readFileSync(join(dir, "fabrics", "ultra.html")).length,
          },
          { url: `${ORIGIN}${OPAQUE}`, resourceType: "Document", networkRequestTime: 5, statusCode: 302 },
          { url: `${ORIGIN}${OPAQUE}/next?token=leak123`, resourceType: "Document", networkRequestTime: 6 },
        ],
        documents: [
          { url: `${ORIGIN}/fabrics/ultra`, headers: SENT },
          { url: `${ORIGIN}${OPAQUE}`, headers: {} },
        ],
      }),
    );
    writeFileSync(join(dir, "_headers"), HEADERS);
    const received = receivedBodyProblems(dir, ORIGIN, [run]);
    const live = await liveBuildProblems(dir, ORIGIN, serves(dir), loadedRequests([run]));
    expect(received.length).toBeGreaterThan(0);
    expect(live).toEqual([
      `lighthouse: ${ORIGIN}${WITHHELD_PATH} answered a run HTTP 302, not 200`,
      `lighthouse: ${ORIGIN}${WITHHELD_PATH} carries a query string, which no file of this build is served under, so it cannot be this build's`,
      `lighthouse: ${ORIGIN}${WITHHELD_PATH} is not a file of the built site, so it cannot be this build's`,
    ]);
    for (const line of [...received, ...live]) {
      expect(line).not.toContain("opaque");
      expect(line).not.toContain("s3cr3t");
      expect(line).not.toContain("leak123");
    }
  });

  it("prints none of Lighthouse CI's log in CI, and locally only its last lines with every URL cut down", () => {
    const log = `Running Lighthouse on ${SECRET_URL}\nRuntime error: redirected to ${SECRET_URL}\n::error::forged\n`;
    for (const env of [{ CI: "true" }, { GITHUB_ACTIONS: "true" }]) {
      const lines = collectFailureLines(log, env);
      expect(lines).toEqual([
        "lighthouse: Lighthouse CI's output is not printed in CI, as it names URLs the measured site controls; it stays in lhci.log in the reports folder",
      ]);
    }
    const local = collectFailureLines(log, {});
    expect(local).toEqual([
      `lhci: Running Lighthouse on https://example.com${WITHHELD_PATH}`,
      `lhci: Runtime error: redirected to https://example.com${WITHHELD_PATH}`,
      "lhci: :\\u003aerror:\\u003aforged",
    ]);
    expect(leaks(local.join("\n"))).toEqual([]);
  });

  it("shows only the escaped last lines of Lighthouse CI's own output", () => {
    const log = ["Running Lighthouse 3 time(s) on http://127.0.0.1:8828/", "", "::error::forged", "##[error]forged"];
    expect(logTail(log.join("\r\n"), 2)).toEqual([":\\u003aerror:\\u003aforged", "#\\u0023[error]forged"]);
    expect(logTail(log.join("\n"), 20)).toHaveLength(3);
  });
});

describe("loadedRequests", () => {
  it("lists every request of each run, before and after its largest paint, with its status and size, and its LCP image", () => {
    const bag = page("bag page").path;
    const run = readRun(
      lhr(bag, {
        snippet: sketchSnippet,
        requests: [
          { url: `${ORIGIN}${bag}`, resourceType: "Document", networkRequestTime: 0, resourceSize: 18_113 },
          { url: FONT, resourceType: "Font", networkRequestTime: 12 },
          { url: SKETCH, resourceType: "Image", networkRequestTime: 20 },
          { url: SCRIPT, resourceType: "Script", networkRequestTime: 300 },
          { url: `${ORIGIN}/favicon.svg`, resourceType: "Other", networkRequestTime: 310, statusCode: 404 },
        ],
      }),
    );
    expect(loadedRequests([run])).toEqual([
      { url: `${ORIGIN}${bag}`, status: 200, size: 18_113 },
      { url: FONT, status: 200, size: SIZE },
      { url: SKETCH, status: 200, size: SIZE },
      { url: SCRIPT, status: 200, size: SIZE },
      { url: `${ORIGIN}/favicon.svg`, status: 404, size: SIZE },
    ]);
    // An LCP image the request table does not hold is still checked against the live site, without a status or size.
    const missing = readRun(lhr(bag, { snippet: sketchSnippet }));
    expect(loadedRequests([missing])).toContainEqual({ url: SKETCH });
  });

  it("refuses a request row without its status or decoded size, rather than skipping its check", () => {
    for (const field of ["statusCode", "resourceSize"]) {
      const result = lhr("/fabrics/ultra") as {
        audits: { "network-requests": { details: { items: Record<string, unknown>[] } } };
      };
      delete (result.audits["network-requests"].details.items[1] as Record<string, unknown>)[field];
      expect(() => readRun(result)).toThrow(new RegExp(`network-requests item 1 ${field}`));
    }
  });
});

describe("chromeFlags", () => {
  /** Chromium's egress rules for the local server: only http://127.0.0.1:8828 is reached. */
  const LOCAL_EGRESS =
    '--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" --proxy-server=http://egress-blocked.invalid --proxy-bypass-list="<-loopback>;http://127.0.0.1:8828" --force-webrtc-ip-handling-policy=disable_non_proxied_udp --disable-quic --disable-blink-features=SharedWorker';

  it("keeps Chromium's sandbox on everywhere but a GitHub-hosted Linux runner", () => {
    const local = [`--settings.chromeFlags=${LOCAL_EGRESS}`];
    expect(chromeFlags("darwin", {}, ORIGIN)).toEqual(local);
    expect(chromeFlags("darwin", { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" }, ORIGIN)).toEqual(
      local,
    );
    expect(chromeFlags("linux", {}, ORIGIN)).toEqual(local);
    expect(chromeFlags("linux", { GITHUB_ACTIONS: "false", RUNNER_ENVIRONMENT: "github-hosted" }, ORIGIN)).toEqual(
      local,
    );
    expect(chromeFlags("linux", { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "self-hosted" }, ORIGIN)).toEqual(local);
    expect(chromeFlags("linux", { GITHUB_ACTIONS: "true" }, ORIGIN)).toEqual(local);
    expect(chromeFlags("linux", { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" }, ORIGIN)).toEqual([
      `--settings.chromeFlags=--no-sandbox ${LOCAL_EGRESS}`,
    ]);
  });

  it("lets Chromium resolve only the measured host and reach only its origin, locally and live", () => {
    expect(chromeFlags("darwin", {}, "http://127.0.0.1:8828")).toEqual([`--settings.chromeFlags=${LOCAL_EGRESS}`]);
    expect(chromeFlags("darwin", {}, "https://carryjournal.com")).toEqual([
      '--settings.chromeFlags=--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE carryjournal.com" --proxy-server=http://egress-blocked.invalid --proxy-bypass-list="<-loopback>;https://carryjournal.com:443" --force-webrtc-ip-handling-policy=disable_non_proxied_udp --disable-quic --disable-blink-features=SharedWorker',
    ]);
  });

  it("reaches Chromium as separate flags with their values whole, through Lighthouse CI and Lighthouse", async () => {
    const lhciRequire = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
    const yargs = lhciRequire("yargs") as (args: string[]) => { parse(): { settings: Record<string, unknown> } };
    const flags = chromeFlags("linux", { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" }, ORIGIN);
    const settings = yargs(collectArgs(ORIGIN, flags)).parse().settings;
    // Lighthouse CI appends its headless flag to the string, then Lighthouse splits it (`parseChromeFlags`).
    const yargsParser = createRequire(join(LIGHTHOUSE_DIR, "package.json"))("yargs-parser") as (
      text: string,
      options: unknown,
    ) => Record<string, unknown>;
    const parsed = yargsParser(`${String(settings.chromeFlags)} --headless=new`, {
      configuration: { "camel-case-expansion": false, "boolean-negation": false },
    });
    expect(parsed).toEqual({
      _: [],
      "no-sandbox": true,
      "host-resolver-rules": "MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
      "proxy-server": "http://egress-blocked.invalid",
      "proxy-bypass-list": "<-loopback>;http://127.0.0.1:8828",
      "force-webrtc-ip-handling-policy": "disable_non_proxied_udp",
      "disable-quic": true,
      "disable-blink-features": "SharedWorker",
      headless: "new",
    });
  });

  it("refuses an origin whose host could not be written into the rules as one exact name", () => {
    for (const base of [
      "https://a,b.example.com",
      'https://a"b.example.com',
      "https://a;b.example.com",
      "https://*.example.com",
      "https://[::1]",
      "https://user:pw@example.com",
      "https://example.com/path",
      "https://example.com/?q=1",
      "ftp://example.com",
      "not a url",
    ]) {
      expect(() => chromeFlags("darwin", {}, base), base).toThrow(/egress rules/);
    }
  });
});

describe("answersOk", () => {
  const servers: { close: () => Promise<void> }[] = [];
  afterAll(async () => {
    for (const server of servers) await server.close();
  });

  it("is ready only on a 200 the server itself answers, never following a redirect", async () => {
    const elsewhere = await serve((_request, response) => response.end("ok"));
    const local = await serve((request, response) => {
      if (request.url === "/moved") response.writeHead(302, { location: `${elsewhere.origin}/taken` });
      else if (request.url === "/empty") response.writeHead(204);
      else if (request.url === "/missing") response.writeHead(404);
      response.end();
    });
    servers.push(elsewhere, local);
    const signal = AbortSignal.timeout(5000);
    expect(await answersOk(`${local.origin}/`, signal)).toBe(true);
    expect(await answersOk(`${local.origin}/empty`, signal)).toBe(false);
    expect(await answersOk(`${local.origin}/missing`, signal)).toBe(false);
    await expect(answersOk(`${local.origin}/moved`, signal)).rejects.toThrow();
    expect(elsewhere.asked).toEqual([]);
  });

  it("gives up at once when its signal aborts", async () => {
    const stalled = await serve(() => {});
    servers.push(stalled);
    const stop = new AbortController();
    const probe = answersOk(`${stalled.origin}/`, AbortSignal.any([stop.signal, AbortSignal.timeout(60_000)]));
    await vi.waitFor(() => expect(stalled.asked).toEqual(["/"]));
    stop.abort(new Error("stopped by SIGINT"));
    await expect(probe).rejects.toThrow("stopped by SIGINT");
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

describe("evaluatePage warn mode for the two runner-sensitive speed budgets", () => {
  const three = (path: string, s: Synthetic = {}): ReturnType<typeof readRun>[] =>
    [0, 1, 2].map(() => readRun(lhr(path, s)));

  const bagRequests = [
    { url: `${ORIGIN}/bags/aer-travel-pack-4-28l`, resourceType: "Document", networkRequestTime: 0 },
    { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
    { url: FONT, resourceType: "Font", networkRequestTime: 12 },
  ];

  it.each(["identical-to-base", "main", "live"] as const)(
    "warns on text-led LCP minus TTFB (>= 100 ms) and content-page TBT (> 0 ms) in %s warn mode",
    (warnReason) => {
      const listing = evaluatePage(page("listing"), three("/uhmwpe-backpacks", { afterTtfb: [145] }), undefined, {
        warnReason,
      });
      expect(listing.ok).toBe(true);
      expect(listing.failures).toEqual([]);
      expect(listing.warnings).toHaveLength(1);
      expect(listing.warnings[0]).toContain("LCP minus TTFB: 145 ms");
      expect(listing.warnings[0]).toContain("budget under 100 ms");
      expect(listing.warnings[0]).toContain("warning only:");
      expect(listing.lines.join("\n")).toContain("  WARN LCP minus TTFB: 145 ms");

      const fabric = evaluatePage(
        page("fabric note"),
        three("/fabrics/ultra", { afterTtfb: [120], tbt: 15 }),
        undefined,
        { warnReason },
      );
      expect(fabric.ok).toBe(true);
      expect(fabric.failures).toEqual([]);
      expect(fabric.warnings).toHaveLength(2);
      expect(fabric.warnings[0]).toContain("total blocking time: 15 ms");
      expect(fabric.warnings[0]).toContain("budget 0 ms");
      expect(fabric.warnings[1]).toContain("LCP minus TTFB: 120 ms");
      expect(fabric.warnings[1]).toContain("budget under 100 ms");

      const bag = evaluatePage(
        page("bag page"),
        three("/bags/aer-travel-pack-4-28l", { tbt: 12, snippet: sketchSnippet, requests: bagRequests }),
        undefined,
        { warnReason },
      );
      expect(bag.ok).toBe(true);
      expect(bag.failures).toEqual([]);
      expect(bag.warnings).toHaveLength(1);
      expect(bag.warnings[0]).toContain("total blocking time: 12 ms");
      expect(bag.warnings[0]).toContain("budget 0 ms");
    },
  );

  it("still fails every other check in warn mode: scores, CLS, server response, requests before LCP, image-led LCP, listing TBT and wrong run count", () => {
    const warn = { warnReason: "identical-to-base" as const };
    // Listing TBT (under 50 ms) is NOT one of the two warn budgets.
    expect(evaluatePage(page("listing"), three("/uhmwpe-backpacks", { tbt: 50 }), undefined, warn).ok).toBe(false);
    // Image-led LCP minus TTFB (under 300 ms) is NOT one of the two warn budgets.
    const slowBag = three("/bags/aer-travel-pack-4-28l", {
      afterTtfb: [100, 100, 100],
      snippet: sketchSnippet,
      requests: bagRequests,
    });
    expect(evaluatePage(page("bag page"), slowBag, undefined, warn).ok).toBe(false);
    // Missing LCP image on image-led page still fails.
    expect(evaluatePage(page("bag page"), three("/bags/aer-travel-pack-4-28l"), undefined, warn).ok).toBe(false);
    // Scores still fail.
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { performance: 0.94 }), undefined, warn).ok).toBe(
      false,
    );
    expect(
      evaluatePage(page("fabric note"), three("/fabrics/ultra", { accessibility: 0.99 }), undefined, warn).ok,
    ).toBe(false);
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { seo: 0.99 }), undefined, warn).ok).toBe(false);
    const badBp = lhr("/fabrics/ultra") as { categories: { "best-practices": { score: number } } };
    badBp.categories["best-practices"].score = 0.99;
    expect(
      evaluatePage(page("fabric note"), [readRun(badBp), readRun(badBp), readRun(badBp)], undefined, warn).ok,
    ).toBe(false);
    // CLS still fails.
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { cls: 0.001 }), undefined, warn).ok).toBe(false);
    // Server response still fails.
    expect(
      evaluatePage(page("fabric note"), three("/fabrics/ultra", { serverResponse: 100 }), undefined, warn).ok,
    ).toBe(false);
    // Requests before LCP (count and kind) still fail.
    expect(
      evaluatePage(page("fabric note"), three("/fabrics/ultra", { renderBlocking: [SCRIPT] }), undefined, warn).ok,
    ).toBe(false);
    // Wrong number of runs still fails.
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra").slice(0, 2), undefined, warn).ok).toBe(false);
    // A warning alongside a real failure still fails overall and keeps both lists.
    const both = evaluatePage(
      page("fabric note"),
      three("/fabrics/ultra", { afterTtfb: [130], cls: 0.05 }),
      undefined,
      warn,
    );
    expect(both.ok).toBe(false);
    expect(both.warnings).toHaveLength(1);
    expect(both.failures).toHaveLength(1);
  });

  it("formats GitHub warning annotations with control characters, markers and % escaped", () => {
    const line = warningAnnotation("lighthouse: WARN fabric note (/fabrics/ultra) 100% bad\n::error::x");
    expect(line).toBe(
      "::warning title=Lighthouse speed budget::lighthouse: WARN fabric note (/fabrics/ultra) 100%25 bad\\u000a:\\u003aerror:\\u003ax",
    );
  });
});

describe("parseLighthouseArgs", () => {
  const BUILT = "lighthouse-artifact/public-site";

  it("accepts local default, warn-only local, live default and warn live arguments", () => {
    expect(parseLighthouseArgs([])).toEqual({
      ok: true,
      live: undefined,
      warnReason: undefined,
      baseSite: undefined,
    });
    expect(parseLighthouseArgs(["--warn-speed-budgets", "main"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: "main",
      baseSite: undefined,
    });
    expect(parseLighthouseArgs(["--base-url", "https://example.com", "--built", BUILT])).toEqual({
      ok: true,
      live: "https://example.com",
      built: BUILT,
      warnReason: undefined,
      baseSite: undefined,
    });
    expect(
      parseLighthouseArgs(["--warn-speed-budgets", "live", "--base-url", "https://example.com", "--built", BUILT]),
    ).toEqual({
      ok: true,
      live: "https://example.com",
      built: BUILT,
      warnReason: "live",
      baseSite: undefined,
    });
  });

  it.each([
    [["--warn-speed-budgets"]],
    [["--warn-speed-budgets", ""]],
    [["--warn-speed-budgets", "identical-to-base"]],
    [["--warn-speed-budgets", "unknown"]],
    [["--warn-speed-budgets=main"]],
    [["--warn-speed-budgets", "main", "--warn-speed-budgets", "main"]],
    [["--base-url", "https://example.com", "--built", BUILT, "--warn-speed-budgets", "live"]],
  ])("refuses invalid warn flag %j", (args) => {
    const result = parseLighthouseArgs(args);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("usage: lighthouse.ts");
  });

  it("makes the CLI exit with 2 before loading Playwright on a bad --warn-speed-budgets flag", () => {
    const cli = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
    const res = spawnSync("bun", [cli, "--warn-speed-budgets", "bogus"], { encoding: "utf8" });
    expect(res.status).toBe(2);
    expect(res.stdout).toBe("");
    expect(res.stderr).toContain("usage: lighthouse.ts");
  });

  it("accepts --base-site <file> and refuses missing, empty, flag-like, repeated or conflicting --base-site arguments", () => {
    expect(parseLighthouseArgs(["--base-site", "/tmp/base.json"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: undefined,
      baseSite: "/tmp/base.json",
    });
    for (const bad of [
      ["--base-site"],
      ["--base-site", ""],
      ["--base-site", "--other"],
      ["--base-site", "/tmp/a.json", "--base-site", "/tmp/b.json"],
      ["--base-site", "/tmp/a.json", "--warn-speed-budgets", "main"],
      ["--warn-speed-budgets", "main", "--base-site", "/tmp/a.json"],
      ["--base-site", "/tmp/a.json", "--base-url", "https://example.com", "--built", BUILT],
    ]) {
      const res = parseLighthouseArgs(bad);
      expect(res.ok, bad.join(" ")).toBe(false);
    }
  });

  it("accepts --base-dir <folder> only after --base-site <file>, and exits 2 on any other use without echoing it", () => {
    expect(parseLighthouseArgs(["--base-site", "/tmp/base.json", "--base-dir", "/tmp/base"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: undefined,
      baseSite: "/tmp/base.json",
      baseDir: "/tmp/base",
    });
    const site = ["--base-site", "/tmp/a.json"];
    const dir = ["--base-dir", "/tmp/private-name"];
    for (const bad of [
      dir,
      [...dir, ...site],
      [...site, "--base-dir"],
      [...site, "--base-dir", ""],
      [...site, "--base-dir", "--other"],
      [...site, "--base-dir=/tmp/private-name"],
      [...site, ...dir, ...dir],
      [...site, ...dir, "--warn-speed-budgets", "main"],
      [...site, ...dir, "--base-url", "https://example.com", "--built", BUILT],
      ["--warn-speed-budgets", "main", ...dir],
      ["--base-url", "https://example.com", "--built", BUILT, ...dir],
    ]) {
      const res = parseLighthouseArgs(bad);
      expect(res.ok, bad.join(" ")).toBe(false);
      if (!res.ok) expect(res.error).not.toContain("private-name");
    }
    const cli = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
    const res = spawnSync("bun", [cli, ...dir], { encoding: "utf8" });
    expect(res.status).toBe(2);
    expect(res.stdout).toBe("");
    expect(res.stderr).not.toContain("private-name");
  });
});

describe("pageUnchangedFromBase and loadBaseSite", () => {
  const CSS = `${ORIGIN}/assets/page-abc123.css`;
  const FIGURE = `${ORIGIN}/fabrics/figures/ultra-1.svg`;
  const H = (s: string): string => createHash("sha256").update(s).digest("hex");
  const BASE_HEADERS = [
    "/*",
    "  Content-Security-Policy: default-src 'none'; script-src 'self' 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='; style-src 'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'",
    "  Strict-Transport-Security: max-age=31536000; includeSubDomains",
    "  X-Content-Type-Options: nosniff",
    "",
  ].join("\n");

  const baseFiles = (): Map<string, string> =>
    new Map([
      ["fabrics/ultra.html", H("ultra-v1")],
      ["assets/page-abc123.css", H("css-v1")],
      ["assets/controls-abc123.js", H("js-v1")],
      ["assets/archivo-latin-abc123.woff2", H("font-v1")],
      ["fabrics/figures/ultra-1.svg", H("fig-v1")],
      ["favicon.svg", H("fav-v1")],
      ["bags/other-bag.html", H("bag-v1")],
      ["drawings/ct21/sketch/front.svg", H("ct21-v1")],
    ]);

  const makeSnap = (
    overrides: Partial<{
      config: string;
      headers: string | null;
      redirects: string | null;
      files: Map<string, string>;
    }> = {},
  ): SiteSnapshot => ({
    config: overrides.config ?? '{"name":"carry-journal"}',
    headers: "headers" in overrides ? (overrides.headers ?? null) : BASE_HEADERS,
    redirects: "redirects" in overrides ? (overrides.redirects ?? null) : "/ /uhmwpe-backpacks 302\n",
    files: overrides.files ?? baseFiles(),
  });

  const makeUltraRun = (files: ReadonlyMap<string, string>, extra: Synthetic = {}) => {
    const requests = extra.requests ?? [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0, finished: true },
      { url: CSS, resourceType: "Stylesheet", networkRequestTime: 5, finished: true },
      { url: FONT, resourceType: "Font", networkRequestTime: 10, finished: true },
      { url: SCRIPT, resourceType: "Script", networkRequestTime: 15, finished: true },
      { url: FIGURE, resourceType: "Image", networkRequestTime: 20, finished: true },
      { url: `${ORIGIN}/favicon.svg`, resourceType: "Other", networkRequestTime: 30, finished: true },
    ];
    const hashFor = (url: string): string => {
      const p = new URL(url).pathname.slice(1);
      return files.get(p) ?? files.get(`${p}.html`) ?? EMPTY_SHA256;
    };
    const bodies = extra.bodies ?? requests.map((r) => ({ url: r.url, sha256: hashFor(r.url) }));
    return readRun(lhr("/fabrics/ultra", { ...extra, requests, bodies }));
  };

  it("marks an unchanged page as unchanged (and warns in evaluatePage), even when an unloaded file or another page's CSP hash changed", () => {
    const base = makeSnap();
    const headFiles = baseFiles();
    headFiles.set("bags/other-bag.html", H("bag-v2"));
    headFiles.set("drawings/ct21/sketch/front.svg", H("ct21-v2"));
    const headHeaders = BASE_HEADERS.replace(
      "'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='",
      "'sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=' 'sha256-CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC='",
    );
    const head = makeSnap({ files: headFiles, headers: headHeaders });
    const runs = [0, 1, 2].map(() => makeUltraRun(head.files, { afterTtfb: [140], tbt: 15 }));

    expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, head)).toEqual({ unchanged: true });
    const evaluated = evaluatePage(page("fabric note"), runs, undefined, { warnReason: "identical-to-base" });
    expect(evaluated.ok).toBe(true);
    expect(evaluated.warnings).toHaveLength(2);
    expect(evaluated.warnings[0]).toContain("fabric note (/fabrics/ultra)");
    expect(evaluated.warnings[0]).toContain("15 ms");
    expect(evaluated.warnings[0]).toContain("budget 0 ms");
  });

  it.each([
    ["page HTML", "fabrics/ultra.html"],
    ["loaded stylesheet", "assets/page-abc123.css"],
    ["loaded script", "assets/controls-abc123.js"],
    ["loaded font", "assets/archivo-latin-abc123.woff2"],
    ["loaded picture", "fabrics/figures/ultra-1.svg"],
  ])("marks the page as changed when %s differs from base", (_label, file) => {
    const base = makeSnap();
    const headFiles = baseFiles();
    headFiles.set(file, H(`${file}-v2`));
    const head = makeSnap({ files: headFiles });
    const runs = [0, 1, 2].map(() => makeUltraRun(head.files));

    const result = pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, head);
    expect(result.unchanged).toBe(false);
    if (!result.unchanged) expect(result.reason).toContain(file);
  });

  it("marks the page as changed when a changed file is loaded on only one of the three runs", () => {
    const base = makeSnap();
    const headFiles = baseFiles();
    headFiles.set("drawings/ct21/sketch/front.svg", H("ct21-v2"));
    const head = makeSnap({ files: headFiles });
    const run1 = makeUltraRun(head.files);
    const run2 = makeUltraRun(head.files, {
      requests: [
        { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0, finished: true },
        {
          url: `${ORIGIN}/drawings/ct21/sketch/front.svg`,
          resourceType: "Image",
          networkRequestTime: 10,
          finished: true,
        },
      ],
    });
    const run3 = makeUltraRun(head.files);

    const result = pageUnchangedFromBase(page("fabric note"), [run1, run2, run3], ORIGIN, base, head);
    expect(result.unchanged).toBe(false);
  });

  it("marks the page as changed on cross-origin, data:, failed, unfinished, redirected, query-string, unmatchable or ambiguous requests", () => {
    const base = makeSnap();
    const head = makeSnap();
    const okRun = () => makeUltraRun(head.files);
    const pageReq = { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0, finished: true };
    const pageBody = [{ url: `${ORIGIN}/fabrics/ultra`, sha256: head.files.get("fabrics/ultra.html") as string }];
    const withOne = (extra: Synthetic) =>
      pageUnchangedFromBase(
        page("fabric note"),
        [okRun(), makeUltraRun(head.files, extra), okRun()],
        ORIGIN,
        base,
        head,
      ).unchanged;

    expect(
      withOne({
        requests: [
          pageReq,
          { url: FOREIGN_FONT, resourceType: "Font", networkRequestTime: 10, statusCode: -1, finished: false },
        ],
        bodies: pageBody,
      }),
    ).toBe(false);
    expect(
      withOne({
        requests: [
          pageReq,
          {
            url: "data:image/svg+xml,<svg/>",
            resourceType: "Image",
            networkRequestTime: 10,
            statusCode: 200,
            finished: true,
          },
        ],
        bodies: pageBody,
      }),
    ).toBe(false);
    for (const extra of [
      { statusCode: 404, finished: true },
      { statusCode: -1, finished: false },
      { statusCode: 200, finished: false },
      { statusCode: 301, finished: true },
      { statusCode: 302, finished: true },
      { statusCode: 308, finished: true },
    ]) {
      expect(
        withOne({ requests: [pageReq, { url: SCRIPT, resourceType: "Script", networkRequestTime: 10, ...extra }] }),
      ).toBe(false);
    }
    expect(
      withOne({
        requests: [pageReq, { url: `${SCRIPT}?v=1`, resourceType: "Script", networkRequestTime: 10, finished: true }],
      }),
    ).toBe(false);
    expect(
      withOne({
        requests: [
          pageReq,
          {
            url: `${ORIGIN}/assets%2fcontrols-abc123.js`,
            resourceType: "Script",
            networkRequestTime: 10,
            finished: true,
          },
        ],
      }),
    ).toBe(false);

    const missingInBase = makeSnap({
      files: new Map([...baseFiles()].filter(([k]) => k !== "assets/controls-abc123.js")),
    });
    expect(
      pageUnchangedFromBase(page("fabric note"), [okRun(), okRun(), okRun()], ORIGIN, missingInBase, head).unchanged,
    ).toBe(false);
    const ambigFiles = baseFiles();
    ambigFiles.set("fabrics/ultra", H("other"));
    const ambig = makeSnap({ files: ambigFiles });
    expect(
      pageUnchangedFromBase(page("fabric note"), [okRun(), okRun(), okRun()], ORIGIN, ambig, ambig).unchanged,
    ).toBe(false);
    expect(withOne({ bodies: [...pageBody, { url: SCRIPT, error: "its load failed" }] })).toBe(false);
    expect(withOne({ requests: [pageReq], bodies: [{ url: `${ORIGIN}/fabrics/ultra`, sha256: H("tampered") }] })).toBe(
      false,
    );
    expect(pageUnchangedFromBase(page("fabric note"), [okRun(), okRun()], ORIGIN, base, head).unchanged).toBe(false);
  });

  it("marks the page as changed when _redirects, serving config or non-hash _headers differ", () => {
    const base = makeSnap();
    const runs = [0, 1, 2].map(() => makeUltraRun(base.files));

    expect(
      pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, makeSnap({ config: '{"name":"other"}' }))
        .unchanged,
    ).toBe(false);
    expect(
      pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, makeSnap({ redirects: "/ /other 200\n" }))
        .unchanged,
    ).toBe(false);
    expect(
      pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, makeSnap({ redirects: null })).unchanged,
    ).toBe(false);
    expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, makeSnap({ headers: null })).unchanged).toBe(
      false,
    );
    expect(
      pageUnchangedFromBase(
        page("fabric note"),
        runs,
        ORIGIN,
        base,
        makeSnap({ headers: `${BASE_HEADERS}/fabrics/figures/ultra-1.svg\n  ! Cache-Control\n` }),
      ).unchanged,
    ).toBe(false);
    expect(
      pageUnchangedFromBase(
        page("fabric note"),
        runs,
        ORIGIN,
        base,
        makeSnap({ headers: BASE_HEADERS.replace("nosniff", "other") }),
      ).unchanged,
    ).toBe(false);
  });

  it("counts a page as changed when a run's record of its requests is incomplete", () => {
    const snap = makeSnap();
    const requests = [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0, finished: true },
      { url: CSS, resourceType: "Stylesheet", networkRequestTime: 5, finished: true },
    ];
    const compare = (run: ReturnType<typeof makeUltraRun>) =>
      pageUnchangedFromBase(page("fabric note"), [run, run, run], ORIGIN, snap, snap);
    const run = makeUltraRun(snap.files, { requests });
    expect(compare(run)).toEqual({ unchanged: true });

    const unfinished = run.loaded.map(({ url, status, size }) => ({ url, status, size }));
    expect(compare({ ...run, loaded: unfinished }).unchanged).toBe(false);
    const extraBody = { url: FIGURE, sha256: H("fig-v1") };
    expect(compare({ ...run, bodies: [...run.bodies, extraBody as (typeof run.bodies)[number]] })).toEqual({
      unchanged: false,
      reason: "a run received a response with no request on record",
    });
  });

  it("counts every page as changed when _redirects is missing, empty or serves a file at another address, even on both sides", () => {
    for (const redirects of [
      null,
      "",
      "\n",
      "/ /uhmwpe-backpacks 302\n/favicon.svg /fabrics/figures/ultra-1.svg 200\n",
    ]) {
      const snap = makeSnap({ redirects });
      const runs = [0, 1, 2].map(() => makeUltraRun(snap.files));
      expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, snap, snap).unchanged, String(redirects)).toBe(
        false,
      );
    }
  });

  it("reads no rewrite into a comment in _redirects", () => {
    const snap = makeSnap({ redirects: "# the target should return HTTP 200\n/ /uhmwpe-backpacks 302\n" });
    const runs = [0, 1, 2].map(() => makeUltraRun(snap.files));
    expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, snap, snap)).toEqual({ unchanged: true });
  });

  it("calls a page changed only on a real difference: an edited or renamed file, or other serving rules", () => {
    const base = makeSnap();
    const compare = (b: SiteSnapshot, h: SiteSnapshot) =>
      pageUnchangedFromBase(
        page("fabric note"),
        [0, 1, 2].map(() => makeUltraRun(h.files)),
        ORIGIN,
        b,
        h,
      );
    const edited = makeSnap({ files: baseFiles().set("fabrics/ultra.html", H("ultra-v2")) });
    expect(compare(base, edited)).toMatchObject({ changed: true });
    // An edited script gets a new name, so base has no file of that name.
    const others = [...baseFiles()].filter(([file]) => file !== "assets/controls-abc123.js");
    const old = makeSnap({ files: new Map([...others, ["assets/controls-old000.js", H("js-v0")]]) });
    expect(compare(old, base)).toEqual({
      unchanged: false,
      changed: true,
      reason: "loaded file assets/controls-abc123.js is not in base",
    });
    expect(compare(base, makeSnap({ config: '{"name":"other"}' }))).toMatchObject({ changed: true });
    expect(compare(base, makeSnap({ redirects: "/ /other 302\n" }))).toMatchObject({ changed: true });
    const header = makeSnap({ headers: BASE_HEADERS.replace("nosniff", "other") });
    expect(compare(base, header)).toMatchObject({ changed: true });
  });

  it("never calls a page changed when a record is invalid, though its HTML differs from base too", () => {
    const base = makeSnap();
    const head = makeSnap({ files: baseFiles().set("fabrics/ultra.html", H("ultra-v2")) });
    const pageReq = { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0, finished: true };
    const script = { url: SCRIPT, resourceType: "Script", networkRequestTime: 10, finished: true };
    const good = () => makeUltraRun(head.files);
    const compare = (last: ReturnType<typeof good>, b = base, h = head) =>
      pageUnchangedFromBase(page("fabric note"), [good(), good(), last], ORIGIN, b, h);
    expect(compare(good())).toMatchObject({ changed: true });
    const whole = good();
    const invalid = [
      ...[
        { ...script, statusCode: 404 },
        { ...script, statusCode: 302 },
        { ...script, finished: false },
        { ...script, url: `${SCRIPT}?v=1` },
        { ...script, url: "https://example.com/a.js" },
        { ...script, url: `${ORIGIN}/assets/missing.js` },
      ].map((request) => compare(makeUltraRun(head.files, { requests: [pageReq, request] }))),
      compare({ ...whole, bodies: whole.bodies.slice(0, -1) }),
      compare({ ...whole, loaded: whole.loaded.slice(0, -1) }),
      pageUnchangedFromBase(page("fabric note"), [good(), good()], ORIGIN, base, head),
      ...[null, "", "/a /b 200\n"].flatMap((redirects) => [
        compare(good(), makeSnap({ redirects }), head),
        compare(good(), base, makeSnap({ redirects, files: new Map(head.files) })),
      ]),
      compare(good(), makeSnap({ headers: null }), head),
      compare(good(), base, makeSnap({ headers: "", files: new Map(head.files) })),
      compare(good(), makeSnap({ files: baseFiles().set("fabrics/ultra", H("twice")) }), head),
    ];
    for (const [i, result] of invalid.entries()) {
      expect(result.unchanged, String(i)).toBe(false);
      expect(result, String(i)).not.toHaveProperty("changed");
    }
  });

  it("lets a miss go to paired loads only on a changed page, with both builds recorded and a base checkout", () => {
    const base = makeSnap();
    const head = makeSnap({ files: baseFiles().set("fabrics/ultra.html", H("ultra-v2")) });
    const runs = [0, 1, 2].map(() => makeUltraRun(head.files, { tbt: 12 }));
    const mode = (b?: SiteSnapshot, h?: SiteSnapshot, canPair = true) =>
      speedBudgetMode(page("fabric note"), runs, ORIGIN, b, h, undefined, canPair);
    expect(mode(base, head)).toMatchObject({ pairable: true, warnReason: undefined });
    expect(mode(base, head, false).pairable).toBeUndefined();
    expect(mode(head, head)).toMatchObject({ warnReason: "identical-to-base" });
    expect(mode(head, head).pairable).toBeUndefined();
  });

  it("keeps the stage 1 failure, with no paired loads, when base or the pull request's build could not be recorded", () => {
    const snap = makeSnap();
    const runs = [0, 1, 2].map(() => makeUltraRun(snap.files, { tbt: 12 }));
    for (const [b, h] of [
      [undefined, snap],
      [snap, undefined],
    ]) {
      const mode = speedBudgetMode(page("fabric note"), runs, ORIGIN, b, h, undefined, true);
      expect(mode).toEqual({ warnReason: undefined });
      const result = evaluatePage(page("fabric note"), runs, undefined, { warnReason: mode.warnReason });
      expect(result.failures).toHaveLength(1);
      expect(pairingPlan([{ ...result, pairable: mode.pairable }], tmpdir())).toEqual({ targets: [] });
    }
  });

  it("speedBudgetMode warns only for a page compared and found unchanged, or for the reason it was given", () => {
    const base = makeSnap();
    const changed = makeSnap({ redirects: "/ /other 200\n" });
    const runs = [0, 1, 2].map(() => makeUltraRun(base.files));
    const mode = (b?: typeof base, h?: typeof base, given?: "main" | "live") =>
      speedBudgetMode(page("fabric note"), runs, ORIGIN, b, h, given);

    expect(mode(base, makeSnap()).warnReason).toBe("identical-to-base");
    expect(mode(base, changed).warnReason).toBeUndefined();
    expect(mode(base, changed).note).toMatch(/changed from base \(.+\); the two speed budgets will fail/);
    expect(mode(undefined, base)).toEqual({ warnReason: undefined });
    expect(mode(base, undefined)).toEqual({ warnReason: undefined });
    expect(mode(undefined, undefined, "main")).toEqual({ warnReason: "main" });
  });

  it("loadBaseSite loads a valid snapshot file and fails closed on missing, empty, oversized and old-format files", () => {
    const dir = mkdtempSync(join(tmpdir(), "cj-lh-basesite-"));
    try {
      const validFile = join(dir, "valid.json");
      writeFileSync(validFile, `${serializeSiteSnapshot(makeSnap())}\n`);
      const ok = loadBaseSite(validFile);
      expect(ok.ok).toBe(true);

      const spare = MAX_BASE_SITE_BYTES - Buffer.byteLength(serializeSiteSnapshot(makeSnap({ config: "c" })));
      const full = join(dir, "full.json");
      writeFileSync(full, `${serializeSiteSnapshot(makeSnap({ config: "c".repeat(spare + 1) }))}\n`);
      expect(loadBaseSite(full).ok).toBe(true);

      const missing = loadBaseSite(join(dir, "private-missing-name.json"));
      expect(missing.ok).toBe(false);
      if (!missing.ok) expect(missing.reason).not.toContain("private-missing-name");

      const empty = join(dir, "empty.json");
      writeFileSync(empty, "");
      expect(loadBaseSite(empty).ok).toBe(false);

      const oversized = join(dir, "oversized.json");
      writeFileSync(oversized, `${"x".repeat(MAX_BASE_SITE_BYTES + 1)}\n`);
      const big = loadBaseSite(oversized);
      expect(big.ok).toBe(false);
      if (!big.ok) expect(big.reason).toMatch(/size limit/i);

      const legacy = join(dir, "legacy.txt");
      writeFileSync(legacy, `${"a".repeat(64)}\n`);
      const old = loadBaseSite(legacy);
      expect(old.ok).toBe(false);
      if (!old.ok) expect(old.reason).toMatch(/old whole-site fingerprint/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("receivedBodyProblems against a recorded build", () => {
  const files = new Map([
    ["fabrics/ultra.html", EMPTY_SHA256],
    ["robots.txt", ROBOTS_SHA256],
  ]);
  const recorded: SiteSnapshot = { config: "{}", headers: HEADERS, redirects: "/ /a 302\n", files };
  const url = `${ORIGIN}/fabrics/ultra`;
  const document = { url, resourceType: "Document", networkRequestTime: 0, finished: true };

  it("checks every body, header, robots.txt and origin against the record alone, with no folder to read", () => {
    const problems = (s: Synthetic = {}, site = recorded): string =>
      receivedBodyProblems(site, ORIGIN, [readRun(lhr("/fabrics/ultra", { requests: [document], ...s }))]).join("\n");
    expect(problems()).toBe("");
    expect(problems({ bodies: [{ url, sha256: "a".repeat(64) }] })).toMatch(/body that is not the built file/);
    expect(problems({ bodies: [{ url, sha256: EMPTY_SHA256, headers: {} }] })).toMatch(
      /without the X-Content-Type-Options header/,
    );
    expect(problems({ documents: [{ url, headers: { ...SENT, "x-robots-tag": ["noindex"] } }] })).toMatch(
      /X-Robots-Tag header the built _headers does not send/,
    );
    expect(problems({ robotsTxt: { status: 200, sha256: "a".repeat(64) } })).toMatch(/robots\.txt that is not/);
    expect(problems({}, { ...recorded, headers: HEADERS.replace("nosniff", "other") })).toMatch(
      /X-Content-Type-Options value other than/,
    );
    const script = { url: "https://example.com/a.js", resourceType: "Script", networkRequestTime: 5, finished: true };
    expect(problems({ requests: [document, script] })).toMatch(/egress rules did not hold/);
    expect(problems({ requests: [document, { ...script, url: `${ORIGIN}/assets/gone.js` }] })).toMatch(
      /is not a file of the built site/,
    );
  });
});

describe("the paired rule", () => {
  it("confirms slower from 8 untied pairs, with at most 0 of 8-11, 1 of 12-14 or 2 of 15 faster", () => {
    const allowed = [-1, -1, -1, -1, -1, -1, -1, -1, 0, 0, 0, 0, 1, 1, 1, 2];
    for (let untied = 0; untied <= MAX_PAIRS; untied++) {
      for (let faster = 0; faster <= untied; faster++) {
        const confirmed = confirmsSlower({ slower: untied - faster, faster });
        expect(confirmed, `${faster} of ${untied}`).toBe(faster <= (allowed[untied] as number));
      }
    }
  });

  it("settles at every count from which all ways to finish 15 pairs agree, and at no other", () => {
    // What each count can still become, carried back one pair at a time from the full 15.
    const reachable = new Map<string, Set<string>>();
    const key = (slower: number, faster: number, tied: number): string => `${slower}/${faster}/${tied}`;
    for (let made = MAX_PAIRS; made >= 0; made--) {
      for (let slower = 0; slower <= made; slower++) {
        for (let faster = 0; slower + faster <= made; faster++) {
          const tied = made - slower - faster;
          const after = [key(slower + 1, faster, tied), key(slower, faster + 1, tied), key(slower, faster, tied + 1)];
          const ends =
            made === MAX_PAIRS
              ? new Set([confirmsSlower({ slower, faster }) ? "slower" : "not slower"])
              : new Set(after.flatMap((next) => [...(reachable.get(next) as Set<string>)]));
          reachable.set(key(slower, faster, tied), ends);
          const expected = ends.size === 1 ? [...ends][0] : undefined;
          expect(settledVerdict({ slower, faster, tied }), key(slower, faster, tied)).toBe(expected);
        }
      }
    }
    expect(reachable.size).toBe(816);
  });

  /** The fabric note with the given budgets missed. */
  const target = (...metrics: ("tbt" | "lcpAfterTtfb")[]) => ({
    page: page("fabric note"),
    speedMisses: metrics.map((metric) => ({
      metric,
      value: (run: ReturnType<typeof readRun>) => run[metric],
      format: String,
      reading: `${metric} reading`,
    })),
  });
  const run = (tbt: number, lcp = 40) => readRun(lhr("/fabrics/ultra", { tbt, afterTtfb: [lcp] }));
  const quiet = (): void => {};

  it("credits each load to its side whichever the coin sends first, and loads each side once a pair", async () => {
    for (const heads of [0, 1]) {
      const order: Side[] = [];
      const load = async (side: Side) => {
        order.push(side);
        return run(side === "base" ? 0 : 12);
      };
      const result = await comparePage(target("tbt"), load, () => heads, quiet);
      expect(result.budgets[0]).toMatchObject({ count: { slower: 13, faster: 0, tied: 0 }, verdict: "slower" });
      expect(order).toHaveLength(26);
      expect(order.slice(0, 2)).toEqual(heads === 0 ? ["base", "pull request"] : ["pull request", "base"]);
    }
  });

  it("stops once one budget is confirmed slower, and reports one still open as not decided", async () => {
    const load = async (side: Side, pair: number) => (side === "base" ? run(0) : run(12, pair === 1 ? 30 : 50));
    const result = await comparePage(target("tbt", "lcpAfterTtfb"), load, () => 0, quiet);
    expect(result.budgets.map((budget) => [budget.verdict, budget.count])).toEqual([
      ["slower", { slower: 13, faster: 0, tied: 0 }],
      [undefined, { slower: 12, faster: 1, tied: 0 }],
    ]);
    const lines = pairedLines(result);
    expect(lines.failures).toHaveLength(1);
    expect(lines.failures[0]).toContain("tbt reading; confirmed slower than base in 13 of 13 untied pairs");
    expect(lines.warnings).toEqual([]);
    expect(lines.undecided).toHaveLength(1);
    expect(lines.undecided[0]).toMatch(/not decided .*lcpAfterTtfb reading/);
  });

  it("goes on until every budget is settled when none is confirmed, then warns with the pair counts", async () => {
    const load = async (side: Side, pair: number) => (side === "base" ? run(0) : run(0, pair <= 3 ? 30 : 50));
    const result = await comparePage(target("tbt", "lcpAfterTtfb"), load, () => 1, quiet);
    expect(result.budgets.map((budget) => [budget.verdict, budget.count])).toEqual([
      ["not slower", { slower: 0, faster: 0, tied: 8 }],
      ["not slower", { slower: 5, faster: 3, tied: 0 }],
    ]);
    const lines = pairedLines(result);
    expect(lines).toMatchObject({ failures: [], undecided: [] });
    expect(lines.warnings).toHaveLength(2);
    expect(lines.warnings[1]).toMatch(
      /WARN .*slower than base in 5 of 8 untied pairs \(3 faster, 0 tied\); warning only: /,
    );
  });

  it("names every reason in a pass with warnings of more than one kind", () => {
    expect(summaryText(0, 0, [])).toBe("every check passed");
    expect(summaryText(0, 2, ["identical-to-base", "paired-with-base"])).toBe(
      "passed with 2 speed-budget warning(s) (page and everything it loaded are identical to base; paired loads on this runner did not confirm it is slower than base)",
    );
    expect(summaryText(1, 2, ["paired-with-base"])).toBe("1 check(s) failed (2 speed-budget warning(s))");
  });
});

describe("which missed speed budgets go to paired loads", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cj-lh-basedir-"));
    mkdirSync(join(root, "base", "e2e"), { recursive: true });
    writeFileSync(join(root, "base", "e2e", "serve.ts"), "");
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const judge = (name: string, s: Synthetic, pairable = true) => {
    const made = readRun(lhr(page(name).path, s));
    return { ...evaluatePage(page(name), [made, made, made]), pairable: pairable ? (true as const) : undefined };
  };

  it("sends a changed page's missed speed budgets, and holds only their FAIL lines back until the pairs decide", () => {
    const note = judge("fabric note", { tbt: 12, afterTtfb: [140] });
    expect(note.failures).toHaveLength(2);
    expect(pairingPlan([judge("listing", {}), note], join(root, "base"))).toEqual({ targets: [note] });

    const missed = readRun(lhr("/fabrics/ultra", { tbt: 12, afterTtfb: [140] }));
    const held = evaluatePage(page("fabric note"), [missed, missed, missed], undefined, { held: true });
    expect(held).toMatchObject({ ok: false, failures: [], warnings: [] });
    expect(held.speedMisses.map((miss) => miss.metric)).toEqual(["total blocking time", "LCP minus TTFB"]);
    expect(held.lines.join("\n")).not.toContain("FAIL");
    expect(held.lines.filter((line) => line.startsWith("  held "))).toHaveLength(2);

    const shifted = readRun(lhr("/fabrics/ultra", { tbt: 12, cls: 0.1 }));
    const hard = evaluatePage(page("fabric note"), [shifted, shifted, shifted], undefined, { held: true });
    expect(hard.failures).toHaveLength(1);
    expect(hard.failures[0]).toContain("cumulative layout shift");
  });

  it("sends none when any page has a failure they cannot clear", () => {
    const miss = judge("fabric note", { tbt: 12 });
    for (const pages of [
      [judge("fabric note", { tbt: 12, cls: 0.1 })],
      [miss, judge("listing", { seo: 0.9 })],
      [miss, judge("listing", { tbt: 60 })],
      // No image as the largest paint: the bag page's own check over all three runs.
      [miss, judge("bag page", {})],
      // A speed budget missed on a page whose record is invalid.
      [miss, judge("listing", { afterTtfb: [140] }, false)],
    ]) {
      const plan = pairingPlan(pages, join(root, "base"));
      expect(plan.targets).toEqual([]);
      expect(plan.note).toContain("another check failed");
    }
  });

  it("keeps the stage 1 failure when the base checkout is missing, not a folder or has no e2e/serve.ts", () => {
    const miss = judge("fabric note", { tbt: 12 });
    for (const bad of [join(root, "missing"), join(root, "base", "e2e", "serve.ts"), root]) {
      const plan = pairingPlan([miss], bad);
      expect(plan.targets).toEqual([]);
      expect(plan.note).toMatch(/base cannot be served \(.+\); the missed speed budgets fail as today/);
      expect(plan.note).not.toContain(root);
    }
    expect(pairingPlan([miss], undefined)).toEqual({ targets: [] });
  });
});

/** Real processes stand in for `wrangler dev` and Lighthouse CI, so starting, racing and stopping them is tested. */
describe.skipIf(process.platform === "win32")("runPairedStage", { timeout: 30_000 }, () => {
  const NOTE = "/fabrics/ultra";
  const BAG = "/bags/aer-travel-pack-4-28l";
  const sha = (text: string): string => createHash("sha256").update(text).digest("hex");
  let root: string;
  let servers: LocalServer[];
  let said: string[];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cj-lh-paired-"));
    servers = [];
    said = [];
  });
  afterEach(async () => {
    await stopServers(servers, 0);
    rmSync(root, { recursive: true, force: true });
  });

  /** Two ports free now, each with the one 1000 above it. */
  async function freePorts(): Promise<[number, number]> {
    const found: number[] = [];
    for (let port = 20_000 + (process.pid % 20_000); found.length < 2; port++) {
      if ((await portIsFree(port)) && (await portIsFree(port + 1000))) found.push(port);
    }
    return found as [number, number];
  }

  /** A checkout whose `e2e/serve.ts` answers every request with its side and folder, and exits 7 once told to `die`. */
  function checkout(side: string, extra = "", listen = true): string {
    const dir = join(root, side.replace(" ", "-"));
    mkdirSync(join(dir, "e2e"), { recursive: true });
    const lines = [
      'import { existsSync } from "node:fs";',
      'import { createServer } from "node:http";',
      `const about = JSON.stringify({ side: ${JSON.stringify(side)}, served: process.cwd() });`,
      "const server = createServer((_, response) => response.end(about));",
      listen ? 'server.listen(Number(process.argv[2]), "127.0.0.1");' : "",
      'setInterval(() => existsSync("die") && process.exit(7), 20);',
      extra,
    ];
    writeFileSync(join(dir, "e2e", "serve.ts"), lines.join("\n"));
    return dir;
  }
  const answers = (server: LocalServer): Promise<boolean> =>
    answersOk(`${server.origin}/`, AbortSignal.timeout(500)).catch(() => false);

  const snapshot = (side: string): SiteSnapshot => ({
    config: "{}",
    headers: HEADERS,
    redirects: "/ /uhmwpe-backpacks 302\n",
    files: new Map([
      ...[NOTE, BAG].map((path): [string, string] => [`${path.slice(1)}.html`, sha(side + path)]),
      ["robots.txt", ROBOTS_SHA256],
    ]),
  });
  const row = (path: string) => ({
    url: `${ORIGIN}${path}`,
    resourceType: "Document",
    networkRequestTime: 0,
    finished: true,
  });
  /** The report a load of `path` from `side` leaves, at `ORIGIN`; the stand-in for lhci writes the real origin in. */
  const report = (side: string, path: string, s: Synthetic = {}): Record<string, unknown> => ({
    ...(lhr(path, {
      requests: [row(path)],
      bodies: [{ url: `${ORIGIN}${path}`, sha256: sha(side + path) }],
      ...s,
    }) as Record<string, unknown>),
    fetchTime: "2026-12-08T00:00:00.000Z",
  });

  type Reports = Record<string, object[] | "hang" | "exit">;
  /** Both sides' reports for `path`, at the given blocking times. */
  const loads = (path: string, base = 0, head = 0): Reports => ({
    [`base ${path}`]: [report("base", path, { tbt: base })],
    [`pull request ${path}`]: [report("pull request", path, { tbt: head })],
  });

  /**
   * Stands in for lhci: notes the call and which side answered it, then writes `reports["<side> <path>"]`. A hung one
   * ends by itself after 30 s, so a failing test leaves nothing running.
   */
  function lhci(reports: Reports): string {
    writeFileSync(join(root, "reports.json"), JSON.stringify(reports));
    const lines = [
      "#!/usr/bin/env node",
      'import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";',
      `const root = ${JSON.stringify(root)};`,
      'const url = new URL(process.argv.find((arg) => arg.startsWith("--url=")).slice(6));',
      "const about = await (await fetch(url)).json();",
      "const call = { ...about, cwd: process.cwd(), pid: process.pid, origin: url.origin, args: process.argv };",
      'appendFileSync(root + "/calls", JSON.stringify(call) + "\\n");',
      'const reports = JSON.parse(readFileSync(root + "/reports.json", "utf8"))[about.side + " " + url.pathname];',
      'if (reports === "exit") process.exit(1);',
      'if (reports === "hang") await new Promise(() => setTimeout(process.exit, 30_000, 1));',
      'mkdirSync(".lighthouseci");',
      "reports.forEach((lhr, i) => {",
      `  const text = JSON.stringify(lhr).replaceAll(${JSON.stringify(ORIGIN)}, url.origin);`,
      '  writeFileSync(".lighthouseci/lhr-" + i + ".json", text);',
      "});",
    ];
    writeFileSync(join(root, "lhci.mjs"), lines.join("\n"), { mode: 0o755 });
    return join(root, "lhci.mjs");
  }
  interface Call {
    side: Side;
    served: string;
    cwd: string;
    pid: number;
    origin: string;
    args: string[];
  }
  const calls = (side?: Side): Call[] =>
    !existsSync(join(root, "calls"))
      ? []
      : readFileSync(join(root, "calls"), "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as Call)
          .filter((call) => side === undefined || call.side === side);
  const alive = (pid: number): boolean => {
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };

  /** A stage in which each page of `names` missed 0 ms of blocking time. */
  async function stage(reports: Reports, over: Partial<PairedStage> = {}, names = ["fabric note"]) {
    const side = (name: Side) => ({ checkout: checkout(name), built: snapshot(name), snapshot: snapshot(name) });
    const work = mkdtempSync(join(root, "work-"));
    const ports = await freePorts();
    return {
      targets: names.map((name) => {
        const slow = readRun(lhr(page(name).path, { tbt: 12 }));
        return { page: page(name), speedMisses: evaluatePage(page(name), [slow, slow, slow]).speedMisses };
      }),
      sides: { base: side("base"), "pull request": side("pull request") },
      servers,
      lhci: lhci(reports),
      env: { PATH: process.env.PATH ?? "" },
      work,
      signal: new AbortController().signal,
      say: (line: string) => void said.push(line),
      ports,
      graceMs: 2000,
      ...over,
    };
  }

  it("serves each side from its own checkout and working folder, and gives each load its own folder and egress rules", async () => {
    const [result] = await runPairedStage(await stage(loads(NOTE)));
    expect(result?.budgets[0]).toMatchObject({ verdict: "not slower", count: { slower: 0, faster: 0, tied: 8 } });
    expect(calls("base")).toHaveLength(8);
    expect(calls("pull request")).toHaveLength(8);
    expect(new Set(calls().map((call) => call.cwd)).size).toBe(16);
    expect(new Set(calls().map((call) => call.origin)).size).toBe(2);
    for (const { side, served, origin, args } of calls()) {
      expect(served.endsWith(`/${side.replace(" ", "-")}`)).toBe(true);
      expect(args).toContain("--numberOfRuns=1");
      expect(args.filter((arg) => arg.startsWith("--url="))).toEqual([`--url=${origin}${NOTE}`]);
      expect(args.find((arg) => arg.startsWith("--settings.chromeFlags="))).toContain(`<-loopback>;${origin}"`);
    }
  });

  it("runs every page sent to it before it returns, even after the first is confirmed slower", async () => {
    const both = await stage({ ...loads(NOTE, 0, 12), ...loads(BAG) }, {}, ["fabric note", "bag page"]);
    const results = await runPairedStage(both);
    expect(results.map(({ page, budgets }) => [page.path, budgets[0]?.verdict])).toEqual([
      [NOTE, "slower"],
      [BAG, "not slower"],
    ]);
    expect(said.filter((line) => / pair \d+, (base|pull request) first, \d+ s: /.test(line))).toHaveLength(13 + 8);
  });

  it("stops the stage 1 server first, and starts nothing when that server had to be killed", async () => {
    const ready = await stage(loads(NOTE));
    const stuck = startServer(checkout("stuck", 'process.on("SIGINT", () => {});'), ready.ports[0]);
    servers.push(stuck);
    await expect.poll(() => answers(stuck), { timeout: 10_000 }).toBe(true);
    await expect(runPairedStage({ ...ready, graceMs: 200 })).rejects.toThrow("the stage 1 server did not stop within");
    expect(await stuck.ended).toBe("SIGKILL");
    expect(servers).toEqual([]);
    expect(calls()).toEqual([]);

    const clean = startServer(checkout("clean"), ready.ports[0]);
    servers.push(clean);
    await expect.poll(() => answers(clean), { timeout: 10_000 }).toBe(true);
    expect(await runPairedStage(ready)).toHaveLength(1);
    expect(servers).not.toContain(clean);
  });

  it.each([
    ["first server's", 0, 0],
    ["second server's", 1, 0],
    ["first inspector's", 0, 1000],
    ["second inspector's", 1, 1000],
  ])("fails when the %s port stays busy, and starts nothing", async (_whose, index, above) => {
    const ready = await stage(loads(NOTE), { portsWaitMs: 50 });
    const port = (ready.ports[index] as number) + above;
    const holder = createServer().listen(port, "127.0.0.1");
    await once(holder, "listening");
    try {
      await expect(runPairedStage(ready)).rejects.toThrow(`127.0.0.1:${port} is in use`);
      expect(servers).toEqual([]);
    } finally {
      holder.close();
    }
  });

  it("waits for a port that frees up in time", async () => {
    const ready = await stage(loads(NOTE), { portsWaitMs: 10_000 });
    const holder = createServer().listen(ready.ports[0], "127.0.0.1");
    await once(holder, "listening");
    setTimeout(() => holder.close(), 300);
    expect(await runPairedStage(ready)).toHaveLength(1);
  });

  it("fails when either server exits before it answers, or does not answer in time", async () => {
    const ready = await stage(loads(NOTE));
    for (const side of ["base", "pull request"]) {
      checkout(side, "process.exit(3);");
      await expect(runPairedStage(ready)).rejects.toThrow("the local server exited (3)");
      await stopServers(servers);
      checkout(side, "", false);
      await expect(runPairedStage({ ...ready, answerSeconds: 1 })).rejects.toThrow("did not answer within 1 s");
      await stopServers(servers);
      checkout(side);
    }
    expect(calls()).toEqual([]);
  });

  it.each(["base", "pull request"] as const)(
    "fails at once when the %s server dies during a load, and stops Lighthouse CI",
    async (side) => {
      const hung = await stage({ [`base ${NOTE}`]: "hang", [`pull request ${NOTE}`]: "hang" });
      const failed = expect(runPairedStage(hung)).rejects.toThrow("the local server exited (7) during the runs");
      await expect.poll(() => calls().length, { timeout: 10_000 }).toBe(1);
      writeFileSync(join(hung.sides[side].checkout, "die"), "");
      await failed;
      expect(alive(calls()[0]?.pid as number)).toBe(false);
      expect(calls()).toHaveLength(1);
    },
  );

  it("fails on the first load past its deadline, stops Lighthouse CI and never repeats the load", async () => {
    const hung = await stage({ ...loads(NOTE), [`base ${NOTE}`]: "hang" }, { deadlineMs: 2000 });
    await expect(runPairedStage(hung)).rejects.toThrow("lhci collect took longer than 2 s");
    expect(calls("base")).toHaveLength(1);
    expect(alive(calls("base")[0]?.pid as number)).toBe(false);
  });

  it("fails on the first load that exits other than 0, and never repeats the load", async () => {
    const exits = await stage({ ...loads(NOTE), [`pull request ${NOTE}`]: "exit" });
    await expect(runPairedStage(exits)).rejects.toThrow("lhci collect exited with 1");
    expect(calls("pull request")).toHaveLength(1);
  });

  const head = (s: Synthetic = {}): Record<string, unknown> => report("pull request", NOTE, s);
  const withBlockingTime = (audit: object): object => {
    const made = head() as { audits: Record<string, unknown> };
    made.audits["total-blocking-time"] = audit;
    return made;
  };
  it.each([
    ["no report", () => [], "left 0 report(s)"],
    ["two reports", () => [head(), head()], "left 2 report(s)"],
    ["another page's report", () => [report("pull request", "/fabrics/other")], "left 1 report(s), not one of that"],
    ["a runtime error", () => [{ ...head(), runtimeError: { code: "NO_FCP", message: "x" } }], "NO_FCP"],
    ["an errored audit", () => [withBlockingTime({ errorMessage: "x" })], "total-blocking-time reported an error"],
    ["no finite metric", () => [withBlockingTime({ numericValue: null })], "total-blocking-time is not a number"],
  ])("fails on a load that leaves %s", async (_what, reports, error) => {
    const bad = await stage({ ...loads(NOTE), [`pull request ${NOTE}`]: reports() });
    await expect(runPairedStage(bad)).rejects.toThrow(error);
    expect(calls("pull request")).toHaveLength(1);
  });

  it("refuses a load folder that already exists, so an earlier report cannot stand in for a later one", async () => {
    const ready = await stage(loads(NOTE));
    for (const side of ["base", "pr"]) mkdirSync(join(ready.work, `pair-3-1-${side}`));
    await expect(runPairedStage(ready)).rejects.toThrow("EEXIST");
    expect(calls()).toEqual([]);
  });

  it.each([
    ["base", "another build's body", { bodies: [{ url: `${ORIGIN}${NOTE}`, sha256: sha("altered") }] }],
    ["base", "a header missing", { documents: [{ url: `${ORIGIN}${NOTE}`, headers: {} }] }],
    ["base", "another robots.txt", { robotsTxt: { status: 200, sha256: sha("altered") } }],
    ["pull request", "another build's body", { bodies: [{ url: `${ORIGIN}${NOTE}`, sha256: sha("altered") }] }],
    // The right body, so only the request's own record shows these two.
    ["base", "a 404", { requests: [{ ...row(NOTE), statusCode: 404 }] }],
    ["pull request", "an unfinished request", { requests: [{ ...row(NOTE), finished: false }] }],
  ] as const)("fails on a %s load with %s, checked against the recorded build", async (side, _what, change) => {
    const bad = await stage({ ...loads(NOTE), [`${side} ${NOTE}`]: [report(side, NOTE, change as Synthetic)] });
    await expect(runPairedStage(bad)).rejects.toThrow(`is not a whole load of the ${side} build`);
    expect(calls(side)).toHaveLength(1);
    expect(said.some((line) => line.startsWith("lighthouse: a run"))).toBe(true);
  });

  it.each([
    ["SIGINT", 130],
    ["SIGTERM", 143],
  ] as const)("stops Lighthouse CI and both servers on %s, keeps the reports and exits %i", async (signal, code) => {
    const stop = new AbortController();
    const hung = await stage({ [`base ${NOTE}`]: "hang", [`pull request ${NOTE}`]: "hang" }, { signal: stop.signal });
    const failed = expect(runPairedStage(hung)).rejects.toThrow(`stopped by ${signal}`);
    await expect.poll(() => calls().length, { timeout: 10_000 }).toBe(1);
    const running = [...servers];
    expect(running).toHaveLength(2);
    stop.abort(new Error(`stopped by ${signal}`));
    await failed;
    expect(alive(calls()[0]?.pid as number)).toBe(false);
    // Even checks that had all passed must not exit 0.
    const end = { servers, work: hung.work, status: 0, interrupted: () => signal, say: hung.say, graceMs: 2000 };
    expect(await tearDown(end)).toBe(code);
    for (const server of running) expect(await answers(server)).toBe(false);
    expect(readdirSync(hung.work)).toHaveLength(1);
    await expect(runPairedStage(hung)).rejects.toThrow(`stopped by ${signal}`);
    expect(servers).toEqual([]);
  });

  it("keeps a pass when only the reports cannot be removed, and says so", async () => {
    const work = mkdtempSync(join(root, "work-"));
    const end = { servers, work, interrupted: () => undefined, say: (line: string) => void said.push(line) };
    const remove = (): void => {
      throw new Error("EBUSY");
    };
    expect(await tearDown({ ...end, status: 0, remove })).toBe(0);
    expect(said.join()).toContain("could not be removed (EBUSY)");
    expect(await tearDown({ ...end, status: 1 })).toBe(1);
    expect(existsSync(work)).toBe(true);
    expect(await tearDown({ ...end, status: 0 })).toBe(0);
    expect(existsSync(work)).toBe(false);
  });

  it("fails a pass when a process a server started had to be killed, and leaves none running", async () => {
    const child = 'process.on("SIGINT", () => {}); console.log("up"); setInterval(() => {}, 1000);';
    const dir = checkout(
      "parent",
      [
        'import { spawn } from "node:child_process";',
        'import { writeFileSync } from "node:fs";',
        `const child = spawn("node", ["-e", ${JSON.stringify(child)}], { stdio: ["ignore", "pipe", "ignore"] });`,
        'child.stdout.once("data", () => writeFileSync("child", String(child.pid)));',
      ].join("\n"),
    );
    servers.push(startServer(dir, (await freePorts())[0]));
    await expect.poll(() => existsSync(join(dir, "child")), { timeout: 10_000 }).toBe(true);
    const work = mkdtempSync(join(root, "work-"));
    const say = (line: string) => void said.push(line);
    expect(await tearDown({ servers, work, status: 0, interrupted: () => undefined, say, graceMs: 300 })).toBe(1);
    const pid = Number(readFileSync(join(dir, "child"), "utf8"));
    await expect.poll(() => alive(pid), { timeout: 5000 }).toBe(false);
    expect(existsSync(work)).toBe(true);
  });

  it("holds stage 1 to the same rules: a dead server, a deadline or an exit other than 0 ends the job", async () => {
    const ready = await stage({ [`base ${NOTE}`]: "hang" });
    const server = startServer(ready.sides.base.checkout, ready.ports[0]);
    servers.push(server);
    await expect.poll(() => answers(server), { timeout: 10_000 }).toBe(true);
    const { env, work: folder, signal, say, graceMs } = ready;
    const args = [`--url=${server.origin}${NOTE}`];
    const collect = { lhci: ready.lhci, args, env, folder, signal, servers, say, graceMs };
    await expect(collectRuns({ ...collect, deadlineMs: 1000 })).rejects.toThrow("took longer than 1 s");
    await expect(collectRuns({ ...collect, args: ["--url=nonsense"] })).rejects.toThrow("lhci collect exited with 1");
    const failed = expect(collectRuns(collect)).rejects.toThrow("the local server exited (7) during the runs");
    writeFileSync(join(ready.sides.base.checkout, "die"), "");
    await failed;
    expect(STAGE_1_DEADLINE_MS).toBe(9 * 60_000);
  });
});
