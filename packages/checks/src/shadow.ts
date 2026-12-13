import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { readPhotos } from "../../pipeline/src/catalogue.ts";
import type { LighthousePage, RunMetrics } from "./lighthouse.ts";
import {
  checksFor,
  chromeFlags,
  collectArgs,
  collectFailureLines,
  lhciEnv,
  printable,
  receivedBodyProblems,
  runsByPage,
} from "./lighthouse.ts";
import { spawnGroup } from "./process-group.ts";
import type { SiteSnapshot } from "./site-fingerprint.ts";
import { isValidServedPath } from "./site-fingerprint.ts";
import type { PageSpeedResult, ReplacedLoad, RunnerCloud, SpeedCheckResult } from "./speed-check.ts";
import { SPEED_CHECK_CONSTANTS } from "./speed-check.ts";

const TIMING_METRICS = new Set(["LCP minus TTFB", "total blocking time"]);

export interface ShadowLighthousePage {
  path: string;
  performance: number;
  accessibility: number;
  bestPractices: number;
  seo: number;
  cls: number;
  serverResponseMs: number;
  requestsBeforeLcp: number;
  loadedComplete: boolean;
  loadedFiles: string[];
  failures: string[];
}

export interface ShadowLighthouseSummary {
  ok: boolean;
  pages: ShadowLighthousePage[];
  bodyProblems: string[];
  error: string | null;
}

export interface ShadowRunArtifact {
  version: 2;
  recordedAt: string;
  runId: number | null;
  attempt: number | null;
  headSha: string;
  checkedOutSha: string;
  baseSha: string | null;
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
  replacedLoads: ReplacedLoad[];
  errors: string[];
  lighthouse: ShadowLighthouseSummary | null;
  siteSnapshot: string | null;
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
  runId: number | null;
  attempt: number | null;
  headSha: string;
  checkedOutSha: string;
  baseSha: string | null;
  event: string;
  prNumber: number | null;
  cloud: RunnerCloud;
  cpuModel: string;
  result?: SpeedCheckResult | undefined;
  calibration?: { calBlinkMs: number; calJsMs: number } | null | undefined;
  replacedLoads?: readonly ReplacedLoad[] | undefined;
  errors?: readonly string[] | undefined;
  lighthouse?: ShadowLighthouseSummary | null | undefined;
  siteSnapshot?: string | null | undefined;
  recordedAt?: string | undefined;
}): ShadowRunArtifact {
  const { refBlinkMs, refJsMs } = SPEED_CHECK_CONSTANTS;
  const calBlinkMs = opts.result?.calBlinkMs ?? opts.calibration?.calBlinkMs ?? null;
  const calJsMs = opts.result?.calJsMs ?? opts.calibration?.calJsMs ?? null;
  const blinkDiffPct = calBlinkMs === null ? null : Number((((calBlinkMs - refBlinkMs) / refBlinkMs) * 100).toFixed(2));
  const jsDiffPct = calJsMs === null ? null : Number((((calJsMs - refJsMs) / refJsMs) * 100).toFixed(2));
  const errors = [...(opts.errors ?? [])];
  const pages = opts.result?.pages ?? [];
  const replacedLoads = [...(opts.result?.replacedLoads ?? opts.replacedLoads ?? [])];
  const lighthouse = opts.lighthouse ?? null;
  const ok =
    errors.length === 0 &&
    opts.result !== undefined &&
    opts.result.ok &&
    (lighthouse === null || (lighthouse.ok && lighthouse.error === null));
  return {
    version: 2,
    recordedAt: opts.recordedAt ?? new Date().toISOString(),
    runId: opts.runId,
    attempt: opts.attempt,
    headSha: opts.headSha,
    checkedOutSha: opts.checkedOutSha,
    baseSha: opts.baseSha,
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
    replacedLoads,
    errors,
    lighthouse,
    siteSnapshot: opts.siteSnapshot ?? null,
  };
}

