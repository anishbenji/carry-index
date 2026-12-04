import { spawnSync } from "node:child_process";
import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { cpus, loadavg, arch as osArch, release, tmpdir, totalmem, type } from "node:os";
import { dirname, join } from "node:path";
import type { RunMetrics } from "../lighthouse.ts";
import {
  answersOk,
  baseUrlFromArgs,
  chromeFlags,
  collectArgs,
  collectFailureLines,
  evaluatePage,
  jointVerdict,
  LIGHTHOUSE_PAGES,
  LIGHTHOUSE_RUNS,
  lhciEnv,
  liveBuildProblems,
  loadedRequests,
  printable,
  receivedBodyProblems,
  redactUrls,
  runsByPage,
  waitForOk,
} from "../lighthouse.ts";
import { buildReference, removeReference } from "../lighthouse-reference-build.ts";
import type { ReferenceValues, RunEntry, RunnerFacts, Shadow, Side } from "../lighthouse-telemetry.ts";
import {
  benchmarkShadow,
  calibratedShadow,
  describeRunner,
  loadReference,
  regressionShadow,
  roundOrder,
  runLine,
  runnerLines,
  runsTelemetry,
  sealedDigest,
  shadowLine,
  UNAVAILABLE,
} from "../lighthouse-telemetry.ts";
import { LIVE_REQUEST_TIMEOUT_MS, rawFetch } from "../live-size.ts";
import type { GroupProcess } from "../process-group.ts";
import { spawnGroup } from "../process-group.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * `bun run lighthouse`: Lighthouse CI (mobile profile: phone screen, simulated slow 4G and 4x CPU slowdown), five
 * rounds of one run of each page in `LIGHTHOUSE_PAGES`; a page passes when at least three of its five runs pass every
 * budget together (`../lighthouse.ts` has the budgets and `jointVerdict`).
 *
 * - No argument: serves the built site sealed by the deploy gate (`e2e/serve.ts`, run `bun run build` first) on
 *   127.0.0.1 and measures that. Nothing leaves this machine. Port 8828 must be free: the command stops at once if
 *   something else holds it, and fails as soon as the server exits.
 * - `--reference` as well: also builds the release `lighthouse-reference.json` names, here, in a worktree of its own,
 *   only if it is in main's history, and serves its sealed and privacy-scanned copy on port 8838
 *   (`../lighthouse-reference-build.ts`); it is measured in every round, first in even rounds and second in odd ones,
 *   for the verdicts that never gate (`../lighthouse-telemetry.ts`). Its runs never change the verdict: a reference
 *   that is refused, fails to build, seal or scan, does not answer, or fails a run is recorded in the telemetry and
 *   left out of the remaining rounds.
 * - `--base-url https://<host> --built <folder>`: measures the live site at that origin instead (the deploy workflow,
 *   after a deploy). Just before the runs, each measured page and each file its built HTML names in a `src` must be
 *   that built folder's file; just after, those again and every same-origin request the runs made, before or after
 *   the largest paint, with no query string, a 200 and the built file's size in the run (`liveBuildProblems`,
 *   `loadedRequests`), or the command fails: the result belongs to that build only. Those fetches are the live site's
 *   readiness check, each bounded by `LIVE_REQUEST_TIMEOUT_MS`. Any other argument exits with 2 before anything
 *   starts (`baseUrlFromArgs`).
 * - `--telemetry <file>` with either: writes the run's telemetry there as JSON, whether the gate passes, fails, errs
 *   or is interrupted (the runner, each build's sealed digest, each run in full precision from whatever reports the
 *   rounds left, the verdicts that never gate); the log prints it either way.
 *
 * Either way, every Lighthouse run uses `../lighthouse-config.ts` (`collectArgs`): only the four categories the gate
 * reads, and the SHA-256 of every response body Chromium received. After the runs each same-origin body must be its
 * built file's, byte for byte (`receivedBodyProblems`; the built folder, or locally `apps/web/dist/client`, which the
 * sealed build is copied from), or the command fails; so must the robots.txt and each page's `X-Robots-Tag` the
 * SEO score read, and every header the built `_headers` sets on each page. Error reporting is off in every run,
 * whatever this machine once opted into. Every line it prints has its control characters and workflow command markers
 * escaped (`printable`) and names a URL by its origin, and its path only when that is a measured page or a file of
 * the built site (`safeUrl`, `redactUrls`): they come from the measured site. For the same reason Lighthouse CI's own
 * output goes to `lhci.log` in the reports folder, never to the log: when it fails, only its last lines are shown, and
 * in CI none (`collectFailureLines`).
 *
 * Lighthouse CI runs with only the environment it needs (`lhciEnv`) and never reads a `lighthouserc` (`collectArgs`),
 * so no setting inherited from another project can change how it runs. Chromium is `CHROME_PATH` when set and not
 * blank, else Playwright's, with its sandbox on except on a GitHub-hosted Linux runner, and able to reach the measured
 * origin only (`chromeFlags`); robots.txt is fetched from that origin, bounded (`lighthouse-config.ts`). The reports go
 * to a temp folder, removed when every check passes and kept (its path printed) when one fails. Ctrl-C or SIGTERM
 * cancels the request in flight and every later one (the readiness probes and the live checks), interrupts Lighthouse
 * CI's whole process group (`spawnGroup`), so each Lighthouse closes its Chromium, kills what is left of the group
 * after `COLLECT_GRACE_MS`, and stops the local servers before the command exits; an interrupted command never passes.
 */
