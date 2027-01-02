import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { EventEmitter, once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { ClientRequest, IncomingMessage, ServerResponse } from "node:http";
import { createServer, request } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { headerNames, headerValues, REQUIRED_HEADERS } from "../../deploy/src/headers.ts";
import { MAX_FILE_BYTES } from "../../deploy/src/seal.ts";
import { REPO_ROOT } from "../src/cli/root.ts";
import type { LighthousePage, RunMetrics } from "../src/lighthouse.ts";
import {
  answersOk,
  baseUrlFromArgs,
  builtPageExists,
  COMPARE_ROUNDS,
  checkLiveBuild as checkLiveBuildOf,
  chromeFlags,
  collectArgs,
  collectFailureLines,
  compareCollectArgs,
  comparePageWithBase,
  compareUrls,
  diagnoseCollectFailure,
  evaluatePage,
  judgeComparedCheck,
  judgeLiveServerResponse,
  LIGHTHOUSE_CONFIG,
  LIGHTHOUSE_PAGES,
  lhciEnv,
  liveServerResponseRuleApplies,
  loadBaseSite,
  loadedRequests,
  loadSummaryLines,
  logTail,
  median,
  navigationDiagnosticLines,
  pagesToMeasure,
  pageUnchangedFromBase,
  parseLighthouseArgs,
  policyDiagnosticLines,
  printable,
  readRun,
  receivedBodyFailure,
  receivedBodyProblems,
  redactUrls,
  representativeRun,
  runsByPage,
  safeUrl,
  shardPages,
  speedBudgetMode,
  unknownAddressLines,
  WITHHELD_PATH,
  waitForOk,
  warnableFailures,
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
import type { LiveEncoding, RawFetch, RawResponse } from "../src/live-size.ts";
import {
  IncompleteResponseError,
  LIVE_CONCURRENCY,
  LIVE_FRESH_WINDOW_MS,
  LIVE_REQUEST_TIMEOUT_MS,
  LIVE_RETRY_DELAY_MS,
  liveClock,
  rawFetch,
} from "../src/live-size.ts";
import { settlePages } from "../src/pages-by-size.ts";
import type { SiteSnapshot } from "../src/site-fingerprint.ts";
import { MAX_BASE_SITE_BYTES, serializeSiteSnapshot } from "../src/site-fingerprint.ts";

vi.mock("node:http", async (importOriginal) => {
  const http = await importOriginal<typeof import("node:http")>();
  return { ...http, request: vi.fn(http.request) };
});

const ORIGIN = "http://127.0.0.1:8828";
const FONT = `${ORIGIN}/assets/archivo-latin-abc123.woff2`;
const SCRIPT = `${ORIGIN}/assets/controls-abc123.js`;
const SKETCH = `${ORIGIN}/drawings/sample/sketch/sample-sketch-side.svg`;
const NETWORK_START_TS = 5_000_000_000;
const SIZE = 1000;

const IMAGE_PAGE: LighthousePage = {
  name: "bag page",
  path: "/bags/example-pack",
  lead: "image",
  listing: false,
};

/** What a run measures on a site with a made-up bag page and fabric note. */
const PAGES: readonly LighthousePage[] = [
  ...LIGHTHOUSE_PAGES,
  { name: "bag page", path: IMAGE_PAGE.path, lead: "text", listing: false },
  { name: "fabric note", path: "/fabrics/ultra", lead: "text", listing: false },
];

const madeUp: string[] = [];
afterAll(() => {
  for (const dir of madeUp) rmSync(dir, { recursive: true, force: true });
});
/** A made-up page of `size` bytes that shows a photo. */
const withPhoto = (size: number): string => '<img src="/photos/maker/pack.avif">'.padEnd(size);
/** A built site holding only these files, each with this text or of so many bytes. */
function tree(files: Readonly<Record<string, number | string>>): string {
  const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-site-"));
  madeUp.push(dir);
  for (const [file, body] of Object.entries(files)) {
    mkdirSync(join(dir, file, ".."), { recursive: true });
    writeFileSync(join(dir, file), typeof body === "string" ? body : "x".repeat(body));
  }
  return dir;
}
/** The same, with the smallest bag page and fabric note, which every build has. */
const madeUpSite = (files: Readonly<Record<string, number | string>> = {}): string =>
  tree({ "bags/a-pouch.html": 0, "fabrics/a-note.html": 0, ...files });

function checkLiveBuild(
  ...[siteDir, origin, fetch, loaded, signal, clock, photos, pages = PAGES]: Parameters<typeof checkLiveBuildOf>
): ReturnType<typeof checkLiveBuildOf> {
  return checkLiveBuildOf(siteDir, origin, fetch, loaded, signal, clock, photos, pages);
}

async function liveBuildProblems(...args: Parameters<typeof checkLiveBuild>): Promise<string[]> {
  return (await checkLiveBuild(...args)).problems;
}

function page(name: string): LighthousePage {
  const found = PAGES.find((p) => p.name === name);
  if (found === undefined) throw new Error(`no page ${name}`);
  return found;
}

const pageFile = (path: string): string => (path === "/" ? "index.html" : `${path.slice(1)}.html`);

interface Synthetic {
  performance?: number;
  /** The scores of the performance category's parts; 1 for each one left out. */
  parts?: Partial<Record<keyof typeof PART_WEIGHTS, number | null>>;
  auditRefs?: unknown;
  accessibility?: number;
  seo?: number;
  cls?: number;
  tbt?: number;
  fcp?: number;
  tti?: number;
  serverResponse?: number;
  afterTtfb?: number[];
  subparts?: { subpart: string; duration: number }[];
  observedLcp?: number;
  firstRequestAfterNavigation?: number;
  requests?: {
    url: string;
    resourceType: string;
    networkRequestTime: number;
    statusCode?: number;
    resourceSize?: number;
    finished?: boolean;
  }[];
  renderBlocking?: string[];
  snippet?: string;
  mainDocumentUrl?: string;
  finalDisplayedUrl?: string;
  bodies?: (({ url: string; sha256: string } | { url: string; error: string }) & {
    headers?: Record<string, string[]>;
  })[];
  onlyCategories?: string[];
  documents?: { url: string; headers: Record<string, string[]> }[];
  robotsTxt?: { status: number | null; sha256: string | null };
}

/** Lighthouse 13's weights for the performance score (`default-config.js`). */
const PART_WEIGHTS = {
  "first-contentful-paint": 10,
  "largest-contentful-paint": 25,
  "total-blocking-time": 30,
  "cumulative-layout-shift": 25,
  "speed-index": 10,
};

const EMPTY_SHA256 = createHash("sha256").update("").digest("hex");
const ROBOTS_TXT = "User-agent: *\nAllow: /\n";
const ROBOTS_SHA256 = createHash("sha256").update(ROBOTS_TXT).digest("hex");
const HEADERS = [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "https://:subdomain.workers.dev/*",
  "  X-Robots-Tag: noindex",
  "",
].join("\n");
const SENT = { "x-content-type-options": ["nosniff"] };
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

function lhr(path: string, s: Synthetic = {}): unknown {
  const part = (id: keyof typeof PART_WEIGHTS) => ({ score: s.parts?.[id] === undefined ? 1 : s.parts[id] });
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
      performance: {
        score: s.performance ?? 1,
        auditRefs: s.auditRefs ?? [
          ...Object.entries(PART_WEIGHTS).map(([id, weight]) => ({ id, weight })),
          { id: "network-requests", weight: 0 },
        ],
      },
      accessibility: { score: s.accessibility ?? 1 },
      "best-practices": { score: 1 },
      seo: { score: s.seo ?? 1 },
    },
    audits: {
      "cumulative-layout-shift": { ...part("cumulative-layout-shift"), numericValue: s.cls ?? 0 },
      "total-blocking-time": { ...part("total-blocking-time"), numericValue: s.tbt ?? 0 },
      "first-contentful-paint": { ...part("first-contentful-paint"), numericValue: s.fcp ?? 900 },
      "largest-contentful-paint": part("largest-contentful-paint"),
      "speed-index": part("speed-index"),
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

const REQUEST_STARTED_AT = "2026-12-03T10:00:02.125Z";
const GATE_CONFIRMED_AT = "2026-12-03T09:59:53.000Z";
const DIAGNOSTICS = {
  requestStartedAt: REQUEST_STARTED_AT,
  connectMs: 10,
  tlsMs: 5,
  requestWaitMs: 92.125,
  connectionReused: false,
  protocol: "h2",
  cacheStatus: "HIT",
  edgeLocation: "MAA",
  contentEncoding: "br",
};

const withNavigationDiagnostics = (report: unknown, navigationDiagnostics: unknown): unknown =>
  withResponseDetails(report, { navigationDiagnostics });

function withResponseDetails(report: unknown, fields: object): unknown {
  const result = report as { audits: Record<string, { details: object }> };
  const audit = result.audits[RESPONSE_BODIES_AUDIT] as { details: object };
  return {
    ...result,
    audits: {
      ...result.audits,
      [RESPONSE_BODIES_AUDIT]: { ...audit, details: { ...audit.details, ...fields } },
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
    expect(representativeRun([run(900, 1400), run(1000, 1200), run(950, 1100)])).toBe(1);
  });

  it("picks the earliest of runs equally close", () => {
    expect(representativeRun([run(900, 1200), run(900, 1200), run(900, 1200)])).toBe(0);
  });
});

describe("runsByPage", () => {
  const report = (name: string, fetchTime: string, fcp: number, tti: number, serverResponse: number) => ({
    name,
    lhr: { ...(lhr("/fabrics/ultra", { fcp, tti, serverResponse }) as object), fetchTime },
  });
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

  it("refuses a report that is a copy of another, so a copy cannot stand in for a missing load", () => {
    const slow = report("lhr-1.json", "2026-12-03T10:00:00.000Z", 950, 1250, 138);
    const fast = report("lhr-2.json", "2026-12-03T10:00:10.000Z", 900, 1200, 50);
    const copy = { name: "lhr-3.json", lhr: JSON.parse(JSON.stringify(fast.lhr)) as unknown };
    const reorder = (v: unknown): unknown =>
      Array.isArray(v)
        ? v.map(reorder)
        : v !== null && typeof v === "object"
          ? Object.fromEntries(
              Object.entries(v)
                .reverse()
                .map(([k, x]) => [k, reorder(x)]),
            )
          : v;
    const reordered = { name: "lhr-3.json", lhr: reorder(fast.lhr) };
    expect(JSON.stringify(reordered.lhr)).not.toBe(JSON.stringify(fast.lhr));
    for (const reports of [
      [slow, fast, copy],
      [copy, slow, fast],
      [slow, fast, reordered],
    ]) {
      expect(() => runsByPage(reports)).toThrow("lighthouse result: lhr-3.json is a copy of lhr-2.json");
    }
  });

  it("accepts three distinct loads with equal readings", () => {
    const liveReport = (name: string, fetchTime: string) => {
      const r = report(name, fetchTime, 900, 1200, 50);
      return { name: r.name, lhr: withNavigationDiagnostics(r.lhr, DIAGNOSTICS) };
    };
    const runs = runsByPage([
      liveReport("lhr-1.json", "2026-12-03T10:00:00.000Z"),
      liveReport("lhr-2.json", "2026-12-03T10:00:10.000Z"),
      liveReport("lhr-3.json", "2026-12-03T10:00:20.000Z"),
    ]).get(`${ORIGIN}/fabrics/ultra`);
    expect(runs?.map((run) => run.serverResponse)).toEqual([50, 50, 50]);
    expect(evaluatePage(page("fabric note"), runs ?? [], undefined, { live: true }).ok).toBe(true);
  });

  it("prints one line per navigation in collection order with the exact audit reading and confirmation time", () => {
    const reports = [
      {
        name: third.name,
        lhr: withNavigationDiagnostics(third.lhr, {
          ...DIAGNOSTICS,
          protocol: "fixture-marker\n::error::",
          edgeLocation: "0123456789abcdef-MAA",
          connectionReused: true,
        }),
      },
      {
        name: first.name,
        lhr: withNavigationDiagnostics(
          { ...first.lhr, ...(lhr("/fabrics/ultra", { serverResponse: 99.875 }) as object) },
          DIAGNOSTICS,
        ),
      },
      second,
    ];
    const runs = runsByPage(JSON.parse(JSON.stringify(reports))).get(`${ORIGIN}/fabrics/ultra`) ?? [];
    expect(runs[0]?.navigationDiagnostics).toEqual(DIAGNOSTICS);
    const lines = navigationDiagnosticLines(page("fabric note"), runs, GATE_CONFIRMED_AT);
    expect(lines).toEqual([
      `lighthouse: navigation diagnostics fabric note (/fabrics/ultra) run 1 serverResponseMs=99.875 requestStartedAt=${REQUEST_STARTED_AT} gateConfirmedAt=${GATE_CONFIRMED_AT} protocol=h2 connectionReused=false connectMs=10 tlsMs=5 requestWaitMs=92.125 cacheStatus=HIT edgeLocation=MAA contentEncoding=br`,
      `lighthouse: navigation diagnostics fabric note (/fabrics/ultra) run 2 serverResponseMs=101 requestStartedAt=unavailable gateConfirmedAt=${GATE_CONFIRMED_AT} protocol=unavailable connectionReused=unavailable connectMs=unavailable tlsMs=unavailable requestWaitMs=unavailable cacheStatus=unavailable edgeLocation=unavailable contentEncoding=unavailable`,
      `lighthouse: navigation diagnostics fabric note (/fabrics/ultra) run 3 serverResponseMs=50 requestStartedAt=${REQUEST_STARTED_AT} gateConfirmedAt=${GATE_CONFIRMED_AT} protocol=unavailable connectionReused=true connectMs=unavailable tlsMs=unavailable requestWaitMs=92.125 cacheStatus=HIT edgeLocation=unavailable contentEncoding=br`,
    ]);
    for (const invalid of [undefined, "2026-02-31T10:00:00.000Z", `${GATE_CONFIRMED_AT}\n::error::fixture-marker`]) {
      expect(navigationDiagnosticLines(page("fabric note"), runs, invalid)[0]).toContain(
        "gateConfirmedAt=unavailable ",
      );
    }
  });

  describe("what a layout shift prints", () => {
    const PATH = "/fabrics/ultra";
    const row = (label: string, score: number, cause?: string) => ({
      node: { type: "node", selector: "header > nav.topnav > a", nodeLabel: label, snippet: "<a>" },
      score,
      ...(cause === undefined ? {} : { subItems: { type: "subitems", items: [{ cause }] } }),
    });
    /** Three loads with these shifts; load 1 is the representative one unless `judged` says otherwise. */
    const evaluate = (cls: number[], table?: unknown, judged = 0) => {
      const target = PAGES.find((p) => p.path === PATH) as LighthousePage;
      const runs = cls.map((value, i) => {
        const report = lhr(PATH, { cls: value, fcp: i === judged ? 900 : 900 + (i + 1) * 50 * (i % 2 ? 1 : -1) }) as {
          audits: Record<string, unknown>;
        };
        if (table !== undefined) report.audits["layout-shifts"] = table;
        return readRun(JSON.parse(JSON.stringify(report)));
      });
      const { ok, lines, failures } = evaluatePage(target, runs);
      return {
        ok,
        failures,
        cls: lines.find((l) => l.includes("cumulative")),
        shifts: lines.filter((l) => l.includes(" shifted ")),
      };
    };
    const rows = (...items: unknown[]) => ({ details: { type: "table", items } });

    it("fails a shift too small for four decimals, with its value, element, score and cause", () => {
      const result = evaluate([0.0000476061, 0, 0], rows(row("About", 0.0000476061, "Web font loaded")));
      expect(result.ok).toBe(false);
      expect(result.failures).toEqual([
        "lighthouse: FAIL fabric note (/fabrics/ultra) cumulative layout shift: 0.0000476 on representative run 1, budget 0 (runs 0.0000476, 0, 0)",
      ]);
      expect(result.shifts).toEqual([
        '  run 1 shifted 0.0000476: header > nav.topnav > a "About", score 0.0000476, cause: Web font loaded',
      ]);
    });

    it("never prints a value above 0 as 0, however small", () => {
      expect(evaluate([1e-9, 0, 0]).cls).toBe("  FAIL cumulative layout shift: 1e-9 (budget 0; runs 1e-9, 0, 0)");
    });

    it("prints a shift on a load that is not judged, and still passes", () => {
      const result = evaluate([0, 0.0003, 0], rows(row("Journal", 0.0002), row("About", 0.0001)));
      expect(result.ok).toBe(true);
      expect(result.cls).toBe("  pass cumulative layout shift: 0 (budget 0; runs 0, 0.0003, 0)");
      expect(result.shifts).toEqual([
        '  run 2 shifted 0.0003: header > nav.topnav > a "Journal", score 0.0002, no cause given',
        '  run 2 shifted 0.0003: header > nav.topnav > a "About", score 0.0001, no cause given',
      ]);
    });

    it("prints nothing more for a page that never shifts, whatever its table holds", () => {
      expect(evaluate([0, 0, 0], rows(row("About", 0.1))).shifts).toEqual([]);
    });

    it("says no detail for a missing or malformed table, and judges the page the same", () => {
      const odd = [
        undefined,
        null,
        7,
        {},
        { details: null },
        { details: { items: "x" } },
        rows(),
        rows(null, 7, {}),
        rows({ score: "1" }),
      ];
      for (const table of odd) {
        const result = evaluate([0.00002, 0, 0], table);
        expect(result.failures).toHaveLength(1);
        expect(result.shifts).toEqual(["  run 1 shifted 0.00002: no detail"]);
        expect(evaluate([0, 0, 0], table).ok).toBe(true);
      }
      expect(
        evaluate([0.00002, 0, 0], rows({ score: 0.00002, node: 7, subItems: { items: [null, { cause: 7 }] } })).shifts,
      ).toEqual(["  run 1 shifted 0.00002: no element given, score 0.00002, no cause given"]);
    });

    it("keeps the page's text on one line, cut short, with no URL or workflow command in it", () => {
      const label = `a\n::error::forged ##[error] https://user:pass@example.com/s3cr3t?token=leak123 ${"y".repeat(5000)}`;
      const [line, ...more] = evaluate([0.1, 0, 0], rows(row(label, 0.1, `x\r\n${"z".repeat(5000)}`))).shifts;
      expect(more).toEqual([]);
      expect(line?.length).toBeLessThan(500);
      expect(line).toContain("…");
      for (const bad of ["\n", "\r", "::error", "##[", "s3cr3t", "leak123", "pass@"]) expect(line).not.toContain(bad);
    });

    it("reads only the first five rows and three causes of a load", () => {
      const causes = ["one", "two", "three", "four"].map((cause) => ({ cause }));
      const items = Array.from({ length: 8 }, (_, i) => ({ ...row(`link ${i}`, 0.05), subItems: { items: causes } }));
      const { shifts } = evaluate([0.5, 0, 0], rows(...items));
      expect(shifts).toHaveLength(5);
      expect(shifts[4]).toBe(
        '  run 1 shifted 0.5: header > nav.topnav > a "link 4", score 0.05, cause: one; two; three',
      );
    });
  });

  describe("what kept a slow load's main thread busy", () => {
    const PATH = "/learn";
    const task = (startTime: number, duration: number, url: string) => ({ startTime, duration, url });
    const DETAIL = {
      environment: { benchmarkIndex: 2402.5 },
      work: {
        details: {
          items: [
            { group: "styleLayout", duration: 888.4 },
            { group: "other", duration: 1114 },
          ],
        },
      },
      tasks: {
        details: {
          items: [
            task(1191, 238, `${ORIGIN}${PATH}`),
            task(935, 200, "Unattributable"),
            task(1453, 150, `${ORIGIN}/not-in-the-build`),
          ],
        },
      },
    };
    const run = (tbt: number, detail: { environment?: unknown; work?: unknown; tasks?: unknown } = DETAIL) => {
      const report = lhr(PATH, { tbt }) as { audits: object };
      const audits = {
        ...report.audits,
        "mainthread-work-breakdown": detail.work,
        "long-tasks": detail.tasks,
      };
      return readRun({ ...report, environment: detail.environment, audits });
    };
    const added = (runs: RunMetrics[]) => navigationDiagnosticLines(page("learn"), runs, undefined).slice(3);

    it("prints each slow load's, then one faster load's to compare", () => {
      const fast = { environment: { benchmarkIndex: 3000 }, work: DETAIL.work, tasks: { details: { items: [] } } };
      expect(added([run(246), run(0, fast), run(50)])).toEqual([
        "lighthouse: main thread, learn (/learn) run 1: total blocking time 246 ms, benchmark index 2402.5",
        "  work: styleLayout 888 ms, other 1114 ms",
        "  first contentful paint 900 ms, to the end of the last long task: 703 ms",
        "  long tasks: 3",
        "    at 935 ms for 200 ms, unattributable",
        `    at 1191 ms for 238 ms, ${ORIGIN}${PATH}`,
        `    at 1453 ms for 150 ms, ${ORIGIN}${WITHHELD_PATH}`,
        expect.stringContaining("run 3: total blocking time 50 ms"),
        ...Array(6).fill(expect.any(String)),
        "lighthouse: main thread, learn (/learn) run 2, a faster load to compare: total blocking time 0 ms, benchmark index 3000",
        "  work: styleLayout 888 ms, other 1114 ms",
        "  first contentful paint 900 ms, to the end of the last long task: none",
        "  long tasks: 0",
      ]);
    });

    it("prints nothing for a page whose loads are all under 50 ms", () => {
      expect(added([run(0), run(49.9), run(5)])).toEqual([]);
    });

    it("keeps to 15 lines a load, with the longest tasks in order of start", () => {
      const items = Array.from({ length: 20 }, (_, i) => task(i * 100, 50 + i, "Unattributable"));
      const lines = added([run(900, { ...DETAIL, tasks: { details: { items } } })].flatMap((r) => [r, r, r]));
      expect(lines).toHaveLength(45);
      expect(lines.slice(4, 6)).toEqual([
        "    at 1000 ms for 60 ms, unattributable",
        "    at 1100 ms for 61 ms, unattributable",
      ]);
      expect(lines[14]).toBe("    and 10 shorter");
    });

    it.each([
      ["absent", {}],
      ["null", { environment: null, work: null, tasks: null }],
      ["another shape", { environment: "x", work: { details: { items: {} } }, tasks: { details: [] } }],
      [
        "odd rows",
        { environment: { benchmarkIndex: "1" }, work: { details: { items: [null, { group: 1 }] } }, tasks: [] },
      ],
    ])('prints "not available" and does not throw when the fields are %s', (_, detail) => {
      expect(added([run(80, detail), run(80, detail), run(80, detail)]).slice(0, 4)).toEqual([
        "lighthouse: main thread, learn (/learn) run 1: total blocking time 80 ms, benchmark index not available",
        "  work: not available",
        "  first contentful paint 900 ms, to the end of the last long task: not available",
        "  long tasks: not available",
      ]);
    });

    it("prints only Lighthouse's own work names, and any number of tasks in 15 lines", () => {
      const odd = `${ORIGIN}/?token=secret`;
      const work = { details: { items: [{ group: odd, duration: 9 }, ...DETAIL.work.details.items] } };
      const items = Array.from({ length: 200_000 }, (_, i) => task(i, 1, "Unattributable"));
      const lines = added([run(80, { ...DETAIL, work, tasks: { details: { items } } }), run(80), run(80)]);
      expect(lines[1]).toBe("  work: styleLayout 888 ms, other 1114 ms");
      expect(lines[14]).toBe("    and 199990 shorter");
      expect(lines.join()).not.toContain("secret");
    });

    it("sums up every load in one line, fast or slow, with its three longest tasks", () => {
      const tasks = { details: { items: [...DETAIL.tasks.details.items, task(1700, 60, "Unattributable")] } };
      expect(loadSummaryLines(page("learn"), [run(5, { ...DETAIL, tasks }), run(246, {})])).toEqual([
        `lighthouse: load summary learn (/learn) run 1: total blocking time 5 ms; benchmark index 2402.5; first contentful paint 900 ms; work styleLayout 888 ms, other 1114 ms; long tasks 4, longest 200 ms at 935 ms (unattributable), 238 ms at 1191 ms (${ORIGIN}${PATH}), 150 ms at 1453 ms (${ORIGIN}${WITHHELD_PATH})`,
        "lighthouse: load summary learn (/learn) run 2: total blocking time 246 ms; benchmark index not available; first contentful paint 900 ms; work not available; long tasks not available",
      ]);
    });

    it("never changes the verdict", () => {
      for (const tbts of [
        [246, 80, 0],
        [246, 0, 0],
      ]) {
        const judge = (detail: object) =>
          evaluatePage(
            page("fabric note"),
            tbts.map((tbt) => run(tbt, detail)),
            undefined,
            { live: true },
          );
        expect(judge(DETAIL)).toEqual(judge({}));
      }
    });
  });

  it("still refuses a copied report with different diagnostic fields", () => {
    const copy = { name: "lhr-z.json", lhr: withNavigationDiagnostics(second.lhr, DIAGNOSTICS) };
    expect(() => runsByPage([first, second, copy])).toThrow("lhr-z.json is a copy of lhr-2000.json");
    const located = { name: "lhr-z.json", lhr: withResponseDetails(second.lhr, { fileEdges: [] }) };
    expect(() => runsByPage([first, second, located])).toThrow("lhr-z.json is a copy of lhr-2000.json");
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
    const runs = [
      { tbt: 50, fcp: 950, tti: 1250 },
      { tbt: 0, fcp: 900, tti: 1200 },
      { tbt: 0, fcp: 1000, tti: 1300 },
    ].map((s) => readRun(lhr("/fabrics/ultra", s)));
    const result = evaluatePage(page("fabric note"), runs);
    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) total blocking time: 50 ms on representative run 1, budget under 50 ms (runs 50 ms, 0 ms, 0 ms)",
    ]);
    expect(result.lines[0]).toBe(
      "lighthouse: fabric note (/fabrics/ultra), text-led, judged on run 1 of 3, the representative run (nearest the median first contentful paint and time to interactive)",
    );
  });

  it("passes when only a run other than the representative one is over budget", () => {
    const runs = [
      { tbt: 0, fcp: 900, tti: 1200 },
      { tbt: 0, fcp: 950, tti: 1250 },
      { tbt: 50, fcp: 1000, tti: 1300 },
    ].map((s) => readRun(lhr("/fabrics/ultra", s)));
    expect(evaluatePage(page("fabric note"), runs).ok).toBe(true);
  });

  it("fails when every run misses a different budget, though each budget's own median passes", () => {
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
    expect(evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe", { tbt: 49 })).ok).toBe(true);
    expect(evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe", { tbt: 50 })).failures[0]).toMatch(
      /UHMWPE filter \(\/backpacks\/uhmwpe\) total blocking time: 50 ms on representative run 1/,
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

  it("judges the real bag page as text-led with the stricter timing and request limits", () => {
    const bag = page("bag page");
    expect(bag.path).toBe("/bags/example-pack");
    expect(bag.lead).toBe("text");
    expect(evaluatePage(bag, three(bag.path, { afterTtfb: [99] })).ok).toBe(true);
    expect(evaluatePage(bag, three(bag.path, { afterTtfb: [100] })).failures).toEqual([
      "lighthouse: FAIL bag page (/bags/example-pack) LCP minus TTFB: 100 ms on representative run 1, budget under 100 ms (runs 100 ms, 100 ms, 100 ms)",
    ]);
    expect(evaluatePage(bag, three(bag.path, { renderBlocking: [SCRIPT] })).failures).toEqual([
      "lighthouse: FAIL bag page (/bags/example-pack) requests LCP needs: 3 on representative run 1, budget 2 or fewer (runs 3, 3, 3)",
      "lighthouse: FAIL bag page (/bags/example-pack) requests LCP needs other than the page, the font: 1 on representative run 1, budget 0 (runs 1, 1, 1)",
    ]);
  });

  it("allows LCP minus TTFB under 100 ms on text-led pages and under 300 ms on image-led ones", () => {
    expect(evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe", { afterTtfb: [100] })).failures).toEqual([
      "lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe) LCP minus TTFB: 100 ms on representative run 1, budget under 100 ms (runs 100 ms, 100 ms, 100 ms)",
    ]);
    expect(evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe", { afterTtfb: [99] })).ok).toBe(true);
    const bagRequests = [
      { url: `${ORIGIN}/bags/example-pack`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    ];
    const bag = (afterTtfb: number[]) =>
      three("/bags/example-pack", { afterTtfb, snippet: sketchSnippet, requests: bagRequests });
    expect(evaluatePage(IMAGE_PAGE, bag([100, 100, 99])).ok).toBe(true);
    expect(evaluatePage(IMAGE_PAGE, bag([100, 100, 100])).failures[0]).toMatch(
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
    const requests = [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0 },
      { url: `${ORIGIN}/embed`, resourceType: "Document", networkRequestTime: 10 },
      { url: SCRIPT, resourceType: "Script", networkRequestTime: 14 },
    ];
    const result = evaluatePage(page("fabric note"), three("/fabrics/ultra", { requests }));
    expect(result.failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) requests LCP needs other than the page, the font: 1 on representative run 1, budget 0 (runs 1, 1, 1)",
    ]);
    const alone = evaluatePage(
      page("fabric note"),
      three("/fabrics/ultra", { requests: requests.filter((r) => r.url !== `${ORIGIN}/embed`) }),
    );
    expect(alone.failures).toEqual([]);
  });

  it("does not count a deferred script, a favicon or another image that merely started before LCP", () => {
    const requests = [
      { url: `${ORIGIN}/bags/example-pack`, resourceType: "Document", networkRequestTime: 0 },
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
    const result = evaluatePage(IMAGE_PAGE, three("/bags/example-pack", { requests, snippet: sketchSnippet }));
    expect(result.failures).toEqual([]);
    expect(result.lines.join("\n")).toMatch(
      /run 1 all requests started before LCP \(not a budget\): Document .*, Other /,
    );
  });

  it("fails an image-led page that needs a fourth request before LCP", () => {
    const requests = [
      { url: `${ORIGIN}/bags/example-pack`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
      { url: SCRIPT, resourceType: "Script", networkRequestTime: 13 },
    ];
    const result = evaluatePage(
      IMAGE_PAGE,
      three("/bags/example-pack", { requests, snippet: sketchSnippet, renderBlocking: [SCRIPT] }),
    );
    expect(result.failures).toEqual([
      "lighthouse: FAIL bag page (/bags/example-pack) requests LCP needs: 4 on representative run 1, budget 3 or fewer (runs 4, 4, 4)",
      "lighthouse: FAIL bag page (/bags/example-pack) requests LCP needs other than the page, the font and the LCP image: 1 on representative run 1, budget 0 (runs 1, 1, 1)",
    ]);
  });

  it("fails an image-led page whose largest paint is not an image, or an image it did not request before LCP", () => {
    const textLcp = evaluatePage(IMAGE_PAGE, three("/bags/example-pack"));
    expect(textLcp.ok).toBe(false);
    expect(textLcp.failures).toEqual([
      "lighthouse: FAIL bag page (/bags/example-pack) LCP image: runs 1, 2, 3 have no image as the largest paint among the requests started before it",
    ]);
    const notRequested = evaluatePage(IMAGE_PAGE, three("/bags/example-pack", { snippet: sketchSnippet }));
    expect(notRequested.failures).toEqual([
      "lighthouse: FAIL bag page (/bags/example-pack) LCP image: runs 1, 2, 3 have no image as the largest paint among the requests started before it",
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
    const result = evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe").slice(0, 2));
    expect(result.failures).toEqual(["lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe): expected 3 runs, got 2"]);
  });
});

describe("evaluatePage with one run (pull requests and main, beside the speed check)", () => {
  const one = (path: string, s: Synthetic = {}): ReturnType<typeof readRun>[] => [readRun(lhr(path, s), true)];
  const ONE_RUN = { oneRun: true } as const;

  it("leaves load and blocking time to the speed check, printing them, on text- and image-led pages and the listing", () => {
    const slow = { afterTtfb: [400], tbt: 120 };
    const listing = evaluatePage(page("UHMWPE filter"), one("/backpacks/uhmwpe", slow), undefined, ONE_RUN);
    expect(listing.failures).toEqual([]);
    expect(listing.lines).toContain(
      "  not judged here LCP minus TTFB: 400 ms (the speed check judges load and blocking time)",
    );
    expect(listing.lines).toContain(
      "  not judged here total blocking time: 120 ms (the speed check judges load and blocking time)",
    );
    const bagRequests = [
      { url: `${ORIGIN}${IMAGE_PAGE.path}`, resourceType: "Document", networkRequestTime: 0 },
      { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
      { url: FONT, resourceType: "Font", networkRequestTime: 12 },
    ];
    const bag = one(IMAGE_PAGE.path, {
      afterTtfb: [200, 100, 100],
      tbt: 120,
      snippet: sketchSnippet,
      requests: bagRequests,
    });
    const image = evaluatePage(IMAGE_PAGE, bag, undefined, ONE_RUN);
    expect(image.failures).toEqual([]);
    expect(image.lines).toContain(
      "  not judged here LCP minus TTFB: 400 ms (the speed check judges load and blocking time)",
    );
  });

  it("still fails every other budget on its one run", () => {
    expect(
      evaluatePage(page("fabric note"), one("/fabrics/ultra", { serverResponse: 100 }), undefined, ONE_RUN).failures,
    ).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) server response: 100 ms on representative run 1, budget under 100 ms (runs 100 ms)",
    ]);
    expect(
      evaluatePage(page("fabric note"), one("/fabrics/ultra", { cls: 0.0001 }), undefined, ONE_RUN).failures[0],
    ).toMatch(/cumulative layout shift: 0\.0001/);
    expect(
      evaluatePage(page("fabric note"), one("/fabrics/ultra", { renderBlocking: [SCRIPT] }), undefined, ONE_RUN).ok,
    ).toBe(false);
    expect(evaluatePage(IMAGE_PAGE, one(IMAGE_PAGE.path), undefined, ONE_RUN).failures.join("\n")).toMatch(
      /LCP image: runs 1 have no image/,
    );
  });

  it("judges the Performance score without its blocking-time part, and prints the full score", () => {
    // The /slings reading of CI run 50808674303: 432 ms of blocking, every other part at full marks.
    const stalled = { performance: 0.89, tbt: 432, parts: { "total-blocking-time": 0.65 } };
    const result = evaluatePage(page("fabric note"), one("/fabrics/ultra", stalled), undefined, ONE_RUN);
    expect(result.failures).toEqual([]);
    expect(result.lines).toContain("  pass Performance without blocking time: 100 (budget 95 or more; runs 100)");
    expect(result.lines).toContain(
      "  not judged here Performance: 89 (it counts blocking time, which the speed check judges)",
    );
    const three = [0, 1, 2].map(() => readRun(lhr("/fabrics/ultra", stalled)));
    for (const live of [false, true]) {
      expect(evaluatePage(page("fabric note"), three, undefined, { live }).failures.join("\n")).toMatch(
        / Performance: 89 on representative run 1, budget 95 or more/,
      );
    }
  });

  it.each([
    ["first-contentful-paint", 0.62, 0.61],
    ["speed-index", 0.62, 0.61],
    ["largest-contentful-paint", 0.85, 0.84],
    ["cumulative-layout-shift", 0.85, 0.84],
  ] as const)("still fails a page whose %s alone takes the score without blocking time below 95", (id, ok, low) => {
    const judged = (score: number) =>
      evaluatePage(page("fabric note"), one("/fabrics/ultra", { parts: { [id]: score } }), undefined, ONE_RUN);
    expect(judged(ok).failures).toEqual([]);
    expect(judged(low).failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) Performance without blocking time: 94 on representative run 1, budget 95 or more (runs 94)",
    ]);
  });

  it("refuses, with one run only, a performance category without exactly its five weighted parts", () => {
    const refs = Object.entries(PART_WEIGHTS).map(([id, weight]) => ({ id, weight }));
    const wrong = [
      ...refs.map(({ id }) => refs.filter((ref) => ref.id !== id)),
      [...refs, { id: "speed-index", weight: 10 }],
      refs.map((ref) => (ref.id === "speed-index" ? { ...ref, weight: 0 } : ref)),
      [...refs, { id: "interactive", weight: 10 }],
    ];
    for (const auditRefs of wrong) {
      expect(() => one("/learn", { auditRefs })).toThrow(/performance weighs .*, not exactly /);
      expect(readRun(lhr("/learn", { auditRefs })).performance).toBe(1);
    }
    expect(() => one("/learn", { parts: { "speed-index": null } })).toThrow(/speed-index/);
  });

  it("fails when a page has other than one run", () => {
    const three = [0, 1, 2].map(() => readRun(lhr("/backpacks/uhmwpe")));
    expect(evaluatePage(page("UHMWPE filter"), three, undefined, ONE_RUN).failures).toEqual([
      "lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe): expected 1 run, got 3",
    ]);
  });
});

describe("judgeLiveServerResponse", () => {
  const load = (serverResponse: number, cacheStatus: string | null = "HIT", edgeLocation: string | null = "MAA") => ({
    serverResponse,
    navigationDiagnostics: { ...DIAGNOSTICS, cacheStatus, edgeLocation },
  });

  it.each<[string, Parameters<typeof judgeLiveServerResponse>[0], { failures: string[]; warnings: string[] }]>([
    ["three cached loads under 100 ms", [load(50), load(50), load(50)], { failures: [], warnings: [] }],
    ["three cached loads just under 100 ms", [load(99), load(99), load(99)], { failures: [], warnings: [] }],
    [
      "two cached loads and one miss",
      [load(50, "HIT"), load(60, "MISS"), load(55, "HIT")],
      { failures: [], warnings: [] },
    ],
    [
      "one cached load and two misses",
      [load(50, "HIT"), load(60, "MISS"), load(55, "MISS")],
      { failures: ["1 of 3 runs cached (cf-cache-status: HIT, MISS, MISS), at least 2 HIT needed"], warnings: [] },
    ],
    [
      "missing cache result on two loads",
      [load(50, "HIT"), load(60, null), load(55, null)],
      {
        failures: ["1 of 3 runs cached (cf-cache-status: HIT, unavailable, unavailable), at least 2 HIT needed"],
        warnings: [],
      },
    ],
    [
      "missing diagnostics on all loads",
      [{ serverResponse: 50 }, { serverResponse: 50 }, { serverResponse: 50 }],
      {
        failures: [
          "0 of 3 runs cached (cf-cache-status: unavailable, unavailable, unavailable), at least 2 HIT needed",
        ],
        warnings: [],
      },
    ],
    ["one cached load from 100 to 499 ms", [load(53), load(60), load(138)], { failures: [], warnings: [] }],
    ["one cached load just under 500 ms", [load(53), load(60), load(499)], { failures: [], warnings: [] }],
    [
      "two cached loads from 100 to 499 ms warn and pass",
      [load(112, "HIT", "PDX"), load(53, "HIT", "PDX"), load(135, "HIT", "LAX")],
      { failures: [], warnings: ["1 of 3 runs under 100 ms (cache HIT, HIT, HIT; edge PDX, PDX, LAX)"] },
    ],
    [
      "two cached loads at exactly 100 ms warn and pass",
      [load(100), load(100), load(50)],
      { failures: [], warnings: ["1 of 3 runs under 100 ms (cache HIT, HIT, HIT; edge MAA, MAA, MAA)"] },
    ],
    [
      "three cached loads from 100 to 499 ms warn and pass",
      [load(101), load(217), load(138)],
      { failures: [], warnings: ["0 of 3 runs under 100 ms (cache HIT, HIT, HIT; edge MAA, MAA, MAA)"] },
    ],
    [
      "one cached load at exactly 500 ms warns and passes",
      [load(53), load(60), load(500)],
      { failures: [], warnings: ["probe 3 took 500 ms"] },
    ],
    [
      "one cached load of 2,036 ms warns and passes",
      [load(53), load(60), load(2036)],
      { failures: [], warnings: ["probe 3 took 2036 ms"] },
    ],
    [
      "a valid reading at the request timeout counts as slow",
      [load(LIVE_REQUEST_TIMEOUT_MS), load(60), load(53)],
      { failures: [], warnings: ["probe 1 took 6000 ms"] },
    ],
    [
      "three stalls fail",
      [load(500), load(600), load(700)],
      {
        failures: ["3 of 3 runs at 500 ms or more"],
        warnings: ["0 of 3 runs under 100 ms (cache HIT, HIT, HIT; edge MAA, MAA, MAA)"],
      },
    ],
    [
      "two cached loads over 500 ms fail and warn",
      [load(600, "HIT", "IAD"), load(700, "HIT", "IAD"), load(80, "HIT", "IAD")],
      {
        failures: ["2 of 3 runs at 500 ms or more"],
        warnings: ["1 of 3 runs under 100 ms (cache HIT, HIT, HIT; edge IAD, IAD, IAD)"],
      },
    ],
    [
      "slow uncached loads both fail and warn",
      [load(120, "HIT", "IAD"), load(130, "MISS", "ARN"), load(50, "DYNAMIC", null)],
      {
        failures: ["1 of 3 runs cached (cf-cache-status: HIT, MISS, DYNAMIC), at least 2 HIT needed"],
        warnings: ["1 of 3 runs under 100 ms (cache HIT, MISS, DYNAMIC; edge IAD, ARN, unavailable)"],
      },
    ],
    ["no loads found", [], { failures: ["expected 3 runs, got 0"], warnings: [] }],
    ["two loads found", [load(50), load(50)], { failures: ["expected 3 runs, got 2"], warnings: [] }],
    [
      "four loads found",
      [load(50), load(50), load(50), load(50)],
      { failures: ["expected 3 runs, got 4"], warnings: [] },
    ],
    [
      "a reading that is not a number",
      [load(50), load(50), load(Number.NaN)],
      { failures: ["a reading is not a time in ms"], warnings: [] },
    ],
    [
      "an infinite reading",
      [load(50), load(50), load(Number.POSITIVE_INFINITY)],
      { failures: ["a reading is not a time in ms"], warnings: [] },
    ],
    [
      "a negative reading",
      [load(50), load(50), load(-1)],
      { failures: ["a reading is not a time in ms"], warnings: [] },
    ],
  ])("%s", (_, runs, expected) => {
    expect(judgeLiveServerResponse(runs)).toEqual(expected);
  });

  it("fails a missing reading in a three-run array", () => {
    const holed = new Array<ReturnType<typeof load>>(3);
    holed[0] = load(50);
    holed[1] = load(50);
    expect(judgeLiveServerResponse(holed)).toEqual({ failures: ["a reading is not a time in ms"], warnings: [] });
  });
});

describe("evaluatePage in the live check", () => {
  const runs = (
    path: string,
    serverResponses: number[],
    s: Synthetic = {},
    diagnostics: readonly (unknown | undefined)[] = [DIAGNOSTICS, DIAGNOSTICS, DIAGNOSTICS],
  ): ReturnType<typeof readRun>[] =>
    [
      { fcp: 950, tti: 1250 },
      { fcp: 900, tti: 1200 },
      { fcp: 1000, tti: 1300 },
    ].map((times, i) => {
      const base = lhr(path, { ...s, ...times, serverResponse: serverResponses[i] as number });
      return readRun(diagnostics[i] === undefined ? base : withNavigationDiagnostics(base, diagnostics[i]));
    });
  const BUDGET =
    "at least 2 of 3 runs cached (cf-cache-status: HIT) and at least 2 under 500 ms (warns on one stall or fewer than 2 under 100 ms)";

  it("passes one slow cached answer on the representative run, printing all three", () => {
    const result = evaluatePage(page("UHMWPE filter"), runs("/backpacks/uhmwpe", [138, 50, 60]), undefined, {
      live: true,
    });
    expect(result.failures).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.lines).toContain(`  pass server response: runs 138 ms, 50 ms, 60 ms (budget ${BUDGET})`);
  });

  it("says in the page heading which runs judge server response, blocking time and the rest", () => {
    const result = evaluatePage(page("UHMWPE filter"), runs("/backpacks/uhmwpe", [138, 50, 60]), undefined, {
      live: true,
    });
    expect(result.lines[0]).toBe(
      "lighthouse: UHMWPE filter (/backpacks/uhmwpe), text-led, server response judged on all 3 runs, total blocking time on the middle value, every other budget on run 1 of 3, the representative run (nearest the median first contentful paint and time to interactive)",
    );
  });

  it("warns and passes on two slow cached answers, printing times, cache results and edge locations", () => {
    const result = evaluatePage(
      page("UHMWPE filter"),
      runs("/backpacks/uhmwpe", [53, 112, 135], {}, [
        { ...DIAGNOSTICS, edgeLocation: "IAD" },
        { ...DIAGNOSTICS, edgeLocation: "ARN" },
        { ...DIAGNOSTICS, edgeLocation: "IAD" },
      ]),
      undefined,
      { live: true },
    );
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.warnings).toEqual([
      `lighthouse: WARN UHMWPE filter (/backpacks/uhmwpe) server response: 1 of 3 runs under 100 ms (cache HIT, HIT, HIT; edge IAD, ARN, IAD), budget ${BUDGET} (runs 53 ms, 112 ms, 135 ms)`,
    ]);
  });

  it("fails when fewer than two loads are cached, printing all three cache results", () => {
    const result = evaluatePage(
      page("UHMWPE filter"),
      runs("/backpacks/uhmwpe", [40, 50, 60], {}, [DIAGNOSTICS, { ...DIAGNOSTICS, cacheStatus: "MISS" }, undefined]),
      undefined,
      { live: true },
    );
    expect(result.ok).toBe(false);
    expect(result.warnings).toEqual([]);
    expect(result.failures).toEqual([
      `lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe) server response: 1 of 3 runs cached (cf-cache-status: HIT, MISS, unavailable), at least 2 HIT needed, budget ${BUDGET} (runs 40 ms, 50 ms, 60 ms)`,
    ]);
  });

  it("warns and passes for one stall outside the representative run", () => {
    const result = evaluatePage(
      IMAGE_PAGE,
      runs(IMAGE_PAGE.path, [40, 2036, 60], {
        snippet: sketchSnippet,
        requests: [
          { url: `${ORIGIN}${IMAGE_PAGE.path}`, resourceType: "Document", networkRequestTime: 0 },
          { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
          { url: FONT, resourceType: "Font", networkRequestTime: 12 },
        ],
      }),
      undefined,
      { live: true },
    );
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.warnings).toEqual([
      `lighthouse: WARN bag page (/bags/example-pack) server response: probe 2 took 2036 ms, budget ${BUDGET} (runs 40 ms, 2036 ms, 60 ms)`,
    ]);
  });

  it("passes with both warnings when a page has both a 500 ms answer and fewer than two loads under 100 ms", () => {
    const result = evaluatePage(page("UHMWPE filter"), runs("/backpacks/uhmwpe", [120, 500, 60]), undefined, {
      live: true,
    });
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.warnings).toEqual([
      `lighthouse: WARN UHMWPE filter (/backpacks/uhmwpe) server response: probe 2 took 500 ms; 1 of 3 runs under 100 ms (cache HIT, HIT, HIT; edge MAA, MAA, MAA), budget ${BUDGET} (runs 120 ms, 500 ms, 60 ms)`,
    ]);
  });

  it("still judges every other budget on the representative run", () => {
    const shifted = runs("/fabrics/ultra", [50, 50, 50]).map((run, i) => ({ ...run, cls: i === 0 ? 0.1 : 0 }));
    expect(evaluatePage(page("fabric note"), shifted, undefined, { live: true }).failures).toEqual([
      "lighthouse: FAIL fabric note (/fabrics/ultra) cumulative layout shift: 0.1 on representative run 1, budget 0 (runs 0.1, 0, 0)",
    ]);
  });

  const blocking = (path: string, tbts: readonly [number, number, number]): ReturnType<typeof readRun>[] =>
    runs(path, [50, 50, 50]).map((run, i) => ({ ...run, tbt: tbts[i] as number }));

  it.each<[readonly [number, number, number], string]>([
    [[77, 0, 0], "0 ms (budget under 50 ms; runs 77 ms, 0 ms, 0 ms)"],
    [[77, 49, 0], "49 ms (budget under 50 ms; runs 77 ms, 49 ms, 0 ms)"],
  ])("passes blocking times %j on the middle value, printing all three", (tbts, text) => {
    for (const name of ["UHMWPE filter", "fabric note"]) {
      const result = evaluatePage(page(name), blocking(page(name).path, tbts), undefined, {
        live: true,
        warnReason: "live",
      });
      expect(result.failures).toEqual([]);
      expect(result.warnings).toEqual([]);
      expect(result.lines).toContain(`  pass total blocking time: ${text}`);
    }
  });

  it.each<[readonly [number, number, number], string]>([
    [[77, 77, 0], "77 ms on the middle of 3 runs, budget under 50 ms (runs 77 ms, 77 ms, 0 ms"],
    [[0, 50, 77], "50 ms on the middle of 3 runs, budget under 50 ms (runs 0 ms, 50 ms, 77 ms"],
  ])("fails the listing and warns on a content page when the middle of %j is over budget", (tbts, text) => {
    const options = { live: true, warnReason: "live" } as const;
    const listing = evaluatePage(page("UHMWPE filter"), blocking("/backpacks/uhmwpe", tbts), undefined, options);
    expect(listing.failures).toEqual([
      `lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe) total blocking time: ${text})`,
    ]);
    const content = evaluatePage(page("fabric note"), blocking("/fabrics/ultra", tbts), undefined, options);
    expect(content.failures).toEqual([]);
    expect(content.warnings).toHaveLength(1);
    expect(content.warnings[0]).toContain(`total blocking time: ${text}; warning only: `);
  });

  it("fails a page missing from the run", () => {
    expect(evaluatePage(page("UHMWPE filter"), [], undefined, { live: true }).failures).toEqual([
      "lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe): expected 3 runs, got 0",
    ]);
  });

  it("refuses a reading that is missing or not a number before any rule judges it", () => {
    const text = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
    text.audits["server-response-time"] = { numericValue: "50" };
    expect(() => readRun(text)).toThrow(/server-response-time is not a number/);
    const absent = lhr("/fabrics/ultra") as { audits: Record<string, unknown> };
    absent.audits["server-response-time"] = {};
    expect(() => readRun(absent)).toThrow(/server-response-time is not a number/);
  });

  it("leaves the pull-request and local check on the representative run, failing at 100 ms", () => {
    expect(evaluatePage(page("UHMWPE filter"), runs("/backpacks/uhmwpe", [53, 112, 135])).ok).toBe(true);
    expect(evaluatePage(page("UHMWPE filter"), runs("/backpacks/uhmwpe", [53, 112, 135]), undefined, {}).ok).toBe(true);
    expect(
      evaluatePage(page("UHMWPE filter"), runs("/backpacks/uhmwpe", [100, 50, 60]), undefined, { warnReason: "main" })
        .failures,
    ).toEqual([
      "lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe) server response: 100 ms on representative run 1, budget under 100 ms (runs 100 ms, 50 ms, 60 ms)",
    ]);
    expect(
      evaluatePage(page("UHMWPE filter"), runs("/backpacks/uhmwpe", [138, 50, 60]), undefined, { live: false })
        .failures,
    ).toEqual([
      "lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe) server response: 138 ms on representative run 1, budget under 100 ms (runs 138 ms, 50 ms, 60 ms)",
    ]);
  });
});

