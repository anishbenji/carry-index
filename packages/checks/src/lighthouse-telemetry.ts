import { createHash } from "node:crypto";
import { closeSync, fstatSync, openSync, readdirSync, readFileSync, readSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { ManifestEntry } from "../../deploy/src/seal.ts";
import { seal } from "../../deploy/src/seal.ts";
import { PUBLIC_SITE } from "../../deploy/src/workers.ts";
import type { LighthousePage, RunMetrics } from "./lighthouse.ts";
import {
  checksFor,
  jointVerdict,
  LIGHTHOUSE_PAGES,
  LIGHTHOUSE_PASSES,
  LIGHTHOUSE_RUNS,
  median,
  printable,
  readRun,
  runNumbers,
} from "./lighthouse.ts";

/**
 * What the Lighthouse gate records beside its verdict, for the runner question the gate cannot answer from one run
 * (task #78): the runner (CPU model, image, versions), each run in full precision with its LCP subparts and a
 * summary of its main-thread tasks, and three verdicts that never gate:
 *
 * - calibrated: the candidate's times scaled by how the reference release measured on this runner against how it
 *   measures on a normal one (`lighthouse-reference.json`), judged on the unchanged budgets, three of five runs;
 * - regression: the candidate's medians against the reference's, measured on the same runner after the gate;
 * - benchmark: the candidate's times scaled by each run's Lighthouse benchmarkIndex against a normal runner's (the
 *   plan's B4), judged the same way, for comparison.
 *
 * The gate reads none of this (`evaluatePage`), and computes none of the verdicts: its step records each candidate
 * run's readings and the budgets it missed (`gateRuns`), and the reference's own step, after it, reads that record
 * (`loadGateTelemetry`) and judges it with the times scaled (`scaledVerdict`). Every string from a run or the runner is
 * escaped (`printable`) and cut short; no URL is kept but the measured page's path, and no environment variable but
 * the runner image's name and version.
 */

/** The reference values, as `lighthouse-reference.json` holds them. */
export interface ReferenceValues {
  commit: string;
  normalRunner: {
    benchmarkIndex: number;
    pages: Record<string, { lcpAfterTtfb: number; tbt: number; serverResponse: number }>;
  };
  regressionMargin: { lcpAfterTtfb: number; tbt: number; serverResponse: number; performance: number };
}

/** The tracked reference file beside the budgets. */
export const REFERENCE_FILE = new URL("./lighthouse-reference.json", import.meta.url);

function record(value: unknown, where: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`lighthouse reference: ${where} is not an object`);
  }
  return value as Record<string, unknown>;
}

function positive(value: unknown, where: string, zero = false): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || (!zero && value === 0)) {
    throw new Error(`lighthouse reference: ${where} is not a ${zero ? "non-negative" : "positive"} number`);
  }
  return value;
}

function keys(value: Record<string, unknown>, expected: readonly string[], where: string): void {
  const byName = (a: string, b: string): number => a.localeCompare(b);
  const found = Object.keys(value).sort(byName);
  if (found.join(",") !== [...expected].sort(byName).join(",")) {
    throw new Error(`lighthouse reference: ${where} has keys ${found.join(", ")}, not ${expected.join(", ")}`);
  }
}

/**
 * Reads the reference file's JSON, refusing anything but its own shape: a status of "provisional" or "measured", a
 * full commit id, a positive normal-runner benchmarkIndex, and for every measured page its normal-runner LCP minus
 * TTFB (positive: it divides), TBT and server response, with the regression margins.
 */
