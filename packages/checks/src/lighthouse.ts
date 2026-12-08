import { createHash, randomInt } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { headerNames, headerValues } from "../../deploy/src/headers.ts";
import type { ReceivedBody, ReceivedDocument, ReceivedHeaders, ReceivedRobotsTxt } from "./lighthouse-audit.ts";
import { GATE_CATEGORIES, RECORDED_HEADERS, RESPONSE_BODIES_AUDIT } from "./lighthouse-audit.ts";
import type { LiveClock, RawFetch } from "./live-size.ts";
import { LIVE_FRESH_WINDOW_MS, LIVE_RETRY_DELAY_MS } from "./live-size.ts";
import type { GroupProcess } from "./process-group.ts";
import { spawnGroup } from "./process-group.ts";
import type { SiteSnapshot, WarnReason } from "./site-fingerprint.ts";
import {
  isValidServedPath,
  MAX_BASE_SITE_BYTES,
  normalizeHeaders,
  parseSiteSnapshot,
  WARN_REASON_LABELS,
} from "./site-fingerprint.ts";

/**
 * The Lighthouse gate (`bun run lighthouse`): which pages it measures, the budgets it asserts on each page's
 * representative run of three (the median run, as Lighthouse CI picks it), and how a Lighthouse result (LHR) is read.
 * The runner is `cli/lighthouse.ts`.
 *
 * Budgets, as ADR-0017 (amended by ADR-0050 and read by ADR-0051) and the architecture doc's quality-gate row state
 * them:
 * - Accessibility, Best Practices and SEO 100; Performance 95 or more (architecture doc, "Quality gates").
 * - Server response under 100 ms in Lighthouse (architecture doc, "Time to first byte"; kept by ADR-0017).
 * - CLS 0 in the lab on every template.
 * - Total blocking time at 4x CPU: 0 ms on content pages, under 50 ms on the listing.
 * - LCP minus TTFB: under 100 ms on text-led pages, under 300 ms on image-led pages. The documents set LCP itself
 *   only as a field figure (p75 under 1.0 s), so the lab asserts this difference instead (see `readRun`).
 * - Requests before LCP: 2 or fewer on text-led pages (the page and the font) and 3 or fewer on image-led pages (the
 *   page, the font and the LCP image), and no other kind of request (ADR-0050, amended 1 Dec 2026; ADR-0051, D-4,
 *   30 Nov 2026).
 *
 * With a `WarnReason`, two of them warn instead of failing: LCP minus TTFB on text-led pages and the 0 ms of blocking
 * time on content pages (docs/adr/amendments/0017-two-speed-budgets-warn.md). On a pull request that changes the page,
 * a miss of either can go to paired loads against base on the same machine, which decide it (`runPairedStage`,
 * docs/adr/amendments/0017-speed-budgets-paired.md).
 *
 * Three readings were made for this gate and accepted by the owner on 3 Dec 2026 (Option A,
 * docs/adr/amendments/0017-lighthouse-readings.md): which requests count as "before LCP" (those the largest paint
 * needs, see `readRun`), LCP minus TTFB as the unthrottled observed breakdown, and the architecture doc's "median run"
 * as Lighthouse CI's representative run (`representativeRun`). ADR-0051's rule that nothing else starts before LCP is
 * asserted by e2e/site.spec.ts on the throttled profile.
 */

/** A page the gate measures: its path on the site, and whether its largest paint is text or an image. */
export interface LighthousePage {
  name: string;
  path: string;
  lead: "text" | "image";
  listing: boolean;
}

/** The listing, one bag page (the one ADR-0050 measured) and one fabric note. */
export const LIGHTHOUSE_PAGES: readonly LighthousePage[] = [
  { name: "listing", path: "/uhmwpe-backpacks", lead: "text", listing: true },
  { name: "bag page", path: "/bags/aer-travel-pack-4-28l", lead: "image", listing: false },
  { name: "fabric note", path: "/fabrics/ultra", lead: "text", listing: false },
];

/** Runs per page; each check is judged on the representative run (architecture doc, "Quality gates"). */
export const LIGHTHOUSE_RUNS = 3;

/** A request as the gate reports it. */
export interface Request {
  url: string;
  resourceType: string;
}

/** A request one run made, as its `network-requests` row records it. */
export interface LoadedRequest {
  url: string;
  /** The HTTP status Chromium got (`statusCode`; Lighthouse writes -1 for a request that got no response). */
  status: number;
  /** The decoded body's length in bytes (`resourceSize`). */
  size: number;
  /** Whether Chromium finished loading the response, when the audit recorded it. */
  finished?: boolean;
}

/** What one Lighthouse run measured, read from its LHR. */
export interface RunMetrics {
  performance: number;
  accessibility: number;
  bestPractices: number;
  seo: number;
  cls: number;
  tbt: number;
  /** LCP minus TTFB: the LCP breakdown's subparts after the first byte (load delay, load time, render delay). */
  lcpAfterTtfb: number;
  /** The `server-response-time` audit: the observed wait for the document's first byte, in ms. */
  serverResponse: number;
  /** First contentful paint and time to interactive, which pick the representative run. */
  fcp: number;
  tti: number;
  /** The simulated LCP and TTFB (slow 4G, 4x CPU), printed for reference; no budget reads them. */
  simulatedLcp: number;
  simulatedTtfb: number;
  /** The page's own document: the requested URL, which Lighthouse also scored (`mainDocumentUrl`). */
  mainDocument: string;
  /** The requests the largest paint needs: the documents, render-blocking requests, fonts, the LCP image. */
  neededBeforeLcp: Request[];
  /** Every request that started before the largest paint, needed or not, printed for reference. */
  startedBeforeLcp: Request[];
  /** The LCP element's image URL, when the largest paint is an image. */
  lcpImage: string | undefined;
  /** Every request in the run's `network-requests` table, before or after the largest paint, in table order. */
  loaded: LoadedRequest[];
  /**
   * The SHA-256 of each response body Chromium received in the run, or why it has none, with the response's recorded
   * headers (`lighthouse-config.ts`).
   */
  bodies: ReceivedBody[];
  /** Each document response of the run with its headers, the page's own among them. */
  documents: ReceivedDocument[];
  /** The robots.txt Lighthouse fetched and the SEO category scored. */
  robotsTxt: ReceivedRobotsTxt;
}

type Json = Record<string, unknown>;

function object(value: unknown, where: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`lighthouse result: ${where} is not an object`);
  }
  return value as Json;
}

function number(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`lighthouse result: ${where} is not a number`);
  }
  return value;
}

function string(value: unknown, where: string): string {
  if (typeof value !== "string") throw new Error(`lighthouse result: ${where} is not a string`);
  return value;
}

function array(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`lighthouse result: ${where} is not a list`);
  return value;
}

function score(categories: Json, id: string): number {
  return number(object(categories[id], `categories.${id}`).score, `categories.${id}.score`);
}

function audit(audits: Json, id: string): Json {
  const found = object(audits[id], `audits.${id}`);
  // Lighthouse keeps an audit that failed to run, with its error and no details; reading that as "nothing found"
  // would pass a run that measured nothing.
  if (found.scoreDisplayMode === "error" || found.errorMessage !== undefined) {
    throw new Error(
      `lighthouse result: audits.${id} reported an error: ${redactUrls(String(found.errorMessage ?? "no message"))}`,
    );
  }
  return found;
}

/** The items of an audit's table (`details.items`). An audit with no details is refused, never read as empty. */
function items(audits: Json, id: string): unknown[] {
  const details = audit(audits, id).details;
  if (details === undefined) throw new Error(`lighthouse result: audits.${id}.details is missing`);
  return array(object(details, `audits.${id}.details`).items, `audits.${id}.details.items`);
}

/**
 * Refuses an LCP breakdown that is not whole, rather than scoring the subparts it has: Lighthouse 13 always writes
 * the first byte and the render delay once, and the load delay and load time together, when the LCP element loaded
 * a resource (always so for an image).
 */
function checkSubparts(names: readonly string[], image: boolean): void {
  const count = (name: string): number => names.filter((found) => found === name).length;
  const problem = (why: string): Error => new Error(`lighthouse result: lcp-breakdown-insight ${why}`);
  const unknown = names.find(
    (name) => !["timeToFirstByte", "resourceLoadDelay", "resourceLoadDuration", "elementRenderDelay"].includes(name),
  );
  if (unknown !== undefined) throw problem(`has a subpart it does not write: ${unknown}`);
  for (const name of ["timeToFirstByte", "elementRenderDelay"]) {
    if (count(name) !== 1) throw problem(`has ${count(name)} ${name} subparts, not 1`);
  }
  const loads = [count("resourceLoadDelay"), count("resourceLoadDuration")];
  const expected = image ? [1] : [0, 1];
  if (loads[0] !== loads[1] || !expected.includes(loads[0] as number)) {
    throw problem(
      `has ${loads[0]} resourceLoadDelay and ${loads[1]} resourceLoadDuration subparts${image ? " for an image, not 1 each" : ", not 1 each or none"}`,
    );
  }
}

/**
 * Reads the measures the gate asserts from one LHR. Throws on a missing or malformed field rather than passing a
 * run it could not read.
 *
 * - LCP minus TTFB is Lighthouse's LCP breakdown (`lcp-breakdown-insight`): the sum of its subparts after "time to
 *   first byte". These are measured in the page load, which the simulated profile runs unthrottled, so they depend
 *   on the machine. Lighthouse's simulated TTFB is an estimate built from the throttling's round-trip time, not a
 *   measurement, so the simulated difference is printed only.
 * - The requests the largest paint needs are the document, every render-blocking request
 *   (`render-blocking-insight`), every font requested before the observed LCP, and, when the LCP element is an
 *   image, that image. Requests that merely started before LCP (a favicon, a deferred module script, other
 *   images) are listed for reference.
 */
