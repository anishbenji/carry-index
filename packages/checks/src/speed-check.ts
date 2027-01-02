import { readFileSync } from "node:fs";
import type { Browser } from "@playwright/test";
import { chromium } from "@playwright/test";
import type { LighthousePage } from "./lighthouse.ts";
import { LIGHTHOUSE_PAGES, pagesToMeasure } from "./lighthouse.ts";
import type { LoadDiagnostics } from "./speed-diagnostics.ts";
import { loadDiagnostics } from "./speed-diagnostics.ts";

/**
 * Frozen calibration and budget constants (AWS `ubuntu-24.04` reference `tdur` medians).
 * Only the owner updates `refBlinkMs` / `refJsMs` via an ADR-0017 amendment if `/__cal__`,
 * Chromium's major version, or AWS runner CPUs shift AWS medians by >5%.
 */
export const SPEED_CHECK_CONSTANTS = {
  refBlinkMs: 24.01,
  refJsMs: 16.72,
  textLcpLimitMs: 85,
  imageLcpLimitMs: 300,
  tbtLimitMs: 50,
  runsPerPage: 3,
  postLoadQuietMs: 1000,
  tbtMobileMultiplier: 4,
  singleRunAwsWarnPct: 12,
  medianAwsWarnPct: 5,
  medianAwsMinRuns: 10,
} as const;

export type RunnerCloud = "AWS" | "Azure" | "Local" | "Other";

const TRACE_CATEGORIES = [
  "toplevel",
  "devtools.timeline",
  "blink.user_timing",
  "loading",
  "v8.execute",
  "disabled-by-default-lighthouse",
].join(",");

const CONTROLS_SCRIPT_RE =
  /\/assets\/(?:controls|home-controls|listing-controls|bag-controls|listing|bags)-[A-Za-z0-9_-]+\.js/;
const JS_SPAN_NAMES = new Set([
  "EvaluateScript",
  "v8.evaluateModule",
  "FunctionCall",
  "v8.compile",
  "v8.compileModule",
]);

export interface TraceEvent {
  name: string;
  ph: string;
  ts: number;
  dur?: number;
  tdur?: number;
  pid: number;
  tid: number;
  args?: Record<string, unknown>;
}

export interface PostFcpTask {
  blinkMs: number;
  jsMs: number;
}

export interface RawTraceReading {
  wallLcpAfterTtfbMs: number;
  idleWaitMs: number;
  preLcpBlinkMs: number;
  preLcpJsMs: number;
  totalBlinkMs: number;
  totalJsMs: number;
  maxTimerWaitMs: number;
  forcedReflowPrePaint: number;
  controlsMatched: boolean;
  postFcpTasks: PostFcpTask[];
  /** What the page's start was worked out from when the trace had no start mark for it; null when it had one. */
  startRecoveredFrom: StartAnchor | null;
  figures: LoadFigures;
  diagnostics?: LoadDiagnostics | null;
}

/**
 * How the counting of work before the paint ended. Only `cut` stops it, at the controls script's start; every other
 * case counts up to the paint.
 */
export type Counting = "cut" | "paint-late" | "controls-before-commit" | "controls-after-paint" | "no-controls";

/**
 * What a load's score does not show, saved so that another way of counting can be tried on real loads. No verdict
 * reads it. Times are from the first byte.
 */
export interface LoadFigures {
  commitMs: number;
  controlsMs: number | null;
  firstPaintMs: number;
  paintMs: number;
  counting: Counting;
  /** Work up to the paint, with no cut. */
  blinkToPaintMs: number;
  jsToPaintMs: number;
  /** The part of that from the controls script's start on, whoever did it. */
  blinkFromControlsMs: number;
  jsFromControlsMs: number;
  /** The part of that script time spent in the controls script itself. */
  controlsOwnJsMs: number;
}

export type StartAnchor = "load event" | "first paint";

/** The page's own navigation times, in ms from its start, and the frame it loaded in. */
export interface PageTimes {
  mainFrameId: string;
  loadEventStartMs: number;
  /** 0 when the page has not painted. */
  fcpMs: number;
  responseStartMs: number;
  /** The page's own largest-paint entries, for the log only. */
  largestPaints?: unknown;
}

export interface PageSpeedResult {
  page: LighthousePage;
  scaledLcpMs: number;
  scaledTbtMs: number;
  lcpLimitMs: number;
  wallLcpMs: number;
  idleWaitMs: number;
  preLcpBlinkMs: number;
  preLcpJsMs: number;
  maxTimerWaitMs: number;
  forcedReflowPrePaint: number;
  blockingCount: number;
  preloadFonts: number;
  fontBlockRules: number;
  controlsMatched: boolean;
  controlsMatchedLoads: number;
  totalLoads: number;
  failures: string[];
}

export interface ReplacedLoad {
  path: string;
  round: number;
}

export interface RecoveredLoad extends ReplacedLoad {
  from: StartAnchor;
}

export class MissingLcpError extends Error {
  constructor(url: string, missing = "no largest contentful paint recorded") {
    super(`Measurement error on ${url}: ${missing}`);
    this.name = "MissingLcpError";
  }
}