export function parseReference(value: unknown): ReferenceValues {
  const root = record(value, "the file");
  keys(root, ["status", "note", "commit", "normalRunner", "regressionMargin"], "the file");
  if (root.status !== "provisional" && root.status !== "measured") {
    throw new Error("lighthouse reference: status is neither provisional nor measured");
  }
  if (typeof root.commit !== "string" || !/^[0-9a-f]{40}$/.test(root.commit)) {
    throw new Error("lighthouse reference: commit is not a full commit id");
  }
  const normal = record(root.normalRunner, "normalRunner");
  keys(normal, ["benchmarkIndex", "benchmarkIndexSource", "pagesSource", "pages"], "normalRunner");
  const pages = record(normal.pages, "normalRunner.pages");
  keys(
    pages,
    LIGHTHOUSE_PAGES.map((page) => page.path),
    "normalRunner.pages",
  );
  const margin = record(root.regressionMargin, "regressionMargin");
  keys(margin, ["note", "lcpAfterTtfb", "tbt", "serverResponse", "performance"], "regressionMargin");
  return {
    commit: root.commit,
    normalRunner: {
      benchmarkIndex: positive(normal.benchmarkIndex, "normalRunner.benchmarkIndex"),
      pages: Object.fromEntries(
        LIGHTHOUSE_PAGES.map((page) => {
          const where = `normalRunner.pages["${page.path}"]`;
          const values = record(pages[page.path], where);
          keys(values, ["lcpAfterTtfb", "tbt", "serverResponse"], where);
          return [
            page.path,
            {
              lcpAfterTtfb: positive(values.lcpAfterTtfb, `${where}.lcpAfterTtfb`),
              tbt: positive(values.tbt, `${where}.tbt`, true),
              serverResponse: positive(values.serverResponse, `${where}.serverResponse`, true),
            },
          ];
        }),
      ),
    },
    regressionMargin: {
      lcpAfterTtfb: positive(margin.lcpAfterTtfb, "regressionMargin.lcpAfterTtfb", true),
      tbt: positive(margin.tbt, "regressionMargin.tbt", true),
      serverResponse: positive(margin.serverResponse, "regressionMargin.serverResponse", true),
      performance: positive(margin.performance, "regressionMargin.performance", true),
    },
  };
}

/** The tracked reference, parsed. */
export function loadReference(): ReferenceValues {
  return parseReference(JSON.parse(readFileSync(REFERENCE_FILE, "utf8")));
}

/** Cuts a string from a run or the runner to `max` characters, escaped for the log. */
function text(value: string, max = 200): string {
  return printable(value.length > max ? `${value.slice(0, max)}...` : value);
}

/** A table the telemetry could not read, and why; a run's telemetry never fails the gate. */
export interface Unreadable {
  unreadable: string;
}

/** One run as the telemetry keeps it: identity, readings in full precision, LCP subparts and its task summary. */
export interface RunTelemetry {
  /** The measured page's path. */
  page: string;
  fetchTime: string;
  lighthouseVersion: string;
  benchmarkIndex: number;
  hostUserAgent: string;
  cpuSlowdownMultiplier: number;
  readings: {
    performance: number;
    accessibility: number;
    bestPractices: number;
    seo: number;
    cls: number;
    tbt: number;
    lcpAfterTtfb: number;
    serverResponse: number;
    fcp: number;
    tti: number;
    simulatedLcp: number;
    simulatedTtfb: number;
  };
  lcpSubparts: { name: string; ms: number }[];
  /** Lighthouse's `diagnostics` row: its counts and totals (tasks over 10, 25, 50 ms; total task time). */
  diagnostics: Record<string, number> | Unreadable;
  /** `mainthread-work-breakdown`: time by kind of work (script, style and layout, parsing). */
  mainThread: { group: string; ms: number }[] | Unreadable;
  /** `long-tasks`: when each task of 50 ms or more began and how long it took, without its URL. */
  longTasks: { startMs: number; ms: number }[] | Unreadable;
}

type Json = Record<string, unknown>;

function field(root: Json, path: readonly string[]): unknown {
  let at: unknown = root;
  for (const key of path) at = typeof at === "object" && at !== null ? (at as Json)[key] : undefined;
  return at;
}

function finite(value: unknown, where: string): number {
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error(`lighthouse telemetry: ${where} is not a number`);
  return value;
}

function textField(value: unknown, where: string): string {
  if (typeof value !== "string") throw new Error(`lighthouse telemetry: ${where} is not a string`);
  return value;
}

