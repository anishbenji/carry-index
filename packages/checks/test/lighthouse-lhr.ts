import { createHash } from "node:crypto";
import type { LighthousePage } from "../src/lighthouse.ts";
import { LIGHTHOUSE_PAGES } from "../src/lighthouse.ts";
import { RESPONSE_BODIES_AUDIT } from "../src/lighthouse-audit.ts";

/** Synthetic Lighthouse results for the gate's tests (`lighthouse.test.ts`, `lighthouse-telemetry.test.ts`). */
export const ORIGIN = "http://127.0.0.1:8828";
export const FONT = `${ORIGIN}/assets/archivo-latin-abc123.woff2`;
export const SCRIPT = `${ORIGIN}/assets/controls-abc123.js`;
export const SKETCH = `${ORIGIN}/drawings/sample/sketch/sample-sketch-side.svg`;
/** The earliest renderer request, in trace microseconds: `network-requests`' clock origin. */
const NETWORK_START_TS = 5_000_000_000;
/** The decoded body size every synthetic request reports unless it sets its own. */
export const SIZE = 1000;

export function page(name: string): LighthousePage {
  const found = LIGHTHOUSE_PAGES.find((p) => p.name === name);
  if (found === undefined) throw new Error(`no page ${name}`);
  return found;
}

export interface Synthetic {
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
export const EMPTY_SHA256 = createHash("sha256").update("").digest("hex");
/** The robots.txt every synthetic built site holds and every synthetic run scored unless set. */
export const ROBOTS_TXT = "User-agent: *\nAllow: /\n";
const ROBOTS_SHA256 = createHash("sha256").update(ROBOTS_TXT).digest("hex");
/** A `_headers` like the site's: X-Robots-Tag only on workers.dev hosts. */
export const HEADERS = [
  "/*",
  "  X-Content-Type-Options: nosniff",
  "https://:subdomain.workers.dev/*",
  "  X-Robots-Tag: noindex",
  "",
].join("\n");
/** The headers `HEADERS` has the server send a page on 127.0.0.1 or example.com, as the gatherer records them. */
export const SENT = { "x-content-type-options": ["nosniff"] };
/** A font on another origin, which a run asked for and Chromium's egress rules refused. */
export const FOREIGN_FONT = "https://fonts.example.com/font.woff2";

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
export function lhr(path: string, s: Synthetic = {}): unknown {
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

export const sketchSnippet =
  '<img src="/drawings/sample/sketch/sample-sketch-side.svg" width="670" height="922" alt="Sketch">';