export interface SpeedCheckResult {
  ok: boolean;
  cloud: RunnerCloud;
  calBlinkMs: number;
  calJsMs: number;
  calSamples: Array<{ blinkMs: number; jsMs: number }>;
  pages: PageSpeedResult[];
  replacedLoads: ReplacedLoad[];
  /** Loads kept although the trace had no start mark for the page; calibration loads are listed as `/__cal__`. */
  recoveredLoads: RecoveredLoad[];
  loads: PageLoads[];
}

/** A page's loads as measured; `order` is a load's place among all the run's page loads. */
export interface PageLoads {
  path: string;
  readings: readonly (RawTraceReading & { order: number })[];
}

export function detectRunnerCloud(dmiText?: string): RunnerCloud {
  let text = dmiText;
  if (text === undefined) {
    if (process.platform !== "linux") return "Local";
    const parts: string[] = [];
    for (const file of [
      "/sys/class/dmi/id/sys_vendor",
      "/sys/class/dmi/id/product_name",
      "/sys/class/dmi/id/bios_vendor",
    ]) {
      try {
        parts.push(readFileSync(file, "utf8").trim());
      } catch {
        // Ignore unavailable sysfs files.
      }
    }
    text = parts.join(" ");
  }
  if (/amazon|ec2|aws/i.test(text)) return "AWS";
  if (/microsoft|azure|hyper-v/i.test(text)) return "Azure";
  return "Other";
}