export function readRun(lhr: unknown): RunMetrics {
  const root = object(lhr, "the result");
  if (root.runtimeError !== undefined) {
    const error = object(root.runtimeError, "runtimeError");
    throw new Error(`lighthouse result: runtime error ${String(error.code)}: ${redactUrls(String(error.message))}`);
  }
  // Run with another config, Lighthouse would also run categories that fetch beyond the measured origin, and keep
  // no response bodies for `receivedBodyProblems`.
  const only = array(object(root.configSettings, "configSettings").onlyCategories, "configSettings.onlyCategories");
  if (only.join(",") !== GATE_CATEGORIES.join(",")) {
    throw new Error(`lighthouse result: ran categories ${only.join(", ")}, not only ${GATE_CATEGORIES.join(", ")}`);
  }
  const page = string(root.requestedUrl, "requestedUrl");
  const pageHref = URL.parse(page)?.href ?? page;
  const categories = object(root.categories, "categories");
  const audits = object(root.audits, "audits");
  const metrics = object(items(audits, "metrics")[0], "audits.metrics.details.items[0]");
  // A redirect leaves a Document row for the requested URL, but Lighthouse scores where it ended.
  for (const key of ["mainDocumentUrl", "finalDisplayedUrl"]) {
    const ended = string(root[key], key);
    if ((URL.parse(ended)?.href ?? ended) !== pageHref) {
      // Never named: the measured site picks where it redirects, and the path may carry a credential.
      throw new Error(
        `lighthouse result: ${key} is not the requested ${safeUrl(page)}: redirected off the measured page`,
      );
    }
  }
  const observedLcpTs = number(metrics.observedLargestContentfulPaintTs, "metrics observedLargestContentfulPaintTs");

  const breakdown = items(audits, "lcp-breakdown-insight").map((item, i) =>
    object(item, `lcp-breakdown-insight item ${i}`),
  );
  const table = breakdown.find((item) => item.type === "table");
  if (table === undefined) throw new Error("lighthouse result: lcp-breakdown-insight has no subpart table");
  const subparts = array(table.items, "lcp-breakdown-insight table items").map((item, i) => {
    const subpart = object(item, `lcp-breakdown-insight subpart ${i}`);
    return { name: string(subpart.subpart, "subpart name"), ms: number(subpart.duration, "subpart duration") };
  });
  const node = breakdown.find((item) => item.type === "node");
  const src = typeof node?.snippet === "string" ? /^<img\b[^>]*\ssrc="([^"]+)"/.exec(node.snippet)?.[1] : undefined;
  const lcpImage = src === undefined ? undefined : new URL(src.replaceAll("&amp;", "&"), page).href;
  checkSubparts(
    subparts.map((subpart) => subpart.name),
    lcpImage !== undefined,
  );

  const requestTable = object(audit(audits, "network-requests").details, "audits.network-requests.details");
  // `networkRequestTime` counts from the earliest renderer request, and observed LCP from navigation start; both
  // timestamps share the trace's clock (microseconds), so the comparison is made there.
  const networkStartTs = number(
    object(requestTable.debugData, "network-requests debugData").networkStartTimeTs,
    "network-requests debugData networkStartTimeTs",
  );
  const requests = items(audits, "network-requests").map((item, i) => {
    const request = object(item, `network-requests item ${i}`);
    if (request.finished !== undefined && typeof request.finished !== "boolean") {
      throw new Error(`lighthouse result: network-requests item ${i} finished is not a boolean`);
    }
    return {
      url: string(request.url, `network-requests item ${i} url`),
      resourceType: string(request.resourceType, `network-requests item ${i} resourceType`),
      start:
        networkStartTs + number(request.networkRequestTime, `network-requests item ${i} networkRequestTime`) * 1000,
      status: number(request.statusCode, `network-requests item ${i} statusCode`),
      size: number(request.resourceSize, `network-requests item ${i} resourceSize`),
      finished: request.finished,
    };
  });
  // The page itself must be among the requests: a table without it was not this page's load.
  if (!requests.some((request) => request.resourceType === "Document" && URL.parse(request.url)?.href === pageHref)) {
    throw new Error(`lighthouse result: network-requests has no Document request for ${safeUrl(page)}`);
  }
  const started = requests.filter((request) => request.start < observedLcpTs).sort((a, b) => a.start - b.start);
  const blocking = new Set(
    items(audits, "render-blocking-insight").map((item, i) =>
      string(object(item, `render-blocking-insight item ${i}`).url, `render-blocking-insight item ${i} url`),
    ),
  );
  const needed: (Request & { start: number })[] = started.filter(
    (request) =>
      request.resourceType === "Document" ||
      request.resourceType === "Font" ||
      blocking.has(request.url) ||
      request.url === lcpImage,
  );
  for (const url of blocking) {
    if (!needed.some((request) => request.url === url)) needed.push({ url, resourceType: "render-blocking", start: 0 });
  }
  const bodies = items(audits, RESPONSE_BODIES_AUDIT).map((item, i): ReceivedBody => {
    const where = `${RESPONSE_BODIES_AUDIT} item ${i}`;
    const body = object(item, where);
    const url = string(body.url, `${where} url`);
    if (body.error !== undefined) {
      return { url, error: string(body.error, `${where} error`), headers: receivedHeaders(body.headers, where) };
    }
    const sha256 = string(body.sha256, `${where} sha256`);
    if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error(`lighthouse result: ${where} sha256 is not one`);
    return { url, sha256, headers: receivedHeaders(body.headers, where) };
  });
  const received = object(audit(audits, RESPONSE_BODIES_AUDIT).details, `audits.${RESPONSE_BODIES_AUDIT}.details`);
  const documents = array(received.documents, `${RESPONSE_BODIES_AUDIT} documents`).map((item, i) => {
    const where = `${RESPONSE_BODIES_AUDIT} document ${i}`;
    const document = object(item, where);
    return { url: string(document.url, `${where} url`), headers: receivedHeaders(document.headers, where) };
  });
  // The SEO category scored the page's own response headers; a run without them was not checked against the build.
  if (!documents.some((document) => URL.parse(document.url)?.href === pageHref)) {
    throw new Error(`lighthouse result: ${RESPONSE_BODIES_AUDIT} has no document response for ${safeUrl(page)}`);
  }
  const robots = object(received.robotsTxt, `${RESPONSE_BODIES_AUDIT} robotsTxt`);
  const robotsTxt: ReceivedRobotsTxt = {
    status: robots.status === null ? null : number(robots.status, `${RESPONSE_BODIES_AUDIT} robotsTxt status`),
    sha256: robots.sha256 === null ? null : string(robots.sha256, `${RESPONSE_BODIES_AUDIT} robotsTxt sha256`),
  };
  const strip = ({ url, resourceType }: Request): Request => ({ url, resourceType });
  return {
    performance: score(categories, "performance"),
    accessibility: score(categories, "accessibility"),
    bestPractices: score(categories, "best-practices"),
    seo: score(categories, "seo"),
    cls: number(audit(audits, "cumulative-layout-shift").numericValue, "cumulative-layout-shift"),
    tbt: number(audit(audits, "total-blocking-time").numericValue, "total-blocking-time"),
    lcpAfterTtfb: subparts.filter((s) => s.name !== "timeToFirstByte").reduce((sum, s) => sum + s.ms, 0),
    serverResponse: number(audit(audits, "server-response-time").numericValue, "server-response-time"),
    fcp: number(audit(audits, "first-contentful-paint").numericValue, "first-contentful-paint"),
    tti: number(audit(audits, "interactive").numericValue, "interactive"),
    simulatedLcp: number(metrics.largestContentfulPaint, "metrics largestContentfulPaint"),
    simulatedTtfb: number(metrics.timeToFirstByte, "metrics timeToFirstByte"),
    mainDocument: pageHref,
    neededBeforeLcp: needed.map(strip),
    startedBeforeLcp: started.map(strip),
    lcpImage,
    loaded: requests.map(({ url, status, size, finished }) =>
      finished === undefined ? { url, status, size } : { url, status, size, finished },
    ),
    bodies,
    documents,
    robotsTxt,
  };
}

const RECORDED = new Set<string>(RECORDED_HEADERS);

/**
 * A response's headers as the gate's gatherer records them (`ReceivedHeaders`): lower-case names, each one of
 * `RECORDED_HEADERS`, with a list of string values. Any other name was not recorded by that gatherer, so the result
 * is refused.
 */
function receivedHeaders(value: unknown, where: string): ReceivedHeaders {
  const headers = Object.entries(object(value, `${where} headers`)).map(([name, values]) => {
    if (name !== name.toLowerCase()) throw new Error(`lighthouse result: ${where} header ${name} is not lower case`);
    if (!RECORDED.has(name)) throw new Error(`lighthouse result: ${where} header ${name} is not one the gate records`);
    return [name, array(values, `${where} ${name}`).map((item, j) => string(item, `${where} ${name} ${j}`))];
  });
  return Object.fromEntries(headers);
}

/**
 * The runs of each requested URL (its `href`), read (`readRun`) from the LHRs Lighthouse CI wrote, each `{ name, lhr }`
 * a report's file name and parsed JSON, in collection order: by `fetchTime`, then by file name. The representative run
 * of two equally near the median is the earlier (`representativeRun`), so the order the files are listed in must not
 * decide it. A report without a requested URL or a `fetchTime` is refused.
 */
