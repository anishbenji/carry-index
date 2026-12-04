import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg, arch as osArch, release, tmpdir, totalmem, type } from "node:os";
import { dirname, join } from "node:path";
import type { RunMetrics } from "../lighthouse.ts";
import {
  answersOk,
  LIGHTHOUSE_PAGES,
  LIGHTHOUSE_RUNS,
  printable,
  receivedBodyProblems,
  referenceArgs,
  runsByPage,
  waitForOk,
} from "../lighthouse.ts";
import type { ReferenceStage } from "../lighthouse-reference-build.ts";
import { buildReference, removeReference } from "../lighthouse-reference-build.ts";
import type { ReferenceValues, RunEntry, RunnerFacts, Shadow } from "../lighthouse-telemetry.ts";
import {
  benchmarkShadow,
  calibratedShadow,
  describeRunner,
  loadGateTelemetry,
  loadReference,
  regressionShadow,
  runLine,
  runnerLines,
  runsTelemetry,
  shadowLine,
  UNAVAILABLE,
} from "../lighthouse-telemetry.ts";
import type { GroupProcess } from "../process-group.ts";
import {
  COLLECT_GRACE_MS,
  chromePath,
  packageVersion,
  portIsFree,
  reportsIn,
  serveSealed,
  startCollect,
  versionOf,
} from "./lighthouse-run.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * `bun run lighthouse:reference --candidate <the gate's telemetry file> [--telemetry <file>]`: after the gate's own
 * command (`lighthouse.ts`) has measured the candidate and decided the verdict, builds the release
 * `lighthouse-reference.json` names (`../lighthouse-reference-build.ts`: only a commit in main's history, in a worktree
 * of its own, sealed and privacy-scanned, and only the sealed copy served, on 127.0.0.1:8838), measures it in five
 * rounds on the same runner, and prints three verdicts that never gate (`../lighthouse-telemetry.ts`), judging the
 * candidate's runs as the gate's telemetry recorded them. In CI it runs in a step of its own after the gate's, which
 * continues on error and has its own time limit (#81, security r2): nothing here can change the gate's result.
 *
 * It decides no verdict: it exits with 0 whatever happens to the reference (refused, not built, not served, a failed
 * round, out of time), recording why in its telemetry; with 2 on a bad argument, before it starts anything; and with
 * 130 or 143 when interrupted. Its own work stops after `DEADLINE_MS`, inside the step's limit, so the telemetry is
 * still written. Lighthouse CI writes its reports to a fresh temp folder of their own, outside the reference worktree,
 * and an unreadable report is recorded with a fixed reason (`runsTelemetry`). The worktree is removed by its exact path
 * when the command ends (`removeReference`). Everything it prints is escaped (`printable`).
 */
const REFERENCE_PORT = 8838;
/** The step's limit is 15 minutes: the work stops at 12, leaving time to stop Lighthouse and write the telemetry. */
const DEADLINE_MS = 12 * 60_000;

const parsed = referenceArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(2);
}
const telemetryFile = parsed.telemetry;

const started = Date.now();
const base = `http://127.0.0.1:${REFERENCE_PORT}`;
let interrupted: NodeJS.Signals | undefined;
let collect: GroupProcess | undefined;
let server: ReturnType<typeof serveSealed> | undefined;
const stop = new AbortController();
/** Aborted on an interrupt or at the deadline: the build stops before its next stage and Lighthouse CI is stopped. */
const halt = AbortSignal.any([stop.signal, AbortSignal.timeout(DEADLINE_MS)]);
halt.addEventListener(
  "abort",
  () => {
    collect?.interrupt();
    server?.kill();
  },
  { once: true },
);
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = signal;
    stop.abort(new Error(`stopped by ${signal}`));
  });
}
const halted = (): string =>
  interrupted === undefined
    ? `the reference ran out of time (${DEADLINE_MS / 60_000} min)`
    : `stopped by ${interrupted}`;

/** The worktree, the sealed copy and the build's log. */
const work = mkdtempSync(join(tmpdir(), "carry-lighthouse-reference-"));
/** Lighthouse CI's log and reports: a fresh folder, never inside the worktree the reference's own build wrote. */
const reports = mkdtempSync(join(tmpdir(), "carry-lighthouse-reference-runs-"));

