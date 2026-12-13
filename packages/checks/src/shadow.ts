import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";
import { readPhotos } from "../../pipeline/src/catalogue.ts";
import type { LighthousePage, RunMetrics } from "./lighthouse.ts";
import {
  checksFor,
  chromeFlags,
  collectArgs,
  collectFailureLines,
  LIGHTHOUSE_PAGES,
  lhciEnv,
  median,
  printable,
  receivedBodyProblems,
  runsByPage,
} from "./lighthouse.ts";
import { spawnGroup } from "./process-group.ts";
import type { SiteSnapshot } from "./site-fingerprint.ts";
import { isValidServedPath, normalizeHeaders, parseSiteSnapshot } from "./site-fingerprint.ts";
import type { PageSpeedResult, RunnerCloud, SpeedCheckResult } from "./speed-check.ts";
import { evaluateAwsDrift, SPEED_CHECK_CONSTANTS } from "./speed-check.ts";

export const DEFAULT_REPO = "anishbenji/carry-index";
export const DEFAULT_WORKFLOW = "speed-check-shadow.yml";
export const ARTIFACT_FILENAME = "speed-check-shadow.json";
const MAX_ARTIFACT_BYTES = 512 * 1024;
const LISTING_CAP = 1000;
const HEX_40 = /^[0-9a-f]{40}$/;
const TIMING_METRICS = new Set(["LCP minus TTFB", "total blocking time"]);
const EXPECTED_PATHS = LIGHTHOUSE_PAGES.map((p) => p.path);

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
  errors: string[];
  lighthouse: ShadowLighthouseSummary | null;
  siteSnapshot: string | null;
}

export interface GitHubAttemptRecord {
  runId: number;
  attempt: number;
  event: string;
  headSha: string;
  baseSha: string | null;
  prNumber: number | null;
  headRepo: string | null;
  isFork: boolean;
  status: string;
  conclusion: string | null;
  createdAt: string;
  artifactRaw?: string | null;
  artifactError?: string | null;
  artifactMissing?: boolean;
}

export type PageChangeStatus =
  | { status: "unchanged" }
  | { status: "changed"; reason: string }
  | { status: "unknown"; reason: string };

export interface ClassifiedPageFailure {
  runId: number;
  attempt: number;
  prNumber: number | null;
  event: string;
  headSha: string;
  path: string;
  changeStatus: "unchanged" | "changed" | "unknown";
  changeReason?: string;
  failures: string[];
}