describe("liveServerResponseRuleApplies", () => {
  const BUILT = "lighthouse-artifact/public-site";

  it.each<[string, string[], boolean]>([
    ["no argument (local; ci.yml otherwise)", [], false],
    ["ci.yml on a push to main", ["--warn-speed-budgets", "main"], false],
    ["ci.yml on a pull request with a base", ["--base-site", "/tmp/base.json"], false],
    ["--warn-speed-budgets live without --base-url", ["--warn-speed-budgets", "live"], false],
    [
      "--base-url without --warn-speed-budgets live",
      ["--base-url", "https://preview.example.com", "--built", BUILT],
      false,
    ],
    [
      "--warn-speed-budgets main with --base-url",
      ["--warn-speed-budgets", "main", "--base-url", "https://carryjournal.com", "--built", BUILT],
      false,
    ],
    ["refused arguments", ["--base-url", "http://carryjournal.com", "--built", BUILT], false],
    [
      "--warn-speed-budgets live against another site",
      ["--warn-speed-budgets", "live", "--base-url", "https://preview.example.com", "--built", BUILT],
      false,
    ],
    [
      "deploy-public's live check",
      ["--warn-speed-budgets", "live", "--base-url", "https://carryjournal.com", "--built", BUILT],
      true,
    ],
  ])("%s: %j", (_, args, expected) => {
    expect(liveServerResponseRuleApplies(parseLighthouseArgs(args))).toBe(expected);
  });

  it("selects the live rule for deploy-public's call alone among the workflows' calls", () => {
    const dir = new URL("../../../.github/workflows/", import.meta.url);
    const calls = readdirSync(dir)
      .filter((file) => /\.ya?ml$/.test(file))
      .sort()
      .flatMap((file) =>
        [...readFileSync(new URL(file, dir), "utf8").matchAll(/\bbun run lighthouse\b(.*)$/gm)].map((match) => {
          const rawArgs = (match[1] ?? "").trim().split(/\s+/).filter(Boolean);
          const args = rawArgs.map((arg) =>
            arg === '--shard="$SHARD"' ? "--shard=1/4" : arg.replace(/^"(.*)"$/, "$1"),
          );
          const parsed = parseLighthouseArgs(args);
          return [file, rawArgs.join(" "), parsed.ok, liveServerResponseRuleApplies(parsed)];
        }),
      );
    expect(calls).toEqual([
      ["ci.yml", '--one-run --shard="$SHARD"', true, false],
      [
        "deploy-public.yml",
        '--warn-speed-budgets live --base-url https://carryjournal.com --built lighthouse-artifact/public-site --shard="$SHARD"',
        true,
        true,
      ],
    ]);
  });

  it("partitions every measured page once across ci.yml's 2 legs and deploy-public.yml's 8 legs", () => {
    const readShards = (file: string): { index: number; total: number }[] => {
      const text = readFileSync(new URL(`../../../.github/workflows/${file}`, import.meta.url), "utf8");
      const block = /\n {2}lighthouse:\n[\s\S]*?(?=\n {2}[a-z][\w-]*:|\s*$)/.exec(text)?.[0] ?? "";
      const list = /^\s+shard:\s*\[([^\]]+)\]/m.exec(block)?.[1] ?? "";
      return list
        .split(",")
        .map((entry) => entry.trim().replace(/^["']|["']$/g, ""))
        .filter(Boolean)
        .map((token) => {
          const parsed = parseLighthouseArgs([`--shard=${token}`]);
          if (!parsed.ok || parsed.shard === undefined) throw new Error(`bad shard ${token} in ${file}`);
          return parsed.shard;
        });
    };

    const site = madeUpSite({ "bags/pack.html": withPhoto(50) });
    for (const [file, live, expectedCount] of [
      ["ci.yml", false, 2],
      ["deploy-public.yml", true, 8],
    ] as const) {
      const shards = readShards(file);
      expect(shards, file).toHaveLength(expectedCount);
      const expectedPages = pagesToMeasure(live, site);
      const covered = shards.flatMap((shard) => shardPages(expectedPages, shard));
      expect(covered.map((p) => p.path).sort(), file).toEqual(expectedPages.map((p) => p.path).sort());
    }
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
  function builtSite(): string {
    const dir = folder();
    for (const p of PAGES) {
      const file = join(dir, pageFile(p.path));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `<!doctype html><title>${p.name}</title>`);
    }
    return dir;
  }
  const served =
    (bodies: Record<string, string> = {}, status = 200) =>
    async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      const p = PAGES.find((candidate) => `${LIVE}${candidate.path}` === url);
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
      stop.abort(new Error("stopped by SIGINT"));
      throw stop.signal.reason;
    };
    await expect(liveBuildProblems(builtSite(), LIVE, interrupting, [], stop.signal)).rejects.toThrow(
      "stopped by SIGINT",
    );
    expect(asked).toEqual([`${LIVE}${PAGES[0]?.path}`]);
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
      PAGES.map((p) => `lighthouse: ${LIVE}${p.path} answered HTTP 404, not 200`),
    );
    const down = async (): Promise<RawResponse> => {
      throw new Error("connection refused");
    };
    expect((await liveBuildProblems(builtSite(), LIVE, down))[0]).toBe(
      `lighthouse: ${LIVE}/ could not be fetched: connection refused`,
    );
    const empty = folder();
    expect((await liveBuildProblems(empty, LIVE, served()))[0]).toBe(
      `lighthouse: ${LIVE}/ is not a file of the built site (no index.html), so it cannot be this build's`,
    );
  });

  const DRAWING = "/drawings/ctb26/sketch/ctb26-sketch-side.svg";
  const drawingBody = '<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>';
  function builtSiteWithDrawing(): string {
    const dir = builtSite();
    const bag = page("bag page");
    writeFileSync(
      join(dir, `${bag.path.slice(1)}.html`),
      `<!doctype html><title>${bag.name}</title><img src="${DRAWING}">`,
    );
    mkdirSync(join(dir, "drawings", "ctb26", "sketch"), { recursive: true });
    writeFileSync(join(dir, DRAWING.slice(1)), drawingBody);
    return dir;
  }
  function servedFrom(dir: string, bodies: Record<string, string> = {}, asked: string[] = []) {
    return async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      asked.push(url);
      const path = new URL(url).pathname;
      let body = bodies[path];
      if (body === undefined) {
        for (const file of [path.slice(1), pageFile(path)]) {
          try {
            body = readFileSync(join(dir, file), "utf8");
            break;
          } catch {}
        }
      }
      if (body === undefined) return { status: 404, contentEncoding: undefined, bytes: 0, sha256: hash("") };
      return { status: 200, contentEncoding: encoding, bytes: body.length, sha256: hash(body) };
    };
  }

  it("reports a missing response independently of a refused drawing version", async () => {
    const dir = builtSiteWithDrawing();
    const asked: string[] = [];
    const url = `${LIVE}${DRAWING}`;
    const result = await checkLiveBuild(dir, LIVE, servedFrom(dir, {}, asked), [
      { url: `${url}?v=0a1b2c`, status: -1, size: 0 },
    ]);
    expect(result.problems).toEqual([
      `lighthouse: ${url} gave no response during a run (status -1)`,
      `lighthouse: ${url} carries a query string, which no file of this build is served under`,
    ]);
    expect(result.summary).toBe("a request got no response; a file could not be verified");
    expect(asked.some((address) => address.includes("?"))).toBe(false);
  });

  it("fetches a versioned drawing but omits its query from a stalled-body error", async () => {
    const url = `${LIVE}${DRAWING}?v=${hash(drawingBody).slice(0, 6)}`;
    const fetch = vi.fn().mockRejectedValue(new IncompleteResponseError(200, new Error("timed out")));
    const result = await checkLiveBuild(builtSiteWithDrawing(), LIVE, fetch, [{ url }], undefined, undefined, [], []);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(url, "br");
    expect(result.problems).toEqual([
      `lighthouse: ${LIVE}${DRAWING} answered HTTP 200 but the body was incomplete: timed out`,
    ]);
  });

  it.each([
    [200, "a file could not be verified"],
    [503, "a request returned an unexpected HTTP status"],
  ] as const)("keeps HTTP %i when the body stalls after headers", async (statusCode, summary) => {
    vi.mocked(request).mockImplementationOnce((_url, _options, onResponse) => {
      const response = Object.assign(new EventEmitter(), { statusCode }) as IncomingMessage;
      return Object.assign(new EventEmitter() as ClientRequest, {
        end: () => onResponse?.(response),
        destroy: vi.fn(),
      });
    });
    let expire = () => {};
    const fetch = rawFetch(LIVE_REQUEST_TIMEOUT_MS, (fire) => {
      expire = fire;
      return () => {};
    });
    const result = checkLiveBuild(builtSite(), ORIGIN, fetch, [{ url: `${ORIGIN}/` }], undefined, undefined, [], []);
    expire();
    expect(await result).toEqual({
      problems: [
        `lighthouse: ${ORIGIN}/ answered HTTP ${statusCode} but the body was incomplete: no complete reply within 6000 ms`,
      ],
      summary,
    });
  });

  it("fails when every page is this build's but a drawing a page shows is a newer release's", async () => {
    const dir = builtSiteWithDrawing();
    const newer = servedFrom(dir, { [DRAWING]: '<svg viewBox="0 0 10 10"><path d="M0 0h9"/></svg>' });
    expect(await liveBuildProblems(dir, LIVE, newer)).toEqual([
      `lighthouse: ${LIVE}${DRAWING} is not the built file ${DRAWING.slice(1)}`,
    ]);
    const plain = builtSite();
    mkdirSync(join(plain, "drawings", "ctb26", "sketch"), { recursive: true });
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
    const loaded = [
      `${LIVE}/backpacks/uhmwpe`,
      `${LIVE}${DRAWING}`,
      `${LIVE}${DRAWING}#side`,
      `${LIVE}/favicon.svg`,
      "https://elsewhere.example.com/font.woff2",
      "data:image/svg+xml,<svg/>",
    ].map((url) => ({ url }));
    expect(await liveBuildProblems(dir, LIVE, servedFrom(dir, {}, asked), loaded)).toEqual([]);
    expect(asked).toEqual([
      `${LIVE}/`,
      `${LIVE}/learn`,
      `${LIVE}/backpacks`,
      `${LIVE}/backpacks/uhmwpe`,
      `${LIVE}/backpacks/nylon`,
      `${LIVE}/backpacks/polyester`,
      `${LIVE}/backpacks/x-pac`,
      `${LIVE}/backpacks/canvas`,
      `${LIVE}/backpacks/ecopak`,
      `${LIVE}/bags`,
      `${LIVE}/bags/example-pack`,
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

    it("passes once an edge that served the old drawing serves the new one, asking for every file again", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const start = performance.now();
      const fetch = staleUntil(dir, 2 * LIVE_RETRY_DELAY_MS, asked);
      const result = liveBuildProblems(dir, LIVE, fetch, [], undefined, liveClock);
      await vi.runAllTimersAsync();
      expect(await result).toEqual([]);
      expect(performance.now() - start).toBe(2 * LIVE_RETRY_DELAY_MS);
      expect(drawings(asked)).toBe(3);
      expect(asked).toHaveLength(3 * (PAGES.length + 1));
    });

    it("reports only the final timeout when a stale file stops responding", async () => {
      const dir = builtSiteWithDrawing();
      const stale = servedFrom(dir, { [DRAWING]: STALE });
      let attempts = 0;
      const fetch = async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
        if (!url.endsWith(DRAWING)) return stale(url, encoding);
        attempts += 1;
        if (attempts < 2) return stale(url, encoding);
        await new Promise((resolve) => setTimeout(resolve, LIVE_REQUEST_TIMEOUT_MS));
        throw new Error(`no complete reply within ${LIVE_REQUEST_TIMEOUT_MS} ms`);
      };
      const result = checkLiveBuild(dir, LIVE, fetch, [], undefined, liveClock);
      await vi.runAllTimersAsync();
      expect(await result).toEqual({
        problems: [`lighthouse: ${LIVE}${DRAWING} could not be fetched: no complete reply within 6000 ms`],
        summary: "a request got no response",
      });
      expect(attempts).toBe(2);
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

    it("says a drawing never matched when the old one is served to the end of the window", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const start = performance.now();
      const fetch = staleUntil(dir, Number.POSITIVE_INFINITY, asked);
      const result = liveBuildProblems(dir, LIVE, fetch, [], undefined, liveClock);
      await vi.runAllTimersAsync();
      expect(await result).toEqual([`${notBuilt}: never matched within 90 s`]);
      expect(performance.now() - start).toBe(LIVE_FRESH_WINDOW_MS - LIVE_RETRY_DELAY_MS);
      expect(drawings(asked)).toBe(LIVE_FRESH_WINDOW_MS / LIVE_RETRY_DELAY_MS);
    });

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
      expect(files).toBe(PAGES.length + 1);
      expect(asked.length).toBeGreaterThan(files);
      expect(new Set(problems).size).toBe(files);
      expect(problems).toHaveLength(files);
      expect(spent).toBeLessThanOrEqual(LIVE_FRESH_WINDOW_MS + LIVE_REQUEST_TIMEOUT_MS);
    });

    it("adds nothing to a first round that already took the whole window", async () => {
      const files = PAGES.length + 1;
      const { asked, problems, spent } = await allStale(LIVE_FRESH_WINDOW_MS);
      expect(asked).toHaveLength(files);
      expect(problems).toHaveLength(files);
      expect(spent).toBe(LIVE_FRESH_WINDOW_MS);
    });

    it("fits the workflow step: the window, its last request and the runs", () => {
      const workflow = readFileSync(new URL("../../../.github/workflows/deploy-public.yml", import.meta.url), "utf8");
      const step = /timeout-minutes:\s*(\d+)\s*\n\s*run: bun run lighthouse /.exec(workflow);
      expect(step, "the live Lighthouse step and its timeout-minutes").not.toBeNull();
      // 200 s covers the longest measured unwaited deploy step (161 s) with margin.
      const withoutWait = 200_000;
      expect(LIVE_FRESH_WINDOW_MS + LIVE_REQUEST_TIMEOUT_MS + withoutWait).toBeLessThan(Number(step?.[1]) * 60_000);
    });

    it("does not delay a site that already serves the build", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const result = await liveBuildProblems(dir, LIVE, servedFrom(dir, {}, asked), [], undefined, liveClock);
      expect(result).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
      expect(asked).toHaveLength(PAGES.length + 1);
    });

    it("fails at once on a drawing that differs after the runs, where no clock is given", async () => {
      const dir = builtSiteWithDrawing();
      const asked: string[] = [];
      const fetch = staleUntil(dir, LIVE_RETRY_DELAY_MS, asked);
      expect(await liveBuildProblems(dir, LIVE, fetch, [{ url: `${LIVE}${DRAWING}` }])).toEqual([notBuilt]);
      expect(vi.getTimerCount()).toBe(0);
      expect(drawings(asked)).toBe(1);
    });

    it.each([0, PAGES.length - 1])(
      "does not wait when page %i failed for a reason waiting cannot mend, and names the stale file too",
      async (index) => {
        const dir = builtSiteWithDrawing();
        const asked: string[] = [];
        const stale = staleUntil(dir, Number.POSITIVE_INFINITY, asked);
        const broken = `${LIVE}${PAGES[index]?.path}`;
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

  describe("the pages and their files, with their headers, before the runs", () => {
    const CSP = "default-src 'none'; script-src 'self' 'sha256-new='";
    const OLD_CSP = "default-src 'none'; script-src 'self' 'sha256-old='";
    const NOINDEX = "noindex, nofollow";
    const FONT_PATH = "/assets/archivo-latin-abc123.woff2";
    const SCRIPT_PATH = "/assets/large-list-abc123.js";
    const measured: LighthousePage[] = [{ name: "a page", path: "/backpacks", lead: "text", listing: true }];
    const files: Record<string, string> = {
      "/favicon.svg": "<svg/>",
      "/apple-touch-icon.png": "touch icon",
      "/site.css": "p{margin:0}",
      [FONT_PATH]: "font",
      [SCRIPT_PATH]: "export{}",
      [DRAWING]: drawingBody,
    };
    const versioned = `${DRAWING}?v=${hash(drawingBody).slice(0, 6)}`;
    const listed = [
      "/backpacks",
      "/favicon.svg",
      "/apple-touch-icon.png",
      "/site.css",
      SCRIPT_PATH,
      versioned,
      FONT_PATH,
    ];

    function siteWithHeaders(
      headers = `/*\n  Content-Security-Policy: ${CSP}\n/backpacks\n  X-Robots-Tag: ${NOINDEX}\n`,
    ) {
      const dir = folder();
      const html = [
        "<!doctype html>",
        `<link rel="canonical" href="/canonical"><link href="/alternate" rel="alternate"><link rel="icon" href="/favicon.svg">`,
        `<link rel="apple-touch-icon" href="/apple-touch-icon.png"><link href="/site.css" rel="stylesheet">`,
        `<link rel="modulepreload" href="${SCRIPT_PATH}"><style>@font-face{src:url(${FONT_PATH})format("woff2")}</style>`,
        `<p style="filter:url(#ink)">url(/not-css.svg)</p><img src="${versioned}">`,
      ].join("");
      for (const [path, body] of Object.entries({ ...files, "/backpacks.html": html, "/_headers": headers })) {
        mkdirSync(join(dir, path, ".."), { recursive: true });
        writeFileSync(join(dir, path), body);
      }
      return dir;
    }

    /**
     * Time that moves only once every request in flight is waiting for it, and then straight to the next timer, so
     * nothing here waits or depends on how fast the machine answers.
     */
    function fakeTime() {
      let now = 0;
      const timers = new Set<{ at: number; fire: () => void }>();
      const flights = new Map<string, { moving: boolean }>();
      const setTimer = (fire: () => void, ms: number) => {
        const timer = { at: now + ms, fire };
        timers.add(timer);
        return () => timers.delete(timer);
      };
      // Later than the promises a reply settles, which may start the next request.
      const maybeMove = () =>
        setImmediate(() => {
          if (timers.size === 0 || [...flights.values()].some((flight) => flight.moving)) return;
          now = Math.min(...[...timers].map(({ at }) => at));
          for (const timer of [...timers].filter(({ at }) => at <= now)) {
            timers.delete(timer);
            timer.fire();
          }
          maybeMove();
        });
      return {
        now: () => now,
        setTimer,
        sleep: (ms: number) =>
          new Promise<void>((resolve) => {
            setTimer(resolve, ms);
            maybeMove();
          }),
        /** Counts one request as on its way until `done` settles, but for the times it is parked. */
        async fly<T>(path: string, done: () => Promise<T>): Promise<T> {
          flights.set(path, { moving: true });
          try {
            return await done();
          } finally {
            flights.delete(path);
            maybeMove();
          }
        },
        /** The request for `path` now waits for time to pass; `then` runs after `ms`, unless it was given up. */
        park(path: string, ms?: number, then?: () => void) {
          const flight = flights.get(path);
          if (flight === undefined) return;
          flight.moving = false;
          if (ms !== undefined) {
            setTimer(() => {
              if (flights.get(path) !== flight) return;
              flight.moving = true;
              then?.();
            }, ms);
          }
          maybeMove();
        },
      };
    }

    interface Reply {
      body?: string;
      csp?: string | null;
      robots?: string[];
      takesMs?: number;
      /** Never answers, or stops after its headers and the first byte. */
      hangs?: "silent" | "mid-body";
    }
    let close: (() => void) | undefined;
    afterEach(() => {
      close?.();
      close = undefined;
    });

    /** Checks a local server's site before the runs; `reply` changes the answer to a path's nth request (from 1). */
    async function check(reply: (path: string, probe: number) => Reply = () => ({}), dir = siteWithHeaders()) {
      const time = fakeTime();
      const asked: string[] = [];
      const stalled = new Set<string>();
      const server = createServer((req, res) => {
        const path = String(req.url);
        asked.push(path);
        const bare = path.replace(/\?.*$/, "");
        const answer = reply(bare, asked.filter((seen) => seen === path).length);
        if (answer.hangs === "silent") {
          time.park(path);
          return;
        }
        const csp = answer.csp === undefined ? CSP : answer.csp;
        const sent = [
          ...(csp === null ? [] : ["content-security-policy", csp]),
          ...(bare === "/backpacks" ? (answer.robots ?? [NOINDEX]) : []).flatMap((value) => ["X-Robots-Tag", value]),
        ];
        const send = (): void => {
          res.writeHead(200, sent);
          if (answer.hangs === undefined) {
            res.end(answer.body ?? readFileSync(join(dir, bare === "/backpacks" ? "backpacks.html" : bare)));
            return;
          }
          stalled.add(path);
          res.write("<");
        };
        if (answer.takesMs === undefined) send();
        else time.park(path, answer.takesMs, send);
      });
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      // A reply that stops mid-body waits for time only once its headers have reached the client.
      const headersArrived = (message: unknown): void => {
        const { path } = (message as { request: { path: string } }).request;
        if (stalled.delete(path)) time.park(path);
      };
      subscribe("http.client.response.finish", headersArrived);
      close = () => {
        unsubscribe("http.client.response.finish", headersArrived);
        server.closeAllConnections();
        server.close();
      };
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const raw = rawFetch(LIVE_REQUEST_TIMEOUT_MS, time.setTimer);
      const fetch: RawFetch = (url, ...rest) => time.fly(url.slice(base.length), () => raw(url, ...rest));
      const result = await checkLiveBuild(dir, base, fetch, [], undefined, time, [], measured);
      return { asked, base, spent: time.now(), ...result };
    }

    /** The site with `count` more drawings on its page. */
    function siteWithMore(count: number) {
      const dir = siteWithHeaders();
      const more = Array.from({ length: count }, (_, i) => `/drawings/more-${i}.svg`);
      const html = readFileSync(join(dir, "backpacks.html"), "utf8");
      writeFileSync(join(dir, "backpacks.html"), html + more.map((path) => `<img src="${path}">`).join(""));
      for (const path of more) writeFileSync(join(dir, path), "<svg/>");
      return { dir, more };
    }

    const policyHash = (value: string): string => hash(value).slice(0, 12);
    const wrongPolicy = (base: string, path: string, value = OLD_CSP): string =>
      `lighthouse: ${base}${path} came with a Content-Security-Policy value other than the built _headers sends (received policy ${policyHash(value)}, built ${policyHash(CSP)})`;

    it("asks once for the page and each file it names, versions kept, when all are right at once", async () => {
      const { asked, spent, problems } = await check();
      expect(problems).toEqual([]);
      expect(asked).toHaveLength(listed.length);
      expect(new Set(asked)).toEqual(new Set(listed));
      expect(spent).toBe(0);
    });

    it.each(listed.map((path) => [path.replace(/\?.*$/, "")]))(
      "waits while %s has its built bytes but an old policy, then asks for the whole list again",
      async (stale) => {
        const { asked, spent, problems } = await check((path, probe) =>
          path === stale && probe < 3 ? { csp: OLD_CSP } : {},
        );
        expect(problems).toEqual([]);
        expect(asked).toHaveLength(3 * listed.length);
        expect(spent).toBe(2 * LIVE_RETRY_DELAY_MS);
      },
    );

    it("waits while a file has the built headers but old bytes", async () => {
      const { spent, problems } = await check((path, probe) =>
        path === FONT_PATH && probe === 1 ? { body: "old font" } : {},
      );
      expect(problems).toEqual([]);
      expect(spent).toBe(LIVE_RETRY_DELAY_MS);
    });

    it("fails a file that is never right, printing the policies' hashes and never a value", async () => {
      const { base, spent, problems, summary } = await check((path) => (path === FONT_PATH ? { csp: OLD_CSP } : {}));
      expect(problems).toEqual([`${wrongPolicy(base, FONT_PATH)}: never matched within 90 s`]);
      expect(summary).toBe("response headers differ from the build");
      expect(problems.join()).not.toMatch(/default-src|sha256-/);
      expect(spent).toBe(LIVE_FRESH_WINDOW_MS - LIVE_RETRY_DELAY_MS);
    });

    it("fails a file without its policy, giving only the built one's hash", async () => {
      const { base, problems } = await check((path) => (path === FONT_PATH ? { csp: null } : {}));
      expect(problems).toEqual([
        `lighthouse: ${base}${FONT_PATH} came without the Content-Security-Policy header the built _headers sends (built policy ${policyHash(CSP)}): never matched within 90 s`,
      ]);
    });

    it("fails when no whole pass is clean, saying how often each file matched", async () => {
      const { base, problems } = await check((path, probe) =>
        path === (probe % 2 === 0 ? FONT_PATH : "/favicon.svg") ? { csp: OLD_CSP } : {},
      );
      expect(problems).toEqual([
        `${wrongPolicy(base, "/favicon.svg")}: matched on 9 of 18 probes`,
        `${wrongPolicy(base, FONT_PATH)}: matched on 9 of 18 probes`,
      ]);
    });

    it("fails at once on a request that hangs for its whole 6 s", async () => {
      const { asked, base, spent, problems } = await check((path) => (path === FONT_PATH ? { hangs: "silent" } : {}));
      expect(problems).toEqual([
        `lighthouse: ${base}${FONT_PATH} could not be fetched: no complete reply within 6000 ms`,
      ]);
      expect(spent).toBe(LIVE_REQUEST_TIMEOUT_MS);
      expect(asked).toHaveLength(listed.length);
    });

    it("asks for a pass's files side by side, a bounded number at once, and reports them in list order", async () => {
      const { dir, more } = siteWithMore(2 * LIVE_CONCURRENCY - listed.length);
      const healthy = await check(() => ({ takesMs: 1000 }), dir);
      expect(healthy.problems).toEqual([]);
      expect(healthy.spent).toBe(2 * 1000);
      close?.();
      const stale = [more[0], more[1], more[2]].map(String);
      const { base, problems } = await check(
        (path) => (stale.includes(path) ? { csp: OLD_CSP, takesMs: 1000 * (3 - stale.indexOf(path)) } : {}),
        dir,
      );
      expect(problems).toEqual(stale.map((path) => `${wrongPolicy(base, path)}: never matched within 90 s`));
    });

    // The font takes 3 s, so with the page stale the passes start every 8 s: the 12th at 88 s.
    const LAST_PASS = 12;

    it("cuts off every request in flight at 90 s and starts none after it", async () => {
      const { dir, more } = siteWithMore(2 * LIVE_CONCURRENCY - listed.length);
      const { asked, base, spent, problems, summary } = await check((path, probe) => {
        if (path === "/backpacks" && probe < LAST_PASS) return { csp: OLD_CSP };
        return path === FONT_PATH || probe === LAST_PASS ? { takesMs: 3000 } : {};
      }, dir);
      const all = listed.length + more.length;
      expect(asked).toHaveLength((LAST_PASS - 1) * all + LIVE_CONCURRENCY);
      expect(spent).toBe(LIVE_FRESH_WINDOW_MS);
      expect(problems).toHaveLength(all);
      expect(problems[0]).toBe(`${wrongPolicy(base, "/backpacks")}: never matched within 90 s`);
      expect(problems.slice(1).every((line) => line.endsWith(" was not checked before the 90 s limit"))).toBe(true);
      expect(summary).toBe("response headers differ from the build; a file could not be verified");
    });

    it("reads a body cut off at 90 s as not checked, and still says how often a stale file matched", async () => {
      const { base, spent, problems } = await check((path, probe) => {
        if (path === "/backpacks") return { csp: OLD_CSP };
        if (path !== FONT_PATH) return {};
        return probe === LAST_PASS ? { hangs: "mid-body" } : { takesMs: 3000 };
      });
      expect(spent).toBe(LIVE_FRESH_WINDOW_MS);
      expect(problems).toEqual([
        `${wrongPolicy(base, "/backpacks")}: never matched within 90 s`,
        `lighthouse: ${base}${FONT_PATH} was not checked before the 90 s limit`,
      ]);
    });

    it("fails at once on a body that stalls for its whole 6 s with time to spare", async () => {
      const { base, spent, problems } = await check((path) => (path === FONT_PATH ? { hangs: "mid-body" } : {}));
      expect(spent).toBe(LIVE_REQUEST_TIMEOUT_MS);
      expect(problems).toEqual([
        `lighthouse: ${base}${FONT_PATH} answered HTTP 200 but the body was incomplete: no complete reply within 6000 ms`,
      ]);
    });

    it("reads a request cut off at 90 s as not checked when it had exactly its 6 s left", async () => {
      // 5.5 s a pass and 5 s between them: the 9th starts at 84 s.
      const { base, spent, problems } = await check((path, probe) => {
        if (path === "/backpacks") return { csp: OLD_CSP };
        if (path !== FONT_PATH) return {};
        return probe === 9 ? { hangs: "silent" } : { takesMs: 5500 };
      });
      expect(spent).toBe(LIVE_FRESH_WINDOW_MS);
      expect(problems.at(-1)).toBe(`lighthouse: ${base}${FONT_PATH} was not checked before the 90 s limit`);
    });

    it("does not count a reply that finishes after 90 s", async () => {
      const dir = siteWithHeaders("");
      let now = 0;
      const own = servedFrom(dir);
      const late = async (url: string, encoding: LiveEncoding) => {
        const reply = await own(url, encoding);
        if (url.endsWith(FONT_PATH)) now = LIVE_FRESH_WINDOW_MS + 1;
        return reply;
      };
      const clock = { now: () => now, sleep: async () => {} };
      const { problems } = await checkLiveBuild(dir, LIVE, late, [], undefined, clock, [], measured);
      expect(problems).toContain(`lighthouse: ${LIVE}${FONT_PATH} was not checked before the 90 s limit`);
    });

    it("fails the files the first pass did not reach within 90 s", async () => {
      const rounds = LIVE_FRESH_WINDOW_MS / 5000;
      const { dir } = siteWithMore((rounds + 1) * LIVE_CONCURRENCY - listed.length);
      const { asked, spent, problems } = await check(() => ({ takesMs: 5000 }), dir);
      expect(asked).toHaveLength(rounds * LIVE_CONCURRENCY);
      expect(spent).toBe(LIVE_FRESH_WINDOW_MS);
      // The round started at 85 s is cut off, and the one after it never starts.
      expect(problems).toHaveLength(2 * LIVE_CONCURRENCY);
      expect(problems.every((line) => line.endsWith(" was not checked before the 90 s limit"))).toBe(true);
    });

    it("asks for nothing when a header rule is one the gate does not record: it names it and fails", async () => {
      const headers = `/*\n  Content-Security-Policy: ${CSP}\n  X-Unknown: 1\n`;
      const { asked, problems } = await check(() => ({ robots: [] }), siteWithHeaders(headers));
      expect(problems).toEqual([
        "lighthouse: the built _headers sets X-Unknown, which the gate does not record, so no run can show it arrived",
      ]);
      expect(asked).toEqual([]);
    });

    it("compares X-Robots-Tag line by line, as Lighthouse reads it", async () => {
      expect((await check(() => ({ robots: ["noindex,nofollow"] }))).problems).toEqual([]);
      close?.();
      const { base, problems } = await check(() => ({ robots: ["noindex", "nofollow"] }));
      expect(problems).toEqual([
        `lighthouse: ${base}/backpacks came with an X-Robots-Tag value other than the built _headers sends: never matched within 90 s`,
      ]);
    });

    it("holds a listed photo to the photo Worker's headers, not the page build's", async () => {
      const dir = siteWithHeaders();
      const path = "/photos/example-1-640.webp";
      const html = readFileSync(join(dir, "backpacks.html"), "utf8");
      writeFileSync(join(dir, "backpacks.html"), `${html}<img src="${path}">`);
      const photo = { path, sha256: hash("photo"), maxBytes: 100 } as Parameters<typeof checkLiveBuild>[6] extends
        | readonly (infer P)[]
        | undefined
        ? P
        : never;
      const own = servedFrom(dir);
      const answer = (photoCsp: string) => async (url: string, encoding: LiveEncoding) => {
        const isPhoto = url.endsWith(path);
        const reply = isPhoto
          ? { status: 200, contentEncoding: undefined, bytes: 5, sha256: hash("photo") }
          : await own(url, encoding);
        const headers = {
          "Content-Security-Policy": isPhoto ? photoCsp : CSP,
          "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Resource-Policy": "same-origin",
          ...(url.endsWith("/backpacks") ? { "X-Robots-Tag": NOINDEX } : {}),
        };
        return { ...reply, rawHeaders: Object.entries(headers).flat() };
      };
      const run = (photoCsp: string) =>
        checkLiveBuild(dir, LIVE, answer(photoCsp), [], undefined, fakeTime(), [photo], measured);
      const worker = "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox";
      expect((await run(worker)).problems).toEqual([]);
      expect((await run(CSP)).problems).toEqual([
        `lighthouse: ${LIVE}${path} came with a Content-Security-Policy value other than the photo Worker sends (received policy ${policyHash(CSP)}, built ${policyHash(worker)}): never matched within 90 s`,
      ]);
    });

    it("leaves the check after the runs as it was: no headers, no icons or fonts, no waiting", async () => {
      const dir = siteWithHeaders();
      const asked: string[] = [];
      expect(
        await checkLiveBuild(dir, LIVE, servedFrom(dir, {}, asked), [], undefined, undefined, [], measured),
      ).toEqual({ problems: [], summary: "" });
      expect(asked).toEqual([`${LIVE}/backpacks`, `${LIVE}${versioned}`]);
    });
  });
});

