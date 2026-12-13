import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import type { Browser } from "@playwright/test";
import { chromium } from "@playwright/test";
import type { LighthousePage } from "./lighthouse.ts";
import { LIGHTHOUSE_PAGES } from "./lighthouse.ts";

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

const CONTROLS_SCRIPT_RE = /\/assets\/(?:controls|listing-controls|controls-bag|listing|bags)-[A-Za-z0-9_-]+\.js/;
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
  failures: string[];
}

export interface SpeedCheckResult {
  ok: boolean;
  cloud: RunnerCloud;
  cpuModel: string;
  calBlinkMs: number;
  calJsMs: number;
  calSamples: Array<{ blinkMs: number; jsMs: number }>;
  pages: PageSpeedResult[];
}

export interface ShadowRunArtifact {
  version: 1;
  recordedAt: string;
  commit: string;
  event: string;
  prNumber: number | null;
  cloud: RunnerCloud;
  cpuModel: string;
  refBlinkMs: number;
  refJsMs: number;
  calBlinkMs: number | null;
  calJsMs: number | null;
  blinkDiffPct: number | null;
  jsDiffPct: number | null;
  ok: boolean;
  pages: PageSpeedResult[];
  errors: string[];
}

export interface SwitchoverMarksSummary {
  totalRuns: number;
  distinctPrs: number;
  targetPrs: number;
  awsRuns: number;
  targetAwsRuns: number;
  runsWithPageFailures: number;
  failedPageRows: Array<{ commit: string; prNumber: number | null; path: string; failures: string[] }>;
  measurementErrors: number;
  awsMedianBlinkMs: number | null;
  awsMedianJsMs: number | null;
  awsBlinkDiffPct: number | null;
  awsJsDiffPct: number | null;
  awsDriftWarning: string | undefined;
  readyForPr2: boolean;
  blockers: string[];
}

export function detectProcessorModel(cpuinfoText?: string): string {
  let text = cpuinfoText;
  if (text === undefined && process.platform === "linux") {
    try {
      text = readFileSync("/proc/cpuinfo", "utf8");
    } catch {
      text = undefined;
    }
  }
  if (text !== undefined) {
    const match = /^model name\s*:\s*(.+)$/m.exec(text);
    if (match?.[1]) return match[1].trim();
  }
  return cpus()[0]?.model.trim() || "unknown";
}

export function buildShadowArtifact(opts: {
  commit: string;
  event: string;
  prNumber: number | null;
  cloud: RunnerCloud;
  cpuModel: string;
  result?: SpeedCheckResult | undefined;
  errors?: readonly string[] | undefined;
  recordedAt?: string | undefined;
}): ShadowRunArtifact {
  const { refBlinkMs, refJsMs } = SPEED_CHECK_CONSTANTS;
  const calBlinkMs = opts.result?.calBlinkMs ?? null;
  const calJsMs = opts.result?.calJsMs ?? null;
  const blinkDiffPct = calBlinkMs === null ? null : Number((((calBlinkMs - refBlinkMs) / refBlinkMs) * 100).toFixed(2));
  const jsDiffPct = calJsMs === null ? null : Number((((calJsMs - refJsMs) / refJsMs) * 100).toFixed(2));
  const errors = [...(opts.errors ?? [])];
  const pages = opts.result?.pages ?? [];
  const ok = errors.length === 0 && opts.result !== undefined && opts.result.ok;
  return {
    version: 1,
    recordedAt: opts.recordedAt ?? new Date().toISOString(),
    commit: opts.commit,
    event: opts.event,
    prNumber: opts.prNumber,
    cloud: opts.cloud,
    cpuModel: opts.cpuModel,
    refBlinkMs,
    refJsMs,
    calBlinkMs,
    calJsMs,
    blinkDiffPct,
    jsDiffPct,
    ok,
    pages,
    errors,
  };
}