function formatSignedPct(pct: number): string {
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

export function formatCalibrationSummary(
  cloud: RunnerCloud,
  calBlinkMs: number,
  calJsMs: number,
  cpuModel: string,
): { line: string; warning?: string } {
  const { refBlinkMs, refJsMs, singleRunAwsWarnPct } = SPEED_CHECK_CONSTANTS;
  const blinkPct = ((calBlinkMs - refBlinkMs) / refBlinkMs) * 100;
  const jsPct = ((calJsMs - refJsMs) / refJsMs) * 100;
  // The processor model is part of the reference governance: a 10-run AWS median is only read on one model.
  const line = `speed-check: cloud=${cloud} cpu=${cpuModel} calLayout=${calBlinkMs}ms (ref ${refBlinkMs}, ${formatSignedPct(blinkPct)}) calScript=${calJsMs}ms (ref ${refJsMs}, ${formatSignedPct(jsPct)})`;
  if (cloud === "AWS" && (Math.abs(blinkPct) > singleRunAwsWarnPct || Math.abs(jsPct) > singleRunAwsWarnPct)) {
    return {
      line,
      warning: `AWS calibration drift exceeded ${singleRunAwsWarnPct}% on this run (layout ${formatSignedPct(blinkPct)}, script ${formatSignedPct(jsPct)})`,
    };
  }
  return { line };
}

export function evaluateAwsDrift(
  recentAwsRuns: readonly { calBlinkMs: number; calJsMs: number }[],
): string | undefined {
  const { refBlinkMs, refJsMs, medianAwsWarnPct, medianAwsMinRuns } = SPEED_CHECK_CONSTANTS;
  if (recentAwsRuns.length < medianAwsMinRuns) return undefined;
  const medBlink = median(recentAwsRuns.map((r) => r.calBlinkMs));
  const medJs = median(recentAwsRuns.map((r) => r.calJsMs));
  const blinkPct = ((medBlink - refBlinkMs) / refBlinkMs) * 100;
  const jsPct = ((medJs - refJsMs) / refJsMs) * 100;
  if (Math.abs(blinkPct) > medianAwsWarnPct || Math.abs(jsPct) > medianAwsWarnPct) {
    return `AWS ${recentAwsRuns.length}-run median drift exceeded ${medianAwsWarnPct}% (layout ${medBlink.toFixed(2)}ms ${formatSignedPct(blinkPct)}, script ${medJs.toFixed(2)}ms ${formatSignedPct(jsPct)})`;
  }
  return undefined;
}

export function assertNavigationResponse(
  requestedUrl: string,
  finalUrl: string,
  status: number | undefined,
  redirected: boolean,
): void {
  if (status === undefined) throw new Error(`Measurement error on ${requestedUrl}: no HTTP response`);
  if (status !== 200) throw new Error(`Measurement error on ${requestedUrl}: HTTP ${status} (expected 200)`);
  if (redirected || finalUrl !== requestedUrl) {
    throw new Error(`Measurement error on ${requestedUrl}: unexpected redirect to ${finalUrl}`);
  }
}

/**
 * The pages to measure: by default the local Lighthouse run's for the site built at `siteDir` (`pagesToMeasure`), since
 * `lighthouse --one-run` leaves load and blocking time on every page to this check. Those chosen by size are still to be
 * settled (`settlePages`). `rawPagesCsv` picks from that same set, one of a page's candidates included; with `--base-url`
 * there may be no built site here, so pages with an address of their own don't need one.
 */
export function resolveSelectedPages(rawPagesCsv: string | undefined, siteDir: string): readonly LighthousePage[] {
  if (rawPagesCsv === undefined) return pagesToMeasure(false, siteDir);
  const paths = rawPagesCsv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (paths.length === 0) throw new Error("speed-check: page list is empty");
  return paths.map((path) => {
    const fixed = LIGHTHOUSE_PAGES.find((p) => p.path === path);
    if (fixed) return fixed;
    const found = pagesToMeasure(false, siteDir).find((p) => p.path === path || p.candidates?.includes(path));
    if (!found) throw new Error(`speed-check: unknown page ${path}`);
    const { candidates: _, ...page } = found;
    return { ...page, path };
  });
}

function buildCalibrationHtml(): string {
  const cards: string[] = [];
  for (let i = 0; i < 60; i++) {
    cards.push(
      `<article class="c" data-i="${i}" data-k="${i % 4}"><header class="ch"><h2>Item ${i}</h2><span class="tag">Spec ${i % 5}</span></header>` +
        `<div class="grid"><div class="box"><span class="k">Weight</span><span class="v">${800 + i * 13} g</span></div>` +
        `<div class="box"><span class="k">Volume</span><span class="v">${18 + (i % 15)} L</span></div>` +
        `<div class="box"><span class="k">Height</span><span class="v">${450 + i * 2} mm</span></div>` +
        `<div class="box"><span class="k">Width</span><span class="v">${290 + (i % 7) * 5} mm</span></div></div>` +
        `<p class="desc">Calibrated text block ${i} exercising HTML parsing, style calculation, grid layout, line breaking, and painting.</p></article>`,
    );
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Calibration</title><style>
*{box-sizing:border-box;margin:0}body{font-family:system-ui,sans-serif;line-height:1.5;background:#f3f5f4;color:#182739;padding:12px}
main{max-width:1180px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px}
.c{background:#fafbfa;border:1.5px solid #182739;padding:12px;display:flex;flex-direction:column;gap:8px}
.c[data-k="0"] .tag{border-color:#e8501a;color:#c2410c}.ch{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid #c4cfd8;padding-bottom:6px}
.c h2{font-size:16px;font-weight:700}.tag{font-size:12px;padding:2px 6px;border:1px solid #41536b;color:#41536b}
.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:6px}.box{display:flex;justify-content:space-between;background:#dde4e9;padding:4px 6px;font-size:13px}
.k{color:#41536b}.v{font-weight:600}.desc{font-size:13px;color:#182739}
</style><script>{let s=0;for(let i=0;i<2000000;i++)s=(s*31+i)|0;const a=[];for(let i=0;i<60000;i++)a.push({k:"i"+(i&63),v:(i*17+s)&1023});let c=0;for(let i=0;i<a.length;i++)c=(c+a[i].v+a[i].k.length)|0;document.documentElement.dataset.cal=String(s^c);}</script></head><body><h1>Calibration</h1><main>${cards.join("")}</main></body></html>`;
}

const CAL_HTML = buildCalibrationHtml();

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function topLevelSpans(events: readonly TraceEvent[]): TraceEvent[] {
  const out: TraceEvent[] = [];
  let lastEnd = -1;
  for (const e of events) {
    if (e.ts >= lastEnd) {
      out.push(e);
      lastEnd = e.ts + (e.dur ?? 0);
    }
  }
  return out;
}

/**
 * On GitHub's Linux machines full Chrome sometimes leaves out the page's own start mark.
 * Any other mark in the trace belongs to a blank document, often in another process, so it never stands in.
 * Blank documents in other frames fire load events too, some before the page's, hence the frame check.
 */
function recoverStart(
  events: readonly TraceEvent[],
  pageTimes: PageTimes | undefined,
  isPage: boolean,
): (Pick<TraceEvent, "pid" | "tid" | "ts"> & { from: StartAnchor }) | undefined {
  if (!pageTimes) return undefined;
  // Chrome rounds the paint's page time up to 4 ms: second choice for a page, too coarse for a calibration load.
  const anchors = [
    { from: "load event", name: "loadEventStart", pageMs: pageTimes.loadEventStartMs },
    { from: "first paint", name: "firstContentfulPaint", pageMs: pageTimes.fcpMs },
  ] as const;
  for (const { from, name, pageMs } of isPage ? anchors : anchors.slice(0, 1)) {
    const [event, ...others] = events.filter((e) => e.name === name && e.args?.frame === pageTimes.mainFrameId);
    if (event && others.length === 0 && pageMs > 0) {
      return { pid: event.pid, tid: event.tid, ts: event.ts - pageMs * 1000, from };
    }
  }
  return undefined;
}

export function analyzeTrace(
  events: readonly TraceEvent[],
  navUrl: string,
  requireLcp = true,
  pageTimes?: PageTimes,
): RawTraceReading {
  const ownMark = events.find(
    (e) =>
      e.name === "navigationStart" &&
      (e.args?.data as Record<string, unknown> | undefined)?.documentLoaderURL === navUrl,
  );
  const recovered = ownMark ? undefined : recoverStart(events, pageTimes, requireLcp);
  const start = ownMark ?? recovered;
  if (!start) {
    throw new MissingLcpError(
      navUrl,
      "no start mark recorded for the page, and neither its load event nor its first paint can replace it",
    );
  }

  const { pid, tid, ts: navTs } = start;
  let mainReqId: string | undefined;
  let responseStartTs: number | undefined;
  for (const e of events) {
    const d = e.args?.data as Record<string, unknown> | undefined;
    if (!d) continue;
    if (e.name === "ResourceSendRequest" && d.url === navUrl && e.ts >= navTs - 50_000) mainReqId = String(d.requestId);
    if (
      e.name === "ResourceReceiveResponse" &&
      mainReqId &&
      String(d.requestId) === mainReqId &&
      responseStartTs === undefined
    ) {
      responseStartTs = e.ts;
    }
  }
  // A trace that lost the start mark may have lost the response event too; counting from the start would read slow.
  const ttfbTs = responseStartTs ?? (ownMark || !pageTimes ? navTs : navTs + pageTimes.responseStartMs * 1000);

  const mainEvents = events.filter((e) => e.pid === pid && e.tid === tid && e.ts >= navTs);
  const complete = mainEvents.filter((e) => e.ph === "X" && typeof e.dur === "number");
  const firstCommit = complete.find((e) => e.name === "Commit");
  const firstCommitEndTs = firstCommit ? firstCommit.ts + (firstCommit.dur ?? 0) : navTs;

  let fcpTs: number | undefined;
  let lcp: TraceEvent | undefined;
  for (const e of mainEvents) {
    if (e.name === "firstContentfulPaint" && fcpTs === undefined) fcpTs = e.ts;
    if (e.name === "largestContentfulPaint::Candidate") lcp = e;
  }
  if (requireLcp && lcp === undefined) {
    throw new MissingLcpError(navUrl);
  }
  const effectiveFcpTs = fcpTs ?? firstCommitEndTs;
  const effectiveLcpTs = lcp?.ts ?? effectiveFcpTs;

  const topTasks = topLevelSpans(
    complete
      .filter((e) => e.name === "RunTask" || e.name === "ThreadControllerImpl::RunTask")
      .sort((a, b) => a.ts - b.ts),
  );
  const topJsSpans = topLevelSpans(
    complete
      .filter((e) => JS_SPAN_NAMES.has(e.name) && (e.dur ?? 0) > 0)
      .sort((a, b) => a.ts - b.ts || (b.dur ?? 0) - (a.dur ?? 0)),
  );

  function splitTask(
    t: TraceEvent,
    clipStart: number,
    clipEnd: number,
    jsSpans: readonly TraceEvent[] = topJsSpans,
  ): { blinkUs: number; jsUs: number } {
    const dur = t.dur ?? 0;
    const tdur = t.tdur ?? dur;
    if (dur <= 0 || clipEnd <= clipStart) return { blinkUs: 0, jsUs: 0 };
    const winTdur = tdur * ((clipEnd - clipStart) / dur);
    let jsUs = 0;
    for (const s of jsSpans) {
      const sDur = s.dur ?? 0;
      const sEnd = s.ts + sDur;
      if (sEnd <= clipStart) continue;
      if (s.ts >= clipEnd) break;
      const ov = Math.min(sEnd, clipEnd) - Math.max(s.ts, clipStart);
      if (ov > 0 && sDur > 0) jsUs += (s.tdur ?? sDur) * (ov / sDur);
    }
    const clampedJs = Math.min(winTdur, jsUs);
    return { blinkUs: Math.max(0, winTdur - clampedJs), jsUs: clampedJs };
  }

  let controlsEvalTs = Number.POSITIVE_INFINITY;
  for (const e of complete) {
    const data = e.args?.data as Record<string, unknown> | undefined;
    const url = typeof data?.url === "string" ? data.url : "";
    if ((e.name === "v8.evaluateModule" || e.name === "EvaluateScript") && CONTROLS_SCRIPT_RE.test(url)) {
      if (e.ts < controlsEvalTs) controlsEvalTs = e.ts;
    }
  }

  const lcpWasDelayed = effectiveLcpTs - firstCommitEndTs > 35_000;
  const cpuWindowEndTs =
    !lcpWasDelayed && controlsEvalTs < effectiveLcpTs && controlsEvalTs >= firstCommitEndTs
      ? controlsEvalTs
      : effectiveLcpTs;
  const tbtStartTs = Math.min(effectiveFcpTs, controlsEvalTs);

  // Track TimerInstall -> TimerFire before LCP so parallel setTimeout delays cannot be shrunk by slow CPUs.
  const timerInstalls = new Map<string, { wallTs: number; timeoutUs: number }>();
  let maxTimerWaitUs = 0;
  for (const e of mainEvents) {
    if (e.ph === "E" || e.ts < ttfbTs || e.ts > effectiveLcpTs) continue;
    const d = e.args?.data as Record<string, unknown> | undefined;
    if (!d || d.timerId === undefined) continue;
    const id = String(d.timerId);
    if (e.name === "TimerInstall") {
      const timeoutMs = typeof d.timeout === "number" && Number.isFinite(d.timeout) ? Math.max(0, d.timeout) : 0;
      timerInstalls.set(id, { wallTs: e.ts, timeoutUs: timeoutMs * 1000 });
    } else if (e.name === "TimerFire") {
      const inst = timerInstalls.get(id);
      if (inst && inst.timeoutUs > 0) {
        maxTimerWaitUs = Math.max(maxTimerWaitUs, Math.min(Math.max(0, e.ts - inst.wallTs), inst.timeoutUs));
      }
    }
  }

  let totalBlinkUs = 0;
  let totalJsUs = 0;
  let preLcpBlinkUs = 0;
  let preLcpJsUs = 0;
  let preLcpBusyWallUs = 0;
  const postFcpTasks: PostFcpTask[] = [];

  for (const t of topTasks) {
    const dur = t.dur ?? 0;
    const tEnd = t.ts + dur;
    const full = splitTask(t, t.ts, tEnd);
    totalBlinkUs += full.blinkUs;
    totalJsUs += full.jsUs;

    const busyOv = Math.min(tEnd, effectiveLcpTs) - Math.max(t.ts, ttfbTs);
    if (busyOv > 0) preLcpBusyWallUs += busyOv;

    const cStart = Math.max(t.ts, ttfbTs);
    const cEnd = Math.min(tEnd, cpuWindowEndTs);
    if (cEnd > cStart) {
      const pre = splitTask(t, cStart, cEnd);
      preLcpBlinkUs += pre.blinkUs;
      preLcpJsUs += pre.jsUs;
    }

    if (tEnd > tbtStartTs && dur > 0) {
      const post = splitTask(t, Math.max(t.ts, tbtStartTs), tEnd);
      if (post.blinkUs + post.jsUs > 0) postFcpTasks.push({ blinkMs: post.blinkUs / 1000, jsMs: post.jsUs / 1000 });
    }
  }

  let forcedReflowPrePaint = 0;
  const reflowCutoff = Math.max(effectiveLcpTs, firstCommitEndTs);
  for (const e of complete) {
    if (e.ts < controlsEvalTs && e.ts <= reflowCutoff && (e.name === "Layout" || e.name === "UpdateLayoutTree")) {
      if (topJsSpans.some((s) => e.ts > s.ts && e.ts < s.ts + (s.dur ?? 0))) forcedReflowPrePaint++;
    }
  }

  const workBeforePaint = (fromTs: number, jsSpans?: readonly TraceEvent[]) => {
    let blinkUs = 0;
    let jsUs = 0;
    for (const t of topTasks) {
      const work = splitTask(t, Math.max(t.ts, ttfbTs, fromTs), Math.min(t.ts + (t.dur ?? 0), effectiveLcpTs), jsSpans);
      blinkUs += work.blinkUs;
      jsUs += work.jsUs;
    }
    return { blinkMs: blinkUs / 1000, jsMs: jsUs / 1000 };
  };
  const counting = (): Counting => {
    if (cpuWindowEndTs !== effectiveLcpTs) return "cut";
    if (controlsEvalTs === Number.POSITIVE_INFINITY) return "no-controls";
    if (controlsEvalTs >= effectiveLcpTs) return "controls-after-paint";
    return lcpWasDelayed ? "paint-late" : "controls-before-commit";
  };
  const fromFirstByteMs = (ts: number) => (ts - ttfbTs) / 1000;
  const toPaint = workBeforePaint(ttfbTs);
  const fromControls = workBeforePaint(controlsEvalTs);
  const controlsSpans = topJsSpans.filter((s) =>
    CONTROLS_SCRIPT_RE.test(String((s.args?.data as Record<string, unknown> | undefined)?.url ?? "")),
  );

  const wallLcpAfterTtfbMs = Math.max(0, (effectiveLcpTs - ttfbTs) / 1000);
  const idleWaitMs = Math.max(0, wallLcpAfterTtfbMs - preLcpBusyWallUs / 1000);

  return {
    wallLcpAfterTtfbMs,
    idleWaitMs,
    preLcpBlinkMs: preLcpBlinkUs / 1000,
    preLcpJsMs: preLcpJsUs / 1000,
    totalBlinkMs: totalBlinkUs / 1000,
    totalJsMs: totalJsUs / 1000,
    maxTimerWaitMs: maxTimerWaitUs / 1000,
    forcedReflowPrePaint,
    controlsMatched: controlsEvalTs < Number.POSITIVE_INFINITY,
    postFcpTasks,
    startRecoveredFrom: recovered?.from ?? null,
    figures: {
      commitMs: fromFirstByteMs(firstCommitEndTs),
      controlsMs: controlsEvalTs === Number.POSITIVE_INFINITY ? null : fromFirstByteMs(controlsEvalTs),
      firstPaintMs: fromFirstByteMs(effectiveFcpTs),
      paintMs: fromFirstByteMs(effectiveLcpTs),
      counting: counting(),
      blinkToPaintMs: toPaint.blinkMs,
      jsToPaintMs: toPaint.jsMs,
      blinkFromControlsMs: fromControls.blinkMs,
      jsFromControlsMs: fromControls.jsMs,
      controlsOwnJsMs: workBeforePaint(controlsEvalTs, controlsSpans).jsMs,
    },
    diagnostics: loadDiagnostics({
      events,
      complete,
      topTasks,
      firstByteTs: ttfbTs,
      paintTs: effectiveLcpTs,
      frame: pageTimes?.mainFrameId,
      scored: lcp,
      startTs: navTs,
      // A start worked out from the first paint can be 4 ms early: too coarse to say which layouts came before.
      paints: recovered?.from === "first paint" ? null : pageTimes?.largestPaints,
    }),
  };
}

function scaledLoadMs(
  r: Pick<RawTraceReading, "idleWaitMs" | "preLcpBlinkMs" | "preLcpJsMs" | "maxTimerWaitMs">,
  scaleBlink: number,
  scaleJs: number,
): number {
  return Math.max(r.idleWaitMs + r.preLcpBlinkMs * scaleBlink + r.preLcpJsMs * scaleJs, r.maxTimerWaitMs);
}

export function evaluateSpeedPage(
  page: LighthousePage,
  runs: readonly (Omit<RawTraceReading, "startRecoveredFrom" | "figures"> & {
    blockingCount: number;
    preloadFonts: number;
    fontBlockRules: number;
  })[],
  calBlinkMs: number,
  calJsMs: number,
  expectControls = true,
): PageSpeedResult {
  const scaleBlink = SPEED_CHECK_CONSTANTS.refBlinkMs / calBlinkMs;
  const scaleJs = SPEED_CHECK_CONSTANTS.refJsMs / calJsMs;
  const lcpLimitMs =
    page.lead === "image" ? SPEED_CHECK_CONSTANTS.imageLcpLimitMs : SPEED_CHECK_CONSTANTS.textLcpLimitMs;

  const scaledLcps = runs.map((r) => scaledLoadMs(r, scaleBlink, scaleJs));
  const scaledTbts = runs.map((r) =>
    r.postFcpTasks.reduce(
      (sum, t) =>
        sum + Math.max(0, (t.blinkMs * scaleBlink + t.jsMs * scaleJs) * SPEED_CHECK_CONSTANTS.tbtMobileMultiplier - 50),
      0,
    ),
  );

  const scaledLcpMs = Number(median(scaledLcps).toFixed(1));
  const scaledTbtMs = Number(median(scaledTbts).toFixed(1));
  const forcedReflowPrePaint = Math.max(...runs.map((r) => r.forcedReflowPrePaint));
  const blockingCount = Math.max(...runs.map((r) => r.blockingCount));
  const preloadFonts = Math.max(...runs.map((r) => r.preloadFonts));
  const fontBlockRules = Math.max(...runs.map((r) => r.fontBlockRules));
  const controlsMatchedLoads = runs.filter((r) => r.controlsMatched).length;
  const controlsMatched = runs.length > 0 && controlsMatchedLoads === runs.length;

  const failures: string[] = [];
  if (scaledLcpMs >= lcpLimitMs) failures.push(`scaled LCP-TTFB=${scaledLcpMs} ms (limit <${lcpLimitMs} ms)`);
  if (scaledTbtMs >= SPEED_CHECK_CONSTANTS.tbtLimitMs) {
    failures.push(`scaled TBT=${scaledTbtMs} ms (limit <${SPEED_CHECK_CONSTANTS.tbtLimitMs} ms)`);
  }
  if (forcedReflowPrePaint > 0) failures.push(`forced reflows before paint=${forcedReflowPrePaint} (limit 0)`);
  if (blockingCount > 0) failures.push(`render-blocking requests=${blockingCount} (limit 0)`);
  if (preloadFonts > 0) failures.push(`font preload links=${preloadFonts} (limit 0)`);
  if (fontBlockRules > 0) failures.push(`font-display:block rules=${fontBlockRules} (limit 0)`);
  if (expectControls && !controlsMatched) {
    failures.push(
      `controls script did not match filename pattern (matched ${controlsMatchedLoads}/${runs.length} loads)`,
    );
  }

  return {
    page,
    scaledLcpMs,
    scaledTbtMs,
    lcpLimitMs,
    wallLcpMs: Number(median(runs.map((r) => r.wallLcpAfterTtfbMs)).toFixed(1)),
    idleWaitMs: Number(median(runs.map((r) => r.idleWaitMs)).toFixed(1)),
    preLcpBlinkMs: Number(median(runs.map((r) => r.preLcpBlinkMs)).toFixed(2)),
    preLcpJsMs: Number(median(runs.map((r) => r.preLcpJsMs)).toFixed(2)),
    maxTimerWaitMs: Number(median(runs.map((r) => r.maxTimerWaitMs)).toFixed(1)),
    forcedReflowPrePaint,
    blockingCount,
    preloadFonts,
    fontBlockRules,
    controlsMatched,
    controlsMatchedLoads,
    totalLoads: runs.length,
    failures,
  };
}

const LOAD_COLUMNS =
  "order,counting,score,commit,controls,firstPaint,paint,idle,timer,layout,script,layoutToPaint,scriptToPaint,layoutFromControls,scriptFromControls,controlsOwn";

/** The lines a finished run prints: every load's figures first, then each page's verdict. */
export function resultLines(result: SpeedCheckResult): string[] {
  const scaleBlink = SPEED_CHECK_CONSTANTS.refBlinkMs / result.calBlinkMs;
  const scaleJs = SPEED_CHECK_CONSTANTS.refJsMs / result.calJsMs;
  const ms = (value: number | null) => (value === null ? null : Number(value.toFixed(2)));
  const figures = result.loads.map(({ path, readings }) => {
    const rows = readings.map(({ order, figures: f, ...r }) => [
      order,
      f.counting,
      ...[
        scaledLoadMs(r, scaleBlink, scaleJs),
        f.commitMs,
        f.controlsMs,
        f.firstPaintMs,
        f.paintMs,
        r.idleWaitMs,
        r.maxTimerWaitMs,
        r.preLcpBlinkMs,
        r.preLcpJsMs,
        f.blinkToPaintMs,
        f.jsToPaintMs,
        f.blinkFromControlsMs,
        f.jsFromControlsMs,
        f.controlsOwnJsMs,
      ].map(ms),
    ]);
    return `speed-check: loads ${path} ${JSON.stringify(rows)}`;
  });
  const verdicts = result.pages.map((r) => {
    const status = r.failures.length === 0 ? "PASS" : `FAIL (${r.failures.join("; ")})`;
    return `  ${r.page.path.padEnd(36)} scaledLcp=${r.scaledLcpMs}ms/<${r.lcpLimitMs}ms scaledTbt=${r.scaledTbtMs}ms wall=${r.wallLcpMs}ms idle=${r.idleWaitMs}ms controls=${r.controlsMatchedLoads}/${r.totalLoads} ${status}`;
  });
  return [
    `speed-check: calibration samples, layout and script ms: ${JSON.stringify(result.calSamples.map((c) => [c.blinkMs, c.jsMs]))}`,
    `speed-check: figures of each load, ms from the first byte: ${LOAD_COLUMNS}`,
    ...figures,
    ...verdicts,
  ];
}

async function measureOne(browser: Browser, url: string, isCal: boolean) {
  const context = await browser.newContext({
    viewport: { width: 412, height: 823 },
    deviceScaleFactor: 1.75,
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Network.enable");
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });

    const traceEvents: TraceEvent[] = [];
    cdp.on("Tracing.dataCollected", (chunk) => {
      traceEvents.push(...(chunk.value as unknown as TraceEvent[]));
    });
    const traceDone = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`Measurement error on ${url}: Tracing.tracingComplete timed out after 15000 ms`)),
        15_000,
      );
      cdp.once("Tracing.tracingComplete", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await cdp.send("Tracing.start", { categories: TRACE_CATEGORIES, transferMode: "ReportEvents" });

    let inflight = 0;
    let lastNetActivity = Date.now();
    cdp.on("Network.requestWillBeSent", () => {
      inflight++;
      lastNetActivity = Date.now();
    });
    const onNetDone = () => {
      inflight = Math.max(0, inflight - 1);
      lastNetActivity = Date.now();
    };
    cdp.on("Network.loadingFinished", onNetDone);
    cdp.on("Network.loadingFailed", onNetDone);

    const response = await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    assertNavigationResponse(url, page.url(), response?.status(), response?.request().redirectedFrom() !== null);
    if (isCal) {
      await Bun.sleep(40);
    } else {
      // Match Lighthouse's 1,000 ms post-load quiet window so late blocking tasks are captured.
      const quietMs = SPEED_CHECK_CONSTANTS.postLoadQuietMs;
      const deadline = Date.now() + 6000;
      const minDone = Date.now() + quietMs + 50;
      while (Date.now() < deadline) {
        await Bun.sleep(50);
        if (Date.now() >= minDone && inflight === 0 && Date.now() - lastNetActivity >= quietMs) break;
      }
    }

    await cdp.send("Tracing.end");
    await traceDone;

    const dom = isCal
      ? { blockingCount: 0, preloadFonts: 0, fontBlockRules: 0 }
      : await page.evaluate<{ blockingCount: number; preloadFonts: number; fontBlockRules: number }>(
          `(() => {
            const res = performance.getEntriesByType("resource");
            let fontBlockRules = 0;
            for (const sheet of document.styleSheets) {
              try {
                for (const rule of sheet.cssRules) {
                  if (rule instanceof CSSFontFaceRule && rule.style.getPropertyValue("font-display").trim() === "block") {
                    fontBlockRules++;
                  }
                }
              } catch {}
            }
            return {
              blockingCount: res.filter((r) => r.renderBlockingStatus === "blocking").length,
              preloadFonts: document.querySelectorAll('link[rel="preload"][as="font"]').length,
              fontBlockRules,
            };
          })()`,
        );

    const { frameTree } = await cdp.send("Page.getFrameTree");
    const navTimes = await page.evaluate<Omit<PageTimes, "mainFrameId">>(
      `(({ loadEventStart, responseStart }) => ({
        loadEventStartMs: loadEventStart,
        responseStartMs: responseStart,
        fcpMs: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0,
        largestPaints: (() => {
          try {
            const observer = new PerformanceObserver(() => {});
            observer.observe({ type: "largest-contentful-paint", buffered: true });
            const paints = observer.takeRecords();
            observer.disconnect();
            return paints.map(({ size, navigationId, paintTime, presentationTime }) => ({
              size, navigationId, paintTime, presentationTime,
            }));
          } catch {
            return null;
          }
        })(),
      }))(performance.getEntriesByType("navigation")[0])`,
    );
    const pageTimes = { mainFrameId: frameTree.frame.id, ...navTimes };

    return { ...dom, ...analyzeTrace(traceEvents, url, !isCal, pageTimes) };
  } finally {
    await context.close();
  }
}

/** Repeats a single load at most once per run when no largest paint was recorded; never repeats a load with a recorded largest paint. */
export async function measureWithSingleLcpRetry<T>(
  path: string,
  round: number,
  replacedLoads: ReplacedLoad[],
  runLoad: () => Promise<T>,
  onReplaced: () => void,
): Promise<T> {
  try {
    return await runLoad();
  } catch (err) {
    if (!(err instanceof MissingLcpError) || replacedLoads.length > 0) throw err;
    replacedLoads.push({ path, round });
    onReplaced();
    return await runLoad();
  }
}

export async function runSpeedCheck(opts: {
  baseUrl: string;
  pages: readonly LighthousePage[];
  runsPerPage?: number;
  onProgress?: (progress: {
    calBlinkMs: number;
    calJsMs: number;
    replacedLoads: ReplacedLoad[];
    recoveredLoads: RecoveredLoad[];
  }) => void;
}): Promise<SpeedCheckResult> {
  const { pages } = opts;
  if (pages.length === 0) throw new Error("speed-check: page list is empty");
  const cloud = detectRunnerCloud();
  const runsPerPage = Math.max(1, opts.runsPerPage ?? SPEED_CHECK_CONSTANTS.runsPerPage);
  const baseUrl = opts.baseUrl.replace(/\/$/, "");
  const calServer = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () =>
      new Response(CAL_HTML, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } }),
  });
  const calUrl = `http://127.0.0.1:${calServer.port}/__cal__`;
  const executablePath = process.env.CHROME_PATH?.trim() || chromium.executablePath();
  const args = ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"];
  if (process.platform === "linux" && process.env.GITHUB_ACTIONS === "true") args.push("--no-sandbox");
  let browser: Browser | undefined;

  try {
    browser = await chromium.launch({ headless: true, executablePath, args });
    await measureOne(browser, calUrl, true);
    const calSamples: Array<{ blinkMs: number; jsMs: number }> = [];
    const replacedLoads: ReplacedLoad[] = [];
    const recoveredLoads: RecoveredLoad[] = [];
    const reportProgress = () => {
      if (!opts.onProgress || calSamples.length === 0) return;
      opts.onProgress({
        calBlinkMs: Number(median(calSamples.map((c) => c.blinkMs)).toFixed(2)),
        calJsMs: Number(median(calSamples.map((c) => c.jsMs)).toFixed(2)),
        replacedLoads: [...replacedLoads],
        recoveredLoads: [...recoveredLoads],
      });
    };
    const sampleCal = async (round: number) => {
      if (!browser) throw new Error("speed-check: browser not initialized");
      const c = await measureOne(browser, calUrl, true);
      if (c.startRecoveredFrom) recoveredLoads.push({ path: "/__cal__", round, from: c.startRecoveredFrom });
      calSamples.push({ blinkMs: Number(c.totalBlinkMs.toFixed(2)), jsMs: Number(c.totalJsMs.toFixed(2)) });
      reportProgress();
    };
    await sampleCal(0);
    await sampleCal(0);

    const perPage = new Map<string, Array<Awaited<ReturnType<typeof measureOne>> & { order: number }>>();
    let order = 0;
    for (const p of pages) perPage.set(p.path, []);
    for (let r = 0; r < runsPerPage; r++) {
      for (const p of pages) {
        const activeBrowser = browser;
        const reading = await measureWithSingleLcpRetry(
          p.path,
          r + 1,
          replacedLoads,
          () => measureOne(activeBrowser, `${baseUrl}${p.path}`, false),
          reportProgress,
        );
        if (reading.startRecoveredFrom) {
          recoveredLoads.push({ path: p.path, round: r + 1, from: reading.startRecoveredFrom });
          reportProgress();
        }
        perPage.get(p.path)?.push({ ...reading, order: ++order });
      }
      await sampleCal(r + 1);
    }

    const calBlinkMs = Number(median(calSamples.map((c) => c.blinkMs)).toFixed(2));
    const calJsMs = Number(median(calSamples.map((c) => c.jsMs)).toFixed(2));
    if (!(calBlinkMs > 0) || !(calJsMs > 0))
      throw new Error(`Invalid /__cal__ medians: blink=${calBlinkMs} js=${calJsMs}`);

    const results = pages.map((p) => evaluateSpeedPage(p, perPage.get(p.path) ?? [], calBlinkMs, calJsMs));
    return {
      ok: results.every((r) => r.failures.length === 0),
      cloud,
      calBlinkMs,
      calJsMs,
      calSamples,
      pages: results,
      replacedLoads,
      recoveredLoads,
      loads: pages.map((p) => ({ path: p.path, readings: perPage.get(p.path) ?? [] })),
    };
  } finally {
    await browser?.close();
    calServer.stop(true);
  }
}