describe("liveBuildProblems on what the runs loaded", () => {
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  const hash = (text: string): string => createHash("sha256").update(text).digest("hex");
  const listing = page("UHMWPE filter").path;
  const CONTROLS = "/assets/controls-abcd1234.js";
  const controlsBody = "export const controls = 1;";
  function built(): string {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-loaded-"));
    folders.push(dir);
    for (const p of PAGES) {
      const file = join(dir, pageFile(p.path));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `<!doctype html><title>${p.name}</title>`);
    }
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, CONTROLS.slice(1)), controlsBody);
    return dir;
  }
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
  function origin(dir: string, bodies: Record<string, string> = {}, asked: string[] = []) {
    return async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      asked.push(url);
      const path = new URL(url).pathname;
      let body = bodies[url.slice(ORIGIN.length)];
      for (const file of [path.slice(1), pageFile(path)]) {
        if (body !== undefined || new URL(url).search !== "") break;
        try {
          body = readFileSync(join(dir, file), "utf8");
        } catch {}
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
    const newer = origin(dir, { [CONTROLS]: "export const controls = 2;" });
    expect(await liveBuildProblems(dir, ORIGIN, newer, loadedRequests([listingRun(dir)]))).toEqual([
      `lighthouse: ${ORIGIN}${CONTROLS} is not the built file assets/controls-abcd1234.js`,
    ]);
  });

  it("fails a same-origin file a run requested with a query string, whatever the bare path serves", async () => {
    const dir = built();
    const asked: string[] = [];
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
        statusCode === -1
          ? `lighthouse: ${ORIGIN}${CONTROLS} gave no response during a run (status -1)`
          : `lighthouse: ${ORIGIN}${CONTROLS} answered a run HTTP ${statusCode}, not 200`,
      ]);
    }
  });

  it.each([
    [-1, "a request got no response"],
    [503, "a request returned an unexpected HTTP status"],
  ] as const)("reports the run's status %i even when the live file now matches", async (statusCode, summary) => {
    const dir = built();
    const run = listingRun(dir, { statusCode });
    const result = await checkLiveBuild(dir, ORIGIN, origin(dir), loadedRequests([run]));
    expect(result.problems).toHaveLength(1);
    expect(result.summary).toBe(summary);
  });

  it("reports a network failure without claiming a build mismatch", async () => {
    const down = async (): Promise<RawResponse> => {
      throw new Error("connection refused");
    };
    const result = await checkLiveBuild(built(), ORIGIN, down);
    expect(result.problems).toHaveLength(PAGES.length);
    expect(result.summary).toBe("a request got no response");
  });

  it("distinguishes a failed HTTP probe from an unreadable body", async () => {
    const dir = built();
    const reply = { contentEncoding: "br", bytes: 10, sha256: undefined };
    const down = await checkLiveBuild(dir, ORIGIN, async () => ({ ...reply, status: -1 }));
    expect(down.summary).toBe("a request got no response");
    const missing = await checkLiveBuild(dir, ORIGIN, async () => ({ ...reply, status: 404 }));
    expect(missing.summary).toBe("a request returned an unexpected HTTP status");
    const unreadable = await checkLiveBuild(dir, ORIGIN, async () => ({ ...reply, status: 200 }));
    expect(unreadable.summary).toBe("a file could not be verified");
    expect(unreadable.problems).toHaveLength(PAGES.length);
  });

  it("reports a verified mismatch for a different digest or decoded size", async () => {
    const dir = built();
    const changed = origin(dir, { [CONTROLS]: "export const controls = 2;" });
    const run = listingRun(dir);
    const larger = listingRun(dir, { resourceSize: controlsBody.length + 1 });
    for (const result of [
      await checkLiveBuild(dir, ORIGIN, changed, loadedRequests([run])),
      await checkLiveBuild(dir, ORIGIN, origin(dir), loadedRequests([larger])),
    ]) {
      expect(result.problems).toHaveLength(1);
      expect(result.summary).toBe("response bytes differ from the build");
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

describe("policyDiagnosticLines", () => {
  const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-policies-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const policyHash = (value: string): string => createHash("sha256").update(value).digest("hex").slice(0, 12);
  const [built, old] = ["default-src 'none'", "default-src 'self'"];
  const measured = page("fabric note");
  const url = `${ORIGIN}${measured.path}`;
  const icon = `${ORIGIN}/favicon.svg`;
  writeFileSync(join(dir, "_headers"), `/*\n  Content-Security-Policy: ${built}\n`);
  mkdirSync(join(dir, "fabrics"));
  writeFileSync(join(dir, pageFile(measured.path)), "page");
  writeFileSync(join(dir, "favicon.svg"), "icon");
  function load(policies: { page?: string; icon?: string }, fileEdges?: unknown) {
    const headers = (policy = built) => ({ "content-security-policy": [policy] });
    const report = lhr(measured.path, {
      bodies: [
        { url, sha256: EMPTY_SHA256, headers: headers(policies.page) },
        { url: icon, sha256: EMPTY_SHA256, headers: headers(policies.icon) },
      ],
      documents: [{ url, headers: headers(policies.page) }],
    });
    return readRun(withResponseDetails(report, { navigationDiagnostics: DIAGNOSTICS, fileEdges }));
  }

  it("names the page, load, address, both policies and the Cloudflare answer of each wrong policy, once", () => {
    const runs = [
      load({}),
      load({ icon: old }, [{ url: icon, cacheStatus: "HIT", edgeLocation: "BOM" }]),
      load({ page: old }),
    ];
    expect(policyDiagnosticLines(measured, runs, dir)).toEqual([
      `lighthouse: wrong policy ${measured.name} (${measured.path}) run 2 ${icon} received=${policyHash(old)} built=${policyHash(built)} edgeLocation=BOM cacheStatus=HIT`,
      `lighthouse: wrong policy ${measured.name} (${measured.path}) run 3 ${url} received=${policyHash(old)} built=${policyHash(built)} edgeLocation=MAA cacheStatus=HIT`,
    ]);
  });

  it("prints unavailable for an answer that was not recorded or is malformed, never its text", () => {
    for (const fileEdges of [
      undefined,
      "fixture-marker",
      [{ url: icon, cacheStatus: "fixture-marker", edgeLocation: "fixture-marker" }],
    ]) {
      const lines = policyDiagnosticLines(measured, [load({ icon: old }, fileEdges)], dir);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain("edgeLocation=unavailable cacheStatus=unavailable");
    }
  });
});

describe("unknownAddressLines", () => {
  const SITE = "https://example.com";
  const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-unknown-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const measured = page("fabric note");
  const html = "<!doctype html><title>Made up</title>";
  const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
  mkdirSync(join(dir, "fabrics"));
  writeFileSync(join(dir, pageFile(measured.path)), html);
  writeFileSync(join(dir, "robots.txt"), ROBOTS_TXT);
  writeFileSync(join(dir, "_headers"), HEADERS);
  const at = (i: number) => `lighthouse: unknown address ${measured.name} (${measured.path}) run ${i}`;

  interface Extra {
    url: string;
    resourceType?: string;
    statusCode?: number;
    resourceSize?: number;
  }
  /** One load of the page with `extra` requests, each answered with a body of its own. */
  function load(extra: Extra[], s: { speculationRules?: unknown; renderBlocking?: string[] } = {}) {
    const url = `${ORIGIN}${measured.path}`;
    const report = lhr(measured.path, {
      requests: [
        { url, resourceType: "Document", networkRequestTime: 0, resourceSize: html.length },
        ...extra.map((row) => ({ resourceType: "Other", networkRequestTime: 300, resourceSize: 2, ...row })),
      ],
      bodies: [{ url, sha256: sha256(html) }, ...extra.map((row) => ({ url: row.url, sha256: sha256("{}") }))],
      renderBlocking: s.renderBlocking ?? [],
    });
    const navigationDiagnostics = { ...DIAGNOSTICS, speculationRules: s.speculationRules };
    const text = JSON.stringify(withNavigationDiagnostics(report, navigationDiagnostics));
    return readRun(JSON.parse(text.replaceAll(ORIGIN, SITE)));
  }
  const lines = (...runs: ReturnType<typeof load>[]) => unknownAddressLines(measured, runs, SITE, dir);
  const live: RawFetch = async (url, encoding) => {
    const path = new URL(url).pathname;
    const body = readFileSync(join(dir, path === measured.path ? pageFile(path) : path.slice(1)), "utf8");
    return { status: 200, contentEncoding: encoding, bytes: body.length, sha256: sha256(body) };
  };
  /** What the check itself says of the same loads: its failures do not depend on these lines. */
  const failures = async (...runs: ReturnType<typeof load>[]) => [
    ...(await liveBuildProblems(dir, SITE, live, loadedRequests(runs), undefined, undefined, [], [measured])),
    ...receivedBodyProblems(dir, SITE, runs),
  ];

  it("says nothing when every address is the build's, a listed photo or another origin's", async () => {
    const path = "/photos/made-up/pack-front-0123abcd-640.avif";
    const photo = { bag: "made-up", path, type: "image/avif", sha256: sha256("{}"), maxBytes: 9 };
    const run = load([
      { url: `${SITE}${photo.path}`, resourceType: "Image" },
      { url: FOREIGN_FONT, statusCode: -1 },
    ]);
    expect(unknownAddressLines(measured, [run], SITE, dir, [photo])).toEqual([]);
    expect(lines(load([]))).toEqual([]);
    expect(await failures(load([]))).toEqual([]);
  });

  it.each([
    ["/cdn-cgi/speculation", "speculation rules endpoint"],
    ["/cdn-cgi/speculation?fixture-marker", "other /cdn-cgi/ address"],
    ["/cdn-cgi/speculation?", "other /cdn-cgi/ address"],
    ["/assets/later-index-0123abcd.json?", "other /assets/ address"],
    ["/cdn-cgi/speculation/fixture-marker", "other /cdn-cgi/ address"],
    ["/cdn-cgi/fixture-marker", "other /cdn-cgi/ address"],
    ["/assets/later-index-0123abcd.json", "later-cards file name"],
    ["/assets/later-data-0123abcd.json", "later-cards file name"],
    ["/assets/later-data-0123abcd.json.fixture-marker", "other /assets/ address"],
    ["/assets/later-data-fixture-marker.json", "other /assets/ address"],
    ["/assets/fixture-marker.js", "other /assets/ address"],
    ["/photos/fixture-marker.avif", "/photos/ address"],
    ["/drawings/fixture-marker.svg", "/drawings/ address"],
    ["/fixture-marker/cdn-cgi/speculation", "unrecognised"],
    ["/fixture-marker/assets/later-index-0123abcd.json", "unrecognised"],
    ["/CDN-CGI/speculation", "unrecognised"],
    ["/fixture-marker", "unrecognised"],
  ])("gives %s the fixed label '%s', and the check still fails it", async (path, label) => {
    const run = load([{ url: `${SITE}${path}` }]);
    expect(lines(run)).toEqual([`${at(1)}: ${label} type=Other status=200 size=2 speculationRulesHeader=no`]);
    expect(await failures(run)).not.toEqual([]);
  });

  it("prints nothing of an address, a resource type or a header that tries to write to the log", async () => {
    const marker = "fixture-marker";
    const forged = `%0a::error::${marker}%0d%0a##[error]${marker}`;
    const tries: Extra[] = [
      `${SITE}/${forged}`,
      `${SITE}/cdn-cgi/${forged}`,
      `${SITE}/cdn-cgi/speculation?token=${marker}#${marker}`,
      `${SITE}/${marker}/../assets/${forged}.js`,
      `${SITE}/assets/later-index-0123abcd.json%0a${marker}`,
      `${SITE}/drawings/..%2F..%2F${marker}`,
      `${SITE}/photos/%E0%A4%A${marker}`,
      `https://${marker}:${marker}@example.com/${marker}`,
    ].map((url) => ({ url, resourceType: `Script\n::error::${marker}` }));
    const run = load(tries, { speculationRules: `"/${marker}"\n::error::${marker}` });
    const printed = lines(run);
    expect(printed).toHaveLength(tries.length);
    const labels = [
      "speculation rules endpoint",
      "later-cards file name",
      "other /cdn-cgi/ address",
      "other /assets/ address",
      "/photos/ address",
      "/drawings/ address",
      "unrecognised",
    ];
    for (const line of printed) {
      const label = labels.find((known) => line.startsWith(`${at(1)}: ${known} `));
      expect(line).toBe(`${at(1)}: ${label} type=unlisted status=200 size=2 speculationRulesHeader=no`);
    }
    expect((await failures(run)).join("\n")).not.toContain(marker);
  });

  it("gives the status, size and type of each address once a load, two addresses of one kind as two lines", () => {
    const first = { url: `${SITE}/cdn-cgi/one`, resourceType: "Script", statusCode: 404, resourceSize: 7 };
    const second = { url: `${SITE}/cdn-cgi/two`, resourceType: "Fetch" };
    const rest = "speculationRulesHeader=no";
    expect(lines(load([]), load([first, second, { ...first, statusCode: 200 }]), load([second]))).toEqual([
      `${at(2)}: other /cdn-cgi/ address type=Script status=404,200 size=7 ${rest}`,
      `${at(2)}: other /cdn-cgi/ address type=Fetch status=200 size=2 ${rest}`,
      `${at(3)}: other /cdn-cgi/ address type=Fetch status=200 size=2 ${rest}`,
    ]);
  });

  it("says unavailable for an address the request table lacks, and for a number that is not a status or a size", async () => {
    const url = `${SITE}/cdn-cgi/made-up.css`;
    const missing = load([], { renderBlocking: [url] });
    const rest = "speculationRulesHeader=no";
    const unavailable = `type=unavailable status=unavailable size=unavailable ${rest}`;
    expect(lines(missing)).toEqual([`${at(1)}: other /cdn-cgi/ address ${unavailable}`]);
    expect(await failures(missing)).not.toEqual([]);
    expect(lines(load([{ url, statusCode: 20.5, resourceSize: -3 }]))).toEqual([
      `${at(1)}: other /cdn-cgi/ address type=Other status=unavailable size=unavailable ${rest}`,
    ]);
  });

  it("says which kind of Speculation-Rules header the page came with in that load", () => {
    const url = `${SITE}/cdn-cgi/speculation`;
    const header = (speculationRules: unknown) => lines(load([{ url }], { speculationRules }))[0];
    expect(header("known")).toMatch(/ speculationRulesHeader=known$/);
    expect(header("other")).toMatch(/ speculationRulesHeader=other$/);
    const run = load([{ url }]);
    delete run.navigationDiagnostics;
    expect(lines(run)[0]).toMatch(/ speculationRulesHeader=unavailable$/);
  });
});

describe("receivedBodyProblems", () => {
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  const hash = (text: string): string => createHash("sha256").update(text).digest("hex");
  const bag = page("bag page").path;
  const DRAWING = "/drawings/ctb26/sketch/ctb26-sketch-side.svg";
  const drawingBody = '<svg viewBox="0 0 10 10"><path d="M0 0h10"/></svg>';
  const driftedBody = '<svg viewBox="0 0 10 10"><path d="M0 0h19"/></svg>';
  const CONTROLS = "/assets/controls-abcd1234.js";
  const controlsBody = "export const controls = 1;";
  function built(): string {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-bodies-"));
    folders.push(dir);
    for (const p of PAGES) {
      const file = join(dir, pageFile(p.path));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(
        file,
        p.path === bag ? `<!doctype html><img src="${DRAWING}">` : `<!doctype html><title>${p.name}</title>`,
      );
    }
    mkdirSync(join(dir, "drawings", "ctb26", "sketch"), { recursive: true });
    writeFileSync(join(dir, DRAWING.slice(1)), drawingBody);
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, CONTROLS.slice(1)), controlsBody);
    writeFileSync(join(dir, "robots.txt"), ROBOTS_TXT);
    writeFileSync(join(dir, "_headers"), HEADERS);
    return dir;
  }
  const fileBody = (dir: string, path: string): string =>
    readFileSync(join(dir, PAGES.some((p) => p.path === path) ? pageFile(path) : path.slice(1)), "utf8");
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
  function bagRun(
    dir: string,
    bodies: Record<string, string | { error: string } | undefined> = {},
    diagnostics?: unknown,
    serverResponse?: number,
  ) {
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
    const report = lhr(bag, {
      ...(serverResponse === undefined ? {} : { serverResponse }),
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
    });
    return readRun(diagnostics === undefined ? report : withNavigationDiagnostics(report, diagnostics));
  }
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

  it.each([
    ["a drawing's own version", DRAWING, `?v=${hash(drawingBody).slice(0, 6)}`, true],
    ["another version of it", DRAWING, "?v=0a1b2c", false],
    ["its version and another parameter", DRAWING, `?v=${hash(drawingBody).slice(0, 6)}&w=1`, false],
    ["a script with its own hash", CONTROLS, `?v=${hash(controlsBody).slice(0, 6)}`, false],
  ])("a run that requested %s: in the runs and on the live site", async (_, path, query, accepted) => {
    const dir = built();
    const url = `${ORIGIN}${path}`;
    const run: ReturnType<typeof bagRun> = JSON.parse(
      JSON.stringify(bagRun(dir)).replaceAll(`"${url}"`, `"${url}${query}"`),
    );
    expect(run.loaded.some((request) => request.url === url + query)).toBe(true);
    const asked: string[] = [];
    const live = async (address: string, encoding: LiveEncoding) => {
      asked.push(address);
      return probes(dir)(address, encoding);
    };
    const problems = accepted
      ? []
      : [
          `lighthouse: ${url} carries a query string, which no file of this build is served under, so it cannot be this build's`,
        ];
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual(problems);
    expect(await liveBuildProblems(dir, ORIGIN, live, loadedRequests([run]))).toEqual(problems);
    expect(asked.includes(url + query)).toBe(accepted);
  });

  it.each([false, true])(
    "keeps build verification and non-live verdicts identical across diagnostics, while live checks require cache HIT (mismatching build: %s)",
    async (mismatch) => {
      const dir = built();
      const verify = async (diagnostics?: unknown) => {
        const bodies = mismatch ? { [DRAWING]: driftedBody } : {};
        const readings = mismatch ? [20, 500, 500] : [20, 99.999, 499.999];
        const runs = readings.map((reading) => bagRun(dir, bodies, diagnostics, reading));
        return {
          liveBuild: await liveBuildProblems(dir, ORIGIN, probes(dir), loadedRequests(runs)),
          body: receivedBodyProblems(dir, ORIGIN, runs),
          nonLiveVerdict: evaluatePage(IMAGE_PAGE, runs, dir),
          mainVerdict: evaluatePage(IMAGE_PAGE, runs, dir, { warnReason: "main" }),
          liveVerdict: evaluatePage(IMAGE_PAGE, runs, dir, { live: true }),
        };
      };
      const baseline = await verify();
      const cached = await verify(DIAGNOSTICS);
      const unknownCache = await verify({ cacheStatus: "fixture-marker" });
      expect(baseline.liveBuild).toEqual([]);
      expect(baseline.body).toHaveLength(mismatch ? 1 : 0);
      expect(cached.liveBuild).toEqual(baseline.liveBuild);
      expect(cached.body).toEqual(baseline.body);
      expect(cached.nonLiveVerdict).toEqual(baseline.nonLiveVerdict);
      expect(cached.mainVerdict).toEqual(baseline.mainVerdict);
      expect(unknownCache.liveBuild).toEqual(baseline.liveBuild);
      expect(unknownCache.body).toEqual(baseline.body);
      expect(unknownCache.nonLiveVerdict).toEqual(baseline.nonLiveVerdict);
      expect(unknownCache.mainVerdict).toEqual(baseline.mainVerdict);
      expect(cached.liveVerdict.ok).toBe(!mismatch);
      expect(baseline.liveVerdict.ok).toBe(false);
      expect(unknownCache.liveVerdict.ok).toBe(false);
    },
  );

  describe("with a photo the bag rows list", () => {
    const photoBody = "synthetic image bytes";
    const listed = {
      bag: "pack",
      path: "/photos/example-maker/pack-front-a1b2c3d4-640.avif",
      type: "image/avif",
      sha256: hash(photoBody),
      maxBytes: photoBody.length,
    };
    const url = `${ORIGIN}${listed.path}`;
    const photoHeaders = `/*
  Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin
`;
    const photoServed = () =>
      Object.fromEntries(headerNames(photoHeaders).map((name) => [name, headerValues(photoHeaders, url, name)]));
    function photoRun(dir: string, body = photoBody, path = listed.path) {
      const run = bagRun(dir);
      const at = `${ORIGIN}${path}`;
      return {
        ...run,
        documents: run.documents.map((document) => ({ ...document, headers: served(dir, document.url) })),
        loaded: [...run.loaded, { url: at, status: 200, size: body.length, finished: true }],
        bodies: [
          ...run.bodies.map((body) => ({ ...body, headers: served(dir, body.url) })),
          { url: at, headers: photoServed(), sha256: hash(body) },
        ],
      };
    }
    const live =
      (dir: string, body = photoBody) =>
      async (asked: string, encoding: LiveEncoding): Promise<RawResponse> =>
        asked === url
          ? { status: 200, contentEncoding: undefined, bytes: body.length, sha256: hash(body) }
          : probes(dir)(asked, encoding);
    const both = async (dir: string, run: ReturnType<typeof photoRun>, photos = [listed], body = photoBody) => ({
      received: receivedBodyProblems(dir, ORIGIN, [run], photos),
      live: await liveBuildProblems(dir, ORIGIN, live(dir, body), loadedRequests([run]), undefined, undefined, photos),
    });

    it("accepts it with the listed hash, within its size cap", async () => {
      const dir = built();
      writeFileSync(join(dir, "_headers"), SECURITY_HEADERS);
      expect(await both(dir, photoRun(dir))).toEqual({ received: [], live: [] });
      const run = photoRun(dir);
      const wrong = {
        ...run,
        bodies: run.bodies.map((b) => (b.url === url ? { ...b, headers: served(dir, url) } : b)),
      };
      expect(receivedBodyProblems(dir, ORIGIN, [wrong], [listed])).not.toEqual([]);
    });

    it("refuses a changed photo Worker header", () => {
      const dir = built();
      for (const name of headerNames(photoHeaders)) {
        const run = photoRun(dir);
        const changed = {
          ...run,
          bodies: run.bodies.map((body) =>
            body.url === url ? { ...body, headers: { ...body.headers, [name]: ["changed"] } } : body,
          ),
        };
        expect(receivedBodyProblems(dir, ORIGIN, [changed], [listed])).toEqual([
          expect.stringContaining("the photo Worker"),
        ]);
      }
    });

    it("fails other bytes of the same length", async () => {
      const dir = built();
      const drifted = photoBody.replace("s", "S");
      const result = await both(dir, photoRun(dir, drifted), [listed], drifted);
      for (const problems of Object.values(result)) {
        expect(problems).toEqual([expect.stringContaining(`not the listed photo ${listed.path}`)]);
      }
    });

    it("fails one over its size cap, though its bytes match", async () => {
      const dir = built();
      const result = await both(dir, photoRun(dir), [{ ...listed, maxBytes: listed.maxBytes - 1 }]);
      for (const problems of Object.values(result)) {
        expect(problems).toEqual([expect.stringContaining(`over the ${listed.maxBytes - 1}`)]);
      }
    });

    it("fails a photo that is not listed, and one listed under another name", async () => {
      const dir = built();
      for (const photos of [[], [{ ...listed, path: "/photos/example-maker/pack-back-a1b2c3d4-640.avif" }]]) {
        const result = await both(dir, photoRun(dir), photos);
        for (const problems of Object.values(result)) {
          expect(problems).toEqual([expect.stringContaining("is not a file of the built site")]);
        }
      }
    });

    it("fails a listed photo asked for with a query string", async () => {
      const dir = built();
      const result = await both(dir, photoRun(dir, photoBody, `${listed.path}?v=2`));
      for (const problems of Object.values(result)) {
        expect(problems).toEqual([expect.stringContaining("query string")]);
      }
    });

    it("fails one served without the photo Worker headers, unread, or not kept", () => {
      const dir = built();
      const run = photoRun(dir);
      const rest = run.bodies.filter((body) => body.url !== url);
      const problems = (bodies: typeof run.bodies) =>
        receivedBodyProblems(dir, ORIGIN, [{ ...run, bodies: [...rest, ...bodies] }], [listed]);
      expect(problems([{ url, headers: {}, sha256: listed.sha256 }])).not.toEqual([]);
      expect(problems([{ url, headers: photoServed(), error: "its load failed" }])).toHaveLength(1);
      expect(problems([])).toHaveLength(1);
    });

    it("still fails every other file that is not the build's", () => {
      const dir = built();
      const runs = [bagRun(dir, { [DRAWING]: driftedBody })];
      expect(receivedBodyProblems(dir, ORIGIN, runs, [listed])).toHaveLength(1);
    });
  });

  it("fails a drawing a run received one digit off, at the built size, though the probes before and after match", async () => {
    const dir = built();
    expect(driftedBody.length).toBe(drawingBody.length);
    const runs = [bagRun(dir), bagRun(dir, { [DRAWING]: driftedBody }), bagRun(dir)];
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
    expect(carried(["ExampleBot: nosnippet, noindex"])).toEqual([changed]);
    expect(carried(["ExampleBot: nosnippet", "noindex"])).toEqual([changed]);
    expect(carried(["noindex", "ExampleBot: nosnippet"])).toEqual([changed]);
  });

  it("passes the one comma-joined X-Robots-Tag the asset server sends for two matching rules, and only that", () => {
    const dir = built();
    writeFileSync(
      join(dir, "_headers"),
      `${HEADERS}/bags/*\n  X-Robots-Tag: noarchive\n/bags/example-*\n  X-Robots-Tag: ExampleBot: nosnippet\n`,
    );
    const changed = `lighthouse: a run received ${ORIGIN}${bag} with an X-Robots-Tag value other than the built _headers sends, so its SEO score is not this build's`;
    const carried = (values: string[]) => {
      const run = bagRun(dir);
      run.documents = [{ url: `${ORIGIN}${bag}`, headers: { ...SENT, "x-robots-tag": values } }];
      return receivedBodyProblems(dir, ORIGIN, [run]);
    };
    expect(carried(["noarchive, ExampleBot: nosnippet"])).toEqual([]);
    expect(carried(["noarchive", "ExampleBot: nosnippet"])).toEqual([changed]);
    expect(carried(["ExampleBot: nosnippet, noarchive"])).toEqual([changed]);
    expect(carried(["noarchive, ExampleBot: nosnippet", "noindex"])).toEqual([changed]);
    expect(carried(["noarchive"])).toEqual([changed]);
  });

  it("reports an unverifiable robots.txt when Lighthouse recorded a null status", () => {
    const dir = built();
    const run = bagRun(dir);
    run.robotsTxt = { status: null, sha256: null };
    const runs = [bagRun(dir), run, bagRun(dir)];
    expect(receivedBodyFailure(runs)).toBe("robots.txt could not be verified");
    expect(receivedBodyProblems(dir, ORIGIN, runs)).toEqual(["lighthouse: robots.txt could not be verified"]);
  });

  it("does not claim a mismatch when robots.txt has no digest", () => {
    const dir = built();
    const run = bagRun(dir);
    run.robotsTxt = { status: 200, sha256: null };
    expect(receivedBodyProblems(dir, ORIGIN, [run])).toEqual([
      "lighthouse: a run's SEO score read a robots.txt whose body could not be verified",
    ]);
    expect(receivedBodyFailure([run])).toBe("Lighthouse could not verify the responses against the build");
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
      "lighthouse: robots.txt could not be verified",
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
    const doubled = { ...securityReceived(), "referrer-policy": ["strict-origin-when-cross-origin", "unsafe-url"] };
    run.documents = [{ url: `${live}${bag}`, headers: doubled }];
    expect(receivedBodyProblems(dir, live, [run])).toContain(
      `lighthouse: a run received ${live}${bag} with a Referrer-Policy value other than the built _headers sends, so the result is not this build's`,
    );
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
    const refused = bagRun(dir);
    refused.loaded.push({ url: "data:image/png;base64,AAAA", status: 200, size: 4 });
    expect(receivedBodyProblems(dir, ORIGIN, [refused])).toEqual([]);
  });
});

describe("pagesToMeasure", () => {
  const paths = (pages: readonly LighthousePage[]) => pages.map((page) => page.path);
  const FIXED = paths(LIGHTHOUSE_PAGES);

  it("measures the largest bag page, fabric note and post of the build, whatever their names or order", () => {
    const site = madeUpSite({
      "bags/pack-a.html": 10,
      "bags/pack-b.html": 30,
      "bags/pack-c.html": 20,
      "fabrics/cloth-a.html": 5,
      "fabrics/cloth-b.html": 6,
      "journal/post-a.html": 7,
      "journal/post-b.html": 8,
    });
    expect(paths(pagesToMeasure(false, site))).toEqual([
      ...FIXED,
      "/bags/pack-b",
      "/fabrics/cloth-b",
      "/journal/post-b",
    ]);
    writeFileSync(join(site, "bags/pack-a.html"), "x".repeat(40));
    expect(paths(pagesToMeasure(false, site))).toContain("/bags/pack-a");
    expect(paths(pagesToMeasure(false, site))).not.toContain("/bags/pack-b");
  });

  it("picks the same page every time from one build, the first by address when sizes are equal", () => {
    const files = {
      "bags/pack-b.html": 9,
      "bags/pack-a.html": 9,
      "bags/pack-d.html": withPhoto(60),
      "bags/pack-c.html": withPhoto(60),
    };
    const chosen = pagesToMeasure(true, madeUpSite(files));
    expect(paths(chosen)).toEqual(expect.arrayContaining(["/bags/pack-a", "/bags/pack-c"]));
    const reversed = Object.fromEntries(Object.entries(files).reverse());
    for (const site of [files, reversed]) expect(pagesToMeasure(true, madeUpSite(site))).toEqual(chosen);
  });

  it("never lets a larger page of another kind stand for a bag page or a fabric note", () => {
    const site = madeUpSite({
      "bags.html": 99,
      "bags/page/2.html": 99,
      "bags/pack-a.html": 1,
      "fabrics.html": 99,
      "fabrics/compare.html": 99,
      "fabrics/cloth-makers.html": 99,
      "fabrics/cloth-makers/page/2.html": 99,
      "fabrics/figures/cloth-1.svg": 99,
      "fabrics/cloth.html": 1,
      "journal.html": 99,
    });
    expect(paths(pagesToMeasure(true, site))).toEqual([...FIXED, "/bags/pack-a", "/fabrics/cloth"]);
  });

  it("measures a list on its first page, even when a later page is larger", () => {
    const site = madeUpSite({ "backpacks/page/2.html": 99, "slings.html": 1, "slings/page/2.html": 99 });
    const pages = paths(pagesToMeasure(false, site));
    expect(pages).toEqual(expect.arrayContaining(["/backpacks", "/slings"]));
    expect(pages.filter((path) => path.includes("/page/"))).toEqual([]);
  });

  it("refuses a build without a bag page or a fabric note, and needs no post or photos", () => {
    expect(() => pagesToMeasure(false, tree({ "fabrics/cloth.html": 1 }))).toThrow("no bag page to measure");
    expect(() => pagesToMeasure(false, tree({ "bags/pack.html": 1 }))).toThrow("no fabric note to measure");
    expect(() => pagesToMeasure(false, join(tree({}), "never-built"))).toThrow("no bag page to measure");
    for (const live of [true, false])
      expect(paths(pagesToMeasure(live, madeUpSite()))).toEqual([...FIXED, "/bags/a-pouch", "/fabrics/a-note"]);
  });

  it("measures a page with photos on the live site only, since a local build cannot serve them", () => {
    const site = madeUpSite({
      "bags/pack-a.html": withPhoto(60),
      "bags/pack-b.html": withPhoto(70),
      "bags/pack-c.html": 50,
      // A link to a photo on another site asks for nothing here.
      "bags/pack-d.html": '<a href="https://example.com/photos/pack">a photo</a>'.padEnd(55),
    });
    const local = pagesToMeasure(false, site);
    expect(paths(local)).toEqual([...FIXED, "/bags/pack-d", "/fabrics/a-note"]);
    const live = pagesToMeasure(true, site);
    expect(paths(live)).toEqual([...paths(local), "/bags/pack-b"]);
    expect(live.filter((page) => page.photoBag).map((page) => page.path)).toEqual(["/bags/pack-b"]);
    expect(collectArgs("https://carryjournal.com", [], live)).toContain("--url=https://carryjournal.com/bags/pack-b");
  });

  it("judges the live photo bag as text, warns at 100 ms and fails at 300 ms", () => {
    const bag = pagesToMeasure(true, madeUpSite({ "bags/pack-a.html": withPhoto(50) })).at(-1);
    if (!bag) throw new Error("missing photo page");
    const measure = (ms: number) =>
      evaluatePage(
        bag,
        [0, 1, 2].map(() => readRun(withNavigationDiagnostics(lhr(bag.path, { afterTtfb: [ms] }), DIAGNOSTICS))),
        undefined,
        {
          live: true,
          warnReason: "live",
        },
      );
    expect(measure(99)).toMatchObject({ ok: true, warnings: [] });
    for (const ms of [100, 299]) {
      expect(measure(ms)).toMatchObject({ ok: true, warnings: [expect.stringContaining("LCP minus TTFB")] });
    }
    expect(measure(300)).toMatchObject({
      ok: false,
      warnings: [],
      failures: [expect.stringContaining("LCP minus TTFB")],
    });
  });

  it("settles each kind on its largest page that paints text largest, and leaves every other page alone", async () => {
    const site = madeUpSite({
      "bags/pack-a.html": 30,
      "bags/pack-b.html": 20,
      "bags/pack-c.html": 10,
      "bags/pack-d.html": withPhoto(90),
      "bags/pack-e.html": withPhoto(80),
    });
    const pages = pagesToMeasure(true, site);
    const drawn = new Set(["/bags/pack-a", "/bags/pack-d"]);
    const looked: string[] = [];
    const settled = await settlePages(pages, async (path) => {
      looked.push(path);
      return drawn.has(path) ? "image" : "text";
    });
    expect(paths(settled)).toEqual([...FIXED, "/bags/pack-b", "/fabrics/a-note", "/bags/pack-e"]);
    expect(looked).toEqual(["/bags/pack-a", "/bags/pack-b", "/fabrics/a-note", "/bags/pack-d", "/bags/pack-e"]);
    expect(settled.slice(0, FIXED.length)).toEqual(LIGHTHOUSE_PAGES);
    expect(settled.some((page) => "candidates" in page)).toBe(false);
    expect(settled.at(-1)).toMatchObject({ photoBag: true, lead: "text" });
  });

  it("refuses a kind with no page its limits are for, rather than leave it out", async () => {
    await expect(settlePages(pagesToMeasure(false, madeUpSite()), async () => "image")).rejects.toThrow(
      "no bag page in the build has text as its largest paint",
    );
  });

  it("adds each type list a build has", () => {
    const site = madeUpSite();
    for (const name of ["slings", "pouches", "totes", "duffels", "messengers"]) {
      expect(paths(pagesToMeasure(true, site))).not.toContain(`/${name}`);
      writeFileSync(join(site, `${name}.html`), "");
      for (const live of [true, false])
        expect(pagesToMeasure(live, site).at(-1)).toEqual({ name, path: `/${name}`, lead: "text", listing: true });
    }
  });

  it("partitions pages across shards with every page measured once and fails on empty or invalid shards", () => {
    const site = madeUpSite({ "bags/pack-a.html": withPhoto(50) });
    const ciPages = pagesToMeasure(false, site);
    const ciUnion = [1, 2, 3, 4].flatMap((index) => shardPages(ciPages, { index, total: 4 }));
    expect(ciUnion).toHaveLength(ciPages.length);
    expect(new Set(ciUnion.map((p) => p.path))).toEqual(new Set(ciPages.map((p) => p.path)));

    const livePages = pagesToMeasure(true, site);
    const liveParts = [1, 2, 3, 4, 5, 6, 7, 8].map((index) => shardPages(livePages, { index, total: 8 }));
    const sizes = liveParts.map((part) => part.length);
    expect(Math.min(...sizes)).toBe(Math.floor(livePages.length / 8));
    expect(Math.max(...sizes)).toBe(Math.ceil(livePages.length / 8));
    const liveUnion = liveParts.flat();
    expect(liveUnion).toHaveLength(livePages.length);
    expect(new Set(liveUnion.map((p) => p.path))).toEqual(new Set(livePages.map((p) => p.path)));

    for (const bad of [
      { index: 0, total: 4 },
      { index: 5, total: 4 },
      { index: 1, total: 0 },
      { index: 1, total: livePages.length + 1 },
      { index: 1, total: ciPages.length + 1 },
    ]) {
      expect(() => shardPages(bad.total > livePages.length ? livePages : ciPages, bad)).toThrow();
    }
    expect(() => shardPages([], { index: 1, total: 1 })).toThrow();
  });
});

describe("collectArgs", () => {
  it("runs every Lighthouse with the gate's config, locally and live, whatever Chromium flags follow", () => {
    for (const [base, flags] of [
      [ORIGIN, []],
      ["https://example.com", ["--settings.chromeFlags=--no-sandbox"]],
    ] as const) {
      const args = collectArgs(base, flags, PAGES);
      expect(args).toContain(`--settings.configPath=${LIGHTHOUSE_CONFIG}`);
      expect(args.slice(0, 3)).toEqual(["collect", "--no-lighthouserc", "--numberOfRuns=3"]);
      expect(args.filter((arg) => arg.startsWith("--url="))).toEqual(PAGES.map((p) => `--url=${base}${p.path}`));
      expect(args.slice(args.length - flags.length)).toEqual(flags);
    }
    expect(statSync(LIGHTHOUSE_CONFIG).isFile()).toBe(true);
  });

  it("asks for one run of each page when given one, with the same config", () => {
    const args = collectArgs(ORIGIN, [], PAGES, 1);
    expect(args.slice(0, 3)).toEqual(["collect", "--no-lighthouserc", "--numberOfRuns=1"]);
    expect(args).toContain(`--settings.configPath=${LIGHTHOUSE_CONFIG}`);
  });

  it("turns Lighthouse's error reporting off as a boolean, so a saved Sentry opt-in is never used", () => {
    const lhciRequire = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
    const yargs = lhciRequire("yargs") as (args: string[]) => { parse(): { settings: Record<string, unknown> } };
    for (const flags of [[], ["--settings.chromeFlags=--no-sandbox"]]) {
      expect(yargs(collectArgs(ORIGIN, flags, PAGES)).parse().settings.enableErrorReporting).toBe(false);
    }
    expect(lighthouseConfig.settings.enableErrorReporting).toBe(false);
  });

  it("opts out of Lighthouse CI's lighthouserc discovery, as the pinned Lighthouse CI checks for it", () => {
    const lhciRequire = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
    const { hasOptedOutOfRcDetection } = lhciRequire("@lhci/utils/src/lighthouserc.js") as {
      hasOptedOutOfRcDetection: (argv: string[], env: Record<string, string>) => boolean;
    };
    expect(hasOptedOutOfRcDetection(["node", "lhci", ...collectArgs(ORIGIN, [], PAGES)], {})).toBe(true);
    expect(hasOptedOutOfRcDetection(["node", "lhci", "collect", `--url=${ORIGIN}/`], {})).toBe(false);
  });
});

// Each test starts the real command in its own Bun: CI's limit per test, not the 5 s default, on a busy machine.
describe("the live command's local warm-up", { timeout: 15_000 }, () => {
  /** The live rules apply to this origin only; every request to it is faked and logged. */
  const LIVE = "https://carryjournal.com";
  const CLI = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
  const PRELOAD = fileURLToPath(new URL("./fake-lighthouse-run.ts", import.meta.url));
  const folders: string[] = [];
  afterAll(() => {
    for (const dir of folders) rmSync(dir, { recursive: true, force: true });
  });
  const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
  const LISTING = page("backpacks");
  const HTML = "<!doctype html><title>Backpacks</title>";

  interface Event {
    what: "serve" | "stop" | "local" | "live" | "collect";
    args?: string[];
    url?: string;
  }
  /** Runs the real command on one live page, with only its processes and network faked (`fake-lighthouse-run.ts`). */
  function check(tbts: {
    warmUp: number | "fails";
    live: number[];
    hangs?: "start" | "load" | "stop";
    breaksSummary?: true;
    /** A same-origin path every live load also asks for, which the build lacks. */
    unknown?: string;
  }) {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-warm-up-"));
    folders.push(dir);
    const built = join(dir, "built");
    mkdirSync(join(built, "backpacks"), { recursive: true });
    writeFileSync(join(built, "robots.txt"), ROBOTS_TXT);
    writeFileSync(join(built, "_headers"), HEADERS);
    for (const file of ["bags/example-pack.html", "fabrics/example-note.html"]) {
      mkdirSync(join(built, file, ".."), { recursive: true });
      writeFileSync(join(built, file), HTML);
    }
    const pages = pagesToMeasure(true, built);
    for (const { path } of pages) {
      const file = join(built, pageFile(path));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, HTML);
    }
    const report = (origin: string, tbt: number, second: number, bad = false): unknown => {
      const url = `${ORIGIN}${LISTING.path}`;
      const unknown =
        tbts.unknown === undefined || origin !== LIVE
          ? []
          : [{ url: `${ORIGIN}${tbts.unknown}`, resourceType: "Other", networkRequestTime: 300, resourceSize: 2 }];
      const result = lhr(LISTING.path, {
        tbt,
        ...(bad
          ? { serverResponse: 987, cls: 0.5, performance: 0.1, accessibility: 0.5, seo: 0.5, afterTtfb: [987] }
          : {}),
        requests: [{ url, resourceType: "Document", networkRequestTime: 0, resourceSize: HTML.length }, ...unknown],
        bodies: [{ url, sha256: sha256(HTML) }, ...unknown.map((row) => ({ url: row.url, sha256: sha256("{}") }))],
      });
      const timed = {
        ...(withNavigationDiagnostics(result, bad ? { ...DIAGNOSTICS, cacheStatus: "MISS" } : DIAGNOSTICS) as object),
        fetchTime: new Date(Date.UTC(2026, 11, 23, 10, 0, second)).toISOString(),
      };
      return JSON.parse(JSON.stringify(timed).replaceAll(ORIGIN, origin));
    };
    const plan = {
      built,
      live: LIVE,
      events: join(dir, "events.jsonl"),
      warmUp: tbts.warmUp === "fails" ? null : [report(ORIGIN, tbts.warmUp, 0, tbts.warmUp > 0)],
      judged: tbts.live.map((tbt, i) => report(LIVE, tbt, i + 1)),
      hangs: tbts.hangs,
      breaksSummary: tbts.breaksSummary,
    };
    writeFileSync(plan.events, "");
    writeFileSync(join(dir, "plan.json"), JSON.stringify(plan));
    const shard = `${pages.findIndex((p) => p.path === LISTING.path) + 1}/${pages.length}`;
    const args = ["--warn-speed-budgets", "live", "--base-url", LIVE, "--built", built, `--shard=${shard}`];
    const run = spawnSync("bun", ["--preload", PRELOAD, CLI, ...args], {
      encoding: "utf8",
      timeout: 12_000,
      killSignal: "SIGKILL",
      env: { ...process.env, TMPDIR: dir, CHROME_PATH: "/fake/chrome", FAKE_LIGHTHOUSE_PLAN: join(dir, "plan.json") },
    });
    const lines = readFileSync(plan.events, "utf8").trim().split("\n");
    return {
      ...run,
      output: `${run.stdout}${run.stderr}`,
      built,
      events: lines.map((line) => JSON.parse(line) as Event),
    };
  }

  it("loads the built page once from this machine first, sending nothing to the live host, then judges three live loads", () => {
    const { status, output, built, events } = check({ warmUp: 5000, live: [5, 91, 0] });
    expect(status, output).toBe(0);
    expect(output).toContain("not judged: backpacks (/backpacks) total blocking time 5000 ms");
    expect(output).not.toMatch(/FAIL|WARN|MISS|987 ms/);
    expect(output).toContain("pass total blocking time: 5 ms (budget under 50 ms; runs 5 ms, 91 ms, 0 ms)");

    const stopped = events.findIndex((event) => event.what === "stop");
    const before = events.slice(0, stopped);
    expect(before.map((event) => event.what)).toEqual(["serve", "local", "collect"]);
    expect(before[0]?.args?.slice(-2)).toEqual(["8828", built]);
    expect(before[2]?.args).toContain("--numberOfRuns=1");
    expect(before[2]?.args?.filter((arg) => arg.startsWith("--url="))).toEqual([`--url=${ORIGIN}/backpacks`]);
    expect(before[2]?.args?.join(" ")).toContain("MAP * ~NOTFOUND, EXCLUDE 127.0.0.1");
    expect(JSON.stringify(before)).not.toContain("carryjournal.com");

    const collects = events.slice(stopped).filter((event) => event.what === "collect");
    expect(collects).toHaveLength(1);
    expect(collects[0]?.args).toContain("--numberOfRuns=3");
    expect(collects[0]?.args?.filter((arg) => arg.startsWith("--url="))).toEqual([`--url=${LIVE}/backpacks`]);
    expect(events[stopped + 1]?.what).toBe("live");
  });

  it("still fails a page slow in the live loads after a fast warm-up", () => {
    const { status, output } = check({ warmUp: 0, live: [80, 90, 0] });
    expect(status, output).toBe(1);
    expect(output).toContain("total blocking time: 80 ms on the middle of 3 runs");
  });

  it.each([
    { live: [5, 91, 0], status: 0, last: "every check passed" },
    { live: [80, 90, 0], status: 1, last: "1 check(s) failed" },
  ])(
    "sums up every load after the verdict, and exits $status with or without the summaries",
    ({ live, status, last }) => {
      const summed = check({ warmUp: 0, live });
      const broken = check({ warmUp: 0, live, breaksSummary: true });
      const parts = (run: { stdout: string }) =>
        run.stdout.replace(/ in \d+ s$/m, "").split(/^(?=lighthouse: processor |diagnostics: )/m);
      const [before = "", after = ""] = parts(summed);
      expect(before.trimEnd().split("\n").at(-1)).toBe(`lighthouse: ${last}`);
      expect(after.match(/^lighthouse: load summary backpacks/gm)).toHaveLength(3);
      expect(parts(broken)).toEqual([before, "diagnostics: the extra lines could not be made\n"]);
      expect([summed.status, broken.status]).toEqual([status, status]);
    },
  );

  it("never lets the warm-up's report stand in for a missing live load", () => {
    const { status, output } = check({ warmUp: 0, live: [0, 0] });
    expect(status, output).toBe(1);
    expect(output).toContain("expected 3 runs, got 2");
  });

  it("reports a failed warm-up and still passes a page quick in the live loads", () => {
    const quick = check({ warmUp: "fails", live: [135, 0, 0] });
    expect(quick.status, quick.output).toBe(0);
    expect(quick.output).toContain("the judged runs go ahead without it");
    expect(quick.events.map((event) => event.what)).toContain("stop");
  });

  it.each(["start", "load", "stop"] as const)("goes on to the live loads when the warm-up hangs at its %s", (hangs) => {
    const { status, output, events } = check({ warmUp: 0, live: [5, 0, 0], hangs });
    expect(status, output).toBe(0);
    expect(events.filter((event) => event.what === "collect").at(-1)?.args).toContain("--numberOfRuns=3");
    expect(output.includes("the judged runs go ahead without it")).toBe(hangs !== "stop");
  });

  it("fails an address the build lacks, naming only its kind in each load", () => {
    const { status, output } = check({ warmUp: 0, live: [5, 0, 0], unknown: "/cdn-cgi/fixture-marker" });
    expect(status, output).toBe(1);
    expect(output).toContain("failed after the runs: a file could not be verified");
    expect(output.match(/unknown address backpacks \(\/backpacks\) run \d: other \/cdn-cgi\/ address/g)).toHaveLength(
      3,
    );
    expect(output).not.toContain("fixture-marker");
  });

  it("still fails a page slow in the live loads when the warm-up failed", () => {
    const slow = check({ warmUp: "fails", live: [135, 80, 0] });
    expect(slow.status, slow.output).toBe(1);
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
        return yargs(collectArgs(ORIGIN, [], PAGES))
          .env("LHCI")
          .parse();
      } finally {
        for (const key of Object.keys(process.env)) delete process.env[key];
        Object.assign(process.env, saved);
      }
    };
    expect(parse(inherited).collect).toEqual({ method: "psi", settings: { chromeFlags: "--no-proxy-server" } });
    const parsed = parse(lhciEnv(inherited, "/opt/chrome"));
    expect(parsed.collect).toBeUndefined();
    expect(parsed.config).toBeUndefined();
  });
});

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
  const PAGE = "page-session";
  const WORKER = "worker-session";
  async function gathering(): Promise<{
    emit: (event: string, params: unknown, sessionId?: string) => void;
    sent: string[];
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
            if (method === "Page.getFrameTree") return { frameTree: { frame: { id: "top-frame" } } };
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

  async function navigationAudit(gathered: unknown, request: { frame: string; requestId: string; url: string }) {
    const audit = (await resolvedConfig()).audits.find((a) => a.implementation.meta.id === RESPONSE_BODIES_AUDIT)
      ?.implementation as unknown as {
      meta: { requiredArtifacts: string[]; __internalOptionalArtifacts?: string[] };
      audit(artifacts: unknown, context: unknown): Promise<{ details: { navigationDiagnostics?: unknown } }>;
    };
    const artifacts = {
      CarryResponseBodies: gathered,
      RobotsTxt: { status: 404, content: null },
      Trace: {},
      SourceMaps: [],
      HostDPR: 1,
      URL: { mainDocumentUrl: `${ORIGIN}/page` },
    };
    const declared = [...audit.meta.requiredArtifacts, ...(audit.meta.__internalOptionalArtifacts ?? [])];
    return audit.audit(Object.fromEntries(Object.entries(artifacts).filter(([name]) => declared.includes(name))), {
      settings: {},
      computedCache: new Map([
        [
          "NavigationInsights",
          {
            get: () =>
              Promise.resolve({
                model: { DocumentLatency: { data: { documentRequest: { args: { data: request } } } } },
              }),
          },
        ],
      ]),
    });
  }

  const topDocument = { frame: "top-frame", requestId: "nav", url: `${ORIGIN}/page` };
  const diagnosticHeaders = { "cF-cAcHe-StAtUs": " hit ", "CF-Ray": "0123456789abcdef-maa", "CONTENT-ENCODING": "BR" };
  const timing = {
    connectStart: 2,
    connectEnd: 12,
    sslStart: 5,
    sslEnd: 10,
    sendEnd: 14,
    receiveHeadersStart: 106.125,
  };
  type TestGathering = Awaited<ReturnType<typeof gathering>>;
  function document(
    emit: TestGathering["emit"],
    options: {
      requestId?: string;
      frameId?: string;
      url?: string;
      session?: string;
      type?: string;
      headers?: Record<string, string>;
      timing?: Record<string, number> | null;
      reused?: boolean;
      protocol?: string;
      responseUrl?: string;
    } = {},
  ) {
    const { requestId = "nav", frameId = "top-frame", url = topDocument.url, type = "Document" } = options;
    emit(
      "Network.requestWillBeSent",
      { requestId, frameId, type, request: { url }, wallTime: Date.parse(REQUEST_STARTED_AT) / 1000 },
      options.session,
    );
    emit(
      "Network.responseReceived",
      {
        requestId,
        frameId,
        type,
        response: {
          url: options.responseUrl ?? url,
          headers: options.headers ?? diagnosticHeaders,
          timing: options.timing === null ? undefined : (options.timing ?? timing),
          connectionReused: options.reused ?? false,
          protocol: options.protocol ?? "h2",
        },
      },
      options.session,
    );
  }

  it("selects only the audit's top-frame document in the page session, even at the same URL", async () => {
    const { emit, artifact } = await gathering();
    document(emit, { requestId: "other-nav", headers: { "CF-Ray": "0123456789abcdef-LHR" } });
    document(emit, { url: `${ORIGIN}/redirect`, headers: { "CF-Cache-Status": "MISS" } });
    document(emit);
    document(emit, { frameId: "iframe", headers: { "CF-Ray": "0123456789abcdef-JFK" } });
    document(emit, { session: WORKER, headers: { "CF-Ray": "0123456789abcdef-SIN" } });
    document(emit, { type: "Image", headers: { "CF-Ray": "0123456789abcdef-ORD" } });
    const gathered = await artifact();
    const report = await navigationAudit(gathered, topDocument);
    expect(report.details.navigationDiagnostics).toEqual(DIAGNOSTICS);
    for (const data of [gathered, report]) {
      expect(JSON.stringify(data)).not.toMatch(/0123456789abcdef|"(?:JFK|SIN|ORD)"|cF-cAcHe-StAtUs/i);
    }
    expect(JSON.stringify(report)).not.toContain("LHR");
    for (const wrong of [
      { ...topDocument, requestId: "missing" },
      { ...topDocument, frame: "iframe" },
      { ...topDocument, url: `${ORIGIN}/redirect` },
    ]) {
      expect((await navigationAudit(gathered, wrong)).details.navigationDiagnostics).toBeUndefined();
    }
  });

  it("keeps the cache status and location of the page's own files, and of no document, frame or worker", async () => {
    const { emit, artifact } = await gathering();
    document(emit);
    document(emit, { frameId: "iframe", headers: { "CF-Ray": "0123456789abcdef-JFK" } });
    document(emit, { session: WORKER, type: "Image", headers: { "CF-Ray": "0123456789abcdef-SIN" } });
    document(emit, { requestId: "icon", url: `${ORIGIN}/favicon.svg`, type: "Other" });
    const report = await navigationAudit(await artifact(), topDocument);
    expect(report.details).toMatchObject({
      fileEdges: [{ url: `${ORIGIN}/favicon.svg`, cacheStatus: "HIT", edgeLocation: "MAA" }],
    });
    expect(JSON.stringify(report)).not.toMatch(/0123456789abcdef|JFK|SIN/);
  });

  it.each([
    [{}, undefined],
    [{ "Speculation-Rules": '"/cdn-cgi/speculation"' }, "known"],
    [{ "Speculation-Rules": '"/fixture-marker"' }, "other"],
    [{ "Speculation-Rules": '"/cdn-cgi/speculation", "/fixture-marker"' }, "other"],
    [{ "Speculation-Rules": '"/cdn-cgi/speculation"\n"/fixture-marker"' }, "other"],
  ])("keeps only which kind of Speculation-Rules header the page came with %#", async (headers, expected) => {
    const { emit, artifact } = await gathering();
    document(emit, { headers });
    const gathered = await artifact();
    const { navigationDiagnostics } = (await navigationAudit(gathered, topDocument)).details;
    expect((navigationDiagnostics as { speculationRules?: string }).speculationRules).toBe(expected);
    expect(JSON.stringify(gathered)).not.toMatch(/fixture-marker|cdn-cgi/);
  });

  it("does not pair a response with a request start from another URL", async () => {
    const { emit, artifact } = await gathering();
    document(emit, { url: `${ORIGIN}/other`, responseUrl: topDocument.url });
    expect((await navigationAudit(await artifact(), topDocument)).details.navigationDiagnostics).toBeUndefined();
  });

  it("keeps body hashes and verification headers identical with and without diagnostic headers", async () => {
    const evidence = async (headers: Record<string, string>) => {
      const { emit, artifact } = await gathering();
      document(emit, { headers: { "X-Content-Type-Options": "nosniff", ...headers } });
      emit("Network.loadingFinished", { requestId: topDocument.requestId });
      const { bodies, documents } = await artifact();
      return { bodies, documents };
    };
    expect(await evidence(diagnosticHeaders)).toEqual(await evidence({}));
  });

  it.each([
    [{}, { cacheStatus: null, edgeLocation: null, contentEncoding: null }],
    [
      {
        "CF-Cache-Status": "HIT\nMISS",
        "CF-Ray": "0123456789abcdef-maa",
        "cf-ray": "0123456789abcdef-maa",
        "Content-Encoding": "br,gzip",
      },
      { cacheStatus: null, edgeLocation: null, contentEncoding: null },
    ],
    [
      {
        "CF-Cache-Status": "fixture-marker",
        "CF-Ray": "fixture-marker-MAA",
        "Content-Encoding": "fixture-marker",
        "Set-Cookie": "fixture-marker",
      },
      { cacheStatus: null, edgeLocation: null, contentEncoding: null },
    ],
  ])("discards missing, repeated or malformed diagnostic headers %#", async (headers, expected) => {
    const { emit, artifact } = await gathering();
    document(emit, { headers });
    const gathered = await artifact();
    expect(JSON.stringify(gathered)).not.toMatch(/fixture-marker|0123456789abcdef|HIT\nMISS|br,gzip/);
    expect((await navigationAudit(gathered, topDocument)).details.navigationDiagnostics).toMatchObject(expected);
  });

  it.each([
    [{ timing: null }, { connectMs: null, tlsMs: null, requestWaitMs: null, connectionReused: false }],
    [{ reused: true }, { connectMs: null, tlsMs: null, requestWaitMs: 92.125, connectionReused: true }],
    [
      { timing: { connectStart: -1, sslStart: 6, sslEnd: 3, sendEnd: 9, receiveHeadersEnd: 49 } },
      { connectMs: null, tlsMs: null, requestWaitMs: 40, connectionReused: false },
    ],
  ])("reports missing, reused or legacy timing phases %#", async (options, expected) => {
    const { emit, artifact } = await gathering();
    document(emit, options);
    expect((await navigationAudit(await artifact(), topDocument)).details.navigationDiagnostics).toMatchObject(
      expected,
    );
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
    const result = await audit.audit({ CarryResponseBodies: gathered, RobotsTxt: { status: 404, content: null } });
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
    expect(params).toEqual([
      { method: "Page.enable", params: {} },
      { method: "Page.addScriptToEvaluateOnNewDocument", params: { source: WITHOUT_WORKERS } },
      { method: "Page.getFrameTree", params: {} },
    ]);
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
      const { emit, params, sent, artifact } = await gathering();
      emit("Target.attachedToTarget", {
        sessionId: "w",
        targetInfo: { targetId: "w-1", type },
        waitingForDebugger: true,
      });
      expect(params.slice(params.length - sent.length)).toEqual([
        { method: "Target.closeTarget", params: { targetId: "w-1" } },
      ]);
      await expect(artifact()).rejects.toThrow(
        `the measured load was not bounded: a ${type.replace("_", " ")} started, and Lighthouse counts none of its downloads`,
      );
    }
    const { emit, params, sent, artifact } = await gathering();
    for (const type of ["worker", "iframe"]) {
      emit("Target.attachedToTarget", {
        sessionId: type,
        targetInfo: { targetId: type, type },
        waitingForDebugger: true,
      });
    }
    expect(params.slice(params.length - sent.length)).toEqual([]);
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
    expect(params.slice(params.length - sent.length)).toEqual([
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
    emit("Network.dataReceived", { requestId: "1", dataLength: share, encodedDataLength: 0 });
    emit("Network.dataReceived", { requestId: "1", dataLength: share, encodedDataLength: 0 }, WORKER);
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
  function built(): string {
    const dir = mkdtempSync(join(tmpdir(), "carry-lighthouse-escape-"));
    folders.push(dir);
    for (const p of PAGES) {
      const file = join(dir, pageFile(p.path));
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, `<!doctype html><title>${p.name}</title>`);
    }
    writeFileSync(join(dir, "robots.txt"), ROBOTS_TXT);
    return dir;
  }
  const serves =
    (dir: string) =>
    async (url: string, encoding: LiveEncoding): Promise<RawResponse> => {
      const body = readFileSync(join(dir, pageFile(new URL(url).pathname)), "utf8");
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

  const SECRET_URL = "https://user:secr3t@example.com/callback?token=leak123#frag";
  const LEAKS = ["secr3t", "token", "leak123", "frag", "callback"];
  const leaks = (text: string): string[] => LEAKS.filter((leak) => text.includes(leak));

  it("names a URL by its origin, and by its path only when the gate asks for it or the build has it, or as invalid", () => {
    expect(safeUrl(SECRET_URL)).toBe(`https://example.com${WITHHELD_PATH}`);
    expect(safeUrl("http://127.0.0.1:8828/a?b#c")).toBe(`http://127.0.0.1:8828${WITHHELD_PATH}`);
    expect(safeUrl("http://127.0.0.1:8828/backpacks?b#c")).toBe("http://127.0.0.1:8828/backpacks");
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
    expect(redactUrls(`on ${ORIGIN}/backpacks/uhmwpe failed`)).toBe(`on ${ORIGIN}/backpacks/uhmwpe failed`);
    const bag = `on ${ORIGIN}/bags/example-pack failed`;
    expect(redactUrls(bag, built())).toBe(bag);
    expect(redactUrls(bag)).not.toContain("example-pack");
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
        "lighthouse: collect failed: unrecognised (0 load(s) finished)",
        "lighthouse: Lighthouse CI's output is not printed in CI, as it names URLs the measured site controls; it stays in lhci.log in the reports folder",
      ]);
      expect(leaks(lines.join("\n"))).toEqual([]);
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
  const LOCAL_EGRESS =
    '--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" --proxy-server=http://egress-blocked.invalid --proxy-bypass-list="<-loopback>;http://127.0.0.1:8828" --force-webrtc-ip-handling-policy=disable_non_proxied_udp --disable-quic --disable-blink-features=SharedWorker --disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CalculateNativeWinOcclusion,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater,AutofillServerCommunication,PrivacySandboxSettings4,SpareRendererForSitePerProcess';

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
      '--settings.chromeFlags=--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE carryjournal.com" --proxy-server=http://egress-blocked.invalid --proxy-bypass-list="<-loopback>;https://carryjournal.com:443" --force-webrtc-ip-handling-policy=disable_non_proxied_udp --disable-quic --disable-blink-features=SharedWorker --disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CalculateNativeWinOcclusion,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater,AutofillServerCommunication,PrivacySandboxSettings4,SpareRendererForSitePerProcess',
    ]);
  });

  it("reaches Chromium as separate flags with their values whole, through Lighthouse CI and Lighthouse", async () => {
    const lhciRequire = createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json"));
    const yargs = lhciRequire("yargs") as (args: string[]) => { parse(): { settings: Record<string, unknown> } };
    const flags = chromeFlags("linux", { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" }, ORIGIN);
    const settings = yargs(collectArgs(ORIGIN, flags, PAGES)).parse().settings;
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
      "disable-features":
        "Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CalculateNativeWinOcclusion,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater,AutofillServerCommunication,PrivacySandboxSettings4,SpareRendererForSitePerProcess",
      headless: "new",
    });
  });

  // Chromium keeps only the last `--disable-features`, and chrome-launcher puts its own before ours.
  it("turns off the launcher's own features and the spare renderer, and nothing else", async () => {
    const launcher = createRequire(join(LIGHTHOUSE_DIR, "package.json")).resolve("chrome-launcher");
    const { Launcher } = (await import(pathToFileURL(launcher).href)) as {
      Launcher: { new (options: { chromeFlags: string[] }): { flags: string[] }; defaultFlags(): string[] };
    };
    const features = (flags: readonly string[]) =>
      flags.filter((flag) => flag.startsWith("--disable-features=")).map((flag) => flag.split("=")[1]?.split(","));
    const own = features(Launcher.defaultFlags());
    expect(own).toHaveLength(1);
    const ours = /--disable-features=\S+/.exec(chromeFlags("darwin", {}, ORIGIN)[0] ?? "")?.[0] ?? "";
    const launched = features(new Launcher({ chromeFlags: [ours] }).flags);
    expect(launched.at(-1)).toEqual([...(own[0] ?? []), "SpareRendererForSitePerProcess"]);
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
  function stalledServer(answersAfterMs = Number.POSITIVE_INFINITY) {
    let now = 0;
    const timeouts: number[] = [];
    const deps = {
      now: () => now,
      probe: async (_url: string, timeoutMs: number) => {
        timeouts.push(timeoutMs);
        if (now >= answersAfterMs) return true;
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
    { url: `${ORIGIN}/bags/example-pack`, resourceType: "Document", networkRequestTime: 0 },
    { url: SKETCH, resourceType: "Image", networkRequestTime: 10 },
    { url: FONT, resourceType: "Font", networkRequestTime: 12 },
  ];

  it.each(["identical-to-base", "main", "live"] as const)(
    "warns on text-led LCP minus TTFB (>= 100 ms) and content-page TBT (>= 50 ms) in %s warn mode",
    (warnReason) => {
      const listing = evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe", { afterTtfb: [145] }), undefined, {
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
        three("/fabrics/ultra", { afterTtfb: [120], tbt: 55 }),
        undefined,
        { warnReason },
      );
      expect(fabric.ok).toBe(true);
      expect(fabric.failures).toEqual([]);
      expect(fabric.warnings).toHaveLength(2);
      expect(fabric.warnings[0]).toContain("total blocking time: 55 ms");
      expect(fabric.warnings[0]).toContain("budget under 50 ms");
      expect(fabric.warnings[1]).toContain("LCP minus TTFB: 120 ms");
      expect(fabric.warnings[1]).toContain("budget under 100 ms");

      const bag = evaluatePage(page("bag page"), three("/bags/example-pack", { tbt: 62 }), undefined, {
        warnReason,
      });
      expect(bag.ok).toBe(true);
      expect(bag.failures).toEqual([]);
      expect(bag.warnings).toHaveLength(1);
      expect(bag.warnings[0]).toContain("total blocking time: 62 ms");
      expect(bag.warnings[0]).toContain("budget under 50 ms");
    },
  );

  const contentRuns = (name: "fabric note" | "bag page", tbt: number): ReturnType<typeof readRun>[] =>
    name === "fabric note" ? three("/fabrics/ultra", { tbt }) : three("/bags/example-pack", { tbt });

  it.each(["fabric note", "bag page"] as const)(
    "passes the %s at 49 ms of blocking time and fails it at 50 ms in strict mode",
    (name) => {
      expect(evaluatePage(page(name), contentRuns(name, 49)).ok).toBe(true);
      const over = evaluatePage(page(name), contentRuns(name, 50));
      expect(over.ok).toBe(false);
      expect(over.warnings).toEqual([]);
      expect(over.failures).toHaveLength(1);
      expect(over.failures[0]).toContain(
        "total blocking time: 50 ms on representative run 1, budget under 50 ms (runs 50 ms, 50 ms, 50 ms)",
      );
    },
  );

  it.each([
    ["fabric note", "identical-to-base"],
    ["fabric note", "main"],
    ["fabric note", "live"],
    ["bag page", "identical-to-base"],
    ["bag page", "main"],
    ["bag page", "live"],
  ] as const)("warns instead of failing on the %s at 50 ms of blocking time in %s warn mode", (name, warnReason) => {
    const result = evaluatePage(page(name), contentRuns(name, 50), undefined, { warnReason });
    expect(result.ok).toBe(true);
    expect(result.failures).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("total blocking time: 50 ms");
    expect(result.warnings[0]).toContain("budget under 50 ms");
  });

  it.each(["identical-to-base", "main", "live"] as const)(
    "still fails the listing at 50 ms of blocking time in %s warn mode",
    (warnReason) => {
      const result = evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe", { tbt: 50 }), undefined, {
        warnReason,
      });
      expect(result.ok).toBe(false);
      expect(result.warnings).toEqual([]);
      expect(result.failures).toEqual([
        "lighthouse: FAIL UHMWPE filter (/backpacks/uhmwpe) total blocking time: 50 ms on representative run 1, budget under 50 ms (runs 50 ms, 50 ms, 50 ms)",
      ]);
    },
  );

  it("passes a content page reading 49.6 ms of blocking time, printed rounded as 50 ms", () => {
    const result = evaluatePage(page("fabric note"), three("/fabrics/ultra", { tbt: 49.6 }));
    expect(result.ok).toBe(true);
    expect(result.lines.join("\n")).toContain(
      "pass total blocking time: 50 ms (budget under 50 ms; runs 50 ms, 50 ms, 50 ms)",
    );
  });

  it("still fails every other check in warn mode: scores, CLS, server response, requests before LCP, image-led LCP, listing TBT and wrong run count", () => {
    const warn = { warnReason: "identical-to-base" as const };
    expect(evaluatePage(page("UHMWPE filter"), three("/backpacks/uhmwpe", { tbt: 50 }), undefined, warn).ok).toBe(
      false,
    );
    const slowBag = three("/bags/example-pack", {
      afterTtfb: [100, 100, 100],
      snippet: sketchSnippet,
      requests: bagRequests,
    });
    expect(evaluatePage(IMAGE_PAGE, slowBag, undefined, warn).ok).toBe(false);
    expect(evaluatePage(IMAGE_PAGE, three("/bags/example-pack"), undefined, warn).ok).toBe(false);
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
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra", { cls: 0.001 }), undefined, warn).ok).toBe(false);
    expect(
      evaluatePage(page("fabric note"), three("/fabrics/ultra", { serverResponse: 100 }), undefined, warn).ok,
    ).toBe(false);
    expect(
      evaluatePage(page("fabric note"), three("/fabrics/ultra", { renderBlocking: [SCRIPT] }), undefined, warn).ok,
    ).toBe(false);
    expect(evaluatePage(page("fabric note"), three("/fabrics/ultra").slice(0, 2), undefined, warn).ok).toBe(false);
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

it.runIf(process.env.LIGHTHOUSE_DIAGNOSTICS_SMOKE === "1")(
  "logs one diagnostic line per local Chrome navigation in collection order",
  () => {
    const cli = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
    const result = spawnSync("bun", [cli], {
      encoding: "utf8",
      env: { ...process.env, LIGHTHOUSE_GATE_CONFIRMED_AT: GATE_CONFIRMED_AT },
      timeout: 300_000,
    });
    expect(result.error).toBeUndefined();
    const lines = result.stdout.split("\n").filter((line) => line.startsWith("lighthouse: navigation diagnostics "));
    const pages = pagesToMeasure(false, join(REPO_ROOT, "apps/web/dist/client"));
    expect(lines, `${result.stdout}\n${result.stderr}`).toHaveLength(pages.length * 3);
    for (const [i, page] of pages.entries()) {
      const pageLines = lines.slice(i * 3, i * 3 + 3);
      const requestTimes = pageLines.map((line, index) => {
        expect(line).toContain(`${page.name} (${page.path}) run ${index + 1} serverResponseMs=`);
        expect(line).toContain(`gateConfirmedAt=${GATE_CONFIRMED_AT} protocol=http/1.1`);
        expect(line).toMatch(/connectionReused=(true|false) .*requestWaitMs=[\d.]+ /u);
        const time = line.match(/requestStartedAt=(\S+)/u)?.[1] ?? "";
        expect(time).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u);
        return Date.parse(time);
      });
      expect(requestTimes[0]).toBeLessThan(requestTimes[1] ?? 0);
      expect(requestTimes[1]).toBeLessThan(requestTimes[2] ?? 0);
    }
  },
  310_000,
);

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

  it("accepts --one-run alone or with a shard, local only, and refuses it beside any other mode", () => {
    expect(parseLighthouseArgs(["--one-run", "--shard=2/4"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: undefined,
      baseSite: undefined,
      oneRun: true,
      shard: { index: 2, total: 4 },
    });
    expect(parseLighthouseArgs(["--one-run"])).toMatchObject({ ok: true, oneRun: true });
    for (const bad of [
      ["--one-run", "--one-run"],
      ["--one-run", "--warn-speed-budgets", "main"],
      ["--warn-speed-budgets", "main", "--one-run"],
      ["--one-run", "--base-site", "/tmp/a.json"],
      ["--base-site", "/tmp/a.json", "--one-run"],
      ["--one-run", "--base-url", "https://example.com", "--built", BUILT],
      ["--warn-speed-budgets", "live", "--base-url", "https://example.com", "--built", BUILT, "--one-run"],
    ]) {
      expect(parseLighthouseArgs(bad).ok, bad.join(" ")).toBe(false);
    }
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

  it("accepts a trailing --shard=<i>/<n> alongside every valid mode and refuses malformed or repeated shards", () => {
    expect(parseLighthouseArgs(["--shard=2/4"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: undefined,
      baseSite: undefined,
      shard: { index: 2, total: 4 },
    });
    expect(parseLighthouseArgs(["--warn-speed-budgets", "main", "--shard=1/4"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: "main",
      baseSite: undefined,
      shard: { index: 1, total: 4 },
    });
    expect(parseLighthouseArgs(["--base-site", "/tmp/base.json", "--base-root", "/tmp/base", "--shard=3/4"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: undefined,
      baseSite: "/tmp/base.json",
      baseRoot: "/tmp/base",
      shard: { index: 3, total: 4 },
    });
    expect(
      parseLighthouseArgs([
        "--warn-speed-budgets",
        "live",
        "--base-url",
        "https://example.com",
        "--built",
        BUILT,
        "--shard=8/8",
      ]),
    ).toEqual({
      ok: true,
      live: "https://example.com",
      built: BUILT,
      warnReason: "live",
      baseSite: undefined,
      shard: { index: 8, total: 8 },
    });

    for (const bad of [
      ["--shard"],
      ["--shard="],
      ["--shard=0/4"],
      ["--shard=5/4"],
      ["--shard=1/0"],
      ["--shard=01/4"],
      ["--shard=-1/4"],
      ["--shard=1/4/2"],
      ["--shard=a/b"],
      ["--shard=1/4", "--shard=2/4"],
      ["--shard=1/4", "--warn-speed-budgets", "main"],
    ]) {
      const res = parseLighthouseArgs(bad);
      expect(res.ok, bad.join(" ")).toBe(false);
    }
  });

  it("exits with 2 before loading Playwright on an empty or invalid --shard", () => {
    const cli = fileURLToPath(new URL("../src/cli/lighthouse.ts", import.meta.url));
    for (const flag of ["--shard=5/4", "--shard=1000/1000", "--shard=1/1000"]) {
      const res = spawnSync("bun", [cli, flag], { encoding: "utf8" });
      expect(res.status, flag).toBe(2);
      expect(res.stdout, flag).toBe("");
      expect(res.stderr, flag).toMatch(/lighthouse/i);
    }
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
    redirects: "redirects" in overrides ? (overrides.redirects ?? null) : "/ /backpacks/uhmwpe 302\n",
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
    const runs = [0, 1, 2].map(() => makeUltraRun(head.files, { afterTtfb: [140], tbt: 65 }));

    expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, head)).toEqual({ unchanged: true });
    const evaluated = evaluatePage(page("fabric note"), runs, undefined, { warnReason: "identical-to-base" });
    expect(evaluated.ok).toBe(true);
    expect(evaluated.warnings).toHaveLength(2);
    expect(evaluated.warnings[0]).toContain("fabric note (/fabrics/ultra)");
    expect(evaluated.warnings[0]).toContain("65 ms");
    expect(evaluated.warnings[0]).toContain("budget under 50 ms");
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

  it.each([
    ["its own version", H("ct21-v1").slice(0, 6), true],
    ["another version", "0a1b2c", false],
  ])("compares a page that loaded a drawing at %s", (_, version, unchanged) => {
    const snap = makeSnap();
    const requests = [
      { url: `${ORIGIN}/fabrics/ultra`, resourceType: "Document", networkRequestTime: 0, finished: true },
      {
        url: `${ORIGIN}/drawings/ct21/sketch/front.svg?v=${version}`,
        resourceType: "Image",
        networkRequestTime: 10,
        finished: true,
      },
    ];
    const runs = [0, 1, 2].map(() => makeUltraRun(snap.files, { requests }));
    expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, snap, snap).unchanged).toBe(unchanged);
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

  it("counts every page as changed when _redirects is missing, blank or serves a file at another address, even on both sides", () => {
    for (const redirects of [null, "\n", "/ /backpacks/uhmwpe 302\n/favicon.svg /fabrics/figures/ultra-1.svg 200\n"]) {
      const snap = makeSnap({ redirects });
      const runs = [0, 1, 2].map(() => makeUltraRun(snap.files));
      expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, snap, snap).unchanged, String(redirects)).toBe(
        false,
      );
    }
  });

  it("compares an empty _redirects, as a site with no redirects has: the same on both sides, or a change", () => {
    const empty = makeSnap({ redirects: "" });
    const runs = [0, 1, 2].map(() => makeUltraRun(empty.files));
    const compared = (base: typeof empty, head: typeof empty) =>
      pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, base, head);
    expect(compared(empty, empty)).toEqual({ unchanged: true });
    for (const other of [makeSnap(), makeSnap({ redirects: null }), makeSnap({ redirects: "\n" })]) {
      expect(compared(empty, other).unchanged).toBe(false);
      expect(compared(other, empty).unchanged).toBe(false);
    }
  });

  it("reads no rewrite into a comment in _redirects", () => {
    const snap = makeSnap({ redirects: "# the target should return HTTP 200\n/ /backpacks/uhmwpe 302\n" });
    const runs = [0, 1, 2].map(() => makeUltraRun(snap.files));
    expect(pageUnchangedFromBase(page("fabric note"), runs, ORIGIN, snap, snap)).toEqual({ unchanged: true });
  });

  it("speedBudgetMode warns only for a page compared and found unchanged, or for the reason it was given", () => {
    const base = makeSnap();
    const changed = makeSnap({ redirects: "/ /other 200\n" });
    const runs = [0, 1, 2].map(() => makeUltraRun(base.files));
    const mode = (b?: typeof base, h?: typeof base, given?: "main" | "live") =>
      speedBudgetMode(page("fabric note"), runs, ORIGIN, b, h, given);

    expect(mode(base, makeSnap()).warnReason).toBe("identical-to-base");
    expect(mode(base, changed).warnReason).toBeUndefined();
    expect(mode(base, changed).note).toMatch(
      /changed from base \(.+\); a failed speed budget is not excused as unchanged/,
    );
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

describe("paired speed-budget comparison against base (ADR-0017 amendment)", () => {
  const BASE_ORIGIN = "http://127.0.0.1:8829";
  const three = (path: string, extra: Synthetic = {}) => [0, 1, 2].map(() => readRun(lhr(path, extra)));

  const makeCompareRuns = (path: string, values: readonly number[], field: "afterTtfb" | "tbt") =>
    values.map((v) => readRun(lhr(path, field === "afterTtfb" ? { afterTtfb: [v] } : { tbt: v })));

  it("fails when over budget and 21 ms slower than base, and prints both medians and all ten values", () => {
    const target = page("fabric note");
    const first = three(target.path, { afterTtfb: [120] });
    const pr = makeCompareRuns(target.path, [105, 110, 111, 115, 120], "afterTtfb");
    const base = makeCompareRuns(target.path, [85, 88, 90, 92, 95], "afterTtfb");
    const res = comparePageWithBase(target, first, pr, base);
    expect(res.ok).toBe(false);
    expect(res.warnings).toEqual([]);
    expect(res.failures).toHaveLength(1);
    expect(res.failures[0]).toContain("PR median 111 ms vs base median 90 ms (+21.0 ms");
    expect(res.failures[0]).toContain("PR 105 ms, 110 ms, 111 ms, 115 ms, 120 ms");
    expect(res.failures[0]).toContain("base 85 ms, 88 ms, 90 ms, 92 ms, 95 ms");
  });

  it("warns when over budget and exactly 20 ms slower than base, printing both medians and all ten values", () => {
    const target = page("fabric note");
    const first = three(target.path, { afterTtfb: [120] });
    const pr = makeCompareRuns(target.path, [105, 108, 110, 114, 118], "afterTtfb");
    const base = makeCompareRuns(target.path, [85, 88, 90, 92, 95], "afterTtfb");
    const res = comparePageWithBase(target, first, pr, base);
    expect(res.ok).toBe(true);
    expect(res.failures).toEqual([]);
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0]).toContain("PR median 110 ms vs base median 90 ms (+20.0 ms");
    expect(res.warnings[0]).toContain("PR 105 ms, 108 ms, 110 ms, 114 ms, 118 ms");
    expect(res.warnings[0]).toContain("base 85 ms, 88 ms, 90 ms, 92 ms, 95 ms");
  });

  it("passes when the PR median is under budget, even if more than 20 ms above base", () => {
    const target = page("fabric note");
    const first = three(target.path, { afterTtfb: [115] });
    const pr = makeCompareRuns(target.path, [90, 94, 95, 97, 99], "afterTtfb");
    const base = makeCompareRuns(target.path, [60, 65, 70, 72, 74], "afterTtfb");
    const res = comparePageWithBase(target, first, pr, base);
    expect(res.ok).toBe(true);
    expect(res.failures).toEqual([]);
    expect(res.warnings).toEqual([]);
    expect(res.lines.join("\n")).toContain(
      "pass LCP minus TTFB (compared with base): PR median 95 ms vs base median 70 ms",
    );
  });

  it("fails when exactly on the budget (100 ms LCP-TTFB or 50 ms TBT) and 21 ms slower than base", () => {
    const target = page("fabric note");
    const lcpFirst = three(target.path, { afterTtfb: [100] });
    const lcpPr = makeCompareRuns(target.path, [98, 99, 100, 101, 102], "afterTtfb");
    const lcpBase = makeCompareRuns(target.path, [77, 78, 79, 80, 81], "afterTtfb");
    expect(comparePageWithBase(target, lcpFirst, lcpPr, lcpBase).ok).toBe(false);

    const tbtFirst = three(target.path, { tbt: 50 });
    const tbtPr = makeCompareRuns(target.path, [48, 49, 50, 51, 52], "tbt");
    const tbtBase = makeCompareRuns(target.path, [27, 28, 29, 30, 31], "tbt");
    expect(comparePageWithBase(target, tbtFirst, tbtPr, tbtBase).ok).toBe(false);
  });

  it("fails and keeps the first-pass failure when comparison pairs are missing, fewer than 5, or more than 5", () => {
    const target = page("fabric note");
    const first = three(target.path, { afterTtfb: [115] });
    const four = makeCompareRuns(target.path, [105, 108, 110, 112], "afterTtfb");
    const five = makeCompareRuns(target.path, [105, 108, 110, 112, 114], "afterTtfb");
    const six = makeCompareRuns(target.path, [105, 108, 110, 112, 114, 116], "afterTtfb");

    for (const [pr, base] of [
      [undefined, five],
      [five, undefined],
      [four, five],
      [five, four],
      [six, five],
      [five, six],
    ] as const) {
      const res = comparePageWithBase(target, first, pr, base);
      expect(res.ok).toBe(false);
      expect(res.warnings).toEqual([]);
      expect(res.failures[0]).toContain("LCP minus TTFB: 115 ms on representative run");
    }

    const check = warnableFailures(target, first)[0];
    expect(check).toBeDefined();
    if (check !== undefined) {
      expect(judgeComparedCheck(target, check, [110, 110, 110, 110], [90, 90, 90, 90]).status).toBe("fail");
      expect(judgeComparedCheck(target, check, [110, Number.NaN, 110, 110, 110], [90, 90, 90, 90, 90]).status).toBe(
        "fail",
      );
      expect(judgeComparedCheck(target, check, [110, -1, 110, 110, 110], [90, 90, 90, 90, 90]).status).toBe("fail");
    }
  });

  it("still fails when a non-timing budget fails on the same page, even if the timing comparison passes or warns", () => {
    const target = page("fabric note");
    const first = three(target.path, { afterTtfb: [120], cls: 0.02 });
    const pr = makeCompareRuns(target.path, [108, 109, 110, 111, 112], "afterTtfb");
    const base = makeCompareRuns(target.path, [98, 99, 100, 101, 102], "afterTtfb");
    const res = comparePageWithBase(target, first, pr, base);
    expect(res.ok).toBe(false);
    expect(res.warnings).toHaveLength(1);
    expect(res.failures).toHaveLength(1);
    expect(res.failures[0]).toContain("cumulative layout shift");

    const listing = page("UHMWPE filter");
    const listingFirst = three(listing.path, { afterTtfb: [120], tbt: 55 });
    const listingPr = makeCompareRuns(listing.path, [80, 82, 85, 86, 88], "afterTtfb");
    const listingBase = makeCompareRuns(listing.path, [80, 82, 85, 86, 88], "afterTtfb");
    const listingRes = comparePageWithBase(listing, listingFirst, listingPr, listingBase);
    expect(listingRes.ok).toBe(false);
    expect(listingRes.failures).toHaveLength(1);
    expect(listingRes.failures[0]).toContain("total blocking time");
  });

  it("accepts --base-root only beside --base-site and refuses it alone or with live/warn flags", () => {
    expect(parseLighthouseArgs(["--base-site", "/tmp/base.json", "--base-root", "/tmp/base"])).toEqual({
      ok: true,
      live: undefined,
      warnReason: undefined,
      baseSite: "/tmp/base.json",
      baseRoot: "/tmp/base",
    });
    for (const bad of [
      ["--base-root", "/tmp/base"],
      ["--base-site", "/tmp/base.json", "--base-root"],
      ["--base-site", "/tmp/base.json", "--base-root", ""],
      ["--base-site", "/tmp/base.json", "--base-root", "--other"],
      ["--base-site", "/tmp/base.json", "--base-root", "/tmp/a", "--base-root", "/tmp/b"],
      ["--base-site", "/tmp/base.json", "--base-root", "/tmp/base", "--live"],
      ["--base-root", "/tmp/base", "--live"],
      ["--base-site", "/tmp/base.json", "--base-root", "/tmp/base", "--warn-speed-budgets", "live"],
      ["--warn-speed-budgets", "live", "--base-root", "/tmp/base"],
      [
        "--base-site",
        "/tmp/base.json",
        "--base-root",
        "/tmp/base",
        "--base-url",
        "https://example.com",
        "--built",
        "d",
      ],
      ["--base-url", "https://example.com", "--built", "d", "--base-root", "/tmp/base"],
    ]) {
      const res = parseLighthouseArgs(bad);
      expect(res.ok, bad.join(" ")).toBe(false);
    }
  });

  it("alternates base and PR order across five rounds in compareUrls and compareCollectArgs", () => {
    const pages = [page("home"), page("fabric note")];
    const urls = compareUrls(ORIGIN, BASE_ORIGIN, pages);
    expect(urls).toHaveLength(COMPARE_ROUNDS * 2 * pages.length);
    expect(urls.slice(0, 4)).toEqual([
      `${BASE_ORIGIN}/`,
      `${ORIGIN}/`,
      `${BASE_ORIGIN}/fabrics/ultra`,
      `${ORIGIN}/fabrics/ultra`,
    ]);
    expect(urls.slice(4, 8)).toEqual([
      `${ORIGIN}/`,
      `${BASE_ORIGIN}/`,
      `${ORIGIN}/fabrics/ultra`,
      `${BASE_ORIGIN}/fabrics/ultra`,
    ]);
    expect(urls.slice(8, 12)).toEqual(urls.slice(0, 4));
    expect(urls.slice(12, 16)).toEqual(urls.slice(4, 8));
    expect(urls.slice(16, 20)).toEqual(urls.slice(0, 4));

    const flags = chromeFlags("darwin", {}, [ORIGIN, BASE_ORIGIN]);
    const args = compareCollectArgs(ORIGIN, BASE_ORIGIN, flags, pages);
    expect(args.slice(0, 3)).toEqual(["collect", "--no-lighthouserc", "--numberOfRuns=1"]);
    expect(args.filter((a) => a.startsWith("--url="))).toEqual(urls.map((u) => `--url=${u}`));
    expect(args).toContain(`--settings.configPath=${LIGHTHOUSE_CONFIG}`);
    expect(args).toContain("--no-settings.enableErrorReporting");
    expect(args.at(-1)).toBe(flags[0]);
  });

  it("allows exactly the two local origins in chromeFlags and refuses invalid or empty origin lists", () => {
    const flags = chromeFlags("linux", { GITHUB_ACTIONS: "true", RUNNER_ENVIRONMENT: "github-hosted" }, [
      ORIGIN,
      BASE_ORIGIN,
    ]);
    expect(flags).toEqual([
      '--settings.chromeFlags=--no-sandbox --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE 127.0.0.1" --proxy-server=http://egress-blocked.invalid --proxy-bypass-list="<-loopback>;http://127.0.0.1:8828;http://127.0.0.1:8829" --force-webrtc-ip-handling-policy=disable_non_proxied_udp --disable-quic --disable-blink-features=SharedWorker --disable-features=Translate,OptimizationHints,MediaRouter,DialMediaRouteProvider,CalculateNativeWinOcclusion,InterestFeedContentSuggestions,CertificateTransparencyComponentUpdater,AutofillServerCommunication,PrivacySandboxSettings4,SpareRendererForSitePerProcess',
    ]);
    expect(() => chromeFlags("darwin", {}, [])).toThrow(/egress rules/);
    expect(() => chromeFlags("darwin", {}, [ORIGIN, "https://a;b.example.com"])).toThrow(/egress rules/);
  });

  it("detects whether a measured page exists in a built folder (for new PR pages)", () => {
    const dir = mkdtempSync(join(tmpdir(), "cj-lh-builtpage-"));
    try {
      mkdirSync(join(dir, "fabrics"), { recursive: true });
      writeFileSync(join(dir, "index.html"), "<html/>");
      writeFileSync(join(dir, "fabrics", "ultra.html"), "<html/>");
      expect(builtPageExists(dir, "/")).toBe(true);
      expect(builtPageExists(dir, "/fabrics/ultra")).toBe(true);
      expect(builtPageExists(dir, "/fabrics/new-fabric")).toBe(false);
      expect(builtPageExists(dir, "/../etc/passwd")).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("diagnoseCollectFailure and collectFailureLines", () => {
  it("matches Lighthouse runtime error codes, confirmed launcher/lhci messages, measured page and finished loads", () => {
    const noFcpLog = [
      `Running Lighthouse 3 time(s) on ${ORIGIN}/`,
      "Run #1...done.",
      "Run #2...done.",
      "Run #3...done.",
      `Running Lighthouse 3 time(s) on ${ORIGIN}/fabrics/ultra`,
      "Run #1...done.",
      "Run #2...failed!",
      "Error: Lighthouse failed with exit code 1",
      "Run #99...done.",
      `Running Lighthouse 3 time(s) on ${ORIGIN}/`,
      '{\n  "runtimeError": {\n    "code": "NO_FCP",\n    "message": "The page did not paint any content. (NO_FCP)"\n  }\n}',
    ].join("\n");
    expect(diagnoseCollectFailure(noFcpLog, PAGES)).toBe("NO_FCP on fabric note (/fabrics/ultra) (4 load(s) finished)");
    expect(collectFailureLines(noFcpLog, { GITHUB_ACTIONS: "true" }, PAGES)).toEqual([
      "lighthouse: collect failed: NO_FCP on fabric note (/fabrics/ultra) (4 load(s) finished)",
      "lighthouse: Lighthouse CI's output is not printed in CI, as it names URLs the measured site controls; it stays in lhci.log in the reports folder",
    ]);

    expect(diagnoseCollectFailure("LighthouseError: PROTOCOL_TIMEOUT\n    at Timeout")).toBe(
      "PROTOCOL_TIMEOUT (0 load(s) finished)",
    );
    expect(
      diagnoseCollectFailure("Runtime error encountered: The page did not paint any content. (NO_SCREENSHOTS)\n"),
    ).toBe("NO_SCREENSHOTS (0 load(s) finished)");
    expect(
      diagnoseCollectFailure(
        '{"runtimeError":{"code":"TARGET_CRASHED","message":"Browser tab has unexpectedly crashed."}}',
      ),
    ).toBe("TARGET_CRASHED (0 load(s) finished)");
    expect(diagnoseCollectFailure("Unable to connect to Chrome\n")).toBe(
      "unable to connect to Chrome (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("Debugger protocol timed out while connecting to Chrome.\n")).toBe(
      "CRI_TIMEOUT (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("waiting for dynamic debugging port in chrome-err.log\n")).toBe(
      "Chrome did not open a debugging port (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("No Chrome installations found.\n")).toBe(
      "Chrome installation not found (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("TargetCloseError: Protocol error: Target closed")).toBe(
      "Chrome target closed (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("ConnectionClosedError: Connection closed.")).toBe(
      "Chrome connection closed (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("Error: Lighthouse failed with exit code null\n")).toBe(
      "Lighthouse killed by signal (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("Error: Lighthouse failed with exit code 67\n")).toBe(
      "CRI_TIMEOUT (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("Error: No URLs provided to collect\n")).toBe(
      "no URLs provided to collect (0 load(s) finished)",
    );
    expect(diagnoseCollectFailure("Unhandled Rejection. Reason: boom\n")).toBe(
      "unhandled rejection in Lighthouse (0 load(s) finished)",
    );
  });

  it("reports unrecognised and withholds non-measured pages and hostile log text", () => {
    const hostile = [
      "Running Lighthouse 3 time(s) on https://user:pass@example.com/opaque/s3cr3t?token=leak123",
      "Run #1...failed!",
      '{"runtimeError":{"code":"SECRET_LEAK_CODE","message":"::error::forged ##[error]forged secret=leak123"}}',
      "Runtime error encountered: ::warning::forged\x1b[31m (SECRET_LEAK_CODE)",
    ].join("\n");
    const lines = collectFailureLines(hostile, { CI: "true" }, PAGES);
    expect(lines[0]).toBe("lighthouse: collect failed: unrecognised (0 load(s) finished)");
    const joined = lines.join("\n");
    expect(/[\p{Cc}\u2028\u2029]/u.test(joined.replaceAll("\n", ""))).toBe(false);
    for (const forbidden of ["opaque", "s3cr3t", "leak123", "SECRET_LEAK_CODE", "forged", "##[", "::error::"]) {
      expect(joined).not.toContain(forbidden);
    }
    const withQuery = [
      `Running Lighthouse 3 time(s) on ${ORIGIN}/fabrics/ultra?token=leak123`,
      "Run #1...failed!",
      '{"runtimeError":{"code":"NO_FCP","message":"secret=leak123 ::error::forged"}}',
    ].join("\n");
    expect(diagnoseCollectFailure(withQuery, PAGES)).toBe("NO_FCP (0 load(s) finished)");
    expect(diagnoseCollectFailure("")).toBe("unrecognised (0 load(s) finished)");
    const oversized = [
      `Running Lighthouse 3 time(s) on ${ORIGIN}/bags`,
      "Run #1...done.",
      "Run #2...failed!",
      "x".repeat(600 * 1024),
      "Unable to connect to Chrome",
    ].join("\n");
    expect(diagnoseCollectFailure(oversized, PAGES)).toBe(
      "unable to connect to Chrome on directory (/bags) (1 load(s) finished)",
    );
  });
});
