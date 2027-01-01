import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FABRIC_PAGES } from "../../deploy/src/fabric-pages.ts";
import { headerNames, headerValues } from "../../deploy/src/headers.ts";
import type { Photo } from "../../pipeline/src/photos.ts";
import type {
  FileEdge,
  NavigationDiagnostics,
  ReceivedBody,
  ReceivedDocument,
  ReceivedHeaders,
  ReceivedRobotsTxt,
} from "./lighthouse-audit.ts";
import {
  GATE_CATEGORIES,
  RECORDED_HEADERS,
  RESPONSE_BODIES_AUDIT,
  readFileEdges,
  readNavigationDiagnostics,
  SPECULATION_RULES_PATH,
  utcTimestamp,
} from "./lighthouse-audit.ts";
import type { LiveClock, RawFetch } from "./live-size.ts";
import {
  IncompleteResponseError,
  LateReplyError,
  LIVE_CONCURRENCY,
  LIVE_FRESH_WINDOW_MS,
  LIVE_REQUEST_TIMEOUT_MS,
  LIVE_RETRY_DELAY_MS,
} from "./live-size.ts";
import type { SiteSnapshot, WarnReason } from "./site-fingerprint.ts";
import {
  isDrawingVersion,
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
 * Budgets, as ADR-0017 (amended by ADR-0050 and docs/adr/amendments/0017-content-blocking-time.md, and read by
 * ADR-0051) and the architecture doc's quality-gate row state them:
 * - Accessibility, Best Practices and SEO 100; Performance 95 or more (architecture doc, "Quality gates").
 * - Server response under 100 ms in Lighthouse (architecture doc, "Time to first byte"; kept by ADR-0017). The live
 *   check alone judges it on all three runs: at least two cached by Cloudflare (`cf-cache-status: HIT`) and at least two
 *   under 500 ms, warning on one stall or fewer than two under 100 ms (`judgeLiveServerResponse`,
 *   docs/adr/amendments/0017-live-server-response-stalls.md).
 * - CLS 0 in the lab on every template.
 * - Total blocking time at 4x CPU: under 50 ms on content pages and on the listing. The live check alone judges it on
 *   the middle value of the three runs (docs/adr/amendments/0017-live-blocking-middle.md).
 * - LCP minus TTFB: under 100 ms on text-led pages, under 300 ms on image-led pages. The documents set LCP itself
 *   only as a field figure (p75 under 1.0 s), so the lab asserts this difference instead (see `readRun`).
 * - Requests before LCP: 2 or fewer on text-led pages (the page and the font) and 3 or fewer on image-led pages (the
 *   page, the font and the LCP image), and no other kind of request (ADR-0050, amended 1 Dec 2026; ADR-0051, D-4,
 *   30 Nov 2026).
 *
 * With a `WarnReason`, two of them warn instead of failing: LCP minus TTFB on text-led pages and blocking time on
 * content pages (docs/adr/amendments/0017-two-speed-budgets-warn.md); the listing's blocking time always fails.
 *
 * On the live photo bag, LCP minus TTFB still fails at 300 ms (docs/adr/amendments/0017-gallery-photos.md).
 *
 * On pull requests and pushes to `main` (`--one-run`), each page runs once and every budget but LCP minus TTFB and
 * total blocking time is judged on that run; those two are the trace-based speed check's
 * (docs/adr/amendments/0017-speed-check.md), so Performance is scored there without its blocking-time part
 * (docs/adr/amendments/0017-one-run-score.md). The live check keeps three runs, both budgets and the full score.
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
  photoBag?: boolean;
  listing: boolean;
}

/** One representative page from each site surface. */
export const LIGHTHOUSE_PAGES: readonly LighthousePage[] = [
  { name: "home", path: "/", lead: "text", listing: false },
  { name: "learn", path: "/learn", lead: "text", listing: false },
  { name: "backpacks", path: "/backpacks", lead: "text", listing: true },
  ...FABRIC_PAGES.map(
    ({ id, name }): LighthousePage => ({
      name: `${name} filter`,
      path: `/backpacks/${id}`,
      lead: "text",
      listing: true,
    }),
  ),
  { name: "directory", path: "/bags", lead: "text", listing: true },
  { name: "bag page", path: "/bags/evergoods-civic-travel-bag-26l", lead: "text", listing: false },
  { name: "fabric note", path: "/fabrics/ultra", lead: "text", listing: false },
];

/**
 * The pages a run measures: `LIGHTHOUSE_PAGES`, the journal `post` when the built site has one and, on the live site,
 * the first bag page with photos, when there is one and it is not among them. Only there: a build served locally has
 * none of the photos its pages name.
 */
export function pagesToMeasure(
  live: boolean,
  photos: readonly Photo[],
  post?: string,
  siteDir?: string,
): readonly LighthousePage[] {
  const fixed: LighthousePage[] =
    post === undefined
      ? [...LIGHTHOUSE_PAGES]
      : [...LIGHTHOUSE_PAGES, { name: "journal post", path: post, lead: "text", listing: false }];
  for (const name of ["slings", "pouches", "totes", "duffels", "messengers"])
    if (siteDir && existsSync(join(siteDir, `${name}.html`)))
      fixed.push({ name, path: `/${name}`, lead: "text", listing: true });
  const path = `/bags/${photos[0]?.bag}`;
  if (!live || photos.length === 0) return fixed;
  if (fixed.some((page) => page.path === path)) {
    return fixed.map((page) => (page.path === path ? { ...page, photoBag: true } : page));
  }
  return [...fixed, { name: "bag page with photos", path, lead: "text", photoBag: true, listing: false }];
}

/** The first post by address in the site built at `siteDir`, or undefined when it has none. */
export function journalPost(siteDir: string): string | undefined {
  const folder = join(siteDir, "journal");
  if (!existsSync(folder)) return undefined;
  const [first] = readdirSync(folder).sort();
  return first && `/journal/${first.replace(/\.html$/, "")}`;
}

export interface LighthouseShard {
  index: number;
  total: number;
}

/**
 * Splits `pages` round-robin across `shard.total` legs (`1`-based `shard.index`) so every page is measured once
 * across all legs. Throws on invalid bounds or when a shard would measure zero pages.
 */
export function shardPages(pages: readonly LighthousePage[], shard: LighthouseShard): readonly LighthousePage[] {
  const { index, total } = shard;
  if (!Number.isInteger(index) || !Number.isInteger(total) || index < 1 || total < 1 || index > total) {
    throw new Error(`lighthouse: invalid shard ${index}/${total}`);
  }
  if (pages.length === 0 || total > pages.length) {
    throw new Error(`lighthouse: shard ${index}/${total} has no pages (${pages.length} to measure)`);
  }
  return pages.filter((_, position) => position % total === index - 1);
}

/** Runs per page; each check is judged on the representative run (architecture doc, "Quality gates"). */
export const LIGHTHOUSE_RUNS = 3;
/**
 * The two budgets that `--one-run` leaves to the trace-based speed check (`speed-check.ts`), which judges load and
 * blocking time on pull requests and pushes to `main` (docs/adr/amendments/0017-speed-check.md, options 1a and 2a).
 */
export const SPEED_CHECK_METRICS: ReadonlySet<string> = new Set(["LCP minus TTFB", "total blocking time"]);
/** Paired rounds per page when a changed page fails a warnable speed budget (ADR-0017 amendment). */
export const COMPARE_ROUNDS = 5;
/** Margin above the base median before a changed page over budget fails (ADR-0017 amendment). */
export const COMPARE_TOLERANCE_MS = 20;
/** Single deadline covering the whole base comparison, server start included (ADR-0017 amendment). */
export const COMPARE_DEADLINE_MS = 15 * 60 * 1000;
/** Local port for the base commit's server during a paired comparison (PR stays on 8828). */
export const COMPARE_BASE_PORT = 8829;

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
  /** With one run only: the Performance score from its four other parts, at Lighthouse's weights and rounding. */
  performanceWithoutBlocking?: number;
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
  /** The same table's requests with Chromium's name for the kind of each, for `unknownAddressLines`. */
  requested?: Request[];
  /**
   * The SHA-256 of each response body Chromium received in the run, or why it has none, with the response's recorded
   * headers (`lighthouse-config.ts`).
   */
  bodies: ReceivedBody[];
  /** Each document response of the run with its headers, the page's own among them. */
  documents: ReceivedDocument[];
  /** The robots.txt Lighthouse fetched and the SEO category scored. */
  robotsTxt: ReceivedRobotsTxt;
  navigationDiagnostics?: NavigationDiagnostics;
  /** Where the page's own files were answered from, for `policyDiagnosticLines`. */
  fileEdges?: FileEdge[];
  mainThread?: MainThreadDetail;
  /** With a shift above 0 only: the first readable rows of Lighthouse's `layout-shifts` table, for the log only. */
  layoutShifts?: LayoutShift[];
}

/** One layout shift: its score, and what Lighthouse says moved most and why, each as text the log can print. */
interface LayoutShift {
  score: number;
  element: string;
  causes: string[];
}

/** What a report says kept the main thread busy, for the log only; a field it lacks, or has in another shape, is left out. */
interface MainThreadDetail {
  benchmarkIndex?: number;
  /** Milliseconds by kind of work, at 4x CPU. */
  groups?: { name: string; ms: number }[];
  /** Tasks of 50 ms or more at 4x CPU, on the simulated timeline `fcp` is on; Lighthouse lists the 20 longest. */
  longTasks?: { start: number; ms: number; url: string }[];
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

const PERFORMANCE_PARTS = [
  "cumulative-layout-shift",
  "first-contentful-paint",
  "largest-contentful-paint",
  "speed-index",
  "total-blocking-time",
];

/** Throws unless the category weighs exactly `PERFORMANCE_PARTS`, once each: a part left out could raise the score. */
function scoreWithoutBlocking(categories: Json, audits: Json): number {
  const refs = array(object(categories.performance, "categories.performance").auditRefs, "performance auditRefs")
    .map((item, i) => {
      const ref = object(item, `performance auditRefs ${i}`);
      return {
        id: string(ref.id, `performance auditRefs ${i} id`),
        weight: number(ref.weight, `performance auditRefs ${i} weight`),
      };
    })
    .filter((ref) => ref.weight > 0);
  const ids = refs.map((ref) => ref.id);
  if (ids.length !== PERFORMANCE_PARTS.length || !PERFORMANCE_PARTS.every((id) => ids.includes(id))) {
    throw new Error(
      `lighthouse result: performance weighs ${ids.join(", ")}, not exactly ${PERFORMANCE_PARTS.join(", ")}`,
    );
  }
  const parts = refs.filter((ref) => ref.id !== "total-blocking-time");
  const weights = parts.reduce((sum, { weight }) => sum + weight, 0);
  const sum = parts.reduce((sum, { id, weight }) => sum + weight * number(audit(audits, id).score, `${id} score`), 0);
  return Math.round((sum / weights) * 100) / 100;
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
export function readRun(lhr: unknown, oneRun = false): RunMetrics {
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
  const navigationDiagnostics = readNavigationDiagnostics(received.navigationDiagnostics);
  const cls = number(audit(audits, "cumulative-layout-shift").numericValue, "cumulative-layout-shift");
  const strip = ({ url, resourceType }: Request): Request => ({ url, resourceType });
  return {
    performance: score(categories, "performance"),
    ...(oneRun ? { performanceWithoutBlocking: scoreWithoutBlocking(categories, audits) } : {}),
    accessibility: score(categories, "accessibility"),
    bestPractices: score(categories, "best-practices"),
    seo: score(categories, "seo"),
    cls,
    ...(cls > 0 ? { layoutShifts: readLayoutShifts(root) } : {}),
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
    requested: requests.map(strip),
    bodies,
    documents,
    robotsTxt,
    ...(navigationDiagnostics === undefined ? {} : { navigationDiagnostics }),
    fileEdges: readFileEdges(received.fileEdges),
    mainThread: readMainThread(root),
  };
}

// Photo responses come from a separate asset Worker; their fixed policy is independent of the page build.
const PHOTO_HEADERS = `/*
  Content-Security-Policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; sandbox
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Resource-Policy: same-origin
`;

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
 * decide it. A report without a requested URL or a `fetchTime` is refused, and so is a report that is a copy of
 * another (the same JSON): a copy would stand in for a load that never happened, so every run counted is its own load.
 */
/** The value with every object's keys in one order, so a report written out again in another key order hashes the same. */
function sortedKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortedKeys);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((k) => [k, sortedKeys((value as Record<string, unknown>)[k])]),
  );
}