const LOCAL_PORT = 8828;
const REFERENCE_PORT = 8838;
/** The folder `e2e/serve.ts` seals and serves locally. */
const LOCAL_BUILT = join(REPO_ROOT, "apps", "web", "dist", "client");
/** How long an interrupted Lighthouse CI has to close its Chromium before what is left of it is killed. */
const COLLECT_GRACE_MS = 10_000;

/** Whether `port` on 127.0.0.1 can be bound now, tried by binding it and letting it go. */
function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

const parsed = baseUrlFromArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(2);
}
const live = parsed.live;
const withReference = parsed.live === undefined && parsed.reference === true;
const telemetryFile = parsed.telemetry;
if (live === undefined && !(await portIsFree(LOCAL_PORT))) {
  console.error(`lighthouse: 127.0.0.1:${LOCAL_PORT} is already in use; stop whatever holds it and run again`);
  process.exit(1);
}

const started = Date.now();
const base = live ?? `http://127.0.0.1:${LOCAL_PORT}`;
const referenceBase = `http://127.0.0.1:${REFERENCE_PORT}`;
/** Why the reference is not measured, or no longer measured; undefined while it is. */
let referenceProblem: string | undefined = !withReference
  ? "no reference measured (no --reference)"
  : !(await portIsFree(REFERENCE_PORT))
    ? `127.0.0.1:${REFERENCE_PORT} is already in use`
    : undefined;
/** The reference's sealed, scanned copy once it is built; the only folder of it ever served or read. */
let referenceSite: string | undefined;

function serve(port: number, folder?: string) {
  return Bun.spawn(
    ["bun", join(REPO_ROOT, "e2e", "serve.ts"), String(port), ...(folder === undefined ? [] : [folder])],
    {
      cwd: REPO_ROOT,
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
}
const server = live === undefined ? serve(LOCAL_PORT) : undefined;
/** Started once the reference is built, sealed and scanned. */
let referenceServer: ReturnType<typeof serve> | undefined;
/** The local server's exit code once it has exited, so a dead server fails the wait at once. */
let serverExit: number | undefined;
void server?.exited.then((code) => {
  serverExit = code;
});
const serverGone = server?.exited ?? new Promise<number>(() => {});

let collect: GroupProcess | undefined;
let interrupted: NodeJS.Signals | undefined;
/** Aborted on an interrupt: cancels the local readiness probe and the live checks, the one in flight included. */
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = signal;
    stop.abort(new Error(`stopped by ${signal}`));
    collect?.interrupt();
    server?.kill();
    referenceServer?.kill();
  });
}

/**
 * Fails unless the live site serves the build named with `--built`, pages and `loaded` files alike; `when` says which
 * side of the runs this is.
 */
async function requireLiveBuild(when: string, loaded: Parameters<typeof liveBuildProblems>[3] = []): Promise<void> {
  if (!parsed.ok || parsed.live === undefined) return;
  const fetch = rawFetch(LIVE_REQUEST_TIMEOUT_MS, undefined, undefined, stop.signal);
  const problems = await liveBuildProblems(parsed.built, parsed.live, fetch, loaded, stop.signal);
  if (problems.length === 0) return;
  for (const problem of problems) console.error(printable(problem));
  throw new Error(`the live site is not the build in ${parsed.built} ${when}, so this result is not that build's`);
}

/** Waits up to `seconds` in all for a local server to answer `url` with 200; throws as soon as `exited` says so. */
function waitForLocal(url: string, seconds: number, gone: Promise<unknown>, exited: () => string | undefined) {
  return waitForOk(url, seconds, {
    now: Date.now,
    probe: (target, timeoutMs) => answersOk(target, AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)])),
    sleep: async (ms) => {
      await Promise.race([Bun.sleep(ms), gone]);
    },
    check: () => {
      if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
      const why = exited();
      if (why !== undefined) throw new Error(why);
    },
  });
}

