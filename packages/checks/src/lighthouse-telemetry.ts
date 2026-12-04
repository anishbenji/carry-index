import { createHash } from "node:crypto";
import { closeSync, fstatSync, mkdirSync, openSync, readdirSync, readSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ManifestEntry } from "../../deploy/src/seal.ts";
import { seal } from "../../deploy/src/seal.ts";
import { PUBLIC_SITE } from "../../deploy/src/workers.ts";
import type { LighthousePage, RunMetrics } from "./lighthouse.ts";
import {
  jointVerdict,
  LIGHTHOUSE_PAGES,
  LIGHTHOUSE_RUNS,
  pagePasses,
  printable,
  readRun,
  runMisses,
  runNumbers,
  runsWithoutLcpImage,
} from "./lighthouse.ts";

/**
 * What the Lighthouse gate records beside its verdict, for the runner question the gate cannot answer from one run
 * (task #78): the runner (CPU model, image, versions), each run in full precision with its LCP subparts, a summary of
 * its main-thread tasks and the budgets it missed (`runMisses`), and one verdict that never gates: the benchmark
 * verdict (`benchmarkShadow`), each run's times scaled by its Lighthouse benchmarkIndex against a normal runner's
 * (the plan's B4), judged by the gate's own rule (`pagePasses`), for comparison. The gate's verdict reads none of this
 * (`evaluatePage`). Every string from a run or the runner is escaped (`printable`) and cut short; no URL is kept but
 * the measured page's path, and no environment variable but the runner image's name and version; why the gate
 * stopped is a fixed phrase (`gateErrorReason`), never an error's message.
 */

/**
 * A normal CI runner's Lighthouse benchmarkIndex, which the benchmark verdict scales each run's times by. Provisional:
 * the middle of Lighthouse 13.6.0's "High-End Desktop" range (1,500 to 2,000, its docs/throttling.md), the class its
 * default 4x CPU slowdown is meant for, since no CI runner's benchmarkIndex was recorded before this telemetry. Replace
 * it with the median of at least ten normal runners' telemetry artifacts.
 */
export const NORMAL_RUNNER_BENCHMARK_INDEX = 1750;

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

/** The build a run measured: the candidate, the only build the gate measures. */
export type Side = "candidate";

/**
 * One run in the telemetry: its build and round, then what was read with the budgets it missed (`runMisses`), or why
 * it could not be read.
 */
export type RunEntry = { side: Side; round: number } & (
  | (RunTelemetry & { missed: string[] })
  | { page: string; unreadable: string }
);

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
      const measured = LIGHTHOUSE_PAGES.find((p) => p.path === page) as LighthousePage;
      return { side, round, ...readTelemetry(lhr), missed: runMisses(measured, readRun(lhr)) };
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

/** A verdict that never gates: what it found, or why it could not be computed. */
export type Shadow =
  | { computed: false; why: string }
  /** `passing`: the runs that passed every budget together, counted from 1 as the gate's own verdict counts them. */
  | { computed: true; ok: boolean; detail: string; passing: number[] };

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** A report's Lighthouse benchmarkIndex, as `readTelemetry` reads it; undefined unless it is a positive number. */
export function benchmarkIndexOf(lhr: unknown): number | undefined {
  const index = field(typeof lhr === "object" && lhr !== null ? (lhr as Json) : {}, ["environment", "benchmarkIndex"]);
  return typeof index === "number" && Number.isFinite(index) && index > 0 ? index : undefined;
}

/**
 * The benchmark verdict (the plan's B4, for comparison only): each run's times multiplied by its own benchmarkIndex
 * over a normal runner's, so a slower run's times shrink, then judged by the gate's own rule (`pagePasses`), the
 * image every image-led run must show included, so only the times differ from the gate's verdict. Needs all five
 * runs of the page, each with its benchmarkIndex.
 */
export function benchmarkShadow(
  page: LighthousePage,
  runs: readonly RunMetrics[],
  benchmarks: readonly (number | undefined)[],
  normalBenchmarkIndex: number,
): Shadow {
  const known = benchmarks.filter((index): index is number => index !== undefined);
  if (runs.length !== LIGHTHOUSE_RUNS || known.length !== runs.length || benchmarks.length !== runs.length) {
    return { computed: false, why: `${runs.length} runs, ${known.length} benchmarkIndex readings` };
  }
  const factors = known.map((index) => index / normalBenchmarkIndex);
  const scaled = runs.map((run, i) => scaleRun(run, factors[i] as number));
  const verdict = jointVerdict(page, scaled);
  const withoutImage = runsWithoutLcpImage(page, scaled);
  const image =
    withoutImage.length === 0
      ? ""
      : `; ${withoutImage.length === 1 ? "run" : "runs"} ${runNumbers(withoutImage)} ${withoutImage.length === 1 ? "has" : "have"} no image as the largest paint`;
  return {
    computed: true,
    ok: pagePasses(page, scaled),
    passing: verdict.passing.map((i) => i + 1),
    detail: `benchmarkIndex ${known.map(round2).join(", ")} against ${normalBenchmarkIndex}; times multiplied by ${factors.map(round2).join(", ")}; every budget passes together in ${verdict.passing.length} of ${runs.length} runs${verdict.passing.length > 0 ? ` (runs ${runNumbers(verdict.passing)})` : ""}${image}`,
  };
}

/** Where the gate can stop with an error, in its order; the telemetry names the stage, never the error. */
export const GATE_STAGES = [
  "serving the build",
  "checking the live site before the runs",
  "running Lighthouse CI",
  "reading the reports",
  "checking what the runs loaded",
  "judging the runs",
] as const;

export type GateStage = (typeof GATE_STAGES)[number];

/**
 * Why the gate stopped, as its telemetry says it: the signal that interrupted it, or the stage it erred in. A fixed
 * phrase, never an error's message, which can quote a report or a response the measured site sent (gate review, P2).
 */
export function gateErrorReason(stage: GateStage, interrupted: "SIGINT" | "SIGTERM" | undefined): string {
  return interrupted === undefined ? `the gate stopped with an error while ${stage}` : `stopped by ${interrupted}`;
}

/**
 * Writes the telemetry to `path` as JSON, as a new file only: never through a link, a pipe or a file already there,
 * which a checkout could have put in its place for the upload to send instead (security r3, P2). A file it could not
 * finish is removed again, so a file at `path` afterwards is this write's. Returns whether it wrote; never throws,
 * since telemetry never decides the result.
 */
export function writeTelemetryFile(path: string, value: unknown): boolean {
  let fd: number;
  try {
    mkdirSync(dirname(path), { recursive: true });
    fd = openSync(path, "wx", 0o600);
  } catch {
    return false;
  }
  try {
    writeFileSync(fd, `${JSON.stringify(value, null, 1)}\n`);
    return true;
  } catch {
    rmSync(path, { force: true });
    return false;
  } finally {
    closeSync(fd);
  }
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