const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
/** `value[key]`, or undefined when `value` is no object: for reading a report without ever refusing it. */
const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Json)[key] : undefined;

/** Lighthouse's own names for main-thread work: no other text from a report's work table is printed. */
const WORK_GROUPS = new Set([
  "parseHTML",
  "styleLayout",
  "paintCompositeRender",
  "scriptParseCompile",
  "scriptEvaluation",
  "garbageCollection",
  "other",
]);

/** Reads a `MainThreadDetail` without ever throwing: a report odd here must still be judged. */
function readMainThread(root: Json): MainThreadDetail {
  const details = (id: string): unknown => field(field(root.audits, id), "details");
  const benchmarkIndex = field(root.environment, "benchmarkIndex");
  const work = field(details("mainthread-work-breakdown"), "items");
  const tasks = field(details("long-tasks"), "items");
  return {
    ...(isTime(benchmarkIndex) ? { benchmarkIndex } : {}),
    ...(Array.isArray(work)
      ? {
          groups: work.slice(0, WORK_GROUPS.size).flatMap((item: unknown) => {
            const [name, ms] = [field(item, "group"), field(item, "duration")];
            return typeof name === "string" && WORK_GROUPS.has(name) && isTime(ms) ? [{ name, ms }] : [];
          }),
        }
      : {}),
    ...(Array.isArray(tasks)
      ? {
          longTasks: tasks.flatMap((item: unknown) => {
            const [start, ms, url] = [field(item, "startTime"), field(item, "duration"), field(item, "url")];
            return isTime(start) && isTime(ms) && typeof url === "string" ? [{ start, ms, url }] : [];
          }),
        }
      : {}),
  };
}

const SHIFTS_READ = 5;
const SHIFT_CAUSES_READ = 3;
const PAGE_TEXT_CHARS = 100;

/** The start of a text a report took from the page: at most `PAGE_TEXT_CHARS` of it, on one line, its URLs cut down. */
function pageText(value: unknown): string {
  if (typeof value !== "string") return "";
  const cut = value.length > PAGE_TEXT_CHARS ? `${value.slice(0, PAGE_TEXT_CHARS)}…` : value;
  return redactUrls(cut).replace(/\s+/g, " ").trim();
}

/** The first rows of the `layout-shifts` table, largest first, read without ever throwing: an odd report must still be judged. */
function readLayoutShifts(root: Json): LayoutShift[] {
  const first = (list: unknown, count: number): unknown[] => (Array.isArray(list) ? list.slice(0, count) : []);
  const rows = field(field(field(root.audits, "layout-shifts"), "details"), "items");
  return first(rows, SHIFTS_READ).flatMap((row) => {
    const score = field(row, "score");
    if (!isTime(score)) return [];
    const node = field(row, "node");
    const label = pageText(field(node, "nodeLabel"));
    return [
      {
        score,
        element: [pageText(field(node, "selector")), label && `"${label}"`].filter(Boolean).join(" "),
        causes: first(field(field(row, "subItems"), "items"), SHIFT_CAUSES_READ)
          .map((item) => pageText(field(item, "cause")))
          .filter(Boolean),
      },
    ];
  });
}

/** Never "0" for a value above it: the budget is 0, so a failure must show what it failed on. */
const asShift = (value: number): string => String(Number(value.toPrecision(3)));

/** What moved in each load that shifted at all, judged or not. */
function layoutShiftLines(runs: readonly RunMetrics[]): string[] {
  return runs.flatMap((run, i) => {
    if (run.cls === 0) return [];
    const details = (run.layoutShifts ?? []).map(
      ({ score, element, causes }) =>
        `${element || "no element given"}, score ${asShift(score)}, ${causes.length > 0 ? `cause: ${causes.join("; ")}` : "no cause given"}`,
    );
    return (details.length > 0 ? details : ["no detail"]).map(
      (detail) => `  run ${i + 1} shifted ${asShift(run.cls)}: ${detail}`,
    );
  });
}

/** Preserve report identity when an optional diagnostic field is added, removed or edited. */
function withoutDiagnostics(root: Json): Json {
  const audits = root.audits as Json | undefined;
  const responseAudit = audits?.[RESPONSE_BODIES_AUDIT] as Json | undefined;
  const responseDetails = responseAudit?.details as Json | undefined;
  if (responseDetails === undefined) return root;
  const { navigationDiagnostics: _, fileEdges: __, ...details } = responseDetails;
  return { ...root, audits: { ...audits, [RESPONSE_BODIES_AUDIT]: { ...responseAudit, details } } };
}