function stopped(): void {
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
}

/** One round of one build: Lighthouse CI's output appended to that build's `lhci.log`; resolves to its exit code. */
async function collectRound(side: Side, origin: string, chrome: string): Promise<number | NodeJS.Signals> {
  const dir = join(work, side);
  mkdirSync(dir, { recursive: true });
  const log = openSync(join(dir, "lhci.log"), "a");
  try {
    // Not spawnSync: the signal handlers above must be able to run, and stop it, while it works.
    collect = spawnGroup(
      join(REPO_ROOT, "node_modules", ".bin", "lhci"),
      collectArgs(origin, chromeFlags(process.platform, process.env, origin)),
      { cwd: dir, env: lhciEnv(process.env, chrome), stdio: ["ignore", log, log] },
    );
  } finally {
    closeSync(log);
  }
  return collect.exited;
}

/** The reports one build's rounds left. */
function reportsOf(side: Side): { name: string; lhr: unknown }[] {
  const results = join(work, side, ".lighthouseci");
  return readdirSync(results)
    .filter((file) => /^lhr-.*\.json$/.test(file))
    .map((name) => ({ name, lhr: JSON.parse(readFileSync(join(results, name), "utf8")) as unknown }));
}

/** A version string a program prints for `--version`, or null if it does not answer within 10 s. */
function versionOf(command: string): string | null {
  const result = spawnSync(command, ["--version"], { encoding: "utf8", timeout: 10_000 });
  return result.status === 0 ? result.stdout.trim().split("\n")[0] || null : null;
}

function packageVersion(name: string): string | null {
  try {
    const { version } = JSON.parse(readFileSync(join(REPO_ROOT, "node_modules", name, "package.json"), "utf8"));
    return typeof version === "string" ? version : null;
  } catch {
    return null;
  }
}

/** The folder Lighthouse CI writes one build's reports to. */
function resultsOf(side: Side): string {
  return join(work, side, ".lighthouseci");
}

/** Adds one build's runs to the telemetry, unless they are there already; never throws (`runsTelemetry`). */
function recordRuns(side: Side): void {
  if (!telemetry.runs.some((run) => run.side === side)) telemetry.runs.push(...runsTelemetry(side, resultsOf(side)));
}

const commit = /^[0-9a-f]{40}$/.test(process.env.GITHUB_SHA ?? "") ? (process.env.GITHUB_SHA as string) : null;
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
  gate: live === undefined ? "local" : "live",
  status: "error" as "pass" | "fail" | "error" | "interrupted",
  error: undefined as string | undefined,
  started: new Date(started).toISOString(),
  seconds: 0,
  commit,
  runner,
  builds: {
    /** The sealed manifest's digest (`sealedDigest`), or `UNAVAILABLE` when the seal refused the folder. */
    candidate: UNAVAILABLE,
    reference: null as null | { commit: string | null; digest: string; stage?: string; problem?: string },
  },
  runs: [] as RunEntry[],
  pages: [] as {
    page: string;
    gate: { ok: boolean; passingRuns: number[] };
    shadows: { calibrated: Shadow; regression: Shadow; benchmark: Shadow };
  }[],
};