export function runsByPage(reports: readonly { name: string; lhr: unknown }[]): Map<string, RunMetrics[]> {
  const timed = reports.map(({ name, lhr }) => {
    const root = object(lhr, name);
    const fetchTime = typeof root.fetchTime === "string" ? Date.parse(root.fetchTime) : Number.NaN;
    if (Number.isNaN(fetchTime)) throw new Error(`lighthouse result: ${name} has no fetchTime`);
    const href = typeof root.requestedUrl === "string" ? URL.parse(root.requestedUrl)?.href : undefined;
    if (href === undefined) throw new Error(`lighthouse result: ${name} has no requested URL`);
    return { lhr, href, fetchTime, name };
  });
  timed.sort((a, b) => a.fetchTime - b.fetchTime || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const runs = new Map<string, RunMetrics[]>();
  for (const { lhr, href } of timed) runs.set(href, [...(runs.get(href) ?? []), readRun(lhr)]);
  return runs;
}

/** One assertion on one page: its label, the budget in words, how to read the value from a run and judge it. */
interface Check {
  metric: string;
  budget: string;
  value: (run: RunMetrics) => number;
  pass: (value: number) => boolean;
  format: (value: number) => string;
  /** True only for the two runner-sensitive speed budgets that warn in warn mode (ADR-0017 amendment). */
  warnable?: boolean;
}

const asScore = (value: number): string => String(Math.round(value * 100));
const asMs = (value: number): string => `${Math.round(value)} ms`;

/**
 * Whether a request before LCP is one the page may make: the page's own document, the font, or (image-led) the LCP
 * image. Another document, an eager iframe's say, is not the page, so it cannot take the font's place.
 */
function allowedBeforeLcp(page: LighthousePage, run: RunMetrics, request: Request): boolean {
  if (request.resourceType === "Document" && URL.parse(request.url)?.href === run.mainDocument) return true;
  if (request.resourceType === "Font") return true;
  return page.lead === "image" && request.url === run.lcpImage;
}

/** The checks for `page`, from the budgets in this file's header. */
export function checksFor(page: LighthousePage): Check[] {
  const score = (metric: string, key: "accessibility" | "bestPractices" | "seo"): Check => ({
    metric,
    budget: "100",
    value: (run) => run[key],
    pass: (value) => value >= 1,
    format: asScore,
  });
  const lcpLimit = page.lead === "image" ? 300 : 100;
  const requestLimit = page.lead === "image" ? 3 : 2;
  return [
    {
      metric: "Performance",
      budget: "95 or more",
      value: (run) => run.performance,
      pass: (value) => value >= 0.95,
      format: asScore,
    },
    score("Accessibility", "accessibility"),
    score("Best Practices", "bestPractices"),
    score("SEO", "seo"),
    {
      metric: "cumulative layout shift",
      budget: "0",
      value: (run) => run.cls,
      pass: (value) => value === 0,
      format: (value) => String(Number(value.toFixed(4))),
    },
    {
      metric: "total blocking time",
      budget: page.listing ? "under 50 ms" : "0 ms",
      value: (run) => run.tbt,
      pass: (value) => (page.listing ? value < 50 : value === 0),
      format: asMs,
      warnable: !page.listing,
    },
    {
      metric: "LCP minus TTFB",
      budget: `under ${lcpLimit} ms`,
      value: (run) => run.lcpAfterTtfb,
      pass: (value) => value < lcpLimit,
      format: asMs,
      warnable: page.lead === "text",
    },
    // Apart from LCP minus TTFB, which leaves this time out, and from the Performance score, which gives it no weight.
    {
      metric: "server response",
      budget: "under 100 ms",
      value: (run) => run.serverResponse,
      pass: (value) => value < 100,
      format: asMs,
    },
    {
      metric: "requests LCP needs",
      budget: `${requestLimit} or fewer`,
      value: (run) => run.neededBeforeLcp.length,
      pass: (value) => value <= requestLimit,
      format: String,
    },
    {
      metric: `requests LCP needs other than the page, the font${page.lead === "image" ? " and the LCP image" : ""}`,
      budget: "0",
      value: (run) => run.neededBeforeLcp.filter((request) => !allowedBeforeLcp(page, run, request)).length,
      pass: (value) => value === 0,
      format: String,
    },
  ];
}

/** The median of `values` (the middle one of three). */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error("lighthouse: no runs to take a median of");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

/**
 * The index of the representative run, picked as Lighthouse CI 0.16 picks it (`computeRepresentativeRuns` in
 * `@lhci/utils`): the run nearest the median first contentful paint and the median time to interactive, by the sum
 * of the squared distances, and the earliest run of those equally near. Every check is judged on that one run, so a
 * page cannot pass on budgets that each pass in a different run.
 */
export function representativeRun(runs: readonly RunMetrics[]): number {
  const fcp = median(runs.map((run) => run.fcp));
  const tti = median(runs.map((run) => run.tti));
  const distance = (run: RunMetrics): number => (fcp - run.fcp) ** 2 + (tti - run.tti) ** 2;
  let best = 0;
  runs.forEach((run, i) => {
    if (distance(run) < distance(runs[best] as RunMetrics)) best = i;
  });
  return best;
}

/**
 * Options for `evaluatePage`: when `warnReason` is set, the two runner-sensitive speed budgets warn instead of failing;
 * when `held` is, a miss of either is left for the paired loads to decide (`runPairedStage`), neither failure nor warning.
 */
export interface EvaluateOptions {
  warnReason?: WarnReason | undefined;
  held?: boolean;
}

/** A missed runner-sensitive speed budget: how to read it from a run, and its reading in words. */
export interface SpeedMiss {
  metric: string;
  value: (run: RunMetrics) => number;
  format: (value: number) => string;
  reading: string;
}

/**
 * The result for one page: each check judged on its representative run, a line per check with every run's value,
 * the failures, and any warnings (for the two runner-sensitive speed budgets when `options.warnReason` is set).
 * `runs` must be in collection order (`runsByPage`): of two runs equally near the median, the earlier is the
 * representative one. The request lines name a URL's path only when it is a file of the built site at `siteDir`
 * (`safeUrl`).
 */
export function evaluatePage(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  siteDir?: string,
  options?: EvaluateOptions,
): { ok: boolean; lines: string[]; failures: string[]; warnings: string[]; speedMisses: SpeedMiss[] } {
  if (runs.length !== LIGHTHOUSE_RUNS) {
    const failure = `lighthouse: FAIL ${page.name} (${page.path}): expected ${LIGHTHOUSE_RUNS} runs, got ${runs.length}`;
    return { ok: false, lines: [failure], failures: [failure], warnings: [], speedMisses: [] };
  }
  const warnLabel = options?.warnReason !== undefined ? WARN_REASON_LABELS[options.warnReason] : undefined;
  const representative = representativeRun(runs);
  const judged = `representative run ${representative + 1}`;
  const lines = [
    `lighthouse: ${page.name} (${page.path}), ${page.lead}-led, judged on run ${representative + 1} of ${runs.length}, the representative run (nearest the median first contentful paint and time to interactive)`,
  ];
  const failures: string[] = [];
  const warnings: string[] = [];
  const speedMisses: SpeedMiss[] = [];
  for (const check of checksFor(page)) {
    const values = runs.map(check.value);
    const value = values[representative] as number;
    const runsText = values.map(check.format).join(", ");
    const ok = check.pass(value);
    if (ok) {
      lines.push(`  pass ${check.metric}: ${check.format(value)} (budget ${check.budget}; runs ${runsText})`);
    } else if (check.warnable === true && warnLabel !== undefined) {
      lines.push(
        `  WARN ${check.metric}: ${check.format(value)} (budget ${check.budget}; runs ${runsText}; warning only: ${warnLabel})`,
      );
      warnings.push(
        `lighthouse: WARN ${page.name} (${page.path}) ${check.metric}: ${check.format(value)} on ${judged}, budget ${check.budget} (runs ${runsText}; warning only: ${warnLabel})`,
      );
    } else {
      const reading = `${check.metric}: ${check.format(value)} on ${judged}, budget ${check.budget} (runs ${runsText})`;
      if (check.warnable === true) {
        speedMisses.push({ metric: check.metric, value: check.value, format: check.format, reading });
      }
      const held = check.warnable === true && options?.held === true;
      lines.push(
        `  ${held ? "held" : "FAIL"} ${check.metric}: ${check.format(value)} (budget ${check.budget}; runs ${runsText}${held ? "; paired loads against base decide" : ""})`,
      );
      if (!held) failures.push(`lighthouse: FAIL ${page.name} (${page.path}) ${reading}`);
    }
  }
  // An image-led page is allowed its third request only for the LCP image, so every run must show one: the
  // breakdown's element is an image, and a request for it started before LCP. Otherwise the page was measured as
  // something it is not, and the request budget above would be read against the wrong page.
  if (page.lead === "image") {
    const missing = runs.flatMap((run, i) =>
      run.lcpImage !== undefined && run.startedBeforeLcp.some((request) => request.url === run.lcpImage) ? [] : [i + 1],
    );
    const ok = missing.length === 0;
    lines.push(
      `  ${ok ? "pass" : "FAIL"} LCP image: ${ok ? "every run's largest paint is an image requested before it" : `runs ${missing.join(", ")} have none`}`,
    );
    if (!ok) {
      failures.push(
        `lighthouse: FAIL ${page.name} (${page.path}) LCP image: runs ${missing.join(", ")} have no image as the largest paint among the requests started before it`,
      );
    }
  }
  runs.forEach((run, i) => {
    const list = (requests: Request[]): string =>
      requests.map((request) => `${request.resourceType} ${safeUrl(request.url, siteDir)}`).join(", ") || "none";
    lines.push(`  run ${i + 1} requests LCP needs: ${list(run.neededBeforeLcp)}`);
    lines.push(`  run ${i + 1} all requests started before LCP (not a budget): ${list(run.startedBeforeLcp)}`);
  });
  const simulated = runs.map((run) => `${asMs(run.simulatedLcp)} - ${asMs(run.simulatedTtfb)}`).join(", ");
  lines.push(`  simulated LCP - TTFB, slow 4G (not a budget; LCP's 1.0 s budget is a field figure): runs ${simulated}`);
  // The URLs come from the result, so from the measured site.
  return {
    ok: failures.length === 0 && speedMisses.length === 0,
    lines: lines.map(printable),
    failures: failures.map(printable),
    warnings: warnings.map(printable),
    speedMisses,
  };
}

/** Formats one speed-budget warning as a GitHub Actions warning annotation, with control chars, markers and `%` escaped. */
export function warningAnnotation(warning: string): string {
  return `::warning title=Lighthouse speed budget::${printable(warning).replaceAll("%", "%25")}`;
}

/**
 * Whether a measured page's Lighthouse runs loaded only files identical to base (ADR-0017 amendment). `changed` is set
 * only when every run's record is whole and a real difference was found, so a missed speed budget may go to paired
 * loads; without it the record is invalid, and nothing can clear a miss.
 */
export type PageComparison = { unchanged: true } | { unchanged: false; changed?: true; reason: string };

function need(ok: boolean, reason: string): asserts ok {
  if (!ok) throw new Error(reason);
}

const bareUrl = (url: string): string => url.replace(/#.*$/, "");

/** The files of `files` a site path could be served from: one, unless the path is missing or ambiguous there. */
function servedFrom(files: ReadonlyMap<string, string>, path: string): string[] {
  need(!/%2f|%5c/i.test(path), "a path carries an encoded separator");
  let dec = "";
  try {
    dec = decodeURIComponent(path);
  } catch {
    need(false, "a path is not decodable");
  }
  const rel = dec === "/" ? "index.html" : dec.slice(1);
  need(dec.startsWith("/") && isValidServedPath(rel), "a path is not a clean site path");
  return (dec === "/" ? ["index.html"] : [rel, `${rel}.html`, `${rel}/index.html`]).filter((f) => files.has(f));
}

/**
 * Throws unless every run's record of `page` is whole: each request stayed on `origin`, answered 200 without a
 * redirect, finished, and has a body on record that is the one file of `site` its path names. Returns that file for
 * each path. Every run is read to the end, so a difference in one file never hides another request that failed.
 */
function requireWholeRecord(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  origin: string,
  site: SiteSnapshot,
): Map<string, string> {
  const served = new Map<string, string>();
  const match = (rawUrl: string): string => {
    const at = sitePath(rawUrl, origin);
    need(at !== undefined, "a run requested a URL outside the site origin");
    need(!("refused" in at), `a run requested a URL that ${"refused" in at ? at.refused : ""}`);
    const hits = servedFrom(site.files, at.path);
    need(hits.length === 1, `a path matches ${hits.length} files`);
    served.set(at.path, hits[0] as string);
    return hits[0] as string;
  };
  const pageHref = new URL(page.path, origin).href;
  match(pageHref);
  for (const run of runs) {
    need(run.mainDocument === pageHref, "a run's main document was not the measured page");
    need(
      run.loaded.some((r) => bareUrl(r.url) === pageHref) && run.documents.some((d) => bareUrl(d.url) === pageHref),
      "a run did not load the measured page's HTML",
    );
    const seen = new Set<string>();
    for (const b of run.bodies) {
      need(!("error" in b), "a run had an unreadable response body");
      const file = match(b.url);
      need(b.sha256 === site.files.get(file), `a run received bytes for ${file} that are not its build's`);
      seen.add(bareUrl(b.url));
    }
    for (const r of run.loaded) {
      const file = match(r.url);
      need(
        r.status === 200 && r.finished === true,
        `a run had a ${r.status >= 300 && r.status < 400 ? "redirected" : "failed"} request (HTTP ${r.status})`,
      );
      need(seen.has(bareUrl(r.url)), `a run recorded no response body for ${file}`);
    }
    const rows = new Set(run.loaded.map((r) => bareUrl(r.url)));
    for (const url of seen) need(rows.has(url), "a run received a response with no request on record");
    for (const u of [...run.documents, ...run.neededBeforeLcp, ...run.startedBeforeLcp].map((x) => x.url)) match(u);
    if (run.lcpImage) match(run.lcpImage);
  }
  return served;
}

/** Decides after the runs whether `page` loaded only files matching `base` across all runs, with matching config, `_redirects` and normalized `_headers`. */
export function pageUnchangedFromBase(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  origin: string,
  base: SiteSnapshot,
  head: SiteSnapshot,
): PageComparison {
  const differences: string[] = [];
  try {
    for (const { redirects, headers } of [base, head]) {
      need(Boolean(redirects?.trim()), "_redirects is missing or empty");
      need(
        !/^(?![ \t]*#).*[ \t]200[ \t]*(#.*)?$/m.test(redirects as string),
        "_redirects serves a file at another address",
      );
      need(Boolean(headers?.trim()), "_headers is missing or empty");
    }
    need(runs.length === LIGHTHOUSE_RUNS, `expected ${LIGHTHOUSE_RUNS} runs, got ${runs.length}`);
    const served = requireWholeRecord(page, runs, origin, head);
    if (base.config !== head.config) differences.push("serving config differs from base");
    if (base.redirects !== head.redirects) differences.push("_redirects differs from base");
    if (normalizeHeaders(base.headers as string) !== normalizeHeaders(head.headers as string)) {
      differences.push("_headers differs from base");
    }
    for (const [path, file] of served) {
      const hits = servedFrom(base.files, path);
      need(hits.length <= 1, `a path matches ${hits.length} files in base`);
      // Asset names carry a hash of their content, so an edited script is a file base does not have.
      if (hits.length === 0) differences.push(`loaded file ${file} is not in base`);
      else if (hits[0] !== file) differences.push(`resolves to different files (${hits[0]} vs ${file})`);
      else if (base.files.get(file) !== head.files.get(file)) differences.push(`loaded file ${file} differs from base`);
    }
  } catch (error) {
    return { unchanged: false, reason: (error as Error).message };
  }
  const [reason] = differences;
  return reason === undefined ? { unchanged: true } : { unchanged: false, changed: true, reason };
}

/**
 * Why `page`'s two speed budgets warn, or `undefined` when they fail, with a log line when there was a base to compare.
 * `pairable` is true when a miss may go to paired loads instead: the page really changed and `canPair` says there is a
 * base checkout to serve.
 */
export function speedBudgetMode(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  origin: string,
  base: SiteSnapshot | undefined,
  head: SiteSnapshot | undefined,
  given: WarnReason | undefined,
  canPair = false,
): { warnReason: WarnReason | undefined; note?: string; pairable?: true } {
  if (!base || !head) return { warnReason: given };
  const compared = pageUnchangedFromBase(page, runs, origin, base, head);
  if (compared.unchanged) {
    return { warnReason: "identical-to-base", note: "unchanged from base; the two speed budgets will warn" };
  }
  if (canPair && compared.changed) {
    return {
      warnReason: given,
      note: `changed from base (${compared.reason}); paired loads against base decide a missed speed budget`,
      pairable: true,
    };
  }
  return {
    warnReason: given,
    note: `changed from base (${compared.reason}); the two speed budgets will fail as today`,
  };
}

/** Reads and validates a base build snapshot file, bounding its size first and never echoing the path. */
export function loadBaseSite(filePath: string): ReturnType<typeof parseSiteSnapshot> {
  try {
    const info = statSync(filePath);
    if (!info.isFile()) return { ok: false, reason: "base build list path is not a regular file" };
    // The workflow ends the file with a newline, which the limit does not count.
    if (info.size > MAX_BASE_SITE_BYTES + 1)
      return { ok: false, reason: `base build list exceeds size limit (${MAX_BASE_SITE_BYTES} bytes)` };
    return parseSiteSnapshot(readFileSync(filePath, "utf8"));
  } catch (error) {
    const code = error instanceof Error ? ((error as NodeJS.ErrnoException).code ?? error.name) : "error";
    return { ok: false, reason: `base build list could not be read (${code})` };
  }
}

/** Full CLI arguments for `cli/lighthouse.ts`: local default, `--base-site <file>` with an optional `--base-dir <folder>`, or `--warn-speed-budgets main|live` with optional live flags. */
export type LighthouseArgs =
  | { ok: true; live: undefined; warnReason: "main" | "live" | undefined; baseSite?: string; baseDir?: string }
  | {
      ok: true;
      live: string;
      built: string;
      warnReason: "main" | "live" | undefined;
      baseSite?: undefined;
      baseDir?: undefined;
    }
  | { ok: false; error: string };

const WARN_USAGE =
  "usage: lighthouse.ts [--base-site <file> [--base-dir <folder>] | [--warn-speed-budgets main|live] [--base-url https://<host> --built <built site folder>]]";

/** Parses `cli/lighthouse.ts` arguments; unknown, conflicting or repeated flags are refused without echoing the value. */
export function parseLighthouseArgs(args: readonly string[]): LighthouseArgs {
  if (args[0] === "--base-site") {
    const [, file, dirFlag, dir] = args;
    const given = (value: string | undefined): value is string => Boolean(value) && !value?.startsWith("-");
    if (args.length === 2 && given(file)) return { ok: true, live: undefined, warnReason: undefined, baseSite: file };
    if (args.length === 4 && given(file) && dirFlag === "--base-dir" && given(dir)) {
      return { ok: true, live: undefined, warnReason: undefined, baseSite: file, baseDir: dir };
    }
    return { ok: false, error: WARN_USAGE };
  }
  const hasWarn = args[0] === "--warn-speed-budgets";
  const warnReason = hasWarn ? args[1] : undefined;
  if (hasWarn && warnReason !== "main" && warnReason !== "live") return { ok: false, error: WARN_USAGE };
  const base = baseUrlFromArgs(hasWarn ? args.slice(2) : args);
  if (!base.ok) return base;
  const reason = warnReason as "main" | "live" | undefined;
  return base.live === undefined
    ? { ok: true, live: undefined, warnReason: reason }
    : { ok: true, live: base.live, built: base.built, warnReason: reason };
}

/**
 * The command's arguments read: `live` undefined for the sealed build served locally, or the live origin to measure
 * with `built`, the folder of the build that origin must be serving.
 */
export type BaseUrlArgs =
  | { ok: true; live: undefined }
  | { ok: true; live: string; built: string }
  | { ok: false; error: string };

/**
 * Reads `bun run lighthouse`'s arguments: none (the sealed build, served locally), or exactly
 * `--base-url https://<host> --built <built site folder>`. A live result is only ever attributed to a build the live
 * pages are checked against (`liveBuildProblems`), so the folder is required. The URL must be an https origin with no
 * path, query, fragment or credentials; the command prints the error and exits with 2 otherwise, before it serves or
 * measures anything.
 */
export function baseUrlFromArgs(args: readonly string[]): BaseUrlArgs {
  if (args.length === 0) return { ok: true, live: undefined };
  const [flag, value, builtFlag, built, ...rest] = args;
  if (
    flag !== "--base-url" ||
    value === undefined ||
    builtFlag !== "--built" ||
    built === undefined ||
    built === "" ||
    rest.length > 0
  ) {
    return { ok: false, error: "usage: lighthouse.ts [--base-url https://<host> --built <built site folder>]" };
  }
  const url = URL.parse(value);
  if (
    url === null ||
    url.protocol !== "https:" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    // Never echo the value: a refused URL may carry credentials or a token, and this line lands in CI logs.
    return {
      ok: false,
      error: "lighthouse: --base-url must be an https origin with no credentials, path, query, or fragment",
    };
  }
  return { ok: true, live: url.origin, built };
}

/**
 * The site path a same-origin URL names (still percent-encoded); undefined for another origin or a URL that is not
 * one. A URL whose request carries a query string, even an empty `?`, is refused rather than read as its bare path:
 * the bytes a query selects need not be the bare path's, and no file of this sealed static site is named with one
 * (its HTML's same-origin `src` and `href` values carry none), so such a request was not for one of its files. A
 * fragment is never sent, so it is dropped.
 */
function sitePath(url: string, origin: string): { path: string } | { refused: string; url: string } | undefined {
  const parsed = URL.parse(url);
  if (parsed === null || parsed.origin !== origin) return undefined;
  const bare = `${origin}${parsed.pathname}`;
  if (parsed.href.replace(/#.*$/, "") !== bare) {
    // Named without its query, which the refusal does not need and a log should not carry.
    return { refused: "carries a query string, which no file of this build is served under", url: bare };
  }
  return { path: parsed.pathname };
}

/**
 * A built site to check responses against: its folder, or the record made of it earlier. Base is always checked
 * against its record, which was made before any pull request code ran; its folder could have been changed since.
 */
export type BuiltSite = string | SiteSnapshot;

/** Whether `file` (a path inside the site) is one of `site`'s files. */
const hasFile = (site: BuiltSite, file: string): boolean =>
  typeof site === "string" ? isFile(join(site, file)) : site.files.has(file);

/**
 * The built file a site path is served from, as the edge resolves it (`html_handling: drop-trailing-slash`): `/` is
 * `index.html`, a path naming a file is that file, and any other path is its `.html` page (`/fabrics/ultra` is
 * `fabrics/ultra.html`). Refuses a path that could leave `site` or cannot be decoded.
 */
function builtFile(site: BuiltSite, path: string): { file: string } | { refused: string } {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return { refused: "is not a decodable path" };
  }
  const segments = decoded.slice(1).split("/");
  // URL parsing already folds a literal `..`; an encoded slash or backslash would let one through after decoding.
  if (
    !decoded.startsWith("/") ||
    segments.some((s) => s === ".." || s === "." || s.includes("\\") || s.includes("\0"))
  ) {
    return { refused: "is not a path inside the built site" };
  }
  if (decoded === "/") return { file: "index.html" };
  if (decoded.endsWith("/")) return { refused: "ends in a slash, which the edge redirects rather than serves" };
  const asIs = segments.join("/");
  if (hasFile(site, asIs)) return { file: asIs };
  // Named for the report when neither exists: a path with an extension was asked for as that file.
  const named = hasFile(site, `${asIs}.html`) || !(segments.at(-1) as string).includes(".");
  return { file: named ? `${asIs}.html` : asIs };
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** The URLs a built page's `src` attributes name, resolved against the page: its drawings and scripts. */
function referencedUrls(html: string, pageUrl: string): string[] {
  return [...html.matchAll(/\ssrc="([^"]*)"/g)].flatMap((match) => {
    const resolved = URL.parse((match[1] as string).replaceAll("&amp;", "&"), pageUrl);
    return resolved === null ? [] : [resolved.href];
  });
}

/**
 * Every request the runs made (`RunMetrics.loaded`: each row of `network-requests`, so a file requested after the
 * largest paint, as the deferred controls script is, counts too), with the status and decoded size Chromium got, then
 * any URL the gate read that the table lacks (a render-blocking request, the LCP image) without either.
 * `liveBuildProblems` checks these after the runs, since a page's HTML alone does not pin them: drawings keep their
 * URL from one release to the next (`apps/web/build/drawings.ts`), and scripts import others.
 */
export function loadedRequests(runs: readonly RunMetrics[]): (LoadedRequest | { url: string })[] {
  return runs.flatMap((run) => {
    const inTable = new Set(run.loaded.map((request) => request.url));
    const read = [...run.neededBeforeLcp.map((request) => request.url), ...(run.lcpImage ? [run.lcpImage] : [])];
    return [...run.loaded, ...[...new Set(read)].filter((url) => !inTable.has(url)).map((url) => ({ url }))];
  });
}

/**
 * Checks that `origin` serves this build. The invariant: every same-origin URL the measurement touched is a file of
 * the built site at `siteDir`, so the result is that build's. Those URLs are each measured page, every same-origin URL
 * its built HTML names in a `src` attribute, and every same-origin request in `loaded` (`loadedRequests`, after the
 * runs: all of them, not only those before the largest paint). Each must:
 * - be requested with no query string (`sitePath`), so the path fetched here is exactly the URL Chromium asked for;
 * - have answered the run 200, and with a decoded body the length of its built file, when `loaded` says what the run
 *   got (the live site answering now does not show what it answered then);
 * - answer 200 now, fetched once per path (asking for Brotli) and decoded, with the body of its built file
 *   (`builtFile`), byte for byte (SHA-256).
 * Run before and after the measurement, so a result is never attributed to a build the live site was not serving, as
 * when a re-run of an older workflow run measures a newer release, whose pages may be byte for byte the same while a
 * drawing they show is not. Returns one line per URL that fails; none when every one is this build's.
 *
 * A deploy takes a while to reach every edge location, so with a `clock` (before the runs only) the files that
 * answered other than 200, or with another body, are asked for again, round after round, `LIVE_RETRY_DELAY_MS` apart.
 * No repeat request starts later than `LIVE_FRESH_WINDOW_MS` after the first request, so waiting never lengthens a
 * check whose first round was already that slow; a file that still differs then fails. A failure that waiting cannot
 * mend ends the wait. Without a clock (after the runs) a file that differs fails at once: the runs may have loaded it.
 */
export async function liveBuildProblems(
  siteDir: string,
  origin: string,
  fetch: RawFetch,
  loaded: readonly (LoadedRequest | { url: string })[] = [],
  signal?: AbortSignal,
  clock?: LiveClock,
): Promise<string[]> {
  // A Set: three runs of a page load the same files, and one wrong file is one line.
  const found = new Set<string>();
  const paths = new Set<string>();
  /** The decoded sizes the runs got for each path. */
  const sizes = new Map<string, Set<number>>();
  const touch = (request: LoadedRequest | { url: string }): void => {
    const site = sitePath(request.url, origin);
    if (site === undefined) return;
    if ("refused" in site) {
      found.add(`lighthouse: ${safeUrl(site.url, siteDir)} ${site.refused}, so it cannot be this build's`);
      return;
    }
    paths.add(site.path);
    if (!("status" in request)) return;
    if (request.status !== 200) {
      found.add(
        `lighthouse: ${safeUrl(`${origin}${site.path}`, siteDir)} answered a run HTTP ${request.status}, not 200`,
      );
      return;
    }
    sizes.set(site.path, (sizes.get(site.path) ?? new Set()).add(request.size));
  };
  for (const page of LIGHTHOUSE_PAGES) {
    paths.add(page.path);
    let html: string;
    try {
      html = readFileSync(join(siteDir, `${page.path.slice(1)}.html`), "utf8");
    } catch {
      // The page's own check below names the missing file.
      continue;
    }
    for (const url of referencedUrls(html, `${origin}${page.path}`)) touch({ url });
  }
  for (const request of loaded) touch(request);
  /** A failed URL's line, with `again` when its file may only not have reached this edge yet. */
  interface Finding {
    line: string;
    again?: () => Promise<Finding | undefined>;
  }
  const ask = async (url: string, built: { file: string; sha256: string }): Promise<Finding | undefined> => {
    // An interrupted command must not go on probing the live site, nor read the probes it cut short as failures.
    signal?.throwIfAborted();
    const again = () => ask(url, built);
    try {
      const reply = await fetch(url, "br");
      if (reply.status !== 200) return { line: `lighthouse: ${url} answered HTTP ${reply.status}, not 200`, again };
      if (reply.sha256 !== built.sha256)
        return { line: `lighthouse: ${url} is not the built file ${built.file}`, again };
      return undefined;
    } catch (error) {
      signal?.throwIfAborted();
      return { line: `lighthouse: ${url} could not be fetched: ${redactUrls(message(error))}` };
    }
  };
  let findings: Finding[] = [...found].map((line) => ({ line }));
  const start = clock?.now() ?? 0;
  for (const path of paths) {
    const url = `${origin}${path}`;
    const built = builtDigest(siteDir, path, url);
    if ("problem" in built) {
      findings.push({ line: built.problem });
      continue;
    }
    for (const size of sizes.get(path) ?? []) {
      if (size !== built.size) {
        findings.push({
          line: `lighthouse: a run loaded ${url} as ${size} bytes, not the ${built.size} of the built file ${built.file}`,
        });
      }
    }
    const finding = await ask(url, built);
    if (finding !== undefined) findings.push(finding);
  }
  while (
    clock !== undefined &&
    findings.length > 0 &&
    findings.every((finding) => finding.again !== undefined) &&
    clock.now() - start + LIVE_RETRY_DELAY_MS < LIVE_FRESH_WINDOW_MS
  ) {
    await clock.sleep(LIVE_RETRY_DELAY_MS, signal);
    signal?.throwIfAborted();
    const left: Finding[] = [];
    for (const finding of findings) {
      const inWindow = clock.now() - start < LIVE_FRESH_WINDOW_MS;
      const now = inWindow && finding.again !== undefined ? await finding.again() : finding;
      if (now !== undefined) left.push(now);
    }
    findings = left;
  }
  return findings.map((finding) => printable(finding.line));
}

/**
 * Checks that every same-origin response a run received is a file of the built site at `siteDir`, byte for byte: the
 * SHA-256 of the body Chromium got in the run itself (`RunMetrics.bodies`) against its built file. A probe before or
 * after the runs shows only what the site answered then, and a same-sized body only that the length matched; a
 * drawing one coordinate digit off passes both. The URLs are every row of each run's `network-requests` table, every
 * URL the gate read from it (`loadedRequests`) and every response the run's bodies list; each same-origin one must
 * name a built file (`sitePath`, `builtFile`) and have at least one body in that run, every one of them hashed and
 * equal to the file's. A body Chromium no longer had, or a request with no body at all, fails: unverified is not
 * verified.
 *
 * The SEO score also reads what no body shows, so each run must have scored this build's there too: the robots.txt
 * Lighthouse fetched must have answered 200 with the built `robots.txt`, byte for byte (SHA-256), and each same-origin
 * document response must have carried the `X-Robots-Tag` the built `_headers` sends for its URL (`headerValues`, as
 * the Workers asset server applies the rules, every matching rule's value joined into one comma-separated line; no
 * header when no rule sets one), compared line by line as each line's comma-separated directives, in order: a `name:`
 * prefix scopes the directives after it to one crawler, and Lighthouse reads that prefix once per line, so neither the
 * order nor the lines can change and score the same.
 *
 * Every same-origin response's other headers are the build's too, a drawing's and a script's as much as a page's:
 * each one the built `_headers` sets on the response's URL (its security headers, its `Cache-Control`) must have
 * reached Chromium with exactly the value the rules give, so an edge that strips `Cross-Origin-Resource-Policy` from
 * an image, or rewrites any other, fails the result. A header the rules do not set on that URL is the server's own and
 * not checked; one the rules set that the gatherer does not record (`RECORDED_HEADERS`) fails, as it cannot be
 * checked. The local server (`wrangler dev`) applies `_headers` as the edge does, `Strict-Transport-Security`
 * included over http, so both modes check every one.
 *
 * Chromium may reach only `origin` (`chromeFlags`); a response from any other http(s) origin in a run's requests,
 * bodies or documents shows those rules did not hold, and fails. Runs in both modes: locally `siteDir` is the folder
 * the sealed build was copied from, or, for base's side of the paired loads, `siteDir` is the record of base's build
 * (`BuiltSite`). Returns one line per URL that fails; none when every one is this build's.
 */
export function receivedBodyProblems(siteDir: BuiltSite, origin: string, runs: readonly RunMetrics[]): string[] {
  const found = new Set<string>();
  const bare = bareUrl;
  const robots = builtDigest(siteDir, "/robots.txt", `${origin}/robots.txt`);
  // No `_headers` is no rules: the asset server then sends no X-Robots-Tag.
  const headers = headersOf(siteDir);
  const names = headerNames(headers).filter((name) => name !== "x-robots-tag" && RECORDED.has(name));
  for (const name of headerNames(headers).filter((name) => !RECORDED.has(name))) {
    found.add(
      `lighthouse: the built _headers sets ${headerName(name)}, which the gate does not record, so no run can show it arrived`,
    );
  }
  const outside = (url: string): boolean => {
    const parsed = URL.parse(url);
    return parsed !== null && (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.origin !== origin;
  };
  for (const run of runs) {
    // Lighthouse writes -1 for a request that got no response: one the egress rules refused.
    const answered = [
      ...run.loaded.filter((request) => request.status !== -1),
      ...run.bodies.filter((body) => !("error" in body)),
      ...run.documents,
    ];
    for (const { url } of answered) {
      if (outside(url)) {
        found.add(
          `lighthouse: a run got a response from ${safeUrl(url, siteDir)}, outside ${origin}, so Chromium's egress rules did not hold`,
        );
      }
    }
    if ("problem" in robots) found.add(robots.problem);
    else if (run.robotsTxt.status !== 200) {
      const answered = run.robotsTxt.status === null ? "no response" : `HTTP ${run.robotsTxt.status}`;
      found.add(`lighthouse: a run's SEO score read a robots.txt that answered ${answered}, not 200`);
    } else if (run.robotsTxt.sha256 !== robots.sha256) {
      found.add(`lighthouse: a run's SEO score read a robots.txt that is not the built file ${robots.file}`);
    }
    // A document response is in the run's bodies too; the two lists' lines for it are the same, so it counts once.
    for (const response of [...run.documents, ...run.bodies]) {
      const site = sitePath(response.url, origin);
      // A refused URL is reported below.
      if (site === undefined || "refused" in site) continue;
      const where = safeUrl(`${origin}${site.path}`, siteDir);
      for (const name of names) {
        const sent = headerValues(headers, response.url, name);
        if (sent.join(", ") === "") continue;
        const values = response.headers[name] ?? [];
        if (values.map(withoutOws).join(", ") !== sent.join(", ")) {
          found.add(
            `lighthouse: a run received ${where} ${headerMismatch(headerName(name), values, sent)}, so the result is not this build's`,
          );
        }
      }
    }
    for (const document of run.documents) {
      const site = sitePath(document.url, origin);
      if (site === undefined || "refused" in site) continue;
      const where = safeUrl(`${origin}${site.path}`, siteDir);
      const xRobotsTag = document.headers["x-robots-tag"] ?? [];
      // The asset server joins every matching rule's value into one field; Chromium's own field boundaries stay.
      const joined = headerValues(headers, document.url, "x-robots-tag").join(", ");
      const expected = joined === "" ? [] : [joined];
      if (directives(xRobotsTag) !== directives(expected)) {
        found.add(
          `lighthouse: a run received ${where} ${headerMismatch("X-Robots-Tag", xRobotsTag, expected)}, so its SEO score is not this build's`,
        );
      }
    }
    const bodies = new Map<string, ReceivedBody[]>();
    for (const body of run.bodies) bodies.set(bare(body.url), [...(bodies.get(bare(body.url)) ?? []), body]);
    const urls = new Set([...loadedRequests([run]).map((request) => request.url), ...run.bodies.map((b) => b.url)]);
    for (const url of new Set([...urls].map(bare))) {
      const site = sitePath(url, origin);
      if (site === undefined) continue;
      if ("refused" in site) {
        found.add(`lighthouse: ${safeUrl(site.url, siteDir)} ${site.refused}, so it cannot be this build's`);
        continue;
      }
      const built = builtDigest(siteDir, site.path, `${origin}${site.path}`);
      if ("problem" in built) {
        found.add(built.problem);
        continue;
      }
      const received = bodies.get(url) ?? [];
      if (received.length === 0) {
        found.add(
          `lighthouse: a run kept no response body for ${url}, so it cannot be verified as the built file ${built.file}`,
        );
      }
      for (const body of received) {
        if ("error" in body) {
          found.add(
            `lighthouse: a run's response body for ${url} could not be read (${redactUrls(body.error)}), so it cannot be verified as the built file ${built.file}`,
          );
        } else if (body.sha256 !== built.sha256) {
          found.add(`lighthouse: a run received ${url} with a body that is not the built file ${built.file}`);
        }
      }
    }
  }
  return [...found].map(printable);
}

/**
 * A header's lines, each as its comma-separated directives without the optional whitespace around them, in the order
 * sent, for comparing two sets of values. A line with no directive is left out.
 */
function directives(values: readonly string[]): string {
  return JSON.stringify(
    values
      .map((value) =>
        value
          .split(",")
          .map(withoutOws)
          .filter((directive) => directive !== "")
          .join(", "),
      )
      .filter((line) => line !== ""),
  );
}

/**
 * `value` without HTTP's optional whitespace (space and tab, RFC 9110 §5.6.3) at either end. `trim()` would also drop
 * a no-break space or a line separator, which a browser keeps as part of the value, so a changed header would pass.
 */
function withoutOws(value: string): string {
  return value.replace(/^[ \t]+|[ \t]+$/g, "");
}

/**
 * How a received header differs from the build's, by kind only: the received value is the measured site's to write,
 * may carry a token (a CSP `report-uri` query, say), and the line lands in public CI logs.
 */
function headerMismatch(name: string, received: readonly string[], sent: readonly string[]): string {
  if (received.length === 0) return `without the ${name} header the built _headers sends`;
  const article = /^[AEIOUX]/.test(name) ? "an" : "a";
  if (sent.length === 0) return `with ${article} ${name} header the built _headers does not send`;
  return `with ${article} ${name} value other than the built _headers sends`;
}

/** A lower-case header name as it is usually written: `strict-transport-security` as `Strict-Transport-Security`. */
function headerName(name: string): string {
  return name.replace(/(^|-)([a-z])/g, (_match, dash: string, letter: string) => `${dash}${letter.toUpperCase()}`);
}

/** The text of a built site's `_headers`, empty when it has none. */
function headersOf(site: BuiltSite): string {
  if (typeof site !== "string") return site.headers ?? "";
  const file = join(site, "_headers");
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

/** The built file a site path is served from, with its SHA-256 and (from a folder) size, or the line saying why there is none. */
function builtDigest(
  siteDir: BuiltSite,
  path: string,
  url: string,
): { file: string; size?: number; sha256: string } | { problem: string } {
  const resolved = builtFile(siteDir, path);
  if ("refused" in resolved) {
    return { problem: `lighthouse: ${safeUrl(url, siteDir)} ${resolved.refused}, so it cannot be this build's` };
  }
  // Named only when it is one of the gate's own paths: any other path the measured site chose (`safeUrl`).
  if (!hasFile(siteDir, resolved.file)) {
    const file = GATE_PATHS.has(path) ? ` (no ${resolved.file})` : "";
    return {
      problem: `lighthouse: ${safeUrl(url, siteDir)} is not a file of the built site${file}, so it cannot be this build's`,
    };
  }
  if (typeof siteDir !== "string") return { file: resolved.file, sha256: siteDir.files.get(resolved.file) as string };
  try {
    const bytes = readFileSync(join(siteDir, resolved.file));
    return { file: resolved.file, size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
  } catch (error) {
    // A file of the build, so its path is not the measured site's to choose.
    return { problem: `lighthouse: the built file ${resolved.file} could not be read (${message(error)})` };
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * `text` with every control character (C0, DEL, C1) and line or paragraph separator written as a `\uXXXX` escape,
 * and both GitHub Actions workflow command markers broken by one: `::` as `:\u003a` and `##[` as `#\u0023[`. A
 * diagnostic names URLs, decoded paths and error messages the measured site controls; a raw line break in one would
 * start a new log line, which GitHub Actions reads as a workflow command when it begins `::`, and the legacy
 * `##[error]` form is read wherever it stands in a line. Idempotent.
 */
export function printable(text: string): string {
  return text
    .replace(/[\p{Cc}\u2028\u2029]/gu, (c) => `\\u${(c.codePointAt(0) as number).toString(16).padStart(4, "0")}`)
    .replaceAll("::", ":\\u003a")
    .replaceAll("##[", "#\\u0023[");
}

/** The paths the gate itself asks for, which a diagnostic may always name. */
const GATE_PATHS: ReadonlySet<string> = new Set(["/", "/robots.txt", ...LIGHTHOUSE_PAGES.map((p) => p.path)]);

/** What a diagnostic writes in place of a path it may not name. */
export const WITHHELD_PATH = "/<path not in the sealed build>";

/**
 * A URL as a diagnostic may name it, `printable`: its origin, then its path only when that is one the gate asks for
 * (`GATE_PATHS`) or names a file of the built site at `siteDir` (`builtFile`), else `WITHHELD_PATH`. Credentials, the
 * query and the fragment are always dropped. The lines land in public CI logs, and any other path is the measured
 * site's to choose: a redirect target or a resource it names may carry a credential or a private identifier there. A
 * URL with no origin (`data:`) is only its scheme, and text that is not a URL is `<invalid url>`.
 */
export function safeUrl(raw: string, siteDir?: BuiltSite): string {
  const url = URL.parse(raw);
  if (url === null) return "<invalid url>";
  if (url.origin === "null") return printable(url.protocol);
  return printable(`${url.origin}${inBuild(url.pathname, siteDir) ? url.pathname : WITHHELD_PATH}`);
}

function inBuild(path: string, siteDir: BuiltSite | undefined): boolean {
  if (GATE_PATHS.has(path)) return true;
  if (siteDir === undefined) return false;
  const resolved = builtFile(siteDir, path);
  return "file" in resolved && hasFile(siteDir, resolved.file);
}

/**
 * `text` with every URL in it cut down by `safeUrl` (no built site to check against, so only the gate's own paths are
 * named): from `scheme://` to the next whitespace, whatever stands between (a quote or a bracket would otherwise end
 * it before a query it hides), and `<invalid url>` when that does not parse.
 */
export function redactUrls(text: string): string {
  return text.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, (url) => safeUrl(url));
}

/**
 * The last `count` non-blank lines of `log`, each with its URLs cut down (`redactUrls`) and `printable`: all the
 * command shows of Lighthouse CI's own output outside CI, which names URLs and messages the measured site controls.
 * The whole log stays in the reports folder.
 */
export function logTail(log: string, count: number): string[] {
  return log
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .slice(-count)
    .map((line) => printable(redactUrls(line)));
}

/** How many of Lighthouse CI's last log lines a failed collect shows, outside CI. */
const LOG_TAIL_LINES = 20;

/**
 * What a failed `lhci collect` prints of its log (`log`, the whole of `lhci.log`): in CI (`CI` or `GITHUB_ACTIONS` is
 * `true`), where the log is public and a line the measured site wrote could carry what URL cutting misses, none of
 * it, only where it is kept; elsewhere its last `LOG_TAIL_LINES` lines (`logTail`).
 */
export function collectFailureLines(log: string, env: Readonly<Record<string, string | undefined>>): string[] {
  if (env.CI === "true" || env.GITHUB_ACTIONS === "true") {
    return [
      "lighthouse: Lighthouse CI's output is not printed in CI, as it names URLs the measured site controls; it stays in lhci.log in the reports folder",
    ];
  }
  return logTail(log, LOG_TAIL_LINES).map((line) => `lhci: ${line}`);
}

/** The Lighthouse config every run uses (`lighthouse-config.ts`). */
export const LIGHTHOUSE_CONFIG = fileURLToPath(new URL("./lighthouse-config.ts", import.meta.url));

/**
 * `lhci collect`'s arguments: `count` runs (`LIGHTHOUSE_RUNS` unless given) of each of `pages` (all of them) at `base`, each Lighthouse run with
 * `LIGHTHOUSE_CONFIG` (only the gate's categories, and the response bodies hashed) and error reporting off, then
 * `flags`. Lighthouse reads its CLI flag before any config and, when the flag is unset, uses a Sentry opt-in saved on
 * the machine. `--no-settings.…` is how Lighthouse CI passes it as `false`: `--settings.enableErrorReporting=false`
 * arrives as the string "false", which Lighthouse reads as on.
 *
 * `--no-lighthouserc` stops Lighthouse CI 0.16 loading a `lighthouserc` file it finds in its working folder
 * (`hasOptedOutOfRcDetection` in `@lhci/utils/src/lighthouserc.js`): its settings would be merged with these and could
 * replace the Chromium flags or the config, or switch the runs to PageSpeed Insights, which sends the URL to Google.
 * `lhciEnv` keeps the `LHCI_*` variables, which do the same, from reaching it.
 */
export function collectArgs(
  base: string,
  flags: readonly string[],
  pages: readonly LighthousePage[] = LIGHTHOUSE_PAGES,
  count = LIGHTHOUSE_RUNS,
): string[] {
  return [
    "collect",
    "--no-lighthouserc",
    `--numberOfRuns=${count}`,
    ...pages.map((page) => `--url=${base}${page.path}`),
    `--settings.configPath=${LIGHTHOUSE_CONFIG}`,
    "--no-settings.enableErrorReporting",
    ...flags,
  ];
}

/** Variables `lhciEnv` passes on by exact name. */
const LHCI_ENV_NAMES: ReadonlySet<string> = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "TEMP",
  "TMP",
  "LANG",
  "LANGUAGE",
  "TZ",
  "DISPLAY",
  "WAYLAND_DISPLAY",
  "DBUS_SESSION_BUS_ADDRESS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "NODE_EXTRA_CA_CERTS",
  "NO_COLOR",
  "CI",
]);

/**
 * The environment Lighthouse CI runs with: `CHROME_PATH` set to `chromePath`, and of `env` only what Node, Chromium and
 * Lighthouse need to start on macOS and on an Ubuntu runner (`LHCI_ENV_NAMES`, and the `LC_*` and `XDG_*` locale and
 * user-folder variables). Lighthouse CI 0.16 reads every `LHCI_*` variable as an option (yargs `.env("LHCI")`) and
 * merges the `collect` ones (`LHCI_COLLECT__…`) over its arguments, so one inherited from another project could change
 * the Chromium flags or the config, select PageSpeed Insights, or name a `lighthouserc` (`LHCI_CONFIG`); it passes its
 * whole environment on to each Lighthouse and its Chromium. So everything else is dropped: `NODE_OPTIONS` (code loaded
 * into each Node process), `LIGHTHOUSE_CHROMIUM_PATH` (another Chromium), `HEADLESS`, `DEBUG`, the proxy variables, and
 * the `LHCITEST_*` switches that replace a run's result with a canned one.
 */
export function lhciEnv(env: Readonly<Record<string, string | undefined>>, chromePath: string): Record<string, string> {
  const kept = Object.entries(env).filter(
    (entry): entry is [string, string] =>
      entry[1] !== undefined && (LHCI_ENV_NAMES.has(entry[0]) || /^(?:LC|XDG)_[A-Z_]+$/.test(entry[0])),
  );
  return { ...Object.fromEntries(kept), CHROME_PATH: chromePath };
}

/** The proxy Chromium sends every request to but the measured origin's: `.invalid` never resolves, so each fails. */
const EGRESS_BLOCKED_PROXY = "http://egress-blocked.invalid";
/** A host name or IPv4 address as `URL` writes one: letters, digits and inner hyphens, in dot-separated labels. */
const PLAIN_HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * Lighthouse CI's extra Chromium flags, as one `--settings.chromeFlags` string: Lighthouse CI appends its own flag to
 * it, and Lighthouse splits it as a shell would, a quoted value kept whole.
 *
 * Chromium may reach only `base`, the measured origin, so no redirect or subresource the measured site names can
 * make a run send a request anywhere else; each such request fails inside Chromium before it is sent:
 * - `--host-resolver-rules` resolves no host name but the origin's, so no other name is even looked up;
 * - `--proxy-server` sends every request to a proxy that does not exist, and `--proxy-bypass-list` lets only the
 *   origin's scheme, host and port go direct. That catches what the resolver rules cannot: another port or scheme on
 *   the same host. `<-loopback>` drops Chromium's own exception for loopback addresses, so the local server's other
 *   ports are refused too;
 * - `--force-webrtc-ip-handling-policy=disable_non_proxied_udp` keeps WebRTC to the proxy too: without it a page's
 *   peer connection sends UDP (STUN) to any address it names, past both rules above;
 * - `--disable-quic` keeps every request on TCP: an `Alt-Svc` header the origin sends would otherwise have Chromium
 *   open HTTP/3 (QUIC, over UDP) to another port it names, which the proxy rules do not cover.
 * - `--disable-blink-features=SharedWorker` removes `SharedWorker` from every frame in every renderer, so the page
 *   cannot start a shared worker: Lighthouse instruments none, so its downloads would pass the byte caps
 *   (`WITHOUT_WORKERS` in `lighthouse-config.ts` removes the service worker APIs).
 * `base` must be an http(s) origin whose host is a plain name or IPv4 address, or this throws: the host is written
 * into the rules, where a comma, a quote or a `*` would change what they allow.
 *
 * Chromium's sandbox stays on everywhere, a Linux workstation included, except on a GitHub-hosted Linux runner:
 * Ubuntu 24.04's AppArmor restricts unprivileged user namespaces there, so the sandbox cannot start, and that runner
 * is a disposable VM that loads only this site's own pages. `GITHUB_ACTIONS` alone is also set on a self-hosted
 * runner, which is someone's machine, so `RUNNER_ENVIRONMENT` must say `github-hosted` as well.
 */
export function chromeFlags(
  platform: string,
  env: Readonly<Record<string, string | undefined>>,
  base: string,
): string[] {
  const url = URL.parse(base);
  if (
    url === null ||
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    url.username !== "" ||
    url.password !== "" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    !PLAIN_HOST.test(url.hostname)
  ) {
    throw new Error("lighthouse: the measured origin cannot be written into Chromium's egress rules");
  }
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  const sandboxOff =
    platform === "linux" && env.GITHUB_ACTIONS === "true" && env.RUNNER_ENVIRONMENT === "github-hosted";
  const flags = [
    ...(sandboxOff ? ["--no-sandbox"] : []),
    `--host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE ${url.hostname}"`,
    `--proxy-server=${EGRESS_BLOCKED_PROXY}`,
    `--proxy-bypass-list="<-loopback>;${url.protocol}//${url.hostname}:${port}"`,
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--disable-quic",
    "--disable-blink-features=SharedWorker",
  ];
  return [`--settings.chromeFlags=${flags.join(" ")}`];
}

/**
 * One readiness probe of the local server: whether `url` answers 200 itself. A redirect is refused, never followed:
 * this request runs in the command, outside Chromium's egress rules, and in the moment between the port check and the
 * server binding the port, another listener could take it.
 */
export async function answersOk(url: string, signal: AbortSignal): Promise<boolean> {
  const response = await fetch(url, { redirect: "error", signal });
  await response.body?.cancel();
  return response.status === 200;
}

/** What `waitForOk` needs from the outside, injected so a test can run its clock. */
export interface WaitDeps {
  now: () => number;
  /** Whether `url` answered 200 within `timeoutMs`; a rejection counts as not yet. */
  probe: (url: string, timeoutMs: number) => Promise<boolean>;
  sleep: (ms: number) => Promise<void>;
  /** Throws when the wait must end at once: an interrupt, or the local server exiting. */
  check: () => void;
}

/** The longest one probe of `waitForOk` may take, and the pause between probes. */
const PROBE_TIMEOUT_MS = 5000;
const PROBE_PAUSE_MS = 1000;

/**
 * Waits until `url` answers 200, for at most `seconds` in all: each probe and each pause is cut to the time left,
 * so a server that accepts connections but never answers cannot stretch the wait to a multiple of the limit.
 */
export async function waitForOk(url: string, seconds: number, deps: WaitDeps): Promise<boolean> {
  const deadline = deps.now() + seconds * 1000;
  for (;;) {
    deps.check();
    const remaining = deadline - deps.now();
    if (remaining <= 0) return false;
    try {
      if (await deps.probe(url, Math.min(PROBE_TIMEOUT_MS, remaining))) return true;
    } catch {
      // Not listening yet, or no answer within the probe's time.
    }
    deps.check();
    const left = deadline - deps.now();
    if (left <= 0) return false;
    await deps.sleep(Math.min(PROBE_PAUSE_MS, left));
  }
}

/** Whether `port` on 127.0.0.1 can be bound now, tried by binding it and letting it go. */
export function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

/** How long an interrupted Lighthouse CI or server has to end by itself before what is left of it is killed. */
export const GRACE_MS = 10_000;

/** A checkout's `e2e/serve.ts`, running as its own process group. */
export interface LocalServer {
  readonly origin: string;
  readonly group: GroupProcess;
  /** Resolves with how the server ended (exit code, signal or start error); never rejects. */
  readonly ended: Promise<string>;
  /** Throws once the server has ended. */
  check(): void;
}

/**
 * Starts `checkout`'s own `e2e/serve.ts` on `port`, with the checkout as its working folder: Bun reads its settings
 * from there, so base's server must not start in the pull request's.
 */
export function startServer(checkout: string, port: number): LocalServer {
  const group = spawnGroup("bun", [join(checkout, "e2e", "serve.ts"), String(port)], {
    cwd: checkout,
    stdio: ["ignore", "ignore", "inherit"],
  });
  let how: string | undefined;
  const ended = group.exited.then(String, message).then((end) => {
    how = end;
    return end;
  });
  const check = (): void => {
    if (how !== undefined) throw new Error(`the local server exited (${how})`);
  };
  return { origin: `http://127.0.0.1:${port}`, group, ended, check };
}

/** How long a local server may take to first answer a page, in all. */
const ANSWER_SECONDS = 60;

/** Waits up to `seconds` in all for `server` to answer `path` with 200 itself; throws at once when it ends or `signal` aborts. */
export async function waitForServer(
  server: LocalServer,
  path: string,
  signal: AbortSignal,
  seconds = ANSWER_SECONDS,
): Promise<void> {
  const url = `${server.origin}${path}`;
  const answered = await waitForOk(url, seconds, {
    now: Date.now,
    probe: (target, timeoutMs) => answersOk(target, AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])),
    sleep: async (ms) => {
      // An abort ends the pause; `check` then says why.
      await Promise.race([sleep(ms, undefined, { signal }).catch(() => {}), server.ended]);
    },
    check: () => {
      signal.throwIfAborted();
      server.check();
    },
  });
  if (!answered) throw new Error(`${url} did not answer within ${seconds} s`);
}

/**
 * Stops every server in `servers` and empties the list: each whole group is interrupted, then what is left after
 * `graceMs` is killed. False when any had to be killed.
 */
export async function stopServers(servers: LocalServer[], graceMs = GRACE_MS): Promise<boolean> {
  const stopping = servers.splice(0);
  const settled = await Promise.allSettled(
    stopping.map(async ({ group }) => {
      group.interrupt();
      return group.settle(graceMs);
    }),
  );
  return settled.every((result) => result.status === "fulfilled" && result.value);
}

/** One `lhci collect`. */
export interface Collect {
  lhci: string;
  args: readonly string[];
  env: Record<string, string>;
  /** An existing folder of this collect's own: its log and its reports go here. */
  folder: string;
  signal: AbortSignal;
  /** The servers it measures; one that ends fails the collect at once. */
  servers: readonly LocalServer[];
  deadlineMs?: number | undefined;
  graceMs?: number | undefined;
  /** Prints a diagnostic line. */
  say: (line: string) => void;
}

/**
 * Runs Lighthouse CI once and reads its reports (`runsByPage`). An abort, a server that ends or the deadline
 * interrupts its whole group, waits for it to end (`GRACE_MS`, then SIGKILL) and throws, as does any exit but 0:
 * nothing is retried.
 */
export async function collectRuns(collect: Collect): Promise<Map<string, RunMetrics[]>> {
  const { signal, folder, servers, deadlineMs, graceMs = GRACE_MS } = collect;
  // A signal that came before this found no collector to stop: it must not start one now.
  signal.throwIfAborted();
  const logPath = join(folder, "lhci.log");
  const log = openSync(logPath, "w");
  let group: GroupProcess;
  try {
    group = spawnGroup(collect.lhci, collect.args, {
      cwd: folder,
      env: collect.env,
      stdio: ["ignore", log, log],
    });
  } finally {
    closeSync(log);
  }
  let timer: NodeJS.Timeout | undefined;
  let onAbort = (): void => {};
  const cut = new Promise<{ why: string }>((resolve) => {
    onAbort = () => resolve({ why: message(signal.reason) });
    signal.addEventListener("abort", onAbort, { once: true });
    if (deadlineMs !== undefined) {
      timer = setTimeout(() => resolve({ why: `lhci collect took longer than ${deadlineMs / 1000} s` }), deadlineMs);
    }
    for (const server of servers) {
      void server.ended.then((how) => resolve({ why: `the local server exited (${how}) during the runs` }));
    }
  });
  try {
    const end = await Promise.race([group.exited, cut]);
    if (typeof end === "object") {
      group.interrupt();
      const alone = await group.settle(graceMs);
      throw new Error(
        alone ? end.why : `${end.why}; Lighthouse CI's processes were still running ${graceMs / 1000} s later; killed`,
      );
    }
    if (end !== 0) {
      for (const line of collectFailureLines(readFileSync(logPath, "utf8"), process.env)) collect.say(line);
      throw new Error(`lhci collect exited with ${end}`);
    }
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onAbort);
  }
  // A server that died during the runs leaves reports of error pages; refuse them.
  for (const server of servers) server.check();
  const results = join(folder, ".lighthouseci");
  return runsByPage(
    readdirSync(results)
      .filter((file) => /^lhr-.*\.json$/.test(file))
      .map((name) => ({ name, lhr: JSON.parse(readFileSync(join(results, name), "utf8")) as unknown })),
  );
}

/** The two sides of a pair: the pull request's base commit, and the pull request. */
export type Side = "base" | "pull request";
const SIDES: readonly [Side, Side] = ["base", "pull request"];

/** The most pairs of loads one page gets. */
export const MAX_PAIRS = 15;
/** The ports the two servers share out by chance; each also takes the port 1000 above for its inspector. */
export const PAIR_PORTS: readonly [number, number] = [8828, 8829];
/** How long the stage 1 collect may take when paired loads can follow, as the step's own limit is then far longer. */
export const STAGE_1_DEADLINE_MS = 9 * 60_000;
/** How long one load of a pair may take. */
export const LOAD_DEADLINE_MS = 60_000;
/** How long the paired stage waits for its ports after the stage 1 server has stopped. */
const PORTS_WAIT_MS = 10_000;

/** How one budget's pairs went so far: pairs in which the pull request was slower, faster, or exactly as fast. */
export interface PairCount {
  slower: number;
  faster: number;
  tied: number;
}

/**
 * Whether the pairs confirm the pull request is slower: a one-sided sign test with ties ignored, at least 8 untied
 * pairs, and the pull request faster in at most 0 of 8-11, 1 of 12-14 or 2 of 15 of them. With no real difference and
 * equally fast servers, chance confirms at most 1 budget in 256.
 */
export function confirmsSlower({ slower, faster }: Pick<PairCount, "slower" | "faster">): boolean {
  const untied = slower + faster;
  if (untied < 8) return false;
  return faster <= (untied < 12 ? 0 : untied < 15 ? 1 : 2);
}

/** The verdict all `MAX_PAIRS` pairs would give, once no outcome of the pairs still to come can change it. */
export function settledVerdict({ slower, faster, tied }: PairCount): "slower" | "not slower" | undefined {
  const left = MAX_PAIRS - slower - faster - tied;
  const ends = new Set<boolean>();
  for (let s = 0; s <= left; s++) {
    for (let f = 0; s + f <= left; f++) ends.add(confirmsSlower({ slower: slower + s, faster: faster + f }));
  }
  if (ends.size > 1) return undefined;
  return ends.has(true) ? "slower" : "not slower";
}

/** A page whose missed speed budgets paired loads decide. */
export interface PairTarget {
  page: LighthousePage;
  speedMisses: readonly SpeedMiss[];
}

/** What the pairs said about one page; a budget without a verdict was still open when another was confirmed slower. */
export interface PairedPage {
  page: LighthousePage;
  budgets: { miss: SpeedMiss; count: PairCount; verdict: ReturnType<typeof settledVerdict> }[];
}

/**
 * Loads `target`'s page in pairs, `coin` picking the side that goes first, until one budget is confirmed slower or
 * every budget no longer can be: the same verdict as `MAX_PAIRS` pairs, sooner. A load that throws ends it.
 */
export async function comparePage(
  { page, speedMisses }: PairTarget,
  load: (side: Side, pair: number) => Promise<RunMetrics>,
  coin: () => number,
  say: (line: string) => void,
): Promise<PairedPage> {
  const counts = speedMisses.map((): PairCount => ({ slower: 0, faster: 0, tied: 0 }));
  for (let pair = 1; ; pair++) {
    const started = Date.now();
    const baseFirst = coin() === 0;
    const early = await load(baseFirst ? "base" : "pull request", pair);
    const late = await load(baseFirst ? "pull request" : "base", pair);
    const [base, head] = baseFirst ? [early, late] : [late, early];
    const readings = speedMisses.map((miss, i) => {
      const [was, is] = [miss.value(base), miss.value(head)];
      const outcome = is > was ? "slower" : is < was ? "faster" : "tied";
      (counts[i] as PairCount)[outcome]++;
      return `${miss.metric} ${miss.format(is)}, base ${miss.format(was)} (${outcome})`;
    });
    const seconds = Math.round((Date.now() - started) / 1000);
    say(
      `lighthouse: ${page.name} pair ${pair}, ${baseFirst ? "base" : "pull request"} first, ${seconds} s: ${readings.join("; ")}`,
    );
    const verdicts = counts.map(settledVerdict);
    if (verdicts.includes("slower") || verdicts.every((verdict) => verdict === "not slower")) {
      return {
        page,
        budgets: speedMisses.map((miss, i) => ({ miss, count: counts[i] as PairCount, verdict: verdicts[i] })),
      };
    }
  }
}

/** The lines for one page's pairs: a failure for a budget confirmed slower, a warning for one not, else "not decided". */
export function pairedLines({ page, budgets }: PairedPage): {
  failures: string[];
  warnings: string[];
  undecided: string[];
} {
  const lines = { failures: [] as string[], warnings: [] as string[], undecided: [] as string[] };
  for (const { miss, count, verdict } of budgets) {
    const about = `${page.name} (${page.path}) ${miss.reading}`;
    const pairs = `slower than base in ${count.slower} of ${count.slower + count.faster} untied pairs (${count.faster} faster, ${count.tied} tied)`;
    if (verdict === "slower") lines.failures.push(printable(`lighthouse: FAIL ${about}; confirmed ${pairs}`));
    else if (verdict === "not slower") {
      const label = WARN_REASON_LABELS["paired-with-base"];
      lines.warnings.push(printable(`lighthouse: WARN ${about}; ${pairs}; warning only: ${label}`));
    } else {
      lines.undecided.push(
        printable(`lighthouse: not decided ${about}; ${pairs} when another budget was confirmed slower`),
      );
    }
  }
  return lines;
}

/** Why `checkout` cannot serve base, if it cannot; never names the folder. */
function baseDirProblem(checkout: string): string | undefined {
  if (!statSync(checkout, { throwIfNoEntry: false })?.isDirectory()) return "its checkout is not a folder";
  return isFile(join(checkout, "e2e", "serve.ts")) ? undefined : "its checkout has no e2e/serve.ts";
}

/**
 * The pages whose missed speed budgets go to paired loads, with a log line when some miss could have but does not.
 * None do unless every failure of every page is such a miss on a `pairable` page (`speedBudgetMode`): paired loads
 * cannot clear any other failure, so the job has failed already. Nor when base's checkout cannot be served.
 */
export function pairingPlan<
  T extends { pairable?: true | undefined; failures: readonly string[]; speedMisses: readonly SpeedMiss[] },
>(pages: readonly T[], baseDir: string | undefined): { targets: readonly T[]; note?: string } {
  const targets = pages.filter((page) => page.pairable && page.speedMisses.length > 0);
  if (targets.length === 0 || baseDir === undefined) return { targets: [] };
  if (pages.some((page) => page.failures.length > (page.pairable ? page.speedMisses.length : 0))) {
    return { targets: [], note: "no paired loads: another check failed, which they cannot clear" };
  }
  const problem = baseDirProblem(baseDir);
  return problem === undefined
    ? { targets }
    : {
        targets: [],
        note: `no paired loads: base cannot be served (${problem}); the missed speed budgets fail as today`,
      };
}

/** What `runPairedStage` needs; the ports, limits and coin are the gate's own unless a test sets them. */
export interface PairedStage {
  targets: readonly PairTarget[];
  /** Each side's checkout, the site its responses are checked against, and the record of its files. */
  sides: Readonly<Record<Side, { checkout: string; built: BuiltSite; snapshot: SiteSnapshot }>>;
  /** The running servers: the stage 1 one on entry, then this stage's two, which the caller stops. */
  servers: LocalServer[];
  lhci: string;
  env: Record<string, string>;
  work: string;
  signal: AbortSignal;
  say: (line: string) => void;
  ports?: readonly [number, number];
  portsWaitMs?: number;
  answerSeconds?: number;
  deadlineMs?: number;
  graceMs?: number;
  coin?: () => number;
}

/**
 * Stage 2 (docs/adr/amendments/0017-speed-budgets-paired.md): decides each target's missed speed budgets by loading
 * the page from base and from the pull request in pairs on this machine. The stage 1 server is stopped first and both
 * sides get a fresh one, on ports and in an order left to chance, so neither side is the warmer. Every target runs,
 * whatever the one before it showed. Each load has its own folder and deadline, and must leave one whole record of
 * its own side's build (`receivedBodyProblems`, `requireWholeRecord`). Anything else throws: no load is retried or
 * left out, as that would let the noise being measured choose the sample.
 */
export async function runPairedStage(stage: PairedStage): Promise<PairedPage[]> {
  const { targets, sides, servers, signal, work, say, graceMs = GRACE_MS } = stage;
  const { ports = PAIR_PORTS, portsWaitMs = PORTS_WAIT_MS, deadlineMs = LOAD_DEADLINE_MS } = stage;
  const coin = stage.coin ?? (() => randomInt(0, 2));
  const shuffled = <T>([a, b]: readonly [T, T]): [T, T] => (coin() === 0 ? [a, b] : [b, a]);

  if (!(await stopServers(servers, graceMs))) {
    throw new Error(`the stage 1 server did not stop within ${graceMs / 1000} s`);
  }
  const needed = ports.flatMap((port) => [port, port + 1000]);
  for (const deadline = Date.now() + portsWaitMs; ; await sleep(Math.min(250, portsWaitMs))) {
    signal.throwIfAborted();
    const free = await Promise.all(needed.map(portIsFree));
    if (free.every(Boolean)) break;
    if (Date.now() >= deadline) {
      throw new Error(`127.0.0.1:${needed[free.indexOf(false)]} is in use, so the paired loads cannot be served`);
    }
  }
  signal.throwIfAborted();
  const [basePort, headPort] = shuffled(ports);
  const serving = {} as Record<Side, LocalServer>;
  for (const side of shuffled(SIDES)) {
    serving[side] = startServer(sides[side].checkout, side === "base" ? basePort : headPort);
    servers.push(serving[side]);
  }
  for (const side of shuffled(SIDES)) {
    for (const { page } of targets) await waitForServer(serving[side], page.path, signal, stage.answerSeconds);
  }

  const load = async (page: LighthousePage, side: Side, pair: number): Promise<RunMetrics> => {
    const { origin } = serving[side];
    const { built, snapshot } = sides[side];
    // Not recursive, so a folder that already holds a load is refused rather than read twice.
    const folder = join(work, `pair-${LIGHTHOUSE_PAGES.indexOf(page) + 1}-${pair}-${side === "base" ? "base" : "pr"}`);
    mkdirSync(folder);
    const args = collectArgs(origin, chromeFlags(process.platform, process.env, origin), [page], 1);
    const { lhci, env } = stage;
    const runs = await collectRuns({ lhci, args, env, folder, signal, servers, deadlineMs, graceMs, say });
    const all = [...runs.values()].flat();
    const [run] = runs.get(new URL(page.path, origin).href) ?? [];
    if (run === undefined || all.length !== 1) {
      throw new Error(`a paired load of ${page.path} left ${all.length} report(s), not one of that page`);
    }
    const problems = receivedBodyProblems(built, origin, [run]);
    try {
      requireWholeRecord(page, [run], origin, snapshot);
    } catch (error) {
      problems.push(printable(`lighthouse: ${message(error)}`));
    }
    for (const problem of problems) say(problem);
    if (problems.length > 0) throw new Error(`a paired load of ${page.path} is not a whole load of the ${side} build`);
    return run;
  };
  const results: PairedPage[] = [];
  for (const target of targets) {
    results.push(await comparePage(target, (side, pair) => load(target.page, side, pair), coin, say));
  }
  return results;
}

/** The command's last line: how many checks failed or warned, and every reason the warnings had. */
export function summaryText(failures: number, warnings: number, reasons: Iterable<WarnReason>): string {
  if (failures > 0) {
    return `${failures} check(s) failed${warnings > 0 ? ` (${warnings} speed-budget warning(s))` : ""}`;
  }
  if (warnings === 0) return "every check passed";
  const labels = [...new Set(reasons)].map((reason) => WARN_REASON_LABELS[reason]);
  return `passed with ${warnings} speed-budget warning(s) (${labels.join("; ")})`;
}

/**
 * Ends the command: stops every server, then removes the reports in `work` after a pass and keeps them otherwise.
 * Returns the exit code: 130 or 143 when interrupted, else `status`, or 1 when a server had to be killed. Reports that
 * cannot be removed are only said so; they change nothing that was measured.
 */
export async function tearDown(end: {
  servers: LocalServer[];
  work: string;
  status: number;
  /** Read after the servers have stopped: a signal may come while they do. */
  interrupted: () => NodeJS.Signals | undefined;
  say: (line: string) => void;
  remove?: (folder: string) => void;
  graceMs?: number;
}): Promise<number> {
  const { servers, work, interrupted, say, graceMs = GRACE_MS } = end;
  const remove = end.remove ?? ((folder: string) => rmSync(folder, { recursive: true, force: true }));
  let status = end.status;
  if (!(await stopServers(servers, graceMs))) {
    say(`lighthouse: a local server was still running ${graceMs / 1000} s after it was told to stop; killed`);
    status ||= 1;
  }
  if (status === 0 && interrupted() === undefined) {
    try {
      remove(work);
    } catch (error) {
      say(printable(`lighthouse: the reports in ${work} could not be removed (${message(error)})`));
    }
  } else say(`lighthouse: reports kept in ${work}`);
  const signal = interrupted();
  return signal === "SIGINT" ? 130 : signal === "SIGTERM" ? 143 : status;
}
