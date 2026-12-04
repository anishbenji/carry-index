import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { cpus, loadavg, arch as osArch, release, tmpdir, totalmem, type } from "node:os";
import { dirname, join } from "node:path";
import {
  answersOk,
  baseUrlFromArgs,
  collectFailureLines,
  evaluatePage,
  jointVerdict,
  LIGHTHOUSE_PAGES,
  LIGHTHOUSE_RUNS,
  liveBuildProblems,
  loadedRequests,
  printable,
  receivedBodyProblems,
  redactUrls,
  runsByPage,
  waitForOk,
} from "../lighthouse.ts";
import type { GateRun, RunEntry, RunnerFacts } from "../lighthouse-telemetry.ts";
import {
  describeRunner,
  gateRuns,
  runLine,
  runnerLines,
  runsTelemetry,
  sealedDigest,
  UNAVAILABLE,
} from "../lighthouse-telemetry.ts";
import { LIVE_REQUEST_TIMEOUT_MS, rawFetch } from "../live-size.ts";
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
 * `bun run lighthouse`: Lighthouse CI (mobile profile: phone screen, simulated slow 4G and 4x CPU slowdown), five
 * rounds of one run of each page in `LIGHTHOUSE_PAGES`; a page passes when at least three of its five runs pass every
 * budget together (`../lighthouse.ts` has the budgets and `jointVerdict`). It measures the candidate only and decides
 * the verdict and the exit code alone: the reference release is built and measured by its own command after this one
 * (`bun run lighthouse:reference`, `lighthouse-reference.ts`), which reads this command's telemetry and never gates.
 *
 * - No argument: serves the built site sealed by the deploy gate (`e2e/serve.ts`, run `bun run build` first) on
 *   127.0.0.1 and measures that. Nothing leaves this machine. Port 8828 must be free: the command stops at once if
 *   something else holds it, and fails as soon as the server exits.
 * - `--base-url https://<host> --built <folder>`: measures the live site at that origin instead (the deploy workflow,
 *   after a deploy). Just before the runs, each measured page and each file its built HTML names in a `src` must be
 *   that built folder's file; just after, those again and every same-origin request the runs made, before or after
 *   the largest paint, with no query string, a 200 and the built file's size in the run (`liveBuildProblems`,
 *   `loadedRequests`), or the command fails: the result belongs to that build only. Those fetches are the live site's
 *   readiness check, each bounded by `LIVE_REQUEST_TIMEOUT_MS`. Any other argument exits with 2 before anything
 *   starts (`baseUrlFromArgs`).
 * - `--telemetry <file>` with either: writes the run's telemetry there as JSON, whether the gate passes, fails, errs
 *   or is interrupted (the runner, the build's sealed digest, each run in full precision from whatever reports the
 *   rounds left, and each page's runs with the budgets each missed, `gateRuns`); the log prints it either way.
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
 * after `COLLECT_GRACE_MS`, and stops the local server before the command exits; an interrupted command never passes.
 */
const LOCAL_PORT = 8828;
/** The folder `e2e/serve.ts` seals and serves locally. */
const LOCAL_BUILT = join(REPO_ROOT, "apps", "web", "dist", "client");

const parsed = baseUrlFromArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(2);
}
const live = parsed.live;
const telemetryFile = parsed.telemetry;
if (live === undefined && !(await portIsFree(LOCAL_PORT))) {
  console.error(`lighthouse: 127.0.0.1:${LOCAL_PORT} is already in use; stop whatever holds it and run again`);
  process.exit(1);
}

const started = Date.now();
const base = live ?? `http://127.0.0.1:${LOCAL_PORT}`;
const server = live === undefined ? serveSealed(LOCAL_PORT) : undefined;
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

/** Waits up to 60 s for the local server to answer `url` with 200; throws as soon as it has exited. */
function waitForLocal(url: string) {
  return waitForOk(url, 60, {
    now: Date.now,
    probe: (target, timeoutMs) => answersOk(target, AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)])),
    sleep: async (ms) => {
      await Promise.race([Bun.sleep(ms), serverGone]);
    },
    check: () => {
      if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
      if (serverExit !== undefined) throw new Error(`the local server exited with ${serverExit} before it answered`);
    },
  });
}