/** An audit's table items, or why it has none; Lighthouse keeps an audit that failed with an error message. */
function tableItems(root: Json, id: string): Json[] | Unreadable {
  const audit = field(root, ["audits", id]);
  if (typeof audit !== "object" || audit === null) return { unreadable: `no ${id} audit` };
  const { errorMessage, details } = audit as Json;
  if (errorMessage !== undefined) return { unreadable: `${id} reported an error` };
  const items = field({ details }, ["details", "items"]);
  if (!Array.isArray(items)) return { unreadable: `${id} has no table` };
  return items.filter((item): item is Json => typeof item === "object" && item !== null);
}

/**
 * Reads one LHR's telemetry. The run's identity and readings are read as the gate reads them (`readRun`) and must be
 * there: a result without its benchmarkIndex or Lighthouse version is not Lighthouse 13's. The task tables are
 * diagnosis only, so one that is missing or failed is recorded as unreadable instead.
 */
export function readTelemetry(lhr: unknown): RunTelemetry {
  const run = readRun(lhr);
  const root = lhr as Json;
  const diagnostics = tableItems(root, "diagnostics");
  const mainThread = tableItems(root, "mainthread-work-breakdown");
  const longTasks = tableItems(root, "long-tasks");
  const first = Array.isArray(diagnostics) ? diagnostics[0] : undefined;
  return {
    page: new URL(textField(root.requestedUrl, "requestedUrl")).pathname,
    fetchTime: text(textField(root.fetchTime, "fetchTime"), 40),
    lighthouseVersion: text(textField(root.lighthouseVersion, "lighthouseVersion"), 40),
    benchmarkIndex: finite(field(root, ["environment", "benchmarkIndex"]), "environment.benchmarkIndex"),
    hostUserAgent: text(textField(field(root, ["environment", "hostUserAgent"]), "environment.hostUserAgent")),
    cpuSlowdownMultiplier: finite(
      field(root, ["configSettings", "throttling", "cpuSlowdownMultiplier"]),
      "configSettings.throttling.cpuSlowdownMultiplier",
    ),
    readings: {
      performance: run.performance,
      accessibility: run.accessibility,
      bestPractices: run.bestPractices,
      seo: run.seo,
      cls: run.cls,
      tbt: run.tbt,
      lcpAfterTtfb: run.lcpAfterTtfb,
      serverResponse: run.serverResponse,
      fcp: run.fcp,
      tti: run.tti,
      simulatedLcp: run.simulatedLcp,
      simulatedTtfb: run.simulatedTtfb,
    },
    lcpSubparts: run.lcpSubparts.map(({ name, ms }) => ({ name: text(name, 40), ms })),
    diagnostics: Array.isArray(diagnostics)
      ? first === undefined
        ? { unreadable: "diagnostics has no row" }
        : Object.fromEntries(
            Object.entries(first).filter(
              (entry): entry is [string, number] =>
                /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(entry[0]) &&
                typeof entry[1] === "number" &&
                Number.isFinite(entry[1]),
            ),
          )
      : diagnostics,
    mainThread: Array.isArray(mainThread)
      ? mainThread.flatMap((item) =>
          typeof item.group === "string" && typeof item.duration === "number" && Number.isFinite(item.duration)
            ? [{ group: text(item.group, 40), ms: item.duration }]
            : [],
        )
      : mainThread,
    longTasks: Array.isArray(longTasks)
      ? longTasks.flatMap((item) =>
          typeof item.startTime === "number" &&
          Number.isFinite(item.startTime) &&
          typeof item.duration === "number" &&
          Number.isFinite(item.duration)
            ? [{ startMs: item.startTime, ms: item.duration }]
            : [],
        )
      : longTasks,
  };
}

/** The machine the runs ran on, as the telemetry keeps it. */
export interface RunnerFacts {
  cpuModel: string;
  cpuCount: number;
  memoryMiB: number;
  os: string;
  arch: string;
  /** GitHub's runner image (`ImageOS`, `ImageVersion`) and whether the runner is GitHub's, or null off GitHub. */
  image: { os: string | null; version: string | null; runnerEnvironment: string | null };
  versions: { node: string; bun: string | null; chrome: string | null; lighthouseCi: string | null };
  /** The 1, 5 and 15 minute load averages as the command started and as it ended. */
  loadAverage: { start: number[]; end: number[] | null };
}