const runner: RunnerFacts = describeRunner({
  cpus: cpus(),
  totalmem: totalmem(),
  type: type(),
  release: release(),
  arch: osArch(),
  env: process.env,
  node: process.versions.node,
  bun: Bun.version,
  chrome: null,
  lighthouseCi: packageVersion(join("@lhci", "cli")),
  loadavg: loadavg(),
});
const telemetry = {
  schema: 1,
  kind: "reference",
  status: "not measured" as "measured" | "not measured" | "error" | "interrupted",
  /** Why the reference was not measured, in a phrase of this command's own. */
  problem: undefined as string | undefined,
  started: new Date(started).toISOString(),
  seconds: 0,
  commit: /^[0-9a-f]{40}$/.test(process.env.GITHUB_SHA ?? "") ? (process.env.GITHUB_SHA as string) : null,
  runner,
  reference: {
    commit: null as string | null,
    /** The sealed manifest's digest, or `UNAVAILABLE` when it was not built. */
    digest: UNAVAILABLE,
    stage: undefined as ReferenceStage | undefined,
  },
  runs: [] as RunEntry[],
  pages: [] as { page: string; shadows: { calibrated: Shadow; regression: Shadow; benchmark: Shadow } }[],
};

/** Adds the reference's runs to the telemetry, unless they are there already; never throws (`runsTelemetry`). */
function recordRuns(): void {
  if (telemetry.runs.length === 0) telemetry.runs.push(...runsTelemetry("reference", join(reports, ".lighthouseci")));
}

/** Waits up to 60 s for the reference's server to answer `url` with 200; throws once it has exited or is halted. */
function waitForReference(url: string, running: NonNullable<typeof server>): Promise<boolean> {
  return waitForOk(url, 60, {
    now: Date.now,
    probe: (target, timeoutMs) => answersOk(target, AbortSignal.any([halt, AbortSignal.timeout(timeoutMs)])),
    sleep: async (ms) => {
      await Promise.race([Bun.sleep(ms), running.exited]);
    },
    check: () => {
      if (halt.aborted) throw new Error(halted());
      if (running.exitCode !== null) throw new Error(`the reference server exited with ${running.exitCode}`);
    },
  });
}

let problem: string | undefined;
let reference: ReferenceValues | undefined;
/** The reference's runs by page path, once all five rounds ran and every response was its sealed build's file. */
let referenceRuns = new Map<string, RunMetrics[]>();
const candidate = loadGateTelemetry(parsed.candidate);
try {
  try {
    reference = loadReference();
    telemetry.reference.commit = reference.commit;
  } catch {
    problem = "the reference file could not be read";
  }
  if (problem === undefined && !(await portIsFree(REFERENCE_PORT))) {
    problem = `127.0.0.1:${REFERENCE_PORT} is already in use`;
  }
  if (problem === undefined && reference !== undefined) {
    console.log(printable(`lighthouse reference (never gates): building ${reference.commit.slice(0, 12)}`));
    const built = await buildReference({ commit: reference.commit, repo: REPO_ROOT, work, signal: halt });
    if (!built.ok) {
      telemetry.reference.stage = built.stage;
      problem = `the reference was not built (${built.stage}): ${built.problem}`;
    } else {
      telemetry.reference.digest = built.digest;
      const running = serveSealed(REFERENCE_PORT, built.siteDir);
      server = running;
      const first = LIGHTHOUSE_PAGES[0];
      try {
        if (first === undefined || !(await waitForReference(`${base}${first.path}`, running))) {
          problem = "the reference server did not answer within 60 s";
        }
      } catch (error) {
        problem = error instanceof Error ? error.message : "the reference server did not answer";
      }
      if (problem === undefined) {
        const chrome = await chromePath();
        runner.versions.chrome = versionOf(chrome);
        for (let round = 1; round <= LIGHTHOUSE_RUNS && problem === undefined; round++) {
          if (halt.aborted) {
            problem = halted();
            break;
          }
          collect = startCollect(reports, base, chrome);
          const code = await collect.exited;
          if (halt.aborted) problem = halted();
          else if (code !== 0 || running.exitCode !== null) {
            problem = `round ${round} of the reference failed (lhci collect exited with ${code})`;
          }
        }
      }
      if (problem === undefined) {
        recordRuns();
        try {
          const byPage = runsByPage(reportsIn(reports));
          const all = [...byPage.values()].flat();
          const strangers = receivedBodyProblems(built.siteDir, base, all);
          if (strangers.length > 0) problem = `${strangers.length} reference response(s) were not its build's files`;
          else referenceRuns = new Map([...byPage].map(([href, runs]) => [new URL(href).pathname, runs]));
        } catch {
          problem = "the reference's reports could not be read";
        }
      }
    }
  }
  telemetry.status = problem === undefined ? "measured" : "not measured";
} catch (error) {
  telemetry.status = interrupted === undefined ? "error" : "interrupted";
  problem ??= `the reference step failed: ${error instanceof Error ? error.name : "unknown error"}`;
} finally {
  if (collect !== undefined && halt.aborted && !(await collect.settle(COLLECT_GRACE_MS))) {
    console.error(`lighthouse reference: Lighthouse CI's processes were still running after ${halted()}; killed`);
  }
  if (server !== undefined) {
    server.kill();
    await server.exited;
  }
  recordRuns();
  await removeReference(REPO_ROOT, work);
  if (interrupted !== undefined) telemetry.status = "interrupted";
  telemetry.problem = problem;
}