export interface ShadowMarksSummary {
  totalAttempts: number;
  distinctPrs: number;
  targetPrs: number;
  awsRuns: number;
  targetAwsRuns: number;
  awsMedianBlinkMs: number | null;
  awsMedianJsMs: number | null;
  awsBlinkDiffPct: number | null;
  awsJsDiffPct: number | null;
  awsDriftWarning: string | undefined;
  unchangedPageFailures: ClassifiedPageFailure[];
  changedPageFailures: ClassifiedPageFailure[];
  unknownPageFailures: ClassifiedPageFailure[];
  lighthouseNonTimingFailures: Array<{ runId: number; attempt: number; prNumber: number | null; detail: string }>;
  measurementErrors: Array<{ runId: number; attempt: number; prNumber: number | null; detail: string }>;
  failedOrTimedOutAttempts: Array<{ runId: number; attempt: number; conclusion: string | null; event: string }>;
  inProgressAttempts: Array<{ runId: number; attempt: number; status: string; event: string }>;
  cancelledAttempts: Array<{ runId: number; attempt: number; event: string; prNumber: number | null }>;
  missingArtifactAttempts: Array<{ runId: number; attempt: number; event: string; prNumber: number | null }>;
  brokenArtifacts: Array<{ runId: number; attempt: number; reason: string }>;
  forkRuns: Array<{ runId: number; attempt: number; headRepo: string | null; conclusion: string | null }>;
  listingTruncated: boolean;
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
  errors?: readonly string[] | undefined;
  lighthouse?: ShadowLighthouseSummary | null | undefined;
  siteSnapshot?: string | null | undefined;
  recordedAt?: string | undefined;
}): ShadowRunArtifact {
  const { refBlinkMs, refJsMs } = SPEED_CHECK_CONSTANTS;
  const calBlinkMs = opts.result?.calBlinkMs ?? null;
  const calJsMs = opts.result?.calJsMs ?? null;
  const blinkDiffPct = calBlinkMs === null ? null : Number((((calBlinkMs - refBlinkMs) / refBlinkMs) * 100).toFixed(2));
  const jsDiffPct = calJsMs === null ? null : Number((((calJsMs - refJsMs) / refJsMs) * 100).toFixed(2));
  const errors = [...(opts.errors ?? [])];
  const pages = opts.result?.pages ?? [];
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

/** Classifies a measured page as `unchanged`, `changed`, or `unknown` using the same rules as `pageUnchangedFromBase`. */
export function classifyPageAgainstBase(
  lhPage: ShadowLighthousePage | undefined,
  headSnapshot: SiteSnapshot | null,
  baseSnapshot: SiteSnapshot | null,
): PageChangeStatus {
  if (!headSnapshot || !baseSnapshot) {
    return { status: "unknown", reason: "base or head site snapshot unavailable" };
  }
  if (!lhPage?.loadedComplete || lhPage.loadedFiles.length === 0) {
    return { status: "unknown", reason: "loaded file list incomplete" };
  }
  if (baseSnapshot.redirects === null || (baseSnapshot.redirects !== "" && baseSnapshot.redirects.trim() === "")) {
    return { status: "unknown", reason: "base _redirects is missing or blank" };
  }
  if (headSnapshot.redirects === null || (headSnapshot.redirects !== "" && headSnapshot.redirects.trim() === "")) {
    return { status: "unknown", reason: "head _redirects is missing or blank" };
  }
  if (/^(?![ \t]*#).*[ \t]200[ \t]*(#.*)?$/m.test(baseSnapshot.redirects)) {
    return { status: "unknown", reason: "base _redirects serves a file at another address" };
  }
  if (!baseSnapshot.headers?.trim() || !headSnapshot.headers?.trim()) {
    return { status: "unknown", reason: "_headers is missing or empty" };
  }
  if (baseSnapshot.config !== headSnapshot.config) return { status: "changed", reason: "serving config differs" };
  if (baseSnapshot.redirects !== headSnapshot.redirects) return { status: "changed", reason: "_redirects differs" };
  if (normalizeHeaders(baseSnapshot.headers) !== normalizeHeaders(headSnapshot.headers)) {
    return { status: "changed", reason: "_headers differs" };
  }
  for (const file of lhPage.loadedFiles) {
    if (!isValidServedPath(file)) return { status: "unknown", reason: `invalid loaded path ${file}` };
    const headHash = headSnapshot.files.get(file);
    if (!headHash) return { status: "unknown", reason: `loaded file ${file} missing from head snapshot` };
    const baseHash = baseSnapshot.files.get(file);
    if (!baseHash) return { status: "changed", reason: `loaded file ${file} is new vs base` };
    if (baseHash !== headHash) return { status: "changed", reason: `loaded file ${file} differs from base` };
  }
  return { status: "unchanged" };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isStrArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isCloud = (v: unknown): v is RunnerCloud => v === "AWS" || v === "Azure" || v === "Other" || v === "Local";

/** Strictly validates a parsed shadow artifact JSON value, failing closed with a plain reason. */
export function parseShadowArtifact(
  raw: unknown,
): { ok: true; artifact: ShadowRunArtifact; snapshot: SiteSnapshot | null } | { ok: false; reason: string } {
  if (!isRecord(raw)) return { ok: false, reason: "artifact is not a JSON object" };
  if (raw.version !== 2) return { ok: false, reason: `unsupported artifact version ${String(raw.version)}` };
  if (typeof raw.recordedAt !== "string" || Number.isNaN(Date.parse(raw.recordedAt))) {
    return { ok: false, reason: "invalid recordedAt timestamp" };
  }
  if (raw.runId !== null && (!isFiniteNum(raw.runId) || !Number.isInteger(raw.runId) || raw.runId <= 0)) {
    return { ok: false, reason: "invalid runId" };
  }
  if (raw.attempt !== null && (!isFiniteNum(raw.attempt) || !Number.isInteger(raw.attempt) || raw.attempt <= 0)) {
    return { ok: false, reason: "invalid attempt" };
  }
  if (typeof raw.headSha !== "string" || raw.headSha.trim() === "") return { ok: false, reason: "missing headSha" };
  if (typeof raw.checkedOutSha !== "string" || raw.checkedOutSha.trim() === "") {
    return { ok: false, reason: "missing checkedOutSha" };
  }
  if (raw.baseSha !== null && (typeof raw.baseSha !== "string" || !HEX_40.test(raw.baseSha))) {
    return { ok: false, reason: "invalid baseSha" };
  }
  if (typeof raw.event !== "string" || raw.event.trim() === "") return { ok: false, reason: "missing event" };
  if (raw.prNumber !== null && (!isFiniteNum(raw.prNumber) || !Number.isInteger(raw.prNumber) || raw.prNumber <= 0)) {
    return { ok: false, reason: "invalid prNumber" };
  }
  if (!isCloud(raw.cloud)) return { ok: false, reason: `invalid cloud ${String(raw.cloud)}` };
  if (typeof raw.cpuModel !== "string" || raw.cpuModel.trim() === "") return { ok: false, reason: "missing cpuModel" };
  if (raw.refBlinkMs !== SPEED_CHECK_CONSTANTS.refBlinkMs || raw.refJsMs !== SPEED_CHECK_CONSTANTS.refJsMs) {
    return { ok: false, reason: "reference constants do not match frozen values" };
  }
  if (!isStrArray(raw.errors)) return { ok: false, reason: "invalid errors list" };
  if (typeof raw.ok !== "boolean") return { ok: false, reason: "invalid ok flag" };
  if (!Array.isArray(raw.pages)) return { ok: false, reason: "invalid pages array" };

  let snapshot: SiteSnapshot | null = null;
  if (raw.siteSnapshot !== null) {
    if (typeof raw.siteSnapshot !== "string") return { ok: false, reason: "siteSnapshot must be string or null" };
    const parsedSnap = parseSiteSnapshot(raw.siteSnapshot);
    if (!parsedSnap.ok) return { ok: false, reason: `invalid siteSnapshot: ${parsedSnap.reason}` };
    snapshot = parsedSnap.snapshot;
  }

  // Validate each speed-check page entry.
  const seenSpeedPaths = new Set<string>();
  for (const p of raw.pages) {
    if (!isRecord(p) || !isRecord(p.page) || typeof p.page.path !== "string") {
      return { ok: false, reason: "malformed speed-check page entry" };
    }
    if (seenSpeedPaths.has(p.page.path)) return { ok: false, reason: `duplicate speed-check page ${p.page.path}` };
    seenSpeedPaths.add(p.page.path);
    if (
      !isFiniteNum(p.scaledLcpMs) ||
      !isFiniteNum(p.scaledTbtMs) ||
      !isFiniteNum(p.lcpLimitMs) ||
      typeof p.controlsMatched !== "boolean" ||
      !isFiniteNum(p.controlsMatchedLoads) ||
      !isFiniteNum(p.totalLoads) ||
      !isStrArray(p.failures)
    ) {
      return { ok: false, reason: `malformed metrics for ${p.page.path}` };
    }
  }

  // Validate Lighthouse block when present.
  if (raw.lighthouse !== null) {
    if (!isRecord(raw.lighthouse)) return { ok: false, reason: "malformed lighthouse section" };
    if (
      typeof raw.lighthouse.ok !== "boolean" ||
      !Array.isArray(raw.lighthouse.pages) ||
      !isStrArray(raw.lighthouse.bodyProblems) ||
      (raw.lighthouse.error !== null && typeof raw.lighthouse.error !== "string")
    ) {
      return { ok: false, reason: "malformed lighthouse fields" };
    }
    const seenLhPaths = new Set<string>();
    for (const lp of raw.lighthouse.pages) {
      if (
        !isRecord(lp) ||
        typeof lp.path !== "string" ||
        !isFiniteNum(lp.performance) ||
        !isFiniteNum(lp.accessibility) ||
        !isFiniteNum(lp.bestPractices) ||
        !isFiniteNum(lp.seo) ||
        !isFiniteNum(lp.cls) ||
        !isFiniteNum(lp.serverResponseMs) ||
        !isFiniteNum(lp.requestsBeforeLcp) ||
        typeof lp.loadedComplete !== "boolean" ||
        !isStrArray(lp.loadedFiles) ||
        !isStrArray(lp.failures)
      ) {
        return { ok: false, reason: "malformed lighthouse page entry" };
      }
      if (seenLhPaths.has(lp.path)) return { ok: false, reason: `duplicate lighthouse page ${lp.path}` };
      seenLhPaths.add(lp.path);
    }
    if (raw.lighthouse.error === null) {
      for (const path of EXPECTED_PATHS) {
        if (!seenLhPaths.has(path)) return { ok: false, reason: `lighthouse missing page ${path}` };
      }
    }
  }

  // Error-free runs must carry complete calibration, all 7 pages, 3/3 loads, Lighthouse results, and siteSnapshot.
  if (raw.errors.length === 0) {
    if (!isFiniteNum(raw.calBlinkMs) || raw.calBlinkMs <= 0 || !isFiniteNum(raw.calJsMs) || raw.calJsMs <= 0) {
      return { ok: false, reason: "error-free run missing valid calibration medians" };
    }
    for (const path of EXPECTED_PATHS) {
      if (!seenSpeedPaths.has(path)) return { ok: false, reason: `speed-check missing page ${path}` };
    }
    for (const p of raw.pages as PageSpeedResult[]) {
      if (p.totalLoads !== SPEED_CHECK_CONSTANTS.runsPerPage) {
        return { ok: false, reason: `${p.page.path} recorded ${p.totalLoads} loads (expected 3)` };
      }
    }
    if (raw.lighthouse === null) return { ok: false, reason: "missing 1-run lighthouse section" };
    if (snapshot === null) return { ok: false, reason: "missing siteSnapshot" };
  }

  return { ok: true, artifact: raw as unknown as ShadowRunArtifact, snapshot };
}

/** Extracts `speed-check-shadow.json` from a GitHub Actions artifact ZIP buffer with a 512 KiB size cap. */
export function extractArtifactJsonFromZip(zip: Buffer): string {
  // Locate End of Central Directory (signature 0x06054b50).
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("artifact zip: missing end-of-central-directory");
  const entryCount = zip.readUInt16LE(eocd + 10);
  const cdOffset = zip.readUInt32LE(eocd + 16);
  let pos = cdOffset;

  for (let n = 0; n < entryCount; n++) {
    if (pos + 46 > zip.length || zip.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error("artifact zip: malformed central directory");
    }
    const method = zip.readUInt16LE(pos + 10);
    const compSize = zip.readUInt32LE(pos + 20);
    const uncompSize = zip.readUInt32LE(pos + 24);
    const nameLen = zip.readUInt16LE(pos + 28);
    const extraLen = zip.readUInt16LE(pos + 30);
    const commentLen = zip.readUInt16LE(pos + 32);
    const localOffset = zip.readUInt32LE(pos + 42);
    const name = zip.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    pos += 46 + nameLen + extraLen + commentLen;
    if (name !== ARTIFACT_FILENAME) continue;
    if (uncompSize > MAX_ARTIFACT_BYTES || compSize > MAX_ARTIFACT_BYTES) {
      throw new Error(`artifact zip: ${name} exceeds ${MAX_ARTIFACT_BYTES} byte limit`);
    }
    if (localOffset + 30 > zip.length || zip.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error("artifact zip: malformed local header");
    }
    const lNameLen = zip.readUInt16LE(localOffset + 26);
    const lExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compData = zip.subarray(dataStart, dataStart + compSize);
    if (compData.length !== compSize) throw new Error("artifact zip: truncated entry");
    if (method === 0) return compData.toString("utf8");
    if (method === 8) {
      const inflated = inflateRawSync(compData, { maxOutputLength: MAX_ARTIFACT_BYTES });
      return inflated.toString("utf8");
    }
    throw new Error(`artifact zip: unsupported compression method ${method}`);
  }
  throw new Error(`artifact zip: ${ARTIFACT_FILENAME} not found`);
}

export interface GhExecResult {
  status: number | null;
  stdout: Buffer;
  stderr: string;
  error?: Error;
}

export type GhExec = (args: readonly string[]) => GhExecResult;

const defaultGhExec: GhExec = (args) => {
  const res = spawnSync("gh", args, { timeout: 120_000, maxBuffer: 64 * 1024 * 1024 });
  return {
    status: res.status,
    stdout: Buffer.isBuffer(res.stdout) ? res.stdout : Buffer.from(res.stdout ?? ""),
    stderr: Buffer.isBuffer(res.stderr) ? res.stderr.toString("utf8") : String(res.stderr ?? ""),
    ...(res.error ? { error: res.error } : {}),
  };
};

const GH_HEADERS = ["-H", "Accept: application/vnd.github+json", "-H", "X-GitHub-Api-Version: 2022-11-28"];

interface GhWorkflowRun {
  id: number;
  run_attempt?: number;
  event: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  head_repository?: { full_name?: string | null } | null;
  pull_requests?: Array<{ number?: number; base?: { sha?: string } }>;
}

/** Lists all shadow workflow runs, attempts, and artifact JSONs via read-only `gh api --hostname github.com`. */
export function fetchShadowRunsFromGitHub(opts?: { repo?: string; workflow?: string; gh?: GhExec }): {
  attempts: GitHubAttemptRecord[];
  listingTruncated: boolean;
} {
  const repo = opts?.repo ?? DEFAULT_REPO;
  const workflow = opts?.workflow ?? DEFAULT_WORKFLOW;
  const gh = opts?.gh ?? defaultGhExec;

  const auth = gh(["auth", "status", "--hostname", "github.com", "--active"]);
  if (auth.error)
    throw new Error("speed-check:marks: GitHub CLI (gh) is not installed; install it and run gh auth login");
  if (auth.status !== 0) throw new Error("speed-check:marks: gh is not signed in to github.com; run gh auth login");

  const apiBuf = (args: readonly string[]): Buffer => {
    const res = gh(["api", "--hostname", "github.com", ...GH_HEADERS, ...args]);
    if (res.error || res.status !== 0) {
      throw new Error(`gh api ${args[args.length - 1]} failed: ${(res.stderr || String(res.error)).trim()}`);
    }
    return res.stdout;
  };
  const apiJson = (args: readonly string[]): unknown => JSON.parse(apiBuf(args).toString("utf8")) as unknown;

  const pages = apiJson([
    "--paginate",
    "--slurp",
    `repos/${repo}/actions/workflows/${workflow}/runs?per_page=100`,
  ]) as Array<{ total_count?: number; workflow_runs?: GhWorkflowRun[] }>;

  const listingTruncated = pages.some((p) => (p.total_count ?? 0) >= LISTING_CAP);
  const runs = pages.flatMap((p) => p.workflow_runs ?? []);
  const attempts: GitHubAttemptRecord[] = [];
  const prLookupCache = new Map<string, { number: number | null; baseSha: string | null }>();

  for (const run of runs) {
    const headRepo = run.head_repository?.full_name ?? null;
    const isFork = headRepo === null || headRepo.toLowerCase() !== repo.toLowerCase();
    let prNumber: number | null = run.pull_requests?.[0]?.number ?? null;
    let baseSha: string | null = run.pull_requests?.[0]?.base?.sha ?? null;

    if (!isFork && run.event === "pull_request" && prNumber === null) {
      let cached = prLookupCache.get(run.head_sha);
      if (!cached) {
        try {
          const prs = apiJson([`repos/${repo}/commits/${run.head_sha}/pulls`]) as Array<{
            number?: number;
            base?: { sha?: string };
          }>;
          cached = { number: prs[0]?.number ?? null, baseSha: prs[0]?.base?.sha ?? null };
        } catch {
          cached = { number: null, baseSha: null };
        }
        prLookupCache.set(run.head_sha, cached);
      }
      prNumber = cached.number;
      baseSha = cached.baseSha;
    }

    let runArtifacts: Array<{ id: number; name: string; expired?: boolean }> = [];
    let artifactsFetchError: string | null = null;
    if (!isFork) {
      try {
        const artPages = apiJson([
          "--paginate",
          "--slurp",
          `repos/${repo}/actions/runs/${run.id}/artifacts?per_page=100`,
        ]) as Array<{ artifacts?: Array<{ id: number; name: string; expired?: boolean }> }>;
        runArtifacts = artPages.flatMap((p) => p.artifacts ?? []);
      } catch (err) {
        artifactsFetchError = err instanceof Error ? err.message : String(err);
      }
    }

    const totalAttempts = Math.max(1, run.run_attempt ?? 1);
    for (let a = 1; a <= totalAttempts; a++) {
      let status = run.status;
      let conclusion = run.conclusion;
      if (a < totalAttempts) {
        try {
          const att = apiJson([`repos/${repo}/actions/runs/${run.id}/attempts/${a}`]) as {
            status?: string;
            conclusion?: string | null;
          };
          status = att.status ?? "unknown";
          conclusion = att.conclusion ?? null;
        } catch {
          status = "unknown";
          conclusion = "failure";
        }
      }

      if (isFork) {
        attempts.push({
          runId: run.id,
          attempt: a,
          event: run.event,
          headSha: run.head_sha,
          baseSha,
          prNumber,
          headRepo,
          isFork: true,
          status,
          conclusion,
          createdAt: run.created_at,
        });
        continue;
      }

      if (artifactsFetchError) {
        attempts.push({
          runId: run.id,
          attempt: a,
          event: run.event,
          headSha: run.head_sha,
          baseSha,
          prNumber,
          headRepo,
          isFork: false,
          status,
          conclusion,
          createdAt: run.created_at,
          artifactError: `failed to list artifacts: ${artifactsFetchError}`,
        });
        continue;
      }

      const matched =
        runArtifacts.find((art) => art.name === `speed-check-shadow-a${a}`) ??
        (totalAttempts === 1 ? runArtifacts.find((art) => art.name === "speed-check-shadow") : undefined);

      if (!matched || matched.expired) {
        attempts.push({
          runId: run.id,
          attempt: a,
          event: run.event,
          headSha: run.head_sha,
          baseSha,
          prNumber,
          headRepo,
          isFork: false,
          status,
          conclusion,
          createdAt: run.created_at,
          artifactMissing: true,
          ...(matched?.expired ? { artifactError: "artifact expired" } : {}),
        });
        continue;
      }

      try {
        const zipBuf = apiBuf([`repos/${repo}/actions/artifacts/${matched.id}/zip`]);
        const jsonText = extractArtifactJsonFromZip(zipBuf);
        attempts.push({
          runId: run.id,
          attempt: a,
          event: run.event,
          headSha: run.head_sha,
          baseSha,
          prNumber,
          headRepo,
          isFork: false,
          status,
          conclusion,
          createdAt: run.created_at,
          artifactRaw: jsonText,
        });
      } catch (err) {
        attempts.push({
          runId: run.id,
          attempt: a,
          event: run.event,
          headSha: run.head_sha,
          baseSha,
          prNumber,
          headRepo,
          isFork: false,
          status,
          conclusion,
          createdAt: run.created_at,
          artifactError: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  return { attempts, listingTruncated };
}

/**
 * Reconciles GitHub workflow runs and their artifacts against every switch-over mark.
 * READY only when every mark is proved; anything missing, unknown, or unreadable is a blocker.
 */
export function reconcileShadowMarks(
  rawAttempts: readonly GitHubAttemptRecord[],
  opts?: { listingTruncated?: boolean },
): ShadowMarksSummary {
  const targetPrs = 25;
  const targetAwsRuns = SPEED_CHECK_CONSTANTS.medianAwsMinRuns;
  const listingTruncated = opts?.listingTruncated === true;

  // Deduplicate exact (runId, attempt) pairs and sort chronologically.
  const dedup = new Map<string, GitHubAttemptRecord>();
  for (const r of rawAttempts) {
    const key = `${r.runId}:${r.attempt}`;
    if (!dedup.has(key)) dedup.set(key, r);
  }
  const attempts = [...dedup.values()].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.runId - b.runId || a.attempt - b.attempt,
  );

  const forkRuns: ShadowMarksSummary["forkRuns"] = [];
  const inProgressAttempts: ShadowMarksSummary["inProgressAttempts"] = [];
  const failedOrTimedOutAttempts: ShadowMarksSummary["failedOrTimedOutAttempts"] = [];
  const cancelledAttempts: ShadowMarksSummary["cancelledAttempts"] = [];
  const missingArtifactAttempts: ShadowMarksSummary["missingArtifactAttempts"] = [];
  const brokenArtifacts: ShadowMarksSummary["brokenArtifacts"] = [];
  const measurementErrors: ShadowMarksSummary["measurementErrors"] = [];
  const lighthouseNonTimingFailures: ShadowMarksSummary["lighthouseNonTimingFailures"] = [];
  const unchangedPageFailures: ClassifiedPageFailure[] = [];
  const changedPageFailures: ClassifiedPageFailure[] = [];
  const unknownPageFailures: ClassifiedPageFailure[] = [];

  const parsedMap = new Map<string, { artifact: ShadowRunArtifact; snapshot: SiteSnapshot | null }>();
  const mainSnapshots = new Map<string, SiteSnapshot>();

  // Pass 1: separate forks, check attempt status/conclusion, strictly parse and cross-check artifacts, index main snapshots.
  for (const r of attempts) {
    if (r.isFork) {
      forkRuns.push({ runId: r.runId, attempt: r.attempt, headRepo: r.headRepo, conclusion: r.conclusion });
      continue;
    }

    const isCancelled = r.conclusion === "cancelled" || r.conclusion === "skipped";
    if (r.status !== "completed") {
      inProgressAttempts.push({ runId: r.runId, attempt: r.attempt, status: r.status, event: r.event });
    } else if (isCancelled) {
      cancelledAttempts.push({ runId: r.runId, attempt: r.attempt, event: r.event, prNumber: r.prNumber });
    } else if (r.conclusion !== "success") {
      failedOrTimedOutAttempts.push({
        runId: r.runId,
        attempt: r.attempt,
        conclusion: r.conclusion,
        event: r.event,
      });
    }

    if (r.artifactError) {
      brokenArtifacts.push({ runId: r.runId, attempt: r.attempt, reason: printable(r.artifactError) });
      continue;
    }
    if (r.artifactMissing || r.artifactRaw === undefined || r.artifactRaw === null) {
      if (r.status === "completed" && r.conclusion === "success") {
        missingArtifactAttempts.push({ runId: r.runId, attempt: r.attempt, event: r.event, prNumber: r.prNumber });
      }
      continue;
    }

    let jsonVal: unknown;
    try {
      jsonVal = JSON.parse(r.artifactRaw);
    } catch (err) {
      brokenArtifacts.push({
        runId: r.runId,
        attempt: r.attempt,
        reason: printable(`invalid JSON: ${err instanceof Error ? err.message : String(err)}`),
      });
      continue;
    }

    const validated = parseShadowArtifact(jsonVal);
    if (!validated.ok) {
      brokenArtifacts.push({ runId: r.runId, attempt: r.attempt, reason: printable(validated.reason) });
      continue;
    }

    const { artifact, snapshot } = validated;
    // Cross-check provenance against GitHub metadata (no file claims its own identity).
    if (artifact.runId !== null && artifact.runId !== r.runId) {
      brokenArtifacts.push({
        runId: r.runId,
        attempt: r.attempt,
        reason: `artifact runId ${artifact.runId} disagrees with GitHub run ${r.runId}`,
      });
      continue;
    }
    if (artifact.attempt !== null && artifact.attempt !== r.attempt) {
      brokenArtifacts.push({
        runId: r.runId,
        attempt: r.attempt,
        reason: `artifact attempt ${artifact.attempt} disagrees with GitHub attempt ${r.attempt}`,
      });
      continue;
    }
    if (!HEX_40.test(artifact.headSha) || artifact.headSha !== r.headSha) {
      brokenArtifacts.push({
        runId: r.runId,
        attempt: r.attempt,
        reason: `artifact headSha disagrees with GitHub head_sha`,
      });
      continue;
    }
    if (!HEX_40.test(artifact.checkedOutSha)) {
      brokenArtifacts.push({
        runId: r.runId,
        attempt: r.attempt,
        reason: "artifact checkedOutSha is not a 40-char commit SHA",
      });
      continue;
    }

    parsedMap.set(`${r.runId}:${r.attempt}`, { artifact, snapshot });
    if (r.event === "push" && snapshot !== null && artifact.errors.length === 0) {
      mainSnapshots.set(artifact.checkedOutSha, snapshot);
      mainSnapshots.set(r.headSha, snapshot);
    }
  }

  // Pass 2: evaluate failures across EVERY attempt, classify page changes against main snapshots, count distinct PRs and AWS runs.
  const countedPrs = new Set<number>();
  const awsByRunId = new Map<number, { calBlinkMs: number; calJsMs: number; createdAt: string }>();

  for (const r of attempts) {
    if (r.isFork) continue;
    const entry = parsedMap.get(`${r.runId}:${r.attempt}`);
    if (!entry) continue;
    const { artifact, snapshot } = entry;

    for (const err of artifact.errors) {
      measurementErrors.push({ runId: r.runId, attempt: r.attempt, prNumber: r.prNumber, detail: printable(err) });
    }
    if (artifact.lighthouse?.error) {
      measurementErrors.push({
        runId: r.runId,
        attempt: r.attempt,
        prNumber: r.prNumber,
        detail: printable(`lighthouse: ${artifact.lighthouse.error}`),
      });
    }
    if (artifact.lighthouse) {
      for (const bp of artifact.lighthouse.bodyProblems) {
        lighthouseNonTimingFailures.push({
          runId: r.runId,
          attempt: r.attempt,
          prNumber: r.prNumber,
          detail: printable(`body: ${bp}`),
        });
      }
      for (const lp of artifact.lighthouse.pages) {
        for (const f of lp.failures) {
          lighthouseNonTimingFailures.push({
            runId: r.runId,
            attempt: r.attempt,
            prNumber: r.prNumber,
            detail: printable(`${lp.path}: ${f}`),
          });
        }
      }
    }

    const baseSha = artifact.baseSha ?? r.baseSha;
    const baseSnapshot = baseSha ? (mainSnapshots.get(baseSha) ?? null) : null;
    const lhByPath = new Map((artifact.lighthouse?.pages ?? []).map((p) => [p.path, p]));

    for (const p of artifact.pages) {
      if (p.failures.length === 0) continue;
      const cmp = classifyPageAgainstBase(lhByPath.get(p.page.path), snapshot, baseSnapshot);
      const row: ClassifiedPageFailure = {
        runId: r.runId,
        attempt: r.attempt,
        prNumber: r.prNumber,
        event: r.event,
        headSha: r.headSha,
        path: p.page.path,
        changeStatus: cmp.status,
        ...(cmp.status !== "unchanged" ? { changeReason: printable(cmp.reason) } : {}),
        failures: p.failures.map(printable),
      };
      if (cmp.status === "unchanged") unchangedPageFailures.push(row);
      else if (cmp.status === "changed") changedPageFailures.push(row);
      else unknownPageFailures.push(row);
    }

    const isCleanComplete =
      r.status === "completed" &&
      r.conclusion === "success" &&
      artifact.errors.length === 0 &&
      artifact.lighthouse !== null &&
      artifact.lighthouse.error === null;

    if (isCleanComplete) {
      if (r.event === "pull_request" && r.prNumber !== null) countedPrs.add(r.prNumber);
      if (artifact.cloud === "AWS" && artifact.calBlinkMs !== null && artifact.calJsMs !== null) {
        awsByRunId.set(r.runId, {
          calBlinkMs: artifact.calBlinkMs,
          calJsMs: artifact.calJsMs,
          createdAt: r.createdAt,
        });
      }
    }
  }

  const awsList = [...awsByRunId.entries()]
    .sort((a, b) => a[1].createdAt.localeCompare(b[1].createdAt) || a[0] - b[0])
    .map(([, v]) => ({ calBlinkMs: v.calBlinkMs, calJsMs: v.calJsMs }));
  const recentAws = awsList.slice(-targetAwsRuns);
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
  if (listingTruncated) blockers.push("GitHub workflow run listing hit the 1,000-run cap");
  if (countedPrs.size < targetPrs) {
    blockers.push(`need ${targetPrs - countedPrs.size} more distinct PRs (${countedPrs.size}/${targetPrs})`);
  }
  if (awsList.length < targetAwsRuns) {
    blockers.push(`need ${targetAwsRuns - awsList.length} more distinct AWS runs (${awsList.length}/${targetAwsRuns})`);
  }
  if (unchangedPageFailures.length > 0) {
    blockers.push(`${unchangedPageFailures.length} false failure(s) on unchanged pages (limit 0)`);
  }
  if (unknownPageFailures.length > 0) {
    blockers.push(`${unknownPageFailures.length} page failure(s) with unknown base comparison (limit 0)`);
  }
  if (lighthouseNonTimingFailures.length > 0) {
    blockers.push(`${lighthouseNonTimingFailures.length} 1-run Lighthouse non-timing failure(s) (limit 0)`);
  }
  if (measurementErrors.length > 0) {
    blockers.push(`${measurementErrors.length} measurement/timeout/crash error(s) (limit 0)`);
  }
  if (failedOrTimedOutAttempts.length > 0) {
    blockers.push(`${failedOrTimedOutAttempts.length} red or timed-out shadow attempt(s) (limit 0)`);
  }
  if (inProgressAttempts.length > 0) {
    blockers.push(`${inProgressAttempts.length} shadow attempt(s) still in progress`);
  }
  if (missingArtifactAttempts.length > 0) {
    blockers.push(`${missingArtifactAttempts.length} completed attempt(s) missing an artifact`);
  }
  if (brokenArtifacts.length > 0) {
    blockers.push(`${brokenArtifacts.length} unreadable or invalid artifact(s)`);
  }
  if (awsDriftWarning) blockers.push(awsDriftWarning);

  return {
    totalAttempts: attempts.length,
    distinctPrs: countedPrs.size,
    targetPrs,
    awsRuns: awsList.length,
    targetAwsRuns,
    awsMedianBlinkMs,
    awsMedianJsMs,
    awsBlinkDiffPct,
    awsJsDiffPct,
    awsDriftWarning,
    unchangedPageFailures,
    changedPageFailures,
    unknownPageFailures,
    lighthouseNonTimingFailures,
    measurementErrors,
    failedOrTimedOutAttempts,
    inProgressAttempts,
    cancelledAttempts,
    missingArtifactAttempts,
    brokenArtifacts,
    forkRuns,
    listingTruncated,
    readyForPr2: blockers.length === 0,
    blockers,
  };
}

/** Formats a sanitized plain-text report of switch-over marks and every blocker. */
export function formatShadowMarksReport(s: ShadowMarksSummary): string {
  const fmtMs = (v: number | null): string => (v === null ? "pending" : `${v}ms`);
  const fmtPct = (v: number | null): string => (v === null ? "n/a" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}%`);
  const lines: string[] = [
    `speed-check switchover marks (${s.totalAttempts} workflow attempt(s)):`,
    `  Distinct PRs:              ${s.distinctPrs} / ${s.targetPrs}`,
    `  Distinct AWS runs:         ${s.awsRuns} / ${s.targetAwsRuns}`,
    `  Unchanged page fails:      ${s.unchangedPageFailures.length} (0 allowed)`,
    `  Unknown-base page fails:   ${s.unknownPageFailures.length} (0 allowed)`,
    `  Changed page fails:        ${s.changedPageFailures.length} (informational)`,
    `  1-run LH non-timing fails: ${s.lighthouseNonTimingFailures.length} (0 allowed)`,
    `  Measurement errors:        ${s.measurementErrors.length} (0 allowed)`,
    `  Red/timed-out attempts:    ${s.failedOrTimedOutAttempts.length} (0 allowed)`,
    `  Missing/broken artifacts:  ${s.missingArtifactAttempts.length} missing, ${s.brokenArtifacts.length} broken (0 allowed)`,
    `  Cancelled / Fork runs:     ${s.cancelledAttempts.length} cancelled, ${s.forkRuns.length} fork (not counted)`,
    `  AWS 10-run median:         layout=${fmtMs(s.awsMedianBlinkMs)} (ref ${SPEED_CHECK_CONSTANTS.refBlinkMs}, ${fmtPct(s.awsBlinkDiffPct)})  script=${fmtMs(s.awsMedianJsMs)} (ref ${SPEED_CHECK_CONSTANTS.refJsMs}, ${fmtPct(s.awsJsDiffPct)})`,
  ];
  if (s.awsDriftWarning) lines.push(`  AWS drift warning:         ${printable(s.awsDriftWarning)}`);
  for (const f of [...s.unchangedPageFailures, ...s.unknownPageFailures, ...s.changedPageFailures]) {
    const why = f.changeReason ? ` (${f.changeReason})` : "";
    lines.push(
      `  Page fail [${f.changeStatus}]: run ${f.runId}#${f.attempt} PR #${f.prNumber ?? "main"} ${printable(f.path)}${printable(why)}: ${printable(f.failures.join("; "))}`,
    );
  }
  for (const lf of s.lighthouseNonTimingFailures) {
    lines.push(
      `  LH non-timing fail:        run ${lf.runId}#${lf.attempt} PR #${lf.prNumber ?? "main"} ${printable(lf.detail)}`,
    );
  }
  for (const e of s.measurementErrors) {
    lines.push(
      `  Measurement error:         run ${e.runId}#${e.attempt} PR #${e.prNumber ?? "main"} ${printable(e.detail)}`,
    );
  }
  for (const r of s.failedOrTimedOutAttempts) {
    lines.push(
      `  Red/timed-out attempt:     run ${r.runId}#${r.attempt} (${printable(r.event)}, conclusion=${printable(String(r.conclusion))})`,
    );
  }
  for (const p of s.inProgressAttempts) {
    lines.push(
      `  In-progress attempt:       run ${p.runId}#${p.attempt} (${printable(p.event)}, status=${printable(p.status)})`,
    );
  }
  for (const m of s.missingArtifactAttempts) {
    lines.push(
      `  Missing artifact:          run ${m.runId}#${m.attempt} (${printable(m.event)}, PR #${m.prNumber ?? "main"})`,
    );
  }
  for (const b of s.brokenArtifacts) {
    lines.push(`  Broken artifact:           run ${b.runId}#${b.attempt}: ${printable(b.reason)}`);
  }
  for (const c of s.cancelledAttempts) {
    lines.push(
      `  Cancelled attempt:         run ${c.runId}#${c.attempt} (${printable(c.event)}, PR #${c.prNumber ?? "main"})`,
    );
  }
  for (const fk of s.forkRuns) {
    lines.push(
      `  Fork run (excluded):       run ${fk.runId}#${fk.attempt} repo=${printable(String(fk.headRepo))} conclusion=${printable(String(fk.conclusion))}`,
    );
  }
  lines.push(
    `  Switchover status:         ${s.readyForPr2 ? "READY FOR PR 2" : `NOT READY (${printable(s.blockers.join("; "))})`}`,
  );
  return lines.join("\n");
}