export function summarizeShadowRuns(runs: readonly ShadowRunArtifact[]): SwitchoverMarksSummary {
  const targetPrs = 25;
  const targetAwsRuns = SPEED_CHECK_CONSTANTS.medianAwsMinRuns;
  const sorted = [...runs].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const prs = new Set<number>();
  const awsCalRuns: Array<{ calBlinkMs: number; calJsMs: number }> = [];
  const failedPageRows: SwitchoverMarksSummary["failedPageRows"] = [];
  let runsWithPageFailures = 0;
  let measurementErrors = 0;

  for (const r of sorted) {
    if (r.prNumber !== null) prs.add(r.prNumber);
    if (r.cloud === "AWS" && r.calBlinkMs !== null && r.calJsMs !== null) {
      awsCalRuns.push({ calBlinkMs: r.calBlinkMs, calJsMs: r.calJsMs });
    }
    if (r.errors.length > 0) measurementErrors++;
    const pageFails = r.pages.filter((p) => p.failures.length > 0);
    if (pageFails.length > 0) {
      runsWithPageFailures++;
      for (const p of pageFails) {
        failedPageRows.push({ commit: r.commit, prNumber: r.prNumber, path: p.page.path, failures: p.failures });
      }
    }
  }

  const recentAws = awsCalRuns.slice(-targetAwsRuns);
  const awsMedianBlinkMs =
    recentAws.length >= targetAwsRuns ? Number(median(recentAws.map((r) => r.calBlinkMs)).toFixed(2)) : null;
  const awsMedianJsMs =
    recentAws.length >= targetAwsRuns ? Number(median(recentAws.map((r) => r.calJsMs)).toFixed(2)) : null;
  const awsBlinkDiffPct =
    awsMedianBlinkMs === null
      ? null
      : Number(
          (((awsMedianBlinkMs - SPEED_CHECK_CONSTANTS.refBlinkMs) / SPEED_CHECK_CONSTANTS.refBlinkMs) * 100).toFixed(2),
        );
  const awsJsDiffPct =
    awsMedianJsMs === null
      ? null
      : Number((((awsMedianJsMs - SPEED_CHECK_CONSTANTS.refJsMs) / SPEED_CHECK_CONSTANTS.refJsMs) * 100).toFixed(2));
  const awsDriftWarning = evaluateAwsDrift(recentAws);

  const blockers: string[] = [];
  if (prs.size < targetPrs) blockers.push(`need ${targetPrs - prs.size} more distinct PRs (${prs.size}/${targetPrs})`);
  if (awsCalRuns.length < targetAwsRuns) {
    blockers.push(`need ${targetAwsRuns - awsCalRuns.length} more AWS runs (${awsCalRuns.length}/${targetAwsRuns})`);
  }
  if (runsWithPageFailures > 0) blockers.push(`${runsWithPageFailures} run(s) had page failures (verify if unchanged)`);
  if (measurementErrors > 0) blockers.push(`${measurementErrors} measurement/crash error(s) (limit 0)`);
  if (awsDriftWarning) blockers.push(awsDriftWarning);

  return {
    totalRuns: runs.length,
    distinctPrs: prs.size,
    targetPrs,
    awsRuns: awsCalRuns.length,
    targetAwsRuns,
    runsWithPageFailures,
    failedPageRows,
    measurementErrors,
    awsMedianBlinkMs,
    awsMedianJsMs,
    awsBlinkDiffPct,
    awsJsDiffPct,
    awsDriftWarning,
    readyForPr2: blockers.length === 0,
    blockers,
  };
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
): { line: string; warning?: string } {
  const { refBlinkMs, refJsMs, singleRunAwsWarnPct } = SPEED_CHECK_CONSTANTS;
  const blinkPct = ((calBlinkMs - refBlinkMs) / refBlinkMs) * 100;
  const jsPct = ((calJsMs - refJsMs) / refJsMs) * 100;
  const line = `speed-check: cloud=${cloud} calLayout=${calBlinkMs}ms (ref ${refBlinkMs}, ${formatSignedPct(blinkPct)}) calScript=${calJsMs}ms (ref ${refJsMs}, ${formatSignedPct(jsPct)})`;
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

export function resolveSelectedPages(rawPagesCsv?: string): readonly LighthousePage[] {
  if (rawPagesCsv === undefined) return LIGHTHOUSE_PAGES;
  const paths = rawPagesCsv
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (paths.length === 0) throw new Error("speed-check: page list is empty");
  return paths.map((path) => {
    const found = LIGHTHOUSE_PAGES.find((p) => p.path === path);
    if (!found) throw new Error(`speed-check: unknown page ${path}`);
    return found;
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

export function analyzeTrace(events: readonly TraceEvent[], navUrl: string, requireLcp = true): RawTraceReading {
  const navStart =
    events.find(
      (e) =>
        e.name === "navigationStart" &&
        (e.args?.data as Record<string, unknown> | undefined)?.documentLoaderURL === navUrl,
    ) ??
    events.find(
      (e) => e.name === "navigationStart" && (e.args?.data as Record<string, unknown> | undefined)?.isLoadingMainFrame,
    );
  if (!navStart) throw new Error(`No navigationStart found for ${navUrl}`);

  const { pid, tid, ts: navTs } = navStart;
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
  const ttfbTs = responseStartTs ?? navTs;

  const mainEvents = events.filter((e) => e.pid === pid && e.tid === tid && e.ts >= navTs);
  const complete = mainEvents.filter((e) => e.ph === "X" && typeof e.dur === "number");
  const firstCommit = complete.find((e) => e.name === "Commit");
  const firstCommitEndTs = firstCommit ? firstCommit.ts + (firstCommit.dur ?? 0) : navTs;

  let fcpTs: number | undefined;
  let lcpTs: number | undefined;
  for (const e of mainEvents) {
    if (e.name === "firstContentfulPaint" && fcpTs === undefined) fcpTs = e.ts;
    if (e.name === "largestContentfulPaint::Candidate") lcpTs = e.ts;
  }
  if (requireLcp && lcpTs === undefined) {
    throw new Error(`Measurement error on ${navUrl}: no largest contentful paint recorded`);
  }
  const effectiveFcpTs = fcpTs ?? firstCommitEndTs;
  const effectiveLcpTs = lcpTs ?? effectiveFcpTs;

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

  function splitTask(t: TraceEvent, clipStart: number, clipEnd: number): { blinkUs: number; jsUs: number } {
    const dur = t.dur ?? 0;
    const tdur = t.tdur ?? dur;
    if (dur <= 0 || clipEnd <= clipStart) return { blinkUs: 0, jsUs: 0 };
    const winTdur = tdur * ((clipEnd - clipStart) / dur);
    let jsUs = 0;
    for (const s of topJsSpans) {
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
  };
}

export function evaluateSpeedPage(
  page: LighthousePage,
  runs: readonly (RawTraceReading & { blockingCount: number; preloadFonts: number; fontBlockRules: number })[],
  calBlinkMs: number,
  calJsMs: number,
  expectControls = true,
): PageSpeedResult {
  const scaleBlink = SPEED_CHECK_CONSTANTS.refBlinkMs / calBlinkMs;
  const scaleJs = SPEED_CHECK_CONSTANTS.refJsMs / calJsMs;
  const lcpLimitMs =
    page.lead === "image" ? SPEED_CHECK_CONSTANTS.imageLcpLimitMs : SPEED_CHECK_CONSTANTS.textLcpLimitMs;

  const scaledLcps = runs.map((r) =>
    Math.max(r.idleWaitMs + r.preLcpBlinkMs * scaleBlink + r.preLcpJsMs * scaleJs, r.maxTimerWaitMs),
  );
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
  const controlsMatched = runs.some((r) => r.controlsMatched);

  const failures: string[] = [];
  if (scaledLcpMs >= lcpLimitMs) failures.push(`scaled LCP-TTFB=${scaledLcpMs} ms (limit <${lcpLimitMs} ms)`);
  if (scaledTbtMs >= SPEED_CHECK_CONSTANTS.tbtLimitMs) {
    failures.push(`scaled TBT=${scaledTbtMs} ms (limit <${SPEED_CHECK_CONSTANTS.tbtLimitMs} ms)`);
  }
  if (forcedReflowPrePaint > 0) failures.push(`forced reflows before paint=${forcedReflowPrePaint} (limit 0)`);
  if (blockingCount > 0) failures.push(`render-blocking requests=${blockingCount} (limit 0)`);
  if (preloadFonts > 0) failures.push(`font preload links=${preloadFonts} (limit 0)`);
  if (fontBlockRules > 0) failures.push(`font-display:block rules=${fontBlockRules} (limit 0)`);
  if (expectControls && !controlsMatched) failures.push("controls script did not match filename pattern");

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
    failures,
  };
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
    const traceDone = new Promise<void>((resolve) => {
      cdp.once("Tracing.tracingComplete", () => resolve());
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

    return { ...dom, ...analyzeTrace(traceEvents, url, !isCal) };
  } finally {
    await context.close();
  }
}

export async function runSpeedCheck(opts: {
  baseUrl: string;
  pages?: readonly LighthousePage[];
  runsPerPage?: number;
}): Promise<SpeedCheckResult> {
  const pages = opts.pages ?? LIGHTHOUSE_PAGES;
  if (pages.length === 0) throw new Error("speed-check: page list is empty");
  const cloud = detectRunnerCloud();
  const cpuModel = detectProcessorModel();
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
    const sampleCal = async () => {
      if (!browser) throw new Error("speed-check: browser not initialized");
      const c = await measureOne(browser, calUrl, true);
      calSamples.push({ blinkMs: Number(c.totalBlinkMs.toFixed(2)), jsMs: Number(c.totalJsMs.toFixed(2)) });
    };
    await sampleCal();
    await sampleCal();

    const perPage = new Map<string, Array<Awaited<ReturnType<typeof measureOne>>>>();
    for (const p of pages) perPage.set(p.path, []);
    for (let r = 0; r < runsPerPage; r++) {
      for (const p of pages) perPage.get(p.path)?.push(await measureOne(browser, `${baseUrl}${p.path}`, false));
      await sampleCal();
    }

    const calBlinkMs = Number(median(calSamples.map((c) => c.blinkMs)).toFixed(2));
    const calJsMs = Number(median(calSamples.map((c) => c.jsMs)).toFixed(2));
    if (!(calBlinkMs > 0) || !(calJsMs > 0))
      throw new Error(`Invalid /__cal__ medians: blink=${calBlinkMs} js=${calJsMs}`);

    const results = pages.map((p) => evaluateSpeedPage(p, perPage.get(p.path) ?? [], calBlinkMs, calJsMs));
    return {
      ok: results.every((r) => r.failures.length === 0),
      cloud,
      cpuModel,
      calBlinkMs,
      calJsMs,
      calSamples,
      pages: results,
    };
  } finally {
    await browser?.close();
    calServer.stop(true);
  }
}