// The verdicts that never gate, from the gate's record of the candidate and the reference's runs here.
const noCandidate = candidate.ok ? undefined : candidate.problem;
for (const page of LIGHTHOUSE_PAGES) {
  const recorded = candidate.ok ? candidate.pages.get(page.path) : undefined;
  const refRuns = referenceRuns.get(page.path) ?? [];
  const unavailable = (why: string): Shadow => ({ computed: false, why });
  const normal = reference?.normalRunner.pages[page.path];
  const notMeasured = noCandidate ?? problem ?? (reference === undefined ? "no reference file" : undefined);
  const noBenchmark =
    noCandidate ??
    (reference === undefined ? "no reference file" : undefined) ??
    (recorded?.benchmarks == null ? "the gate's telemetry has no benchmarkIndex for every run" : undefined);
  const shadows = {
    calibrated:
      notMeasured !== undefined || recorded === undefined || normal === undefined
        ? unavailable(notMeasured ?? "no normal-runner values for this page")
        : calibratedShadow(page, recorded.runs, refRuns, normal),
    regression:
      notMeasured !== undefined || recorded === undefined || reference === undefined
        ? unavailable(notMeasured ?? "no reference file")
        : regressionShadow(recorded.runs, refRuns, reference.regressionMargin),
    benchmark:
      noBenchmark !== undefined || recorded?.benchmarks == null || reference === undefined
        ? unavailable(noBenchmark ?? "no benchmarkIndex readings")
        : benchmarkShadow(page, recorded.runs, recorded.benchmarks, reference.normalRunner.benchmarkIndex),
  };
  telemetry.pages.push({ page: page.path, shadows });
  for (const [name, shadow] of [
    ["calibrated to a normal runner", shadows.calibrated],
    ["against the reference on this runner", shadows.regression],
    ["scaled by benchmarkIndex (B4)", shadows.benchmark],
  ] as const) {
    console.log(shadowLine(page, name, shadow));
  }
}

runner.loadAverage.end = loadavg();
telemetry.seconds = Math.round((Date.now() - started) / 1000);
for (const line of runnerLines(runner)) console.log(line);
for (const run of telemetry.runs) {
  console.log(
    "unreadable" in run
      ? printable(`lighthouse telemetry: ${run.side} round ${run.round} ${run.page}: unreadable: ${run.unreadable}`)
      : runLine(run.side, run.round, run),
  );
}
console.log(
  printable(
    `lighthouse reference (never gates): ${problem === undefined ? "measured" : `not measured: ${problem}`} in ${telemetry.seconds} s`,
  ),
);
if (telemetryFile !== undefined) {
  try {
    mkdirSync(dirname(telemetryFile), { recursive: true });
    writeFileSync(telemetryFile, `${JSON.stringify(telemetry, null, 1)}\n`);
    console.log(printable(`lighthouse reference: telemetry written to ${telemetryFile}`));
  } catch {
    console.error(printable(`lighthouse reference: could not write the telemetry to ${telemetryFile}`));
  }
}
if (problem === undefined && interrupted === undefined) {
  rmSync(work, { recursive: true, force: true });
  rmSync(reports, { recursive: true, force: true });
} else {
  console.error(printable(`lighthouse reference: kept ${work} and ${reports}`));
}
process.exit(interrupted === "SIGINT" ? 130 : interrupted === "SIGTERM" ? 143 : 0);