let status = 1;
const work = mkdtempSync(join(tmpdir(), "carry-lighthouse-"));
const siteDir = live === undefined ? LOCAL_BUILT : parsed.built;
try {
  telemetry.builds.candidate = await sealedDigest(siteDir, work);
  // The reference file is read once: the calibrated and regression verdicts need the reference built from it, the
  // benchmarkIndex verdict only its normal runner.
  let reference: ReferenceValues | undefined;
  let referenceFileProblem: string | undefined;
  try {
    reference = loadReference();
  } catch (error) {
    referenceFileProblem = printable(error instanceof Error ? error.message : String(error));
  }
  if (withReference) {
    telemetry.builds.reference = { commit: reference?.commit ?? null, digest: UNAVAILABLE };
    if (referenceProblem === undefined && reference === undefined) referenceProblem = referenceFileProblem;
    if (referenceProblem === undefined && reference !== undefined) {
      console.log(
        `lighthouse: building the reference release ${reference.commit.slice(0, 12)} for the verdicts that never gate`,
      );
      const built = await buildReference({ commit: reference.commit, repo: REPO_ROOT, work, signal: stop.signal });
      stopped();
      if (built.ok) {
        referenceSite = built.siteDir;
        telemetry.builds.reference.digest = built.digest;
        try {
          referenceServer = serve(REFERENCE_PORT, built.siteDir);
        } catch (error) {
          referenceProblem = `the reference server did not start: ${error instanceof Error ? error.name : "unknown error"}`;
        }
      } else {
        telemetry.builds.reference.stage = built.stage;
        referenceProblem = `the reference was not built (${built.stage}): ${built.problem}`;
      }
    }
  }
  const first = LIGHTHOUSE_PAGES[0];
  if (
    live === undefined &&
    (first === undefined ||
      !(await waitForLocal(`${base}${first.path}`, 60, serverGone, () =>
        serverExit === undefined ? undefined : `the local server exited with ${serverExit} before it answered`,
      )))
  ) {
    throw new Error(`${base}${first?.path ?? "/"} did not answer within 60 s`);
  }
  if (referenceServer !== undefined && first !== undefined) {
    const ref = referenceServer;
    try {
      if (
        !(await waitForLocal(`${referenceBase}${first.path}`, 60, ref.exited, () =>
          ref.exitCode === null ? undefined : `the reference server exited with ${ref.exitCode}`,
        ))
      ) {
        referenceProblem = "the reference server did not answer within 60 s";
      }
    } catch (error) {
      stopped();
      referenceProblem = error instanceof Error ? error.message : String(error);
    }
  }
  console.log(`lighthouse: ${live === undefined ? "the sealed build, served locally" : "the live site"} at ${base}`);
  await requireLiveBuild("before the runs");
  stopped();
  console.log("lighthouse: running Lighthouse CI; its output goes to lhci.log in the reports folder");
  // Imported only here: loading Playwright is slow on a cold runner, and a bad argument must exit before it.
  const chrome = process.env.CHROME_PATH?.trim() || (await import("@playwright/test")).chromium.executablePath();
  runner.versions.chrome = versionOf(chrome);
  // A signal that came while Playwright loaded found no collector to stop: it must not start one now.
  stopped();
  for (let round = 1; round <= LIGHTHOUSE_RUNS; round++) {
    for (const side of roundOrder(round, referenceProblem === undefined)) {
      if (side === "reference" && referenceProblem !== undefined) continue;
      let code: number | NodeJS.Signals;
      try {
        code = await collectRound(side, side === "candidate" ? base : referenceBase, chrome);
      } catch (error) {
        if (side === "candidate") throw error;
        stopped();
        referenceProblem = `round ${round} of the reference did not start: ${error instanceof Error ? error.name : "unknown error"}`;
        referenceServer?.kill();
        continue;
      }
      stopped();
      if (side === "candidate") {
        if (code !== 0) {
          const log = readFileSync(join(work, side, "lhci.log"), "utf8");
          for (const line of collectFailureLines(log, process.env)) console.error(line);
          throw new Error(`lhci collect exited with ${code} in round ${round}`);
        }
        // A server that died during the runs leaves reports of error pages; refuse them.
        if (server !== undefined && (server.exitCode !== null || server.signalCode !== null)) {
          throw new Error(`the local server exited (${server.exitCode ?? server.signalCode}) during the runs`);
        }
      } else if (code !== 0 || (referenceServer !== undefined && referenceServer.exitCode !== null)) {
        referenceProblem = `round ${round} of the reference failed (lhci collect exited with ${code})`;
        referenceServer?.kill();
      }
    }
  }

  // The telemetry first, so a report the gate refuses below is still recorded.
  recordRuns("candidate");
  const runs = runsByPage(reportsOf("candidate"));
  // Pages that match can still show a newer release's drawing, which keeps its URL; check what the runs loaded.
  const allRuns = [...runs.values()].flat();
  await requireLiveBuild("after the runs", loadedRequests(allRuns));
  const bodyProblems = receivedBodyProblems(siteDir, base, allRuns);
  for (const problem of bodyProblems) console.error(printable(problem));
  if (bodyProblems.length > 0) throw new Error("a run received a response that is not this build's file");

  // The reference's runs, only for the verdicts that never gate: anything wrong with them is reported, not failed.
  /** The reference's runs by the candidate page's URL. */
  let referenceRuns = new Map<string, RunMetrics[]>();
  if (telemetry.builds.reference !== null) {
    recordRuns("reference");
    if (referenceProblem === undefined && referenceSite !== undefined) {
      try {
        const byPage = runsByPage(reportsOf("reference"));
        const problems = receivedBodyProblems(referenceSite, referenceBase, [...byPage.values()].flat());
        if (problems.length > 0)
          referenceProblem = `${problems.length} reference response(s) were not its build's files`;
        referenceRuns = new Map([...byPage].map(([href, list]) => [new URL(new URL(href).pathname, base).href, list]));
      } catch (error) {
        referenceProblem = printable(redactUrls(error instanceof Error ? error.message : String(error)));
      }
    }
  }

  const failures: string[] = [];
  const shadowLines: string[] = [];
  const noReference = referenceFileProblem ?? referenceProblem;
  for (const page of LIGHTHOUSE_PAGES) {
    const href = new URL(page.path, base).href;
    const pageRuns = runs.get(href) ?? [];
    const result = evaluatePage(page, pageRuns, siteDir);
    for (const line of result.lines) console.log(printable(line));
    failures.push(...result.failures);
    const unavailable = (why: string): Shadow => ({ computed: false, why });
    const refRuns = referenceRuns.get(href) ?? [];
    const normal = reference?.normalRunner.pages[page.path];
    const benchmarks = telemetry.runs.flatMap((run) =>
      run.side === "candidate" && run.page === page.path && "benchmarkIndex" in run ? [run.benchmarkIndex] : [],
    );
    const shadows = {
      calibrated:
        noReference !== undefined || normal === undefined
          ? unavailable(noReference ?? "no normal-runner values for this page")
          : calibratedShadow(page, pageRuns, refRuns, normal),
      regression:
        noReference !== undefined || reference === undefined
          ? unavailable(noReference ?? "no reference file")
          : regressionShadow(pageRuns, refRuns, reference.regressionMargin),
      benchmark:
        reference === undefined
          ? unavailable(referenceFileProblem ?? "no reference file")
          : benchmarkShadow(page, pageRuns, benchmarks, reference.normalRunner.benchmarkIndex),
    };
    telemetry.pages.push({
      page: page.path,
      gate: {
        ok: result.ok,
        passingRuns: pageRuns.length === LIGHTHOUSE_RUNS ? jointVerdict(page, pageRuns).passing.map((i) => i + 1) : [],
      },
      shadows,
    });
    shadowLines.push(
      shadowLine(page, "calibrated to a normal runner", shadows.calibrated),
      shadowLine(page, "against the reference on this runner", shadows.regression),
      shadowLine(page, "scaled by benchmarkIndex (B4)", shadows.benchmark),
    );
  }
  for (const failure of failures) console.error(printable(failure));
  // A check cut short by an interrupt is no pass, however the checks before it went.
  stopped();
  status = failures.length === 0 ? 0 : 1;
  telemetry.status = status === 0 ? "pass" : "fail";
  for (const line of shadowLines) console.log(line);
  console.log(
    `lighthouse: ${failures.length === 0 ? "every check passed" : `${failures.length} check(s) failed`} in ${Math.round((Date.now() - started) / 1000)} s`,
  );
} catch (error) {
  telemetry.status = interrupted === undefined ? "error" : "interrupted";
  telemetry.error = printable(redactUrls(error instanceof Error ? error.message : String(error)));
  console.error(printable(redactUrls(`lighthouse: ${error instanceof Error ? error.message : String(error)}`)));
} finally {
  // Lighthouse CI exits at once on SIGINT; its Lighthouse processes take a moment to close their Chromium first.
  if (collect !== undefined && interrupted !== undefined && !(await collect.settle(COLLECT_GRACE_MS))) {
    console.error(
      `lighthouse: Lighthouse CI's processes were still running ${COLLECT_GRACE_MS / 1000} s after ${interrupted}; killed`,
    );
  }
  for (const running of [server, referenceServer]) {
    if (running === undefined) continue;
    running.kill();
    await running.exited;
  }
  referenceServer = undefined;
  // An error or an interrupt can come before the runs were recorded: keep whatever reports the rounds left.
  recordRuns("candidate");
  if (telemetry.builds.reference !== null) {
    recordRuns("reference");
    if (referenceProblem !== undefined) telemetry.builds.reference.problem = referenceProblem;
  }
  if (withReference) await removeReference(REPO_ROOT, work);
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
  if (telemetryFile !== undefined) {
    try {
      mkdirSync(dirname(telemetryFile), { recursive: true });
      writeFileSync(telemetryFile, `${JSON.stringify(telemetry, null, 1)}\n`);
      console.log(printable(`lighthouse: telemetry written to ${telemetryFile}`));
    } catch {
      // Telemetry never decides the result; the upload step reports the missing file.
      console.error(printable(`lighthouse: could not write the telemetry to ${telemetryFile}`));
    }
  }
  if (status === 0 && interrupted === undefined) rmSync(work, { recursive: true, force: true });
  else console.error(`lighthouse: reports kept in ${work}`);
}
process.exit(interrupted === "SIGINT" ? 130 : interrupted === "SIGTERM" ? 143 : status);