/** An environment value the telemetry may keep: a short name or version, nothing that could carry a secret. */
function envName(value: string | undefined): string | null {
  return value !== undefined && /^[\w.+-]{1,64}$/.test(value) ? value : null;
}

/** Describes the runner from what `os` and the process report; pure, so a test can hand it any machine. */
export function describeRunner(input: {
  cpus: readonly { model: string }[];
  totalmem: number;
  type: string;
  release: string;
  arch: string;
  env: Readonly<Record<string, string | undefined>>;
  node: string;
  bun: string | null;
  chrome: string | null;
  lighthouseCi: string | null;
  loadavg: readonly number[];
}): RunnerFacts {
  const models = [...new Set(input.cpus.map((cpu) => cpu.model.trim()))];
  return {
    cpuModel: text(models.join(" + ") || "unknown", 120),
    cpuCount: input.cpus.length,
    memoryMiB: Math.round(input.totalmem / 1024 / 1024),
    os: text(`${input.type} ${input.release}`, 80),
    arch: text(input.arch, 20),
    image: {
      os: envName(input.env.ImageOS),
      version: envName(input.env.ImageVersion),
      runnerEnvironment: envName(input.env.RUNNER_ENVIRONMENT),
    },
    versions: {
      node: text(input.node, 40),
      bun: input.bun === null ? null : text(input.bun, 40),
      chrome: input.chrome === null ? null : text(input.chrome, 80),
      lighthouseCi: input.lighthouseCi === null ? null : text(input.lighthouseCi, 40),
    },
    loadAverage: { start: [...input.loadavg], end: null },
  };
}

/** What the telemetry records for a build it could not seal: no digest from anything the seal did not accept. */
export const UNAVAILABLE = "unavailable";

/**
 * The digest of a sealed site: the SHA-256 of its manifest, one `<sha256> <size> <path>` line per file in path order
 * (the lines `manifestTag` hashes). Two sites with the same digest hold the same files, byte for byte.
 */
export function manifestDigest(manifest: readonly ManifestEntry[]): string {
  return createHash("sha256")
    .update(manifest.map((entry) => `${entry.sha256} ${entry.size} ${entry.path}\n`).join(""))
    .digest("hex");
}

/**
 * A built site's digest, from the manifest the deploy gate's own seal makes of it (in a fresh folder under `parent`,
 * removed again), so only files the seal accepts are read, each within its size limit and the seal's total (security
 * r1, P2). `UNAVAILABLE` when the seal refuses the folder or cannot run: a digest never fails the gate.
 */
export async function sealedDigest(siteDir: string, parent: string): Promise<string> {
  try {
    const sealed = await seal(siteDir, PUBLIC_SITE, { parent });
    if (!sealed.ok) return UNAVAILABLE;
    rmSync(sealed.bundle.dir, { recursive: true, force: true });
    return manifestDigest(sealed.bundle.manifest);
  } catch {
    return UNAVAILABLE;
  }
}

/**
 * A file's text, read through one descriptor and never past `max` bytes however the file changes meanwhile; "too
 * large" when it holds more. Throws when it cannot be opened or read.
 */