export function runsByPage(
  reports: readonly { name: string; lhr: unknown }[],
  oneRun = false,
): Map<string, RunMetrics[]> {
  const timed = reports.map(({ name, lhr }) => {
    const root = object(lhr, name);
    const fetchTime = typeof root.fetchTime === "string" ? Date.parse(root.fetchTime) : Number.NaN;
    if (Number.isNaN(fetchTime)) throw new Error(`lighthouse result: ${name} has no fetchTime`);
    const href = typeof root.requestedUrl === "string" ? URL.parse(root.requestedUrl)?.href : undefined;
    if (href === undefined) throw new Error(`lighthouse result: ${name} has no requested URL`);
    const identity = createHash("sha256")
      .update(JSON.stringify(sortedKeys(withoutDiagnostics(root))))
      .digest("hex");
    return { lhr, href, fetchTime, name, identity };
  });
  timed.sort((a, b) => a.fetchTime - b.fetchTime || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const seen = new Map<string, string>();
  for (const { identity, name } of timed) {
    const original = seen.get(identity);
    if (original !== undefined) throw new Error(`lighthouse result: ${name} is a copy of ${original}`);
    seen.set(identity, name);
  }
  const runs = new Map<string, RunMetrics[]>();
  for (const { lhr, href } of timed) runs.set(href, [...(runs.get(href) ?? []), readRun(lhr, oneRun)]);
  return runs;
}

/** Blocking time from which a load's main-thread detail is printed; the budget itself is in `checksFor`. */
const SLOW_LOAD_TBT_MS = 50;
const LONG_TASKS_PRINTED = 10;

/** What kept one load's main thread busy, in at most `LONG_TASKS_PRINTED` + 5 lines. */
function mainThreadLines(label: string, run: RunMetrics, siteDir?: string): string[] {
  const { benchmarkIndex, groups, longTasks } = run.mainThread ?? {};
  const missing = "not available";
  const last = longTasks?.length ? longTasks.reduce((end, task) => Math.max(end, task.start + task.ms), 0) : undefined;
  const shown = [...(longTasks ?? [])]
    .sort((a, b) => b.ms - a.ms)
    .slice(0, LONG_TASKS_PRINTED)
    .sort((a, b) => a.start - b.start);
  const more = (longTasks?.length ?? 0) - shown.length;
  return [
    `lighthouse: main thread, ${label}: total blocking time ${asMs(run.tbt)}, benchmark index ${benchmarkIndex ?? missing}`,
    `  work: ${groups?.length ? groups.map(({ name, ms }) => `${name} ${asMs(ms)}`).join(", ") : missing}`,
    `  first contentful paint ${asMs(run.fcp)}, to the end of the last long task: ${last === undefined ? (longTasks ? "none" : missing) : asMs(last - run.fcp)}`,
    `  long tasks: ${longTasks?.length ?? missing}`,
    ...shown.map(
      ({ start, ms, url }) =>
        `    at ${asMs(start)} for ${asMs(ms)}, ${url === "Unattributable" ? "unattributable" : safeUrl(url, siteDir)}`,
    ),
    ...(more > 0 ? [`    and ${more} shorter`] : []),
  ];
}

const SUMMARY_TASKS_PRINTED = 3;

/**
 * One short line per load, fast or slow, so that a load over the blocking-time budget can be compared with those of
 * the runs that passed. For the log only.
 */
export function loadSummaryLines(page: LighthousePage, runs: readonly RunMetrics[], siteDir?: string): string[] {
  return runs.map((run, i) => {
    const { benchmarkIndex, groups, longTasks } = run.mainThread ?? {};
    const missing = "not available";
    const shown = [...(longTasks ?? [])]
      .sort((a, b) => b.ms - a.ms)
      .slice(0, SUMMARY_TASKS_PRINTED)
      .sort((a, b) => a.start - b.start)
      .map(({ start, ms, url }) => {
        const owner = url === "Unattributable" ? "unattributable" : safeUrl(url, siteDir);
        return `${asMs(ms)} at ${asMs(start)} (${owner})`;
      });
    return [
      `lighthouse: load summary ${page.name} (${page.path}) run ${i + 1}: total blocking time ${asMs(run.tbt)}`,
      `benchmark index ${benchmarkIndex ?? missing}`,
      `first contentful paint ${asMs(run.fcp)}`,
      `work ${groups?.length ? groups.map(({ name, ms }) => `${name} ${asMs(ms)}`).join(", ") : missing}`,
      `long tasks ${longTasks?.length ?? missing}${shown.length > 0 ? `, longest ${shown.join(", ")}` : ""}`,
    ].join("; ");
  });
}

/**
 * One line per ordered report, including an explicit marker for each unavailable field; then, when a load's blocking
 * time is `SLOW_LOAD_TBT_MS` or more, what kept each such load's main thread busy, and the first faster load's to compare.
 */
export function navigationDiagnosticLines(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  confirmedAt: string | undefined,
  siteDir?: string,
): string[] {
  const gateConfirmedAt = utcTimestamp(confirmedAt);
  const show = (value: string | number | boolean | null | undefined): string => String(value ?? "unavailable");
  const navigations = runs.map(({ serverResponse, navigationDiagnostics: nav }, i) =>
    [
      `lighthouse: navigation diagnostics ${page.name} (${page.path}) run ${i + 1}`,
      `serverResponseMs=${serverResponse}`,
      `requestStartedAt=${show(nav?.requestStartedAt)}`,
      `gateConfirmedAt=${show(gateConfirmedAt)}`,
      `protocol=${show(nav?.protocol)}`,
      `connectionReused=${show(nav?.connectionReused)}`,
      `connectMs=${show(nav?.connectMs)}`,
      `tlsMs=${show(nav?.tlsMs)}`,
      `requestWaitMs=${show(nav?.requestWaitMs)}`,
      `cacheStatus=${show(nav?.cacheStatus)}`,
      `edgeLocation=${show(nav?.edgeLocation)}`,
      `contentEncoding=${show(nav?.contentEncoding)}`,
    ].join(" "),
  );
  const detail = (run: RunMetrics, note: string): string[] =>
    mainThreadLines(`${page.name} (${page.path}) run ${runs.indexOf(run) + 1}${note}`, run, siteDir);
  const slow = runs.filter((run) => run.tbt >= SLOW_LOAD_TBT_MS);
  const fast = slow.length === 0 ? undefined : runs.find((run) => run.tbt < SLOW_LOAD_TBT_MS);
  return [
    ...navigations,
    ...slow.flatMap((run) => detail(run, "")),
    ...(fast === undefined ? [] : detail(fast, ", a faster load to compare")),
  ];
}

/** One assertion on one page: its label, the budget in words, how to read the value from a run and judge it. */
interface Check {
  metric: string;
  budget: string;
  value: (run: RunMetrics) => number;
  pass: (value: number) => boolean;
  format: (value: number) => string;
  /** Only the two runner-sensitive speed budgets that warn in warn mode (ADR-0017 amendment). */
  warnable?: (value: number) => boolean;
  /** Judges every run instead of the representative run: returns failures and warnings separately. */
  judgeRuns?: (runs: readonly RunMetrics[]) => LiveServerResponseVerdict;
  /** Judges the middle value of the runs instead of the representative run's, with the same warn-or-fail outcome. */
  judgeMiddle?: boolean;
}

const isTimeMs = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** One load's server-response reading and edge diagnostics for the live check. */
export type LiveServerResponseRun = Pick<RunMetrics, "serverResponse" | "navigationDiagnostics">;

/** Verdict for a page's three live server-response loads (docs/adr/amendments/0017-live-server-response-stalls.md). */
export interface LiveServerResponseVerdict {
  failures: string[];
  warnings: string[];
}

/**
 * The live check's server-response rule (docs/adr/amendments/0017-live-server-response-stalls.md): of a page's three
 * loads, at least two must be cache hits and at least two must be under 500 ms. A single stall at the edge
 * should be visible without failing the check. The warning for fewer than two loads under 100 ms is independent.
 */
export function judgeLiveServerResponse(runs: readonly LiveServerResponseRun[]): LiveServerResponseVerdict {
  if (runs.length !== LIGHTHOUSE_RUNS) {
    return { failures: [`expected ${LIGHTHOUSE_RUNS} runs, got ${runs.length}`], warnings: [] };
  }
  // Array.from turns a hole into undefined, which `every` would otherwise skip.
  const list = Array.from(runs);
  if (!list.every((run) => run !== undefined && isTimeMs(run.serverResponse))) {
    return { failures: ["a reading is not a time in ms"], warnings: [] };
  }
  const values = list.map((run) => run.serverResponse);
  const caches = list.map((run) => run.navigationDiagnostics?.cacheStatus ?? "unavailable");
  const edges = list.map((run) => run.navigationDiagnostics?.edgeLocation ?? "unavailable");
  const hits = list.filter((run) => run.navigationDiagnostics?.cacheStatus === "HIT").length;
  const fast = values.filter((value) => value < 100).length;
  const failures: string[] = [];
  const warnings: string[] = [];
  if (hits < 2) {
    failures.push(
      `${hits} of ${LIGHTHOUSE_RUNS} runs cached (cf-cache-status: ${caches.join(", ")}), at least 2 HIT needed`,
    );
  }
  const slow = values.flatMap((value, i) => (value >= 500 ? [`probe ${i + 1} took ${asMs(value)}`] : []));
  if (slow.length === 1) warnings.push(...slow);
  if (slow.length >= 2) failures.push(`${slow.length} of ${LIGHTHOUSE_RUNS} runs at 500 ms or more`);
  if (fast < 2) {
    warnings.push(
      `${fast} of ${LIGHTHOUSE_RUNS} runs under 100 ms (cache ${caches.join(", ")}; edge ${edges.join(", ")})`,
    );
  }
  return { failures, warnings };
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

/**
 * The checks for `page`, from the budgets in this file's header; `live` for the live check's own rules, `oneRun` for
 * the Performance score without blocking time (docs/adr/amendments/0017-one-run-score.md).
 */
export function checksFor(page: LighthousePage, live = false, oneRun = false): Check[] {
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
      metric: oneRun ? "Performance without blocking time" : "Performance",
      budget: "95 or more",
      value: (run) =>
        oneRun ? number(run.performanceWithoutBlocking, "performance without blocking time") : run.performance,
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
      format: asShift,
    },
    {
      metric: "total blocking time",
      budget: "under 50 ms",
      value: (run) => run.tbt,
      pass: (value) => value < 50,
      format: asMs,
      warnable: () => !page.listing,
      judgeMiddle: live,
    },
    {
      metric: "LCP minus TTFB",
      budget: `under ${lcpLimit} ms`,
      value: (run) => run.lcpAfterTtfb,
      pass: (value) => value < lcpLimit,
      format: asMs,
      // The live photo page keeps its hard ceiling even in warn mode (ADR-0017).
      warnable: (value) => page.lead === "text" && (!page.photoBag || value < 300),
    },
    // Apart from LCP minus TTFB, which leaves this time out, and from the Performance score, which gives it no weight.
    {
      metric: "server response",
      budget: live
        ? "at least 2 of 3 runs cached (cf-cache-status: HIT) and at least 2 under 500 ms (warns on one stall or fewer than 2 under 100 ms)"
        : "under 100 ms",
      value: (run) => run.serverResponse,
      pass: (value) => value < 100,
      format: asMs,
      ...(live ? { judgeRuns: judgeLiveServerResponse } : {}),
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
 * The index of the representative run, picked as Lighthouse CI picks it (`computeRepresentativeRuns` in
 * `@lhci/utils`): the run nearest the median first contentful paint and the median time to interactive, by the sum
 * of the squared distances, and the earliest run of those equally near. Every check is judged on that one run, so a
 * page cannot pass on budgets that each pass in a different run; the live check's server response and blocking time
 * are the exceptions.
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

/** Options for `evaluatePage`: when `warnReason` is set, the two runner-sensitive speed budgets warn instead of failing. */
export interface EvaluateOptions {
  warnReason?: WarnReason | undefined;
  /**
   * Server response judged on all three runs (`judgeLiveServerResponse`) and blocking time on their middle value,
   * instead of on the representative run; the CLI sets it only from `liveServerResponseRuleApplies`.
   */
  live?: boolean;
  /**
   * One run per page, judged on every budget but `SPEED_CHECK_METRICS`, which are printed and not judged, and on the
   * Performance score without blocking time.
   */
  oneRun?: boolean;
}

interface DetailedEvaluation {
  ok: boolean;
  lines: string[];
  failures: string[];
  hardFailures: string[];
  warnings: string[];
  warnableFailed: Check[];
}

function evaluatePageDetailed(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  siteDir?: string,
  options?: EvaluateOptions,
): DetailedEvaluation {
  const oneRun = options?.oneRun === true;
  const expectedRuns = oneRun ? 1 : LIGHTHOUSE_RUNS;
  if (runs.length !== expectedRuns) {
    const failure = printable(
      `lighthouse: FAIL ${page.name} (${page.path}): expected ${expectedRuns} run${expectedRuns === 1 ? "" : "s"}, got ${runs.length}`,
    );
    return {
      ok: false,
      lines: [failure],
      failures: [failure],
      hardFailures: [failure],
      warnings: [],
      warnableFailed: [],
    };
  }
  const warnLabel = options?.warnReason !== undefined ? WARN_REASON_LABELS[options.warnReason] : undefined;
  const representative = representativeRun(runs);
  const live = options?.live === true;
  const lines = [
    `lighthouse: ${page.name} (${page.path}), ${page.lead}-led, ${live ? `server response judged on all ${runs.length} runs, total blocking time on the middle value, every other budget` : "judged"} on run ${representative + 1} of ${runs.length}, the representative run (nearest the median first contentful paint and time to interactive)`,
  ];
  const failures: string[] = [];
  const hardFailures: string[] = [];
  const warnings: string[] = [];
  const warnableFailed: Check[] = [];
  if (oneRun) {
    const full = asScore((runs[representative] as RunMetrics).performance);
    lines.push(`  not judged here Performance: ${full} (it counts blocking time, which the speed check judges)`);
  }
  for (const check of checksFor(page, live, oneRun)) {
    const values = runs.map(check.value);
    const value = check.judgeMiddle ? median(values) : (values[representative] as number);
    const judged = check.judgeMiddle ? `the middle of ${runs.length} runs` : `representative run ${representative + 1}`;
    const runsText = values.map(check.format).join(", ");
    if (oneRun && SPEED_CHECK_METRICS.has(check.metric)) {
      lines.push(
        `  not judged here ${check.metric}: ${check.format(value)} (the speed check judges load and blocking time)`,
      );
      continue;
    }
    if (check.judgeRuns !== undefined) {
      const verdict = check.judgeRuns(runs);
      if (verdict.failures.length === 0 && verdict.warnings.length === 0) {
        lines.push(`  pass ${check.metric}: runs ${runsText} (budget ${check.budget})`);
      }
      if (verdict.warnings.length > 0) {
        const warning = `lighthouse: WARN ${page.name} (${page.path}) ${check.metric}: ${verdict.warnings.join("; ")}, budget ${check.budget} (runs ${runsText})`;
        lines.push(`  WARN ${check.metric}: ${verdict.warnings.join("; ")} (budget ${check.budget}; runs ${runsText})`);
        warnings.push(warning);
      }
      if (verdict.failures.length > 0) {
        const failure = `lighthouse: FAIL ${page.name} (${page.path}) ${check.metric}: ${verdict.failures.join("; ")}, budget ${check.budget} (runs ${runsText})`;
        lines.push(`  FAIL ${check.metric}: ${verdict.failures.join("; ")} (budget ${check.budget}; runs ${runsText})`);
        failures.push(failure);
        hardFailures.push(failure);
      }
      continue;
    }
    const ok = check.pass(value);
    if (ok) {
      lines.push(`  pass ${check.metric}: ${check.format(value)} (budget ${check.budget}; runs ${runsText})`);
    } else if (check.warnable?.(value) && warnLabel !== undefined) {
      lines.push(
        `  WARN ${check.metric}: ${check.format(value)} (budget ${check.budget}; runs ${runsText}; warning only: ${warnLabel})`,
      );
      warnings.push(
        `lighthouse: WARN ${page.name} (${page.path}) ${check.metric}: ${check.format(value)} on ${judged}, budget ${check.budget} (runs ${runsText}; warning only: ${warnLabel})`,
      );
    } else {
      const failure = `lighthouse: FAIL ${page.name} (${page.path}) ${check.metric}: ${check.format(value)} on ${judged}, budget ${check.budget} (runs ${runsText})`;
      lines.push(`  FAIL ${check.metric}: ${check.format(value)} (budget ${check.budget}; runs ${runsText})`);
      failures.push(failure);
      if (check.warnable?.(value) === true) warnableFailed.push(check);
      else hardFailures.push(failure);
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
      const failure = `lighthouse: FAIL ${page.name} (${page.path}) LCP image: runs ${missing.join(", ")} have no image as the largest paint among the requests started before it`;
      failures.push(failure);
      hardFailures.push(failure);
    }
  }
  lines.push(...layoutShiftLines(runs));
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
    ok: failures.length === 0,
    lines: lines.map(printable),
    failures: failures.map(printable),
    hardFailures: hardFailures.map(printable),
    warnings: warnings.map(printable),
    warnableFailed,
  };
}

/**
 * The result for one page: each check judged on its representative run (two differ in the live check, see
 * `EvaluateOptions.live`), a line per check with every run's value,
 * the failures, and any warnings (for the two runner-sensitive speed budgets when `options.warnReason` is set, and for
 * slow live server responses).
 * `runs` must be in collection order (`runsByPage`): of two runs equally near the median, the earlier is the
 * representative one. The request lines name a URL's path only when it is a file of the built site at `siteDir`
 * (`safeUrl`).
 */
export function evaluatePage(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  siteDir?: string,
  options?: EvaluateOptions,
): { ok: boolean; lines: string[]; failures: string[]; warnings: string[] } {
  const { ok, lines, failures, warnings } = evaluatePageDetailed(page, runs, siteDir, options);
  return { ok, lines, failures, warnings };
}

/**
 * The warnable speed checks that failed on `page`'s first pass (without a `warnReason`), making the page eligible for
 * a paired comparison against the base commit (ADR-0017 amendment).
 */
export function warnableFailures(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  options?: EvaluateOptions,
): Check[] {
  return evaluatePageDetailed(page, runs, undefined, options).warnableFailed;
}

/** Verdict for one warnable speed budget judged over five paired comparison rounds against base. */
export type CompareOutcome =
  | { status: "pass"; prMedian: number; baseMedian: number; diff: number; line: string }
  | { status: "warn"; prMedian: number; baseMedian: number; diff: number; line: string; warning: string }
  | { status: "fail"; prMedian?: number; baseMedian?: number; diff?: number; line: string; failure: string };

/**
 * Judges one warnable speed budget from five paired runs of the PR and the base commit (ADR-0017 amendment):
 * fails unless both sides have exactly `COMPARE_ROUNDS` finite non-negative readings, and fails when the PR median
 * does not pass the budget (`!check.pass(prMedian)`) and exceeds the base median by more than `COMPARE_TOLERANCE_MS`.
 * Passes when `check.pass(prMedian)` holds; otherwise warns. Always prints both medians and all ten values when valid.
 */
export function judgeComparedCheck(
  page: LighthousePage,
  check: Pick<Check, "metric" | "budget" | "pass" | "format">,
  prValues: readonly number[],
  baseValues: readonly number[],
): CompareOutcome {
  if (prValues.length !== COMPARE_ROUNDS || baseValues.length !== COMPARE_ROUNDS) {
    const why = `expected ${COMPARE_ROUNDS} PR and ${COMPARE_ROUNDS} base runs, got ${prValues.length} and ${baseValues.length}`;
    return {
      status: "fail",
      line: printable(`  FAIL ${check.metric} (compared with base): ${why}`),
      failure: printable(`lighthouse: FAIL ${page.name} (${page.path}) ${check.metric} (compared with base): ${why}`),
    };
  }
  // Array.from turns a sparse hole into undefined, which `every` would otherwise skip.
  if (!Array.from(prValues).every(isTimeMs) || !Array.from(baseValues).every(isTimeMs)) {
    const why = "a reading is not a time in ms";
    return {
      status: "fail",
      line: printable(`  FAIL ${check.metric} (compared with base): ${why}`),
      failure: printable(`lighthouse: FAIL ${page.name} (${page.path}) ${check.metric} (compared with base): ${why}`),
    };
  }
  const prMedian = median(prValues);
  const baseMedian = median(baseValues);
  const diff = prMedian - baseMedian;
  const sign = diff >= 0 ? "+" : "";
  const prText = prValues.map(check.format).join(", ");
  const baseText = baseValues.map(check.format).join(", ");
  const detail = `PR median ${check.format(prMedian)} vs base median ${check.format(baseMedian)} (${sign}${diff.toFixed(1)} ms; budget ${check.budget}; PR ${prText}; base ${baseText})`;
  if (check.pass(prMedian)) {
    return {
      status: "pass",
      prMedian,
      baseMedian,
      diff,
      line: printable(`  pass ${check.metric} (compared with base): ${detail}`),
    };
  }
  if (diff > COMPARE_TOLERANCE_MS) {
    return {
      status: "fail",
      prMedian,
      baseMedian,
      diff,
      line: printable(`  FAIL ${check.metric} (compared with base): ${detail}`),
      failure: printable(`lighthouse: FAIL ${page.name} (${page.path}) ${check.metric}: ${detail}`),
    };
  }
  const reason = `warning only: within ${COMPARE_TOLERANCE_MS} ms of base`;
  return {
    status: "warn",
    prMedian,
    baseMedian,
    diff,
    line: printable(`  WARN ${check.metric} (compared with base): ${detail}; ${reason}`),
    warning: printable(`lighthouse: WARN ${page.name} (${page.path}) ${check.metric}: ${detail}; ${reason}`),
  };
}

/**
 * Re-judges a changed page's first-pass warnable speed failures against five paired runs of PR and base (ADR-0017
 * amendment). Any non-warnable first-pass failure on the same page still fails; missing or incomplete comparison pairs
 * leave the first-pass failures standing. `lines` contains only the comparison lines (not a repeat of the first pass).
 */
export function comparePageWithBase(
  page: LighthousePage,
  firstPassRuns: readonly RunMetrics[],
  prCompareRuns: readonly RunMetrics[] | undefined,
  baseCompareRuns: readonly RunMetrics[] | undefined,
  siteDir?: string,
  options?: EvaluateOptions,
): { ok: boolean; lines: string[]; failures: string[]; warnings: string[] } {
  const first = evaluatePageDetailed(page, firstPassRuns, siteDir, options);
  if (first.warnableFailed.length === 0) {
    return { ok: first.ok, lines: [], failures: first.failures, warnings: first.warnings };
  }
  if (
    prCompareRuns === undefined ||
    baseCompareRuns === undefined ||
    prCompareRuns.length !== COMPARE_ROUNDS ||
    baseCompareRuns.length !== COMPARE_ROUNDS
  ) {
    const note = printable(
      `lighthouse: ${page.name} (${page.path}) comparison failed: expected ${COMPARE_ROUNDS} PR and ${COMPARE_ROUNDS} base runs, got ${prCompareRuns?.length ?? 0} and ${baseCompareRuns?.length ?? 0}; first-pass failure stands`,
    );
    return { ok: false, lines: [note], failures: first.failures, warnings: first.warnings };
  }
  const lines = [printable(`lighthouse: ${page.name} (${page.path}) compared with base (${COMPARE_ROUNDS} rounds)`)];
  const failures = [...first.hardFailures];
  const warnings = [...first.warnings];
  for (const check of first.warnableFailed) {
    const outcome = judgeComparedCheck(page, check, prCompareRuns.map(check.value), baseCompareRuns.map(check.value));
    lines.push(outcome.line);
    if (outcome.status === "fail") failures.push(outcome.failure);
    else if (outcome.status === "warn") warnings.push(outcome.warning);
  }
  return { ok: failures.length === 0, lines, failures, warnings };
}

/** Formats one speed-budget warning as a GitHub Actions warning annotation, with control chars, markers and `%` escaped. */
export function warningAnnotation(warning: string): string {
  return `::warning title=Lighthouse speed budget::${printable(warning).replaceAll("%", "%25")}`;
}

/** Whether a measured page's Lighthouse runs loaded only files identical to base (ADR-0017 amendment). */
export type PageComparison = { unchanged: true } | { unchanged: false; reason: string };

/** Decides after the runs whether `page` loaded only files matching `base` across all runs, with matching config, `_redirects` and normalized `_headers`. */
export function pageUnchangedFromBase(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  origin: string,
  base: SiteSnapshot,
  head: SiteSnapshot,
): PageComparison {
  function need(ok: boolean, reason: string): asserts ok {
    if (!ok) throw new Error(reason);
  }
  const bare = (url: string): string => url.replace(/#.*$/, "");
  const resolve = (files: ReadonlyMap<string, string>, path: string, side: string) => {
    need(!/%2f|%5c/i.test(path), `${side} path carries an encoded separator`);
    let dec = "";
    try {
      dec = decodeURIComponent(path);
    } catch {
      need(false, `${side} path is not decodable`);
    }
    const rel = dec === "/" ? "index.html" : dec.slice(1);
    need(dec.startsWith("/") && isValidServedPath(rel), `${side} path is not a clean site path`);
    const hits = (dec === "/" ? ["index.html"] : [rel, `${rel}.html`, `${rel}/index.html`]).filter((f) => files.has(f));
    need(hits.length === 1, `${side} path matches ${hits.length} files`);
    return { file: hits[0] as string, sha256: files.get(hits[0] as string) as string };
  };
  const match = (rawUrl: string) => {
    const site = sitePath(rawUrl, origin, (file) => head.files.get(file));
    need(site !== undefined, "a run requested a URL outside the site origin");
    need(!("refused" in site), `a run requested a URL that ${"refused" in site ? site.refused : ""}`);
    const [b, h] = [resolve(base.files, site.path, "base"), resolve(head.files, site.path, "head")];
    need(b.file === h.file, `resolves to different files (${b.file} vs ${h.file})`);
    need(b.sha256 === h.sha256, `loaded file ${h.file} differs from base`);
    return h;
  };
  try {
    need(base.config === head.config, "serving config differs from base");
    // The build always writes the file, with no bytes when the site has no redirects; a lost or blank one is unknown.
    need(
      base.redirects !== null && (base.redirects === "" || base.redirects.trim() !== ""),
      "_redirects is missing or blank",
    );
    need(base.redirects === head.redirects, "_redirects differs from base");
    need(!/^(?![ \t]*#).*[ \t]200[ \t]*(#.*)?$/m.test(base.redirects), "_redirects serves a file at another address");
    need(Boolean(base.headers?.trim() && head.headers?.trim()), "_headers is missing or empty");
    need(
      normalizeHeaders(base.headers as string) === normalizeHeaders(head.headers as string),
      "_headers differs from base",
    );
    need(runs.length === LIGHTHOUSE_RUNS, `expected ${LIGHTHOUSE_RUNS} runs, got ${runs.length}`);
    const pageHref = new URL(page.path, origin).href;
    match(pageHref);
    for (const run of runs) {
      need(run.mainDocument === pageHref, "a run's main document was not the measured page");
      need(
        run.loaded.some((r) => bare(r.url) === pageHref) && run.documents.some((d) => bare(d.url) === pageHref),
        "a run did not load the measured page's HTML",
      );
      const seen = new Set<string>();
      for (const b of run.bodies) {
        need(!("error" in b), "a run had an unreadable response body");
        const m = match(b.url);
        need(b.sha256 === m.sha256, `a run received bytes for ${m.file} that do not match base`);
        seen.add(bare(b.url));
      }
      for (const r of run.loaded) {
        const m = match(r.url);
        need(
          r.status === 200 && r.finished === true,
          `a run had a ${r.status >= 300 && r.status < 400 ? "redirected" : "failed"} request (HTTP ${r.status})`,
        );
        need(seen.has(bare(r.url)), `a run recorded no response body for ${m.file}`);
      }
      const rows = new Set(run.loaded.map((r) => bare(r.url)));
      for (const url of seen) need(rows.has(url), "a run received a response with no request on record");
      for (const u of [...run.documents, ...run.neededBeforeLcp, ...run.startedBeforeLcp].map((x) => x.url)) match(u);
      if (run.lcpImage) match(run.lcpImage);
    }
    return { unchanged: true };
  } catch (error) {
    return { unchanged: false, reason: (error as Error).message };
  }
}

/** Why `page`'s two speed budgets warn, or `undefined` when they fail, with a log line when there was a base to compare. */
export function speedBudgetMode(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  origin: string,
  base: SiteSnapshot | undefined,
  head: SiteSnapshot | undefined,
  given: WarnReason | undefined,
): { warnReason: WarnReason | undefined; note?: string } {
  if (!base || !head) return { warnReason: given };
  const compared = pageUnchangedFromBase(page, runs, origin, base, head);
  return compared.unchanged
    ? { warnReason: "identical-to-base", note: "unchanged from base; the two speed budgets will warn" }
    : {
        warnReason: given,
        note: `changed from base (${compared.reason}); a failed speed budget is not excused as unchanged`,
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

/**
 * Full CLI arguments for `cli/lighthouse.ts`: local default, `--one-run`, `--base-site <file> [--base-root <dir>]`, or
 * `--warn-speed-budgets main|live` with optional live flags.
 */
export type LighthouseArgs =
  | {
      ok: true;
      live: undefined;
      warnReason: "main" | "live" | undefined;
      baseSite: string | undefined;
      baseRoot?: string;
      oneRun?: true;
      shard?: LighthouseShard;
    }
  | {
      ok: true;
      live: string;
      built: string;
      warnReason: "main" | "live" | undefined;
      baseSite: undefined;
      shard?: LighthouseShard;
    }
  | { ok: false; error: string };

/** The live site the approved rule is about; deploy-public.yml's live check points at it. */
const LIVE_ORIGIN = "https://carryjournal.com";

/**
 * Whether these arguments get the live server-response rule (docs/adr/amendments/0017-live-server-response-stalls.md)
 * and the live blocking-time rule (docs/adr/amendments/0017-live-blocking-middle.md): only
 * `--warn-speed-budgets live` together with `--base-url` on the live site, as `deploy-public.yml`'s live check passes
 * them. Any other call, `--base-url` alone or another site included, keeps both on the representative run.
 * The arguments are the boundary, not the runner: anyone who can run the check can also change it, and the workflow
 * files are the owner's.
 */
export function liveServerResponseRuleApplies(args: LighthouseArgs): boolean {
  return (
    args.ok && args.live !== undefined && args.warnReason === "live" && URL.parse(args.live)?.origin === LIVE_ORIGIN
  );
}

const WARN_USAGE =
  "usage: lighthouse.ts [--one-run | --base-site <file> [--base-root <dir>] | [--warn-speed-budgets main|live] [--base-url https://<host> --built <built site folder>]] [--shard=<i>/<n>]";

function parseShardFlag(arg: string): LighthouseShard | undefined {
  const match = /^--shard=([1-9]\d*)\/([1-9]\d*)$/.exec(arg);
  if (!match) return undefined;
  const index = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isSafeInteger(index) || !Number.isSafeInteger(total) || index > total) return undefined;
  return { index, total };
}

/** Parses `cli/lighthouse.ts` arguments; unknown, conflicting or repeated flags are refused without echoing the value. */
export function parseLighthouseArgs(args: readonly string[]): LighthouseArgs {
  let shard: LighthouseShard | undefined;
  let rest = args;
  const last = args[args.length - 1];
  if (last !== undefined && (last === "--shard" || last.startsWith("--shard="))) {
    shard = parseShardFlag(last);
    if (shard === undefined) return { ok: false, error: WARN_USAGE };
    rest = args.slice(0, -1);
  }
  const withShard = shard === undefined ? {} : { shard };
  if (rest[0] === "--one-run") {
    // Local only and alone: the live check keeps three runs and its timing budgets (deploy-public.yml).
    if (rest.length !== 1) return { ok: false, error: WARN_USAGE };
    return { ok: true, live: undefined, warnReason: undefined, baseSite: undefined, oneRun: true, ...withShard };
  }
  if (rest[0] === "--base-site") {
    const file = rest[1];
    if (!file || file.startsWith("-")) return { ok: false, error: WARN_USAGE };
    if (rest.length === 2) return { ok: true, live: undefined, warnReason: undefined, baseSite: file, ...withShard };
    const root = rest[3];
    if (rest.length === 4 && rest[2] === "--base-root" && root && !root.startsWith("-")) {
      return { ok: true, live: undefined, warnReason: undefined, baseSite: file, baseRoot: root, ...withShard };
    }
    return { ok: false, error: WARN_USAGE };
  }
  const hasWarn = rest[0] === "--warn-speed-budgets";
  const warnReason = hasWarn ? rest[1] : undefined;
  if (hasWarn && warnReason !== "main" && warnReason !== "live") return { ok: false, error: WARN_USAGE };
  const base = baseUrlFromArgs(hasWarn ? rest.slice(2) : rest);
  if (!base.ok) return base;
  const reason = warnReason as "main" | "live" | undefined;
  return base.live === undefined
    ? { ok: true, live: undefined, warnReason: reason, baseSite: undefined, ...withShard }
    : { ok: true, live: base.live, built: base.built, warnReason: reason, baseSite: undefined, ...withShard };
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
 * pages are checked against (`checkLiveBuild`), so the folder is required. The URL must be an https origin with no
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
 * The site path a same-origin URL names (still percent-encoded) and its query; undefined for another origin or a URL
 * that is not one. The only query a built page uses is a drawing's own version (`isDrawingVersion`, given the build's
 * hashes by `sha256Of`). A URL with any other, even an empty `?`, is refused rather than read as its bare path: the
 * bytes a query selects need not be the bare path's, so such a request was not for a file of this build. A fragment is
 * never sent, so it is dropped.
 */
function sitePath(
  url: string,
  origin: string,
  sha256Of: (file: string) => string | undefined,
): { path: string; query: string } | { refused: string; url: string } | undefined {
  const parsed = URL.parse(url);
  if (parsed === null || parsed.origin !== origin) return undefined;
  const bare = `${origin}${parsed.pathname}`;
  const query = isDrawingVersion(parsed, sha256Of) ? parsed.search : "";
  if (parsed.href.replace(/#.*$/, "") !== bare + query) {
    // Named without its query, which the refusal does not need and a log should not carry.
    return { refused: "carries a query string, which no file of this build is served under", url: bare };
  }
  return { path: parsed.pathname, query };
}

/** The SHA-256 of the built file at exactly that path under `siteDir`, for `sitePath`. */
const builtSha256 =
  (siteDir: string) =>
  (file: string): string | undefined => {
    const built = builtDigest(siteDir, `/${file}`, "");
    return "file" in built && built.file === file ? built.sha256 : undefined;
  };

/**
 * The built file a site path is served from, as the edge resolves it (`html_handling: drop-trailing-slash`): `/` is
 * `index.html`, a path naming a file is that file, and any other path is its `.html` page (`/fabrics/ultra` is
 * `fabrics/ultra.html`). Refuses a path that could leave `siteDir` or cannot be decoded.
 */
function builtFile(siteDir: string, path: string): { file: string } | { refused: string } {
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
  if (isFile(join(siteDir, asIs))) return { file: asIs };
  // Named for the report when neither exists: a path with an extension was asked for as that file.
  const named = isFile(join(siteDir, `${asIs}.html`)) || !(segments.at(-1) as string).includes(".");
  return { file: named ? `${asIs}.html` : asIs };
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Whether `path` resolves to an existing built file inside `siteDir` (spots pages added by a pull request). */
export function builtPageExists(siteDir: string, path: string): boolean {
  const resolved = builtFile(siteDir, path);
  return "file" in resolved && isFile(join(siteDir, resolved.file));
}

/** The URLs a built page's `src` attributes name, resolved against the page: its drawings and scripts. */
function referencedUrls(html: string, pageUrl: string): string[] {
  return [...html.matchAll(/\ssrc="([^"]*)"/g)].flatMap((match) => {
    const resolved = URL.parse((match[1] as string).replaceAll("&amp;", "&"), pageUrl);
    return resolved === null ? [] : [resolved.href];
  });
}

/** The `rel` values of the links a browser fetches as files; a `canonical` or `alternate` link names a page. */
const FILE_LINKS = new Set(["stylesheet", "icon", "apple-touch-icon", "preload", "modulepreload", "manifest"]);

/** The URLs of the other files a built page names itself: its icons and other file links, and its own CSS's `url()`s. */
function linkedUrls(html: string, pageUrl: string): string[] {
  const attribute = (tag: string, name: string): string =>
    (new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? "").replaceAll("&amp;", "&");
  const links = [...html.matchAll(/<link\s[^>]*>/g)]
    .filter(([tag]) =>
      attribute(tag, "rel")
        .split(/\s+/)
        .some((rel) => FILE_LINKS.has(rel)),
    )
    .map(([tag]) => attribute(tag, "href"));
  const css = [...html.matchAll(/<style[^>]*>(.*?)<\/style>/gs)].map(([, text]) => text).join("\n");
  const urls = [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/g)].map(
    ([, double, single, bare]) => double ?? single ?? bare ?? "",
  );
  return [...links, ...urls]
    .filter((url) => url !== "" && !url.startsWith("#"))
    .flatMap((url) => URL.parse(url, pageUrl)?.href ?? []);
}

/**
 * Every request the runs made (`RunMetrics.loaded`: each row of `network-requests`, so a file requested after the
 * largest paint, as the deferred controls script is, counts too), with the status and decoded size Chromium got, then
 * any URL the gate read that the table lacks (a render-blocking request, the LCP image) without either.
 * `checkLiveBuild` checks these after the runs, since a page's HTML alone does not pin them: scripts import others.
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
 * - be requested with no query string but a drawing's own version (`sitePath`), and is fetched here at exactly the URL
 *   Chromium asked for;
 * - have answered the run 200, and with a decoded body the length of its built file, when `loaded` says what the run
 *   got (the live site answering now does not show what it answered then);
 * - answer 200 now, fetched once per address (asking for Brotli) and decoded, with the body of its built file
 *   (`builtFile`), byte for byte (SHA-256).
 * Run before and after the measurement, so a result is never attributed to a build the live site was not serving, as
 * when a re-run of an older workflow run measures a newer release, whose pages may be byte for byte the same while a
 * drawing they show is not. The summary reflects only the findings left after the freshness window.
 *
 * A deploy takes a while to reach every edge location, so with a `clock` (before the runs only) the runs wait for one
 * clean pass. A pass asks for each of those files, and for the icons, font and other files the pages name
 * (`linkedUrls`), and each must answer 200 with its built body and the headers `receivedBodyProblems` will hold it to.
 * A pass asks for `LIVE_CONCURRENCY` files at a time, so a healthy one is short. After a pass that found a file wrong,
 * the whole list is asked for again `LIVE_RETRY_DELAY_MS` later. All of it ends `LIVE_FRESH_WINDOW_MS` after the first
 * request: the requests in flight are cut off, none starts later, and a file not checked by then is not verified. The lines then say how often each file matched, not why: neither a stale edge nor a
 * lasting fault shows itself as such. A failure that waiting cannot mend ends the wait at once, and a header rule the
 * gate does not record fails before any request.
 *
 * Without a clock (after the runs) a file that differs fails at once: the runs may have loaded it. Headers are not
 * looked at then, since the runs' own are what counts (`receivedBodyProblems`).
 *
 * The one URL that need not be a built file is a photo in `photos` (the bag rows): its body must have the listed hash
 * and be within its size cap instead (`expectedFile`). `pages` are the pages measured.
 */
export async function checkLiveBuild(
  siteDir: string,
  origin: string,
  fetch: RawFetch,
  loaded: readonly (LoadedRequest | { url: string })[] = [],
  signal?: AbortSignal,
  clock?: LiveClock,
  photos: readonly Photo[] = [],
  pages: readonly LighthousePage[] = LIGHTHOUSE_PAGES,
): Promise<{ problems: string[]; summary: string }> {
  const noResponse = "a request got no response";
  const wrongStatus = "a request returned an unexpected HTTP status";
  const mismatch = "response bytes differ from the build";
  const headersDiffer = "response headers differ from the build";
  const unverified = "a file could not be verified";
  interface Finding {
    line: string;
    reason: string;
    /** Set when a later answer may be right. */
    mayMend?: true;
  }
  // Three runs may report the same problem. Keep one line and its reason.
  const found = new Map<string, string>();
  /** The site path of each address to fetch, by the address: the path, with a drawing's version. */
  const addresses = new Map<string, string>();
  /** The decoded sizes the runs got for each address. */
  const sizes = new Map<string, Set<number>>();
  const touch = (request: LoadedRequest | { url: string }): void => {
    const site = sitePath(request.url, origin, builtSha256(siteDir));
    if (site === undefined) return;
    const failed = "status" in request && request.status !== 200;
    if (failed) {
      const url = safeUrl(request.url, siteDir);
      if (request.status === -1) {
        found.set(`lighthouse: ${url} gave no response during a run (status -1)`, noResponse);
      } else {
        found.set(`lighthouse: ${url} answered a run HTTP ${request.status}, not 200`, wrongStatus);
      }
    }
    if ("refused" in site) {
      const suffix = failed ? "" : ", so it cannot be this build's";
      found.set(`lighthouse: ${safeUrl(site.url, siteDir)} ${site.refused}${suffix}`, unverified);
      return;
    }
    const address = site.path + site.query;
    addresses.set(address, site.path);
    if (!("status" in request) || failed) return;
    sizes.set(address, (sizes.get(address) ?? new Set()).add(request.size));
  };
  for (const page of pages) {
    addresses.set(page.path, page.path);
    let html: string;
    try {
      html = readFileSync(join(siteDir, `${page.path.slice(1)}.html`), "utf8");
    } catch {
      // The page's own check below names the missing file.
      continue;
    }
    const pageUrl = `${origin}${page.path}`;
    for (const url of referencedUrls(html, pageUrl)) touch({ url });
    if (clock !== undefined) for (const url of linkedUrls(html, pageUrl)) touch({ url });
  }
  for (const request of loaded) touch(request);
  const headers = builtHeaders(siteDir);
  const unsupported = clock === undefined ? [] : unrecordedHeaders(headers);
  for (const line of unsupported) found.set(line, unverified);
  interface Target {
    url: string;
    built: ExpectedFile;
    /** A measured page, not a file one names. */
    page: boolean;
    probes: number;
    matched: number;
    /** What the last probe that did not match found. */
    last?: Finding;
  }
  const start = clock?.now() ?? 0;
  /** What is left of the window; undefined after the runs, which have none. */
  const left = (): number | undefined =>
    clock === undefined ? undefined : LIVE_FRESH_WINDOW_MS - (clock.now() - start);
  const ask = async (
    { url, built, page }: Target,
    atMostMs: number | undefined,
  ): Promise<Finding | "cut off" | undefined> => {
    // An interrupted command must not go on probing the live site, nor read the probes it cut short as failures.
    signal?.throwIfAborted();
    const mayMend = true;
    try {
      const reply = await (atMostMs === undefined ? fetch(url, "br") : fetch(url, "br", atMostMs));
      if (reply.status === -1 || reply.status === 0) {
        return { line: `lighthouse: ${url} gave no response`, reason: noResponse, mayMend };
      }
      if (reply.status !== 200) {
        return { line: `lighthouse: ${url} answered HTTP ${reply.status}, not 200`, reason: wrongStatus, mayMend };
      }
      if (reply.sha256 === undefined) {
        return { line: `lighthouse: ${url} could not be decoded`, reason: unverified, mayMend };
      }
      if (reply.sha256 !== built.sha256) {
        return { line: `lighthouse: ${url} is not ${built.name}`, reason: mismatch, mayMend };
      }
      if (clock === undefined) return undefined;
      const received = recordedHeaders(reply.rawHeaders ?? []);
      const wrong = [
        ...headerProblems(headers, built.photo, url, received).map(({ line, policy }) => {
          if (policy === undefined) return line;
          return policy.received === undefined
            ? `${line} (built policy ${policy.built})`
            : `${line} (received policy ${policy.received}, built ${policy.built})`;
        }),
        ...(page ? robotsTagProblem(headers, url, received) : []),
      ];
      if (wrong.length === 0) return undefined;
      return { line: `lighthouse: ${url} came ${wrong.join(" and ")}`, reason: headersDiffer, mayMend };
    } catch (error) {
      signal?.throwIfAborted();
      const cause = error instanceof IncompleteResponseError ? error.cause : error;
      if (cause instanceof LateReplyError && atMostMs !== undefined && atMostMs <= LIVE_REQUEST_TIMEOUT_MS) {
        return "cut off";
      }
      if (error instanceof IncompleteResponseError) {
        return {
          line: `lighthouse: ${safeUrl(url, siteDir)} answered HTTP ${error.status} but the body was incomplete: ${redactUrls(error.message)}`,
          reason: error.status === 200 ? unverified : wrongStatus,
        };
      }
      return { line: `lighthouse: ${url} could not be fetched: ${redactUrls(message(error))}`, reason: noResponse };
    }
  };
  const report = (findings: readonly Finding[]) => ({
    problems: findings.map((finding) => printable(finding.line)),
    summary: [...new Set(findings.map((finding) => finding.reason))].join("; "),
  });
  /** An address's findings in the order they are reported: what no later answer can change, then the last pass's. */
  interface Row {
    lasting: Finding[];
    target?: Target;
    now?: Finding | undefined;
  }
  const rows: Row[] = [...found].map(([line, reason]) => ({ lasting: [{ line, reason }] }));
  for (const [address, path] of addresses) {
    const url = `${origin}${address}`;
    const built = expectedFile(siteDir, path, url, photos);
    if ("problem" in built) {
      rows.push({ lasting: [{ line: built.problem, reason: unverified }] });
      continue;
    }
    const lasting = [...(sizes.get(address) ?? [])].flatMap((size): Finding[] => {
      const problem = sizeProblem(url, size, built);
      return problem === undefined ? [] : [{ line: problem, reason: mismatch }];
    });
    const page = pages.some((measured) => measured.path === path);
    rows.push({ lasting, target: { url, built, page, probes: 0, matched: 0 } });
  }
  const window = `${LIVE_FRESH_WINDOW_MS / 1000} s`;
  if (unsupported.length > 0) return report(rows.flatMap(({ lasting }) => lasting));
  for (;;) {
    // One iterator shared by every worker, so each file is asked for once a pass.
    const queue = rows.values();
    const worker = async (): Promise<void> => {
      for (const row of queue) {
        const { target } = row;
        if (target === undefined) continue;
        const remaining = left();
        const finding = remaining !== undefined && remaining <= 0 ? "cut off" : await ask(target, remaining);
        if (finding === "cut off" || (left() ?? 0) < 0) {
          const line = `lighthouse: ${target.url} was not checked before the ${window} limit`;
          row.now = { line, reason: unverified, mayMend: true };
          continue;
        }
        row.now = finding;
        target.probes += 1;
        if (finding === undefined) target.matched += 1;
        else target.last = finding;
      }
    };
    // After the runs there is no window to fit in, and that check stays one request at a time.
    await Promise.all(Array.from({ length: clock === undefined ? 1 : LIVE_CONCURRENCY }, worker));
    const findings = rows.flatMap(({ lasting, now }) => (now === undefined ? lasting : [...lasting, now]));
    const waiting = clock !== undefined && findings.length > 0 && findings.every((finding) => finding.mayMend);
    if (!waiting) return report(findings);
    if ((left() ?? 0) <= LIVE_RETRY_DELAY_MS) {
      return report(
        rows.flatMap(({ target, now }): Finding[] => {
          if (target?.last === undefined) return now === undefined ? [] : [now];
          const { last, matched, probes } = target;
          const seen = matched === 0 ? `never matched within ${window}` : `matched on ${matched} of ${probes} probes`;
          return [{ line: `${last.line}: ${seen}`, reason: last.reason }];
        }),
      );
    }
    await clock.sleep(LIVE_RETRY_DELAY_MS, signal);
    signal?.throwIfAborted();
  }
}

/** Per-URL diagnostics for callers that do not need the CLI summary. */
export async function liveBuildProblems(...args: Parameters<typeof checkLiveBuild>): Promise<string[]> {
  return (await checkLiveBuild(...args)).problems;
}

const ROBOTS_UNVERIFIED = "robots.txt could not be verified";

/** The per-file diagnostics identify verified byte differences. A missing body or header proves no such difference. */
export function receivedBodyFailure(runs: readonly RunMetrics[]): string {
  if (runs.some((run) => run.robotsTxt.status === null)) return ROBOTS_UNVERIFIED;
  return "Lighthouse could not verify the responses against the build";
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
 * Built files carry the build's headers, a drawing's and a script's as much as a page's:
 * each one the built `_headers` sets on the response's URL (its security headers, its `Cache-Control`) must have
 * reached Chromium with exactly the value the rules give, so an edge that strips `Cross-Origin-Resource-Policy` from
 * an image, or rewrites any other, fails the result. A header the rules do not set on that URL is the server's own and
 * not checked; one the rules set that the gatherer does not record (`RECORDED_HEADERS`) fails, as it cannot be
 * checked. The local server (`wrangler dev`) applies `_headers` as the edge does, `Strict-Transport-Security`
 * included over http, so both modes check every one.
 *
 * Chromium may reach only `origin` (`chromeFlags`); a response from any other http(s) origin in a run's requests,
 * bodies or documents shows those rules did not hold, and fails. Runs in both modes: locally `siteDir` is the folder
 * the sealed build was copied from. A photo in `photos` is held to its listed hash and size cap in place of a built
 * file, and to the photo Worker's fixed headers. Returns one line per URL that fails; none when every one is this build's.
 */
export function receivedBodyProblems(
  siteDir: string,
  origin: string,
  runs: readonly RunMetrics[],
  photos: readonly Photo[] = [],
): string[] {
  const found = new Set<string>();
  const bare = (url: string): string => url.replace(/#.*$/, "");
  const robots = builtDigest(siteDir, "/robots.txt", `${origin}/robots.txt`);
  const headers = builtHeaders(siteDir);
  for (const line of unrecordedHeaders(headers)) found.add(line);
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
    else if (run.robotsTxt.status === null) found.add(`lighthouse: ${ROBOTS_UNVERIFIED}`);
    else if (run.robotsTxt.status !== 200) {
      found.add(`lighthouse: a run's SEO score read a robots.txt that answered HTTP ${run.robotsTxt.status}, not 200`);
    } else if (run.robotsTxt.sha256 === null) {
      found.add("lighthouse: a run's SEO score read a robots.txt whose body could not be verified");
    } else if (run.robotsTxt.sha256 !== robots.sha256) {
      found.add(`lighthouse: a run's SEO score read a robots.txt that is not the built file ${robots.file}`);
    }
    // A document response is in the run's bodies too; the two lists' lines for it are the same, so it counts once.
    for (const response of [...run.documents, ...run.bodies]) {
      const site = sitePath(response.url, origin, builtSha256(siteDir));
      // A refused URL is reported below.
      if (site === undefined || "refused" in site) continue;
      const where = safeUrl(`${origin}${site.path}`, siteDir);
      const photo = photos.some((listed) => listed.path === site.path);
      for (const { line } of headerProblems(headers, photo, response.url, response.headers)) {
        found.add(`lighthouse: a run received ${where} ${line}, so the result is not this build's`);
      }
    }
    for (const document of run.documents) {
      const site = sitePath(document.url, origin, builtSha256(siteDir));
      if (site === undefined || "refused" in site) continue;
      const where = safeUrl(`${origin}${site.path}`, siteDir);
      for (const line of robotsTagProblem(headers, document.url, document.headers)) {
        found.add(`lighthouse: a run received ${where} ${line}, so its SEO score is not this build's`);
      }
    }
    const bodies = new Map<string, ReceivedBody[]>();
    for (const body of run.bodies) bodies.set(bare(body.url), [...(bodies.get(bare(body.url)) ?? []), body]);
    const urls = new Set([...loadedRequests([run]).map((request) => request.url), ...run.bodies.map((b) => b.url)]);
    for (const url of new Set([...urls].map(bare))) {
      const site = sitePath(url, origin, builtSha256(siteDir));
      if (site === undefined) continue;
      if ("refused" in site) {
        found.add(`lighthouse: ${safeUrl(site.url, siteDir)} ${site.refused}, so it cannot be this build's`);
        continue;
      }
      const built = expectedFile(siteDir, site.path, `${origin}${site.path}`, photos);
      if ("problem" in built) {
        found.add(built.problem);
        continue;
      }
      const received = bodies.get(url) ?? [];
      if (received.length === 0) {
        found.add(`lighthouse: a run kept no response body for ${url}, so it cannot be verified as ${built.name}`);
      }
      if (built.photo) {
        for (const request of run.loaded.filter((row) => bare(row.url) === url)) {
          const problem = sizeProblem(url, request.size, built);
          if (problem !== undefined) found.add(problem);
        }
      }
      for (const body of received) {
        if ("error" in body) {
          found.add(
            `lighthouse: a run's response body for ${url} could not be read (${redactUrls(body.error)}), so it cannot be verified as ${built.name}`,
          );
        } else if (body.sha256 !== built.sha256) {
          found.add(`lighthouse: a run received ${url} with a body that is not ${built.name}`);
        }
      }
    }
  }
  return [...found].map(printable);
}

/**
 * One line per response of a page's runs that came with another Content-Security-Policy than its build sends: the page,
 * the run, the address, a short hash of both policies (never their text), and the Cloudflare location and cache status
 * that answered. `receivedBodyProblems` fails the check; these lines show which release's policy came, and from where.
 */
export function policyDiagnosticLines(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  siteDir: string,
  photos: readonly Photo[] = [],
): string[] {
  const headers = builtHeaders(siteDir);
  return runs.flatMap((run, i) => {
    const lines = [...run.documents, ...run.bodies].flatMap(({ url, headers: received }) => {
      const path = URL.parse(url)?.pathname;
      const photo = photos.some((listed) => listed.path === path);
      const wrong = headerProblems(headers, photo, url, received).find(({ policy }) => policy !== undefined)?.policy;
      if (wrong === undefined) return [];
      const edge =
        url === run.mainDocument ? run.navigationDiagnostics : run.fileEdges?.find((file) => file.url === url);
      return [
        [
          `lighthouse: wrong policy ${page.name} (${page.path}) run ${i + 1} ${safeUrl(url, siteDir)}`,
          `received=${wrong.received ?? "none"}`,
          `built=${wrong.built}`,
          `edgeLocation=${edge?.edgeLocation ?? "unavailable"}`,
          `cacheStatus=${edge?.cacheStatus ?? "unavailable"}`,
        ].join(" "),
      ];
    });
    return [...new Set(lines)];
  });
}

/** Chromium's request kinds (the DevTools protocol's `Network.ResourceType`): the only ones a line may name. */
const RESOURCE_TYPES: ReadonlySet<string> = new Set([
  ...["Document", "Stylesheet", "Image", "Media", "Font", "Script", "TextTrack", "XHR", "Fetch", "Prefetch"],
  ...["EventSource", "WebSocket", "Manifest", "SignedExchange", "Ping", "CSPViolationReport", "Preflight", "FedCM"],
  "Other",
]);

/** What kind of address each pattern is, first match first. Read with a `?` if there is one: an exact one allows none. */
const ADDRESS_KINDS: readonly (readonly [RegExp, string])[] = [
  [new RegExp(`^${SPECULATION_RULES_PATH}$`), "speculation rules endpoint"],
  [/^\/cdn-cgi\//, "other /cdn-cgi/ address"],
  [/^\/assets\/later-(?:index|data)-[0-9a-f]{8}\.json$/, "later-cards file name"],
  [/^\/assets\//, "other /assets/ address"],
  [/^\/photos\//, "/photos/ address"],
  [/^\/drawings\//, "/drawings/ address"],
];

/**
 * For the log only: one line per load for each address of `origin` that is neither a built file nor a listed photo,
 * which `checkLiveBuild` and `receivedBodyProblems` fail without naming (`WITHHELD_PATH`). Every word is fixed here or
 * is a whole number: nothing of the address, its query, its type or a header is copied, since the measured site
 * chooses them and the log is public. `restMatchesBuild` is `yes` only when every other request of the same load is
 * recorded as answered 200 at its file's length, and `receivedBodyProblems` finds nothing wrong with them, so a stray
 * request can be told from a load that was not this build's. It never says what was wrong.
 */
export function unknownAddressLines(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  origin: string,
  siteDir: string,
  photos: readonly Photo[] = [],
): string[] {
  const unknown = (raw: string): boolean => {
    const url = URL.parse(raw);
    return url !== null && url.origin === origin && "problem" in expectedFile(siteDir, url.pathname, raw, photos);
  };
  const known = ({ url }: { url: string }): boolean => !unknown(url);
  const answered = (request: LoadedRequest | { url: string }): boolean => {
    if (!("status" in request) || request.status !== 200) return false;
    const file = expectedFile(siteDir, URL.parse(request.url)?.pathname ?? "", request.url, photos);
    return !("problem" in file) && sizeProblem(request.url, request.size, file) === undefined;
  };
  const list = <T>(values: readonly T[]): string => [...new Set(values)].join(",") || "unavailable";
  const whole = (value: number, least: number): string =>
    Number.isSafeInteger(value) && value >= least ? String(value) : "unavailable";
  return runs.flatMap((run, i) => {
    const bare = (request: { url: string }): string => request.url.replace(/#.*$/, "");
    const everywhere = [...loadedRequests([run]), ...run.bodies, ...run.documents];
    const addresses = new Set(everywhere.filter((request) => !known(request)).map(bare));
    if (addresses.size === 0) return [];
    const { lcpImage } = run;
    const rest: RunMetrics = {
      ...run,
      loaded: run.loaded.filter(known),
      neededBeforeLcp: run.neededBeforeLcp.filter(known),
      bodies: run.bodies.filter(known),
      documents: run.documents.filter(known),
      lcpImage: lcpImage !== undefined && unknown(lcpImage) ? undefined : lcpImage,
    };
    const matches =
      loadedRequests([rest]).every(answered) && receivedBodyProblems(siteDir, origin, [rest], photos).length === 0;
    const nav = run.navigationDiagnostics;
    return [...addresses].map((url) => {
      const rows = run.loaded.filter((request) => bare(request) === url);
      const named = (run.requested ?? []).filter((request) => bare(request) === url);
      // `search` is empty for a bare `?`, which the check refuses all the same.
      const path = new URL(url).pathname + (url.includes("?") ? "?" : "");
      const kind = ADDRESS_KINDS.find(([pattern]) => pattern.test(path))?.[1] ?? "unrecognised";
      const types = named.map(({ resourceType: type }) => (RESOURCE_TYPES.has(type) ? type : "unlisted"));
      return [
        `lighthouse: unknown address ${page.name} (${page.path}) run ${i + 1}: ${kind}`,
        `type=${list(types)}`,
        // Lighthouse writes -1 for a request that got no response.
        `status=${list(rows.map(({ status }) => whole(status, -1)))}`,
        `size=${list(rows.map(({ size }) => whole(size, 0)))}`,
        `speculationRulesHeader=${nav === undefined ? "unavailable" : (nav.speculationRules ?? "no")}`,
        `restMatchesBuild=${matches ? "yes" : "no"}`,
      ].join(" ");
    });
  });
}

/** The built `_headers`; no file is no rules, and the asset server then sends no X-Robots-Tag. */
function builtHeaders(siteDir: string): string {
  const file = join(siteDir, "_headers");
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

/** One line per header the built `_headers` sets that the gate does not record. */
function unrecordedHeaders(headers: string): string[] {
  return headerNames(headers)
    .filter((name) => !RECORDED.has(name))
    .map(
      (name) =>
        `lighthouse: the built _headers sets ${headerName(name)}, which the gate does not record, so no run can show it arrived`,
    );
}

/** Of a reply's headers as Node gives them (`rawHeaders`), the ones the gate records, as its gatherer keeps them. */
function recordedHeaders(rawHeaders: readonly string[]): ReceivedHeaders {
  const recorded: Record<string, string[]> = {};
  for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
    const name = (rawHeaders[i] as string).toLowerCase();
    if (RECORDED.has(name)) recorded[name] = [...(recorded[name] ?? []), rawHeaders[i + 1] as string];
  }
  return recorded;
}

/**
 * How the headers received for `url` differ from those its build sends, or for a photo the photo Worker, X-Robots-Tag
 * apart (`robotsTagProblem`). `policy` is only on a Content-Security-Policy's: a short hash of the received one, if any,
 * and of the built one, so that a received policy can be told from another build's without printing it.
 */
function headerProblems(
  headers: string,
  photo: boolean,
  url: string,
  received: ReceivedHeaders,
): { line: string; policy?: { received?: string; built: string } }[] {
  const rules = photo ? PHOTO_HEADERS : headers;
  return headerNames(rules)
    .filter((name) => name !== "x-robots-tag" && RECORDED.has(name))
    .flatMap((name) => {
      const sent = headerValues(rules, url, name);
      const expected = sent.join(", ");
      const values = received[name] ?? [];
      const got = values.map(withoutOws).join(", ");
      if (expected === "" || got === expected) return [];
      const line = headerMismatch(headerName(name), values, sent, photo ? "the photo Worker" : undefined);
      if (name !== "content-security-policy") return [{ line }];
      const short = (policy: string): string => createHash("sha256").update(policy).digest("hex").slice(0, 12);
      return [{ line, policy: { ...(values.length === 0 ? {} : { received: short(got) }), built: short(expected) } }];
    });
}

/** How a page's X-Robots-Tag differs from the one the built `_headers` sends for `url`; empty when it does not. */
function robotsTagProblem(headers: string, url: string, received: Partial<ReceivedHeaders>): string[] {
  const values = received["x-robots-tag"] ?? [];
  // The asset server joins every matching rule's value into one field; the received field boundaries stay.
  const joined = headerValues(headers, url, "x-robots-tag").join(", ");
  const expected = joined === "" ? [] : [joined];
  return directives(values) === directives(expected) ? [] : [headerMismatch("X-Robots-Tag", values, expected)];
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
function headerMismatch(
  name: string,
  received: readonly string[],
  sent: readonly string[],
  source = "the built _headers",
): string {
  if (received.length === 0) return `without the ${name} header ${source} sends`;
  const article = /^[AEIOUX]/.test(name) ? "an" : "a";
  if (sent.length === 0) return `with ${article} ${name} header ${source} does not send`;
  return `with ${article} ${name} value other than ${source} sends`;
}

/** A lower-case header name as it is usually written: `strict-transport-security` as `Strict-Transport-Security`. */
function headerName(name: string): string {
  return name.replace(/(^|-)([a-z])/g, (_match, dash: string, letter: string) => `${dash}${letter.toUpperCase()}`);
}

/** What a same-origin URL must be: a built file of exactly `size` bytes, or a photo of at most that many. */
interface ExpectedFile {
  /** The file as a diagnostic names it. */
  name: string;
  size: number;
  sha256: string;
  photo: boolean;
}

/** The listed photo a site path names, else the built file it is served from, or the line saying why there is neither. */
function expectedFile(
  siteDir: string,
  path: string,
  url: string,
  photos: readonly Photo[],
): ExpectedFile | { problem: string } {
  const photo = photos.find((listed) => listed.path === path);
  if (photo !== undefined) {
    return { name: `the listed photo ${path}`, size: photo.maxBytes, sha256: photo.sha256, photo: true };
  }
  const built = builtDigest(siteDir, path, url);
  if ("problem" in built) return built;
  return { name: `the built file ${built.file}`, size: built.size, sha256: built.sha256, photo: false };
}

/** Why `size` bytes is not what a run should have loaded from `url`; undefined when it is. */
function sizeProblem(url: string, size: number, expected: ExpectedFile): string | undefined {
  if (expected.photo) {
    return size > expected.size
      ? `lighthouse: a run loaded ${url} as ${size} bytes, over the ${expected.size} a photo may have`
      : undefined;
  }
  return size === expected.size
    ? undefined
    : `lighthouse: a run loaded ${url} as ${size} bytes, not the ${expected.size} of ${expected.name}`;
}

/** The built file a site path is served from, with its size and SHA-256, or the line saying why there is none. */
function builtDigest(
  siteDir: string,
  path: string,
  url: string,
): { file: string; size: number; sha256: string } | { problem: string } {
  const resolved = builtFile(siteDir, path);
  if ("refused" in resolved) {
    return { problem: `lighthouse: ${safeUrl(url, siteDir)} ${resolved.refused}, so it cannot be this build's` };
  }
  // Named only when it is one of the gate's own paths: any other path the measured site chose (`safeUrl`).
  if (!isFile(join(siteDir, resolved.file))) {
    const file = GATE_PATHS.has(path) ? ` (no ${resolved.file})` : "";
    return {
      problem: `lighthouse: ${safeUrl(url, siteDir)} is not a file of the built site${file}, so it cannot be this build's`,
    };
  }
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
export function safeUrl(raw: string, siteDir?: string): string {
  const url = URL.parse(raw);
  if (url === null) return "<invalid url>";
  if (url.origin === "null") return printable(url.protocol);
  return printable(`${url.origin}${inBuild(url.pathname, siteDir) ? url.pathname : WITHHELD_PATH}`);
}

function inBuild(path: string, siteDir: string | undefined): boolean {
  if (GATE_PATHS.has(path)) return true;
  if (siteDir === undefined) return false;
  const resolved = builtFile(siteDir, path);
  return "file" in resolved && isFile(join(siteDir, resolved.file));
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
 * `true`), where the log is public and a line the measured site wrote could carry what URL cutting misses, only a fixed
 * reason matched from known Lighthouse/launcher errors with the matched measured page and finished-load count (never
 * raw log text) plus where `lhci.log` is kept; elsewhere its last `LOG_TAIL_LINES` lines (`logTail`).
 */
export function collectFailureLines(
  log: string,
  env: Readonly<Record<string, string | undefined>>,
  pages: readonly LighthousePage[] = LIGHTHOUSE_PAGES,
): string[] {
  if (env.CI === "true" || env.GITHUB_ACTIONS === "true") {
    return [
      `lighthouse: collect failed: ${diagnoseCollectFailure(log, pages)}`,
      "lighthouse: Lighthouse CI's output is not printed in CI, as it names URLs the measured site controls; it stays in lhci.log in the reports folder",
    ];
  }
  return logTail(log, LOG_TAIL_LINES).map((line) => `lhci: ${line}`);
}

const LIGHTHOUSE_ERROR_CODES = new Map(
  "NO_SPEEDLINE_FRAMES SPEEDINDEX_OF_ZERO NO_SCREENSHOTS INVALID_SPEEDLINE NO_TRACING_STARTED NO_RESOURCE_REQUEST NO_NAVSTART NO_FCP NO_DCL NO_DOCUMENT_REQUEST FAILED_DOCUMENT_REQUEST ERRORED_DOCUMENT_REQUEST INSECURE_DOCUMENT_REQUEST CHROME_INTERSTITIAL_ERROR PAGE_HUNG NOT_HTML TRACING_ALREADY_STARTED PARSING_PROBLEM READ_FAILED PROTOCOL_TIMEOUT DNS_FAILURE CRI_TIMEOUT TARGET_CRASHED INVALID_URL"
    .split(" ")
    .map((code) => [code, code] as const),
);

const COLLECT_ERROR_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/Debugger protocol timed out while connecting to Chrome\.|Lighthouse failed with exit code 67\b/, "CRI_TIMEOUT"],
  [/Unable to connect to Chrome/, "unable to connect to Chrome"],
  [/waiting for dynamic debugging port in chrome-err\.log/, "Chrome did not open a debugging port"],
  [/ERR_LAUNCHER_NOT_INSTALLED|No Chrome installations found\./, "Chrome installation not found"],
  [/TargetCloseError|Target closed|Session closed\./, "Chrome target closed"],
  [/ConnectionClosedError|Connection closed\./, "Chrome connection closed"],
  [/Unhandled Rejection\. Reason:/, "unhandled rejection in Lighthouse"],
  [/No URLs provided to collect/, "no URLs provided to collect"],
  [/Lighthouse failed with exit code null\b/, "Lighthouse killed by signal"],
];

/** Classifies a failed `lhci collect` using only fixed constants, measured pages and finished-load count. */
export function diagnoseCollectFailure(log: string, pages: readonly LighthousePage[] = LIGHTHOUSE_PAGES): string {
  const text = log.length > 524_288 ? `${log.slice(0, 65_536)}\n${log.slice(-458_752)}` : log;
  let done = 0;
  let lastUrl = "";
  for (const line of text.split(/\r?\n/)) {
    if (/^Run #\d+\.\.\.done\.$/.test(line)) done++;
    else if (/^(?:Run #\d+\.\.\.failed!|Error: )/.test(line)) break;
    else lastUrl = /^Running Lighthouse \d+ time\(s\) on (\S+)[ \t]*$/.exec(line)?.[1] ?? lastUrl;
  }
  const url = URL.parse(lastUrl);
  const page =
    url &&
    (url.protocol === "http:" || url.protocol === "https:") &&
    !url.search &&
    !url.hash &&
    !url.username &&
    !url.password
      ? pages.find((p) => p.path === url.pathname)
      : undefined;
  const lookup = (re: RegExp): string | undefined => LIGHTHOUSE_ERROR_CODES.get(re.exec(text)?.[1] ?? "");
  const reason =
    lookup(/"runtimeError"\s*:\s*\{\s*"code"\s*:\s*"([A-Z_]{1,40})"/) ??
    lookup(/\bLighthouseError:\s*([A-Z_]{1,40})\b/) ??
    lookup(/^Runtime error encountered:[^\r\n]{0,300}\(([A-Z_]{1,40})\)[ \t]*$/m) ??
    COLLECT_ERROR_PATTERNS.find(([re]) => re.test(text))?.[1] ??
    "unrecognised";
  return `${reason}${page ? ` on ${page.name} (${page.path})` : ""} (${done} load(s) finished)`;
}

/** The Lighthouse config every run uses (`lighthouse-config.ts`). */
export const LIGHTHOUSE_CONFIG = fileURLToPath(new URL("./lighthouse-config.ts", import.meta.url));

/**
 * `lhci collect`'s arguments: `runs` runs (`LIGHTHOUSE_RUNS` unless given) of each page at `base`, each Lighthouse run with
 * `LIGHTHOUSE_CONFIG` (only the gate's categories, and the response bodies hashed) and error reporting off, then
 * `flags`. Lighthouse reads its CLI flag before any config and, when the flag is unset, uses a Sentry opt-in saved on
 * the machine. `--no-settings.…` is how Lighthouse CI passes it as `false`: `--settings.enableErrorReporting=false`
 * arrives as the string "false", which Lighthouse reads as on.
 *
 * `--no-lighthouserc` stops Lighthouse CI loading a `lighthouserc` file it finds in its working folder
 * (`hasOptedOutOfRcDetection` in `@lhci/utils/src/lighthouserc.js`): its settings would be merged with these and could
 * replace the Chromium flags or the config, or switch the runs to PageSpeed Insights, which sends the URL to Google.
 * `lhciEnv` keeps the `LHCI_*` variables, which do the same, from reaching it.
 */
export function collectArgs(
  base: string,
  flags: readonly string[],
  pages: readonly LighthousePage[] = LIGHTHOUSE_PAGES,
  runs: 1 | typeof LIGHTHOUSE_RUNS = LIGHTHOUSE_RUNS,
): string[] {
  return [
    "collect",
    "--no-lighthouserc",
    `--numberOfRuns=${runs}`,
    ...pages.map((page) => `--url=${base}${page.path}`),
    `--settings.configPath=${LIGHTHOUSE_CONFIG}`,
    "--no-settings.enableErrorReporting",
    ...flags,
  ];
}

/**
 * The alternating URL list for paired comparison against base: `COMPARE_ROUNDS` (5) rounds, each loading the base page
 * and the PR page once per page, swapping order every round so runner drift affects both sides evenly.
 */
export function compareUrls(prOrigin: string, baseOrigin: string, pages: readonly LighthousePage[]): string[] {
  const urls: string[] = [];
  for (let round = 0; round < COMPARE_ROUNDS; round++) {
    const order = round % 2 === 0 ? [baseOrigin, prOrigin] : [prOrigin, baseOrigin];
    for (const page of pages) {
      for (const origin of order) urls.push(`${origin}${page.path}`);
    }
  }
  return urls;
}

/** `lhci collect` arguments for the paired comparison: one run per explicit alternating URL, same config and flags. */
export function compareCollectArgs(
  prOrigin: string,
  baseOrigin: string,
  flags: readonly string[],
  pages: readonly LighthousePage[],
): string[] {
  return [
    "collect",
    "--no-lighthouserc",
    "--numberOfRuns=1",
    ...compareUrls(prOrigin, baseOrigin, pages).map((url) => `--url=${url}`),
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
 * user-folder variables). Lighthouse CI reads every `LHCI_*` variable as an option (yargs `.env("LHCI")`) and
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
/** chrome-launcher's own list, then ours: Chromium obeys only the last `--disable-features` it is given. */
const DISABLED_FEATURES = [
  "Translate",
  "OptimizationHints",
  "MediaRouter",
  "DialMediaRouteProvider",
  "CalculateNativeWinOcclusion",
  "InterestFeedContentSuggestions",
  "CertificateTransparencyComponentUpdater",
  "AutofillServerCommunication",
  "PrivacySandboxSettings4",
  "SpareRendererForSitePerProcess",
];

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
 *
 * `--disable-features` adds `SpareRendererForSitePerProcess`: the site's `Cross-Origin-Opener-Policy` moves each load
 * to a new renderer, and when that is one Chromium started in advance, the trace can miss the start of the page, so
 * Lighthouse measures nothing (`NO_NAVSTART`).
 *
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
  base: string | readonly string[],
): string[] {
  const origins = typeof base === "string" ? [base] : base;
  if (origins.length === 0) {
    throw new Error("lighthouse: the measured origin cannot be written into Chromium's egress rules");
  }
  const hosts: string[] = [];
  const bypasses: string[] = [];
  for (const raw of origins) {
    const url = URL.parse(raw);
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
    if (!hosts.includes(url.hostname)) hosts.push(url.hostname);
    const entry = `${url.protocol}//${url.hostname}:${port}`;
    if (!bypasses.includes(entry)) bypasses.push(entry);
  }
  const sandboxOff =
    platform === "linux" && env.GITHUB_ACTIONS === "true" && env.RUNNER_ENVIRONMENT === "github-hosted";
  const resolverRules = `MAP * ~NOTFOUND, ${hosts.map((host) => `EXCLUDE ${host}`).join(", ")}`;
  const flags = [
    ...(sandboxOff ? ["--no-sandbox"] : []),
    `--host-resolver-rules="${resolverRules}"`,
    `--proxy-server=${EGRESS_BLOCKED_PROXY}`,
    `--proxy-bypass-list="<-loopback>;${bypasses.join(";")}"`,
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--disable-quic",
    "--disable-blink-features=SharedWorker",
    `--disable-features=${DISABLED_FEATURES.join(",")}`,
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