function resolveServedFile(files: ReadonlyMap<string, string>, rawUrl: string, origin: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.origin !== origin || parsed.search !== "") return null;
  if (/%2f|%5c/i.test(parsed.pathname)) return null;
  let dec = "";
  try {
    dec = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  const rel = dec === "/" ? "index.html" : dec.slice(1);
  if (!dec.startsWith("/") || !isValidServedPath(rel)) return null;
  const hits = (dec === "/" ? ["index.html"] : [rel, `${rel}.html`, `${rel}/index.html`]).filter((f) => files.has(f));
  return hits.length === 1 ? (hits[0] as string) : null;
}

function extractLoadedFiles(
  page: LighthousePage,
  run: RunMetrics,
  origin: string,
  headSnapshot: SiteSnapshot | null,
): { loadedComplete: boolean; loadedFiles: string[] } {
  if (!headSnapshot) return { loadedComplete: false, loadedFiles: [] };
  const bare = (url: string): string => url.replace(/#.*$/, "");
  const pageHref = new URL(page.path, origin).href;
  const out = new Set<string>();
  const addUrl = (rawUrl: string): string | null => {
    const file = resolveServedFile(headSnapshot.files, rawUrl, origin);
    if (!file) return null;
    out.add(file);
    return file;
  };
  if (run.mainDocument !== pageHref || !addUrl(pageHref)) return { loadedComplete: false, loadedFiles: [] };
  if (!run.loaded.some((r) => bare(r.url) === pageHref) || !run.documents.some((d) => bare(d.url) === pageHref)) {
    return { loadedComplete: false, loadedFiles: [] };
  }
  const seenBodies = new Set<string>();
  for (const b of run.bodies) {
    if ("error" in b) return { loadedComplete: false, loadedFiles: [] };
    const file = addUrl(b.url);
    if (!file || headSnapshot.files.get(file) !== b.sha256) return { loadedComplete: false, loadedFiles: [] };
    seenBodies.add(bare(b.url));
  }
  for (const r of run.loaded) {
    const file = addUrl(r.url);
    if (!file || r.status !== 200 || r.finished !== true || !seenBodies.has(bare(r.url))) {
      return { loadedComplete: false, loadedFiles: [] };
    }
  }
  const loadedUrls = new Set(run.loaded.map((r) => bare(r.url)));
  for (const url of seenBodies) {
    if (!loadedUrls.has(url)) return { loadedComplete: false, loadedFiles: [] };
  }
  for (const u of [...run.documents, ...run.neededBeforeLcp, ...run.startedBeforeLcp].map((x) => x.url)) {
    if (!addUrl(u)) return { loadedComplete: false, loadedFiles: [] };
  }
  if (run.lcpImage && !addUrl(run.lcpImage)) return { loadedComplete: false, loadedFiles: [] };
  return { loadedComplete: true, loadedFiles: [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };
}

/** Evaluates 1-run Lighthouse reports against every non-timing budget in `lighthouse.ts`. */
export function evaluateOneRunLighthouse(
  pages: readonly LighthousePage[],
  runsByUrl: ReadonlyMap<string, RunMetrics[]>,
  origin: string,
  siteDir: string,
  headSnapshot: SiteSnapshot | null,
  photos: ReturnType<typeof readPhotos>,
): ShadowLighthouseSummary {
  const allRuns = [...runsByUrl.values()].flat();
  const bodyProblems = receivedBodyProblems(siteDir, origin, allRuns, photos).map(printable);
  const pageResults: ShadowLighthousePage[] = [];

  for (const page of pages) {
    const pageRuns = runsByUrl.get(new URL(page.path, origin).href) ?? [];
    if (pageRuns.length !== 1) {
      pageResults.push({
        path: page.path,
        performance: 0,
        accessibility: 0,
        bestPractices: 0,
        seo: 0,
        cls: 0,
        serverResponseMs: 0,
        requestsBeforeLcp: 0,
        loadedComplete: false,
        loadedFiles: [],
        failures: [`expected 1 Lighthouse run, got ${pageRuns.length}`],
      });
      continue;
    }
    const run = pageRuns[0] as RunMetrics;
    const failures: string[] = [];
    for (const check of checksFor(page, false)) {
      if (TIMING_METRICS.has(check.metric)) continue;
      const value = check.value(run);
      if (!check.pass(value)) {
        failures.push(printable(`${check.metric}: ${check.format(value)} (budget ${check.budget})`));
      }
    }
    if (page.lead === "image") {
      const okImg = run.lcpImage !== undefined && run.startedBeforeLcp.some((r) => r.url === run.lcpImage);
      if (!okImg) failures.push("LCP image: largest paint is not an image requested before LCP");
    }
    const loaded = extractLoadedFiles(page, run, origin, headSnapshot);
    pageResults.push({
      path: page.path,
      performance: Math.round(run.performance * 100),
      accessibility: Math.round(run.accessibility * 100),
      bestPractices: Math.round(run.bestPractices * 100),
      seo: Math.round(run.seo * 100),
      cls: Number(run.cls.toFixed(4)),
      serverResponseMs: Math.round(run.serverResponse),
      requestsBeforeLcp: run.neededBeforeLcp.length,
      loadedComplete: loaded.loadedComplete,
      loadedFiles: loaded.loadedFiles,
      failures,
    });
  }

  return {
    ok: bodyProblems.length === 0 && pageResults.every((p) => p.failures.length === 0),
    pages: pageResults,
    bodyProblems,
    error: null,
  };
}

/** Runs Lighthouse once per page on `baseUrl` reusing `lighthouse.ts` config, flags, env, and checks. */
export async function runOneRunLighthouse(opts: {
  repoRoot: string;
  baseUrl: string;
  siteDir: string;
  pages: readonly LighthousePage[];
  headSnapshot: SiteSnapshot | null;
  onSpawn?: (proc: ReturnType<typeof spawnGroup>) => void;
}): Promise<ShadowLighthouseSummary> {
  const work = mkdtempSync(join(tmpdir(), "carry-lh-shadow-"));
  const chrome = process.env.CHROME_PATH?.trim() || (await import("@playwright/test")).chromium.executablePath();
  const flags = chromeFlags(process.platform, process.env, opts.baseUrl);
  const args = collectArgs(opts.baseUrl, flags, opts.pages).map((a) =>
    a.startsWith("--numberOfRuns=") ? "--numberOfRuns=1" : a,
  );
  const logPath = join(work, "lhci.log");
  try {
    const log = openSync(logPath, "w");
    let collect: ReturnType<typeof spawnGroup>;
    try {
      collect = spawnGroup(join(opts.repoRoot, "node_modules", ".bin", "lhci"), args, {
        cwd: work,
        env: lhciEnv(process.env, chrome),
        stdio: ["ignore", log, log],
      });
    } finally {
      closeSync(log);
    }
    opts.onSpawn?.(collect);
    const code = await collect.exited;
    if (code !== 0) {
      const tail = collectFailureLines(readFileSync(logPath, "utf8"), process.env).join(" | ");
      return {
        ok: false,
        pages: [],
        bodyProblems: [],
        error: printable(`lhci collect (1 run) exited with ${code}${tail ? `: ${tail}` : ""}`),
      };
    }
    const resultsDir = join(work, ".lighthouseci");
    const runs = runsByPage(
      readdirSync(resultsDir)
        .filter((f) => /^lhr-.*\.json$/.test(f))
        .map((name) => ({ name, lhr: JSON.parse(readFileSync(join(resultsDir, name), "utf8")) as unknown })),
    );
    const photos = readPhotos(opts.repoRoot);
    return evaluateOneRunLighthouse(opts.pages, runs, opts.baseUrl, opts.siteDir, opts.headSnapshot, photos);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