function readBounded(path: string, max: number): string | "too large" {
  const fd = openSync(path, "r");
  try {
    const size = fstatSync(fd).size;
    if (size > max) return "too large";
    const buffer = Buffer.alloc(size);
    let read = 0;
    while (read < size) {
      const got = readSync(fd, buffer, read, size - read, read);
      if (got === 0) break;
      read += got;
    }
    return buffer.subarray(0, read).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

export type Side = "candidate" | "reference";

/** One run in the telemetry: its build and round, then what was read, or why it could not be. */
export type RunEntry = { side: Side; round: number } & (RunTelemetry | { page: string; unreadable: string });

/** A report larger than this is not read for the telemetry: Lighthouse's own run near 1 MB. */
const MAX_REPORT_BYTES = 64 * 1024 * 1024;

/**
 * Every report one build's rounds left in `dir` (Lighthouse CI's `.lighthouseci` folder), as telemetry. It never
 * throws, so a step can call it before it judges the runs and again after an error or an interrupt, from whatever
 * reports exist (independent r1, P3). A report of a measured page with a time is numbered among that page's runs in
 * time order; one the telemetry cannot read says why in a fixed phrase, never a parser's message or the file's text,
 * which can quote it (security r2, P2), and one with no measured page or time is listed with page `?` and round 0.
 */
export function runsTelemetry(side: Side, dir: string): RunEntry[] {
  let names: string[];
  try {
    names = readdirSync(dir)
      .filter((name) => /^lhr-[\w.-]*\.json$/.test(name))
      .sort();
  } catch {
    return [];
  }
  const measured = new Set(LIGHTHOUSE_PAGES.map((page) => page.path));
  const placed: { page: string; time: number; name: string; lhr: unknown }[] = [];
  const lost: RunEntry[] = [];
  const unreadable = (why: string): void => {
    lost.push({ side, round: 0, page: "?", unreadable: why });
  };
  for (const name of names) {
    let body: string;
    try {
      body = readBounded(join(dir, name), MAX_REPORT_BYTES);
    } catch {
      unreadable("the report could not be read");
      continue;
    }
    if (body === "too large") {
      unreadable("the report is too large to read");
      continue;
    }
    let lhr: unknown;
    try {
      lhr = JSON.parse(body);
    } catch {
      unreadable("the report is not valid JSON");
      continue;
    }
    const root = typeof lhr === "object" && lhr !== null ? (lhr as Json) : {};
    const time = typeof root.fetchTime === "string" ? Date.parse(root.fetchTime) : Number.NaN;
    const url = typeof root.requestedUrl === "string" ? URL.parse(root.requestedUrl) : null;
    if (Number.isNaN(time) || url === null || !measured.has(url.pathname)) {
      unreadable("the report names no page or time");
      continue;
    }
    placed.push({ page: url.pathname, time, name, lhr });
  }
  placed.sort((a, b) => a.time - b.time || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const rounds = new Map<string, number>();
  const runs = placed.map(({ page, lhr }): RunEntry => {
    const round = (rounds.get(page) ?? 0) + 1;
    rounds.set(page, round);
    try {
      return { side, round, ...readTelemetry(lhr) };
    } catch {
      return { side, round, page, unreadable: "the report's readings could not be read" };
    }
  });
  return [...runs, ...lost];
}

/** A run with its CPU-bound times (TBT, LCP minus TTFB, server response) multiplied by `factor`; the rest as read. */
export function scaleRun(run: RunMetrics, factor: number): RunMetrics {
  return {
    ...run,
    tbt: run.tbt * factor,
    lcpAfterTtfb: run.lcpAfterTtfb * factor,
    serverResponse: run.serverResponse * factor,
  };
}

/** The times and Performance score a verdict that never gates reads from a run. */
export type Readings = Pick<RunMetrics, "performance" | "tbt" | "lcpAfterTtfb" | "serverResponse">;

/** A candidate run as the gate step records it for the step after it: its readings and the budgets it missed. */
export interface GateRun extends Readings {
  /** The `metric` of each check the run missed, in the gate's order (`checksFor`). */
  failed: string[];
}

/** The gate's runs of `page` as its step records them, in collection order. */
export function gateRuns(page: LighthousePage, runs: readonly RunMetrics[]): GateRun[] {
  const verdict = jointVerdict(page, runs);
  return runs.map((run, i) => ({
    failed: (verdict.runs[i]?.failed ?? []).map(({ check }) => check.metric),
    performance: run.performance,
    tbt: run.tbt,
    lcpAfterTtfb: run.lcpAfterTtfb,
    serverResponse: run.serverResponse,
  }));
}

/**
 * The joint rule on recorded runs with run i's times multiplied by `factors[i]`: a run passes when every check that
 * reads no time passed in the gate and every time check passes on the scaled time. The same verdict as `jointVerdict`
 * on `scaleRun` of the runs themselves, which only the gate's step still has.
 */
export function scaledVerdict(
  page: LighthousePage,
  runs: readonly GateRun[],
  factors: readonly number[],
): { passing: number[]; ok: boolean } {
  const checks = checksFor(page);
  const passing = runs.flatMap((run, i) => {
    const factor = factors[i] ?? Number.NaN;
    const passes = checks.every((check) =>
      check.time === undefined ? !run.failed.includes(check.metric) : check.pass(run[check.time] * factor),
    );
    return passes ? [i] : [];
  });
  return { passing, ok: passing.length >= LIGHTHOUSE_PASSES };
}

/** A verdict that never gates: what it found, or why it could not be computed. */
export type Shadow =
  | { computed: false; why: string }
  | { computed: true; ok: boolean; detail: string; passing?: number[] };

function joint(verdict: { passing: number[]; ok: boolean }, runs: number, detail: string): Shadow {
  return {
    computed: true,
    ok: verdict.ok,
    passing: verdict.passing,
    detail: `${detail}; every budget passes together in ${verdict.passing.length} of ${runs} runs${verdict.passing.length > 0 ? ` (runs ${runNumbers(verdict.passing)})` : ""}`,
  };
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

/**
 * The calibrated shadow: every candidate run's times divided by how much slower this runner measured the reference
 * release than a normal runner does (the reference's median LCP minus TTFB here over its normal-runner value: one
 * factor per page, from the reading the CPU drives most), then judged on the unchanged budgets, three of five runs.
 * Needs all five reference runs of the page.
 */
export function calibratedShadow(
  page: LighthousePage,
  candidate: readonly GateRun[],
  reference: readonly Readings[],
  normal: ReferenceValues["normalRunner"]["pages"][string],
): Shadow {
  if (candidate.length !== LIGHTHOUSE_RUNS) return { computed: false, why: `${candidate.length} candidate runs` };
  if (reference.length !== LIGHTHOUSE_RUNS) {
    return { computed: false, why: `${reference.length} of ${LIGHTHOUSE_RUNS} reference runs` };
  }
  const here = median(reference.map((run) => run.lcpAfterTtfb));
  if (here <= 0) return { computed: false, why: "the reference's median LCP minus TTFB here is 0" };
  const slowdown = here / normal.lcpAfterTtfb;
  return joint(
    scaledVerdict(
      page,
      candidate,
      candidate.map(() => 1 / slowdown),
    ),
    candidate.length,
    `this runner measured the reference ${round2(slowdown)}x a normal runner (LCP minus TTFB ${round2(here)} ms here, ${normal.lcpAfterTtfb} ms there); candidate times divided by that`,
  );
}

/**
 * The regression shadow: the candidate's median TBT, LCP minus TTFB and server response against the reference's,
 * measured on the same runner after the gate, each within its margin; and its median Performance score no more than
 * its margin below the reference's.
 */
export function regressionShadow(
  candidate: readonly Readings[],
  reference: readonly Readings[],
  margin: ReferenceValues["regressionMargin"],
): Shadow {
  if (reference.length !== LIGHTHOUSE_RUNS || candidate.length !== LIGHTHOUSE_RUNS) {
    return { computed: false, why: `${candidate.length} candidate and ${reference.length} reference runs` };
  }
  const over: string[] = [];
  const parts: string[] = [];
  for (const key of ["tbt", "lcpAfterTtfb", "serverResponse"] as const) {
    const delta = median(candidate.map((run) => run[key])) - median(reference.map((run) => run[key]));
    parts.push(`${key} ${delta >= 0 ? "+" : ""}${round2(delta)} ms (margin ${margin[key]})`);
    if (delta > margin[key]) over.push(key);
  }
  const drop = median(reference.map((run) => run.performance)) - median(candidate.map((run) => run.performance));
  parts.push(`performance ${drop > 0 ? "-" : "+"}${round2(Math.abs(drop) * 100)} (margin ${margin.performance * 100})`);
  if (drop > margin.performance) over.push("performance");
  return {
    computed: true,
    ok: over.length === 0,
    detail: `candidate median minus reference median: ${parts.join(", ")}${over.length > 0 ? `; over: ${over.join(", ")}` : ""}`,
  };
}

/**
 * The benchmark shadow (the plan's B4, for comparison only): each candidate run's times multiplied by its own
 * benchmarkIndex over a normal runner's, so a slower run's times shrink, then judged as the gate judges.
 */
export function benchmarkShadow(
  page: LighthousePage,
  candidate: readonly GateRun[],
  benchmarks: readonly number[],
  normalBenchmarkIndex: number,
): Shadow {
  if (candidate.length !== LIGHTHOUSE_RUNS || benchmarks.length !== candidate.length) {
    return { computed: false, why: `${candidate.length} runs, ${benchmarks.length} benchmarkIndex readings` };
  }
  const factors = benchmarks.map((index) => index / normalBenchmarkIndex);
  return joint(
    scaledVerdict(page, candidate, factors),
    candidate.length,
    `benchmarkIndex ${benchmarks.map(round2).join(", ")} against ${normalBenchmarkIndex}; times multiplied by ${factors.map(round2).join(", ")}`,
  );
}

/** The candidate's runs as the gate's step recorded them, per page, or why they cannot be read. */
export type GateTelemetryRead =
  | { ok: true; pages: Map<string, { runs: GateRun[]; benchmarks: number[] | null }> }
  | { ok: false; problem: string };

/** The largest gate telemetry file the reference's step reads: the gate's own is well under 1 MB. */
export const MAX_GATE_TELEMETRY_BYTES = 16 * 1024 * 1024;

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const GATE_RUN_KEYS = ["failed", "lcpAfterTtfb", "performance", "serverResponse", "tbt"].join(",");

/** One recorded run, or undefined unless it is exactly a `GateRun` whose missed budgets are this page's checks. */
function gateRun(value: unknown, metrics: ReadonlySet<string>): GateRun | undefined {
  if (
    !isRecord(value) ||
    Object.keys(value)
      .sort((x, y) => x.localeCompare(y))
      .join(",") !== GATE_RUN_KEYS
  )
    return undefined;
  const { failed, performance, tbt, lcpAfterTtfb, serverResponse } = value;
  const readings = [performance, tbt, lcpAfterTtfb, serverResponse];
  if (!readings.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return undefined;
  if (!Array.isArray(failed) || new Set(failed).size !== failed.length) return undefined;
  if (!failed.every((name) => typeof name === "string" && metrics.has(name))) return undefined;
  return {
    failed: [...(failed as string[])],
    performance: performance as number,
    tbt: tbt as number,
    lcpAfterTtfb: lcpAfterTtfb as number,
    serverResponse: serverResponse as number,
  };
}

/**
 * Reads the telemetry the local gate's step wrote (`cli/lighthouse.ts`), strictly: each measured page listed once
 * with its five recorded runs, each exactly a `GateRun` naming only that page's checks; and each run's benchmarkIndex
 * from its telemetry, for a page only when all five have one. Anything else is a fixed reason, never the file's text.
 */
export function readGateTelemetry(value: unknown): GateTelemetryRead {
  const refuse = (problem: string): GateTelemetryRead => ({ ok: false, problem });
  if (
    !isRecord(value) ||
    value.schema !== 1 ||
    value.kind !== "gate" ||
    value.gate !== "local" ||
    !Array.isArray(value.pages) ||
    !Array.isArray(value.runs)
  ) {
    return refuse("not the local gate's telemetry");
  }
  const listed: unknown[] = value.pages;
  const recorded: unknown[] = value.runs;
  if (listed.length !== LIGHTHOUSE_PAGES.length) return refuse("the gate's telemetry does not list every page once");
  const pages = new Map<string, { runs: GateRun[]; benchmarks: number[] | null }>();
  for (const page of LIGHTHOUSE_PAGES) {
    const entries = listed.filter((entry) => isRecord(entry) && entry.page === page.path);
    if (entries.length !== 1) return refuse("the gate's telemetry does not list every page once");
    const gate = (entries[0] as Json).gate;
    if (!isRecord(gate) || !Array.isArray(gate.runs) || gate.runs.length !== LIGHTHOUSE_RUNS) {
      return refuse("the gate's telemetry does not hold five runs of every page");
    }
    const metrics = new Set(checksFor(page).map((check) => check.metric));
    const runs: GateRun[] = [];
    for (const entry of gate.runs as unknown[]) {
      const run = gateRun(entry, metrics);
      if (run === undefined) return refuse("the gate's telemetry holds a run it cannot read");
      runs.push(run);
    }
    const benchmarks = runs.map((_, i) => {
      const found = recorded.filter(
        (entry) => isRecord(entry) && entry.side === "candidate" && entry.page === page.path && entry.round === i + 1,
      );
      const index = found.length === 1 ? (found[0] as Json).benchmarkIndex : undefined;
      return typeof index === "number" && Number.isFinite(index) && index > 0 ? index : undefined;
    });
    pages.set(page.path, {
      runs,
      benchmarks: benchmarks.every((index) => index !== undefined) ? (benchmarks as number[]) : null,
    });
  }
  return { ok: true, pages };
}

/** Reads and parses the gate's telemetry file, bounded; never throws. */
export function loadGateTelemetry(path: string): GateTelemetryRead {
  let body: string;
  try {
    body = readBounded(path, MAX_GATE_TELEMETRY_BYTES);
  } catch {
    return { ok: false, problem: "the gate's telemetry could not be read" };
  }
  if (body === "too large") return { ok: false, problem: "the gate's telemetry is too large to read" };
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { ok: false, problem: "the gate's telemetry is not valid JSON" };
  }
  return readGateTelemetry(value);
}

/** One measured run in the log: the side, round and page, then every reading in full precision. */
export function runLine(side: string, round: number, run: RunTelemetry): string {
  const r = run.readings;
  const subparts = run.lcpSubparts.map((s) => `${s.name} ${s.ms}`).join(", ");
  const tasks =
    "unreadable" in run.diagnostics || !("numTasksOver50ms" in run.diagnostics)
      ? "?"
      : String(run.diagnostics.numTasksOver50ms);
  return printable(
    `lighthouse telemetry: ${side} round ${round} ${run.page}: benchmarkIndex ${run.benchmarkIndex}, LCP-TTFB ${r.lcpAfterTtfb} ms (${subparts}), TBT ${r.tbt} ms, CLS ${r.cls}, server ${r.serverResponse} ms, FCP ${r.fcp} ms, TTI ${r.tti} ms, scores ${r.performance}/${r.accessibility}/${r.bestPractices}/${r.seo}, tasks over 50 ms ${tasks}`,
  );
}

/** The runner in the log, in two lines. */
export function runnerLines(runner: RunnerFacts): string[] {
  const image =
    runner.image.os === null ? "no GitHub image" : `image ${runner.image.os} ${runner.image.version ?? "?"}`;
  const v = runner.versions;
  return [
    `lighthouse telemetry: runner ${runner.cpuModel} x${runner.cpuCount}, ${runner.memoryMiB} MiB, ${runner.os} ${runner.arch}, ${image}, load ${runner.loadAverage.start.map(round2).join("/")}${runner.loadAverage.end === null ? "" : ` -> ${runner.loadAverage.end.map(round2).join("/")}`}`,
    `lighthouse telemetry: Chrome ${v.chrome ?? "?"}, Lighthouse CI ${v.lighthouseCi ?? "?"}, Node ${v.node}, Bun ${v.bun ?? "?"}`,
  ].map(printable);
}

/** A shadow verdict in the log. */
export function shadowLine(page: LighthousePage, name: string, shadow: Shadow): string {
  const said = shadow.computed
    ? `${shadow.ok ? "would pass" : "would fail"}: ${shadow.detail}`
    : `not computed: ${shadow.why}`;
  return printable(`lighthouse shadow (never gates) ${page.name} ${name}: ${said}`);
}