function stopped(): void {
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
}

const work = mkdtempSync(join(tmpdir(), "carry-lighthouse-"));
/** The folder this command's rounds write to: Lighthouse CI's log and its `.lighthouseci` reports. */
const reports = join(work, "candidate");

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
  kind: "gate",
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
  },
  runs: [] as RunEntry[],
  /** Each page's verdict, and its runs in collection order as the reference's step reads them (`gateRuns`). */
  pages: [] as { page: string; gate: { ok: boolean; passingRuns: number[]; runs: GateRun[] } }[],
};

/** Adds the runs to the telemetry, unless they are there already; never throws (`runsTelemetry`). */
function recordRuns(): void {
  if (telemetry.runs.length === 0) telemetry.runs.push(...runsTelemetry("candidate", join(reports, ".lighthouseci")));
}

let status = 1;
const siteDir = live === undefined ? LOCAL_BUILT : parsed.built;
try {
  telemetry.builds.candidate = await sealedDigest(siteDir, work);
  const first = LIGHTHOUSE_PAGES[0];
  if (live === undefined && (first === undefined || !(await waitForLocal(`${base}${first.path}`)))) {
    throw new Error(`${base}${first?.path ?? "/"} did not answer within 60 s`);
  }
  console.log(`lighthouse: ${live === undefined ? "the sealed build, served locally" : "the live site"} at ${base}`);
  await requireLiveBuild("before the runs");
  stopped();
  console.log("lighthouse: running Lighthouse CI; its output goes to lhci.log in the reports folder");
  // Imported only here: loading Playwright is slow on a cold runner, and a bad argument must exit before it.
  const chrome = await chromePath();
  runner.versions.chrome = versionOf(chrome);
  // A signal that came while Playwright loaded found no collector to stop: it must not start one now.
  stopped();
  for (let round = 1; round <= LIGHTHOUSE_RUNS; round++) {
    collect = startCollect(reports, base, chrome);
    const code = await collect.exited;
    stopped();
    if (code !== 0) {
      const log = readFileSync(join(reports, "lhci.log"), "utf8");
      for (const line of collectFailureLines(log, process.env)) console.error(line);
      throw new Error(`lhci collect exited with ${code} in round ${round}`);
    }
    // A server that died during the runs leaves reports of error pages; refuse them.
    if (server !== undefined && (server.exitCode !== null || server.signalCode !== null)) {
      throw new Error(`the local server exited (${server.exitCode ?? server.signalCode}) during the runs`);
    }
  }

  // The telemetry first, so a report the gate refuses below is still recorded.
  recordRuns();
  const runs = runsByPage(reportsIn(reports));
  // Pages that match can still show a newer release's drawing, which keeps its URL; check what the runs loaded.
  const allRuns = [...runs.values()].flat();
  await requireLiveBuild("after the runs", loadedRequests(allRuns));
  const bodyProblems = receivedBodyProblems(siteDir, base, allRuns);
  for (const problem of bodyProblems) console.error(printable(problem));
  if (bodyProblems.length > 0) throw new Error("a run received a response that is not this build's file");

  const failures: string[] = [];
  for (const page of LIGHTHOUSE_PAGES) {
    const pageRuns = runs.get(new URL(page.path, base).href) ?? [];
    const result = evaluatePage(page, pageRuns, siteDir);
    for (const line of result.lines) console.log(printable(line));
    failures.push(...result.failures);
    telemetry.pages.push({
      page: page.path,
      gate: {
        ok: result.ok,
        passingRuns: pageRuns.length === LIGHTHOUSE_RUNS ? jointVerdict(page, pageRuns).passing.map((i) => i + 1) : [],
        runs: gateRuns(page, pageRuns),
      },
    });
  }
  for (const failure of failures) console.error(printable(failure));
  // A check cut short by an interrupt is no pass, however the checks before it went.
  stopped();
  status = failures.length === 0 ? 0 : 1;
  telemetry.status = status === 0 ? "pass" : "fail";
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
  if (server !== undefined) {
    server.kill();
    await server.exited;
  }
  // An error or an interrupt can come before the runs were recorded: keep whatever reports the rounds left.
  recordRuns();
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
