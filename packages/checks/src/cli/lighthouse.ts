import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer } from "node:net";
import { cpus, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readPhotos } from "../../../pipeline/src/catalogue.ts";
import type { LighthousePage, RunMetrics } from "../lighthouse.ts";
import {
  answersOk,
  builtPageExists,
  COMPARE_BASE_PORT,
  COMPARE_DEADLINE_MS,
  COMPARE_ROUNDS,
  checkLiveBuild,
  chromeFlags,
  collectArgs,
  collectFailureLines,
  compareCollectArgs,
  comparePageWithBase,
  evaluatePage,
  LIGHTHOUSE_RUNS,
  lhciEnv,
  liveServerResponseRuleApplies,
  loadBaseSite,
  loadedRequests,
  loadSummaryLines,
  navigationDiagnosticLines,
  pagesToMeasure,
  parseLighthouseArgs,
  policyDiagnosticLines,
  printable,
  receivedBodyFailure,
  receivedBodyProblems,
  redactUrls,
  runsByPage,
  safeUrl,
  shardPages,
  speedBudgetMode,
  unknownAddressLines,
  waitForOk,
  warnableFailures,
  warningAnnotation,
} from "../lighthouse.ts";
import type { LiveClock } from "../live-size.ts";
import { LIVE_REQUEST_TIMEOUT_MS, liveClock, rawFetch } from "../live-size.ts";
import type { GroupProcess } from "../process-group.ts";
import { spawnGroup } from "../process-group.ts";
import { siteSnapshot, WARN_REASON_LABELS } from "../site-fingerprint.ts";
import { printDiagnostics } from "../speed-diagnostics.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * `bun run lighthouse`: Lighthouse CI (mobile profile: phone screen, simulated slow 4G and 4x CPU slowdown), three
 * runs of each page in `pagesToMeasure`, every check judged on each page's representative run (`../lighthouse.ts`
 * has the budgets). With `--warn-speed-budgets live` and `--base-url` together, as `deploy-public.yml` passes them,
 * server response is judged on all three runs and blocking time on their middle value instead
 * (`liveServerResponseRuleApplies`, docs/adr/amendments/0017-live-server-response-stalls.md and
 * 0017-live-blocking-middle.md); `--base-url` alone keeps both on the representative run.
 *
 * - No argument: serves the built site sealed by the deploy gate (`e2e/serve.ts`, run `bun run build` first) on
 *   127.0.0.1 and measures that. Nothing leaves this machine. Port 8828 must be free: the command stops at once if
 *   something else holds it, and fails as soon as the server exits.
 * - `--base-url https://<host> --built <folder>`: measures the live site at that origin instead (the deploy workflow,
 *   after a deploy). Just before the runs, each measured page and each file its built HTML names in a `src` must be
 *   that built folder's file; just after, those again and every same-origin request the runs made, before or after
 *   the largest paint, with no query string but a drawing's own version, a 200 and the built file's size in the run (`checkLiveBuild`,
 *   `loadedRequests`), or the command fails: the result belongs to that build only. Those fetches are the live site's
 *   readiness check, each bounded by `LIVE_REQUEST_TIMEOUT_MS`; before the runs only, a file an edge still serves from
 *   the previous release is asked for again within `LIVE_FRESH_WINDOW_MS`.
 *   Before anything is asked of the live site, each of the pages is loaded once from `<folder>`, served on
 *   127.0.0.1:8828 as above, in the same Chromium with the same Lighthouse settings (`warmUp`), because the first
 *   live load on a runner reads high on blocking time (docs/deploy.md, "The local warm-up"). That
 *   Chromium can reach only 127.0.0.1, its reports stay in a folder of their own and are never judged, and a warm-up
 *   that fails is reported and the judged runs go ahead without it. That copy also settles which pages stand for their
 *   kind (`settlePages`), so a run that failed before then stops: it has no page to judge.
 * - `--one-run`: the sealed build served locally, one run of each page, judged on every budget but LCP minus TTFB and
 *   total blocking time, which the trace-based speed check judges instead (ci.yml, on pull requests and pushes to
 *   `main`; docs/adr/amendments/0017-speed-check.md). Taken alone, with at most `--shard`.
 * - `--warn-speed-budgets main|live` or `--base-site <file> [--base-root <dir>]`: downgrades only text-led LCP minus
 *   TTFB and content-page TBT to warnings (all pages for `main`/`live`, or per-page when loaded files, `_redirects`,
 *   config and normalized `_headers` match `<file>`; docs/adr/amendments/0017-speed-budgets-page-by-page.md). With
 *   `--base-root <dir>`, if a changed page fails one of those two budgets on the first pass, the runner starts the base
 *   folder's `e2e/serve.ts` on port 8829 and runs five alternating paired rounds within a single 15-minute deadline;
 *   the budget fails only if the PR median still misses the budget and is more than 20 ms above the base median
 *   (docs/adr/amendments/0017-speed-budgets-compare-base.md). Every other check still fails from the first pass.
 *
 *   The live photo bag still fails at 300 ms for LCP minus TTFB.
 *
 * Any other argument exits with 2 before anything starts (`parseLighthouseArgs`).
 *
 * Either way, every Lighthouse run uses `../lighthouse-config.ts` (`collectArgs`): only the four categories the gate
 * reads, and the SHA-256 of every response body Chromium received. After the runs each same-origin body must be its
 * built file's, byte for byte (`receivedBodyProblems`; the built folder, or locally `apps/web/dist/client`, which the
 * sealed build is copied from), or a photo the bag rows list (its hash, within its size cap), or the command fails; so
 * must the robots.txt and each page's `X-Robots-Tag` the SEO score read, and every header the built `_headers` sets on
 * each page. Error reporting is off in every run, whatever this machine once opted into. Every line it prints has its
 * control characters and workflow command markers escaped (`printable`) and names a URL by its origin, and its path only
 * when that is a measured page or a file of the built site (`safeUrl`, `redactUrls`): they come from the measured site.
 * For the same reason Lighthouse CI's own output goes to `lhci.log` in the reports folder, never to the log: when it
 * fails, only its last lines are shown locally, and in CI only a fixed reason matched from known Lighthouse/launcher
 * errors with the matched measured page and finished-load count (`collectFailureLines`, never raw log text).
 *
 * Lighthouse CI runs with only the environment it needs (`lhciEnv`) and never reads a `lighthouserc` (`collectArgs`),
 * so no setting inherited from another project can change how it runs. Chromium is `CHROME_PATH` when set and not
 * blank, else Playwright's, with its sandbox on except on a GitHub-hosted Linux runner, and able to reach only the
 * measured origin(s) (`chromeFlags`); robots.txt is fetched from that origin, bounded (`lighthouse-config.ts`). The
 * reports go to a temp folder, removed when every check passes and kept (its path printed) when one fails. Ctrl-C or
 * SIGTERM cancels the request in flight and every later one (the readiness probes and the live checks), interrupts Lighthouse CI's whole process group (`spawnGroup`), so each Lighthouse closes its Chromium, kills
 * what is left of the group after `COLLECT_GRACE_MS`, and stops any local server before the command exits; an
 * interrupted command never passes.
 */
const LOCAL_PORT = 8828;
/** The folder `e2e/serve.ts` seals and serves locally. */
const LOCAL_BUILT = join(REPO_ROOT, "apps", "web", "dist", "client");
/** How long an interrupted Lighthouse CI has to close its Chromium before what is left of it is killed. */
const COLLECT_GRACE_MS = 10_000;
/** How long a local server has to stop before what is left of its process group is killed. */
const STOP_GRACE_MS = 10_000;
/** How long the warm-up loads may take; a shard has at most a few pages, of about 12 s each. */
const WARM_UP_TIMEOUT_MS = 120_000;

/** Whether `port` on 127.0.0.1 can be bound now, tried by binding it and letting it go. */
function portIsFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

interface LocalServer {
  readonly gone: Promise<unknown>;
  exitCode(): number | NodeJS.Signals | undefined;
  died(): string | undefined;
  kill(): void;
  stop(): Promise<unknown>;
}

/**
 * Starts `repoRoot`'s `e2e/serve.ts` on `port`, serving `built` or else that repo's own build, and tracks its exit so
 * a dead server fails waits and runs at once. It has its own process group, so `stop` also ends a Wrangler that hangs:
 * what is left of the group after `STOP_GRACE_MS` is killed.
 */
function startLocalServer(repoRoot: string, port: number, built?: string): LocalServer {
  const proc = spawnGroup(
    "bun",
    [join(repoRoot, "e2e", "serve.ts"), String(port), ...(built ? [resolve(built)] : [])],
    {
      cwd: repoRoot,
      stdio: ["ignore", "ignore", "inherit"],
    },
  );
  let exitedCode: number | NodeJS.Signals | undefined;
  const gone = proc.exited.then(
    (code) => {
      exitedCode = code;
    },
    () => {
      exitedCode = 127;
    },
  );
  let stopping: Promise<unknown> | undefined;
  return {
    gone,
    exitCode: () => exitedCode,
    died: () => (exitedCode === undefined ? undefined : String(exitedCode)),
    kill: proc.interrupt,
    stop() {
      proc.interrupt();
      stopping ??= proc.settle(STOP_GRACE_MS);
      return stopping;
    },
  };
}

function readReports(dir: string): ReturnType<typeof runsByPage> {
  const results = join(dir, ".lighthouseci");
  return runsByPage(
    readdirSync(results)
      .filter((file) => /^lhr-.*\.json$/.test(file))
      .map((name) => ({ name, lhr: JSON.parse(readFileSync(join(results, name), "utf8")) as unknown })),
    oneRun,
  );
}

const parsed = parseLighthouseArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(2);
}
const live = parsed.live;
const warnReason = parsed.warnReason;
const oneRun = parsed.live === undefined && parsed.oneRun === true;
const baseRoot = live === undefined ? parsed.baseRoot : undefined;
const liveServerResponseRule = liveServerResponseRuleApplies(parsed);
const photos = readPhotos(REPO_ROOT);
const siteDir = parsed.live === undefined ? LOCAL_BUILT : parsed.built;
let pages: readonly LighthousePage[];
try {
  pages = pagesToMeasure(live !== undefined, siteDir);
  if (parsed.shard !== undefined) pages = shardPages(pages, parsed.shard);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}
const baseLoaded = parsed.baseSite ? loadBaseSite(parsed.baseSite) : undefined;
const baseSnapshot = baseLoaded?.ok ? baseLoaded.snapshot : undefined;
if (baseLoaded && !baseLoaded.ok) {
  console.log(
    printable(
      `lighthouse: base build list cannot be used (${baseLoaded.reason}); the two speed budgets will fail as today`,
    ),
  );
}
if (live === undefined && !(await portIsFree(LOCAL_PORT))) {
  console.error(`lighthouse: 127.0.0.1:${LOCAL_PORT} is already in use; stop whatever holds it and run again`);
  process.exit(1);
}

const started = Date.now();
const base = live ?? `http://127.0.0.1:${LOCAL_PORT}`;
const server = live === undefined ? startLocalServer(REPO_ROOT, LOCAL_PORT) : undefined;
let baseServer: LocalServer | undefined;
let warmUpServer: LocalServer | undefined;

let collect: GroupProcess | undefined;
let compareCollect: GroupProcess | undefined;
let interrupted: NodeJS.Signals | undefined;
/** Aborted on an interrupt: cancels the local readiness probe and the live checks, the one in flight included. */
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = signal;
    stop.abort(new Error(`stopped by ${signal}`));
    collect?.interrupt();
    compareCollect?.interrupt();
    server?.kill();
    baseServer?.kill();
    warmUpServer?.kill();
  });
}

/**
 * Fails unless the live site serves the build named with `--built`, pages and `loaded` files alike; `when` says which
 * side of the runs this is. With a `clock` it waits for files that are not the build's yet (`checkLiveBuild`).
 */
async function requireLiveBuild(
  when: string,
  loaded: Parameters<typeof checkLiveBuild>[3] = [],
  clock?: LiveClock,
): Promise<void> {
  if (!parsed.ok || parsed.live === undefined) return;
  const fetch = rawFetch(LIVE_REQUEST_TIMEOUT_MS, undefined, undefined, stop.signal);
  const { problems, summary } = await checkLiveBuild(
    parsed.built,
    parsed.live,
    fetch,
    loaded,
    stop.signal,
    clock,
    photos,
    pages,
  );
  if (problems.length === 0) return;
  for (const problem of problems) console.error(printable(problem));
  throw new Error(`live check against ${parsed.built} failed ${when}: ${summary}`);
}

/** Waits up to `seconds` in all for `target` to answer `url` with 200; throws as soon as it exits. */
function waitForServer(
  url: string,
  seconds: number,
  target: LocalServer,
  label: string,
  extraCheck?: () => void,
): Promise<boolean> {
  return waitForOk(url, seconds, {
    now: Date.now,
    probe: (targetUrl, timeoutMs) =>
      answersOk(targetUrl, AbortSignal.any([stop.signal, AbortSignal.timeout(timeoutMs)])),
    sleep: async (ms) => {
      await Promise.race([Bun.sleep(ms), target.gone]);
    },
    check: () => {
      if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
      const code = target.exitCode();
      if (code !== undefined) throw new Error(`the ${label} server exited with ${code} before it answered`);
      extraCheck?.();
    },
  });
}

/** Runs `lhci collect` in `dir`, logging to `lhci.log`; with `timeoutMs`, interrupts and settles the group on expiry. */
async function runCollect(
  dir: string,
  args: readonly string[],
  chrome: string,
  setActive: (proc: GroupProcess) => void,
  timeoutMs?: number,
  timeoutMessage = "comparison timed out after 15 minutes",
): Promise<void> {
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  if (timeoutMs !== undefined && timeoutMs <= 0) {
    throw new Error(timeoutMessage);
  }
  const logPath = join(dir, "lhci.log");
  const log = openSync(logPath, "w");
  let proc: GroupProcess;
  try {
    // Not spawnSync: the signal handlers above must be able to run, and stop it, while it works.
    proc = spawnGroup(join(REPO_ROOT, "node_modules", ".bin", "lhci"), args, {
      cwd: dir,
      env: lhciEnv(process.env, chrome),
      stdio: ["ignore", log, log],
    });
    setActive(proc);
  } finally {
    closeSync(log);
  }
  let timedOut = false;
  let settleOnTimeout: Promise<boolean> | undefined;
  const timer =
    timeoutMs !== undefined
      ? setTimeout(() => {
          timedOut = true;
          proc.interrupt();
          settleOnTimeout = proc.settle(COLLECT_GRACE_MS);
        }, timeoutMs)
      : undefined;
  let collected: number | NodeJS.Signals;
  try {
    collected = await proc.exited;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (settleOnTimeout !== undefined) await settleOnTimeout;
  }
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  if (timedOut) throw new Error(timeoutMessage);
  if (collected !== 0) {
    for (const line of collectFailureLines(readFileSync(logPath, "utf8"), process.env, pages)) console.error(line);
    throw new Error(`lhci collect exited with ${collected}`);
  }
}

/** Settles which pages of this run stand for their kind, on the built site served at `origin` (`settlePages`). */
async function settle(origin: string, chrome: string): Promise<void> {
  const { settlePagesAt } = await import("../largest-paint.ts");
  const chosen = new Set(pages.filter((page) => page.candidates !== undefined).map(({ name }) => name));
  pages = await settlePagesAt(origin, pages, chrome);
  for (const { name, path } of pages) {
    if (chosen.has(name)) console.log(printable(`lighthouse: ${name}: measuring ${path}, chosen by size`));
  }
}

/**
 * Loads each measured page once from `built`, served on this machine, so the judged live runs are not the first loads
 * on this machine. Never judged. Once the pages are settled, a failure is reported and the check goes on; every
 * wait here has a limit, so a hang cannot use up the time the judged runs need.
 */
async function warmUp(built: string, chrome: string): Promise<void> {
  const origin = `http://127.0.0.1:${LOCAL_PORT}`;
  try {
    if (!(await portIsFree(LOCAL_PORT))) throw new Error(`127.0.0.1:${LOCAL_PORT} is already in use`);
    warmUpServer = startLocalServer(REPO_ROOT, LOCAL_PORT, built);
    if (!(await waitForServer(`${origin}${pages[0]?.path ?? "/"}`, 60, warmUpServer, "warm-up"))) {
      throw new Error("the warm-up server did not answer within 60 s");
    }
    await settle(origin, chrome);
    const dir = join(work, "warm-up");
    mkdirSync(dir);
    await runCollect(
      dir,
      collectArgs(origin, chromeFlags(process.platform, process.env, origin), pages, 1),
      chrome,
      (proc) => {
        collect = proc;
      },
      WARM_UP_TIMEOUT_MS,
      `timed out after ${WARM_UP_TIMEOUT_MS / 1000} s`,
    );
    const loads = readReports(dir);
    for (const page of pages) {
      const tbt = loads.get(new URL(page.path, origin).href)?.[0]?.tbt;
      const reading = tbt === undefined ? "no reading" : `${Math.round(tbt)} ms`;
      console.log(
        printable(
          `lighthouse: warm-up on a local copy, not judged: ${page.name} (${page.path}) total blocking time ${reading}`,
        ),
      );
    }
  } catch (error) {
    if (interrupted !== undefined) throw error;
    const reason = error instanceof Error ? error.message : String(error);
    console.log(
      printable(
        redactUrls(
          `lighthouse: warm-up on a local copy failed (${reason}); the judged runs go ahead without it`,
          siteDir,
        ),
      ),
    );
  } finally {
    await warmUpServer?.stop();
    warmUpServer = undefined;
  }
}

let status = 1;
const work = mkdtempSync(join(tmpdir(), "carry-lighthouse-"));
try {
  const first = pages[0];
  if (
    server !== undefined &&
    (first === undefined || !(await waitForServer(`${base}${first.path}`, 60, server, "local")))
  ) {
    throw new Error(`${base}${first?.path ?? "/"} did not answer within 60 s`);
  }
  console.log(
    `lighthouse: ${live === undefined ? "the sealed build, served locally" : "the live site"} at ${base}${parsed.shard ? ` (shard ${parsed.shard.index}/${parsed.shard.total})` : ""}`,
  );
  // Imported only here: loading Playwright is slow on a cold runner, and a bad argument must exit before it.
  const chrome = process.env.CHROME_PATH?.trim() || (await import("@playwright/test")).chromium.executablePath();
  if (parsed.live !== undefined) await warmUp(parsed.built, chrome);
  else await settle(base, chrome);
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  if (pages.some((page) => page.candidates !== undefined)) {
    throw new Error("the pages to measure could not be chosen without the local copy");
  }
  await requireLiveBuild("before the runs", [], liveClock);
  const flags = chromeFlags(process.platform, process.env, base);
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  console.log("lighthouse: running Lighthouse CI; its output goes to lhci.log in the reports folder");
  await runCollect(work, collectArgs(base, flags, pages, oneRun ? 1 : LIGHTHOUSE_RUNS), chrome, (proc) => {
    collect = proc;
  });
  // A server that died during the runs leaves reports of error pages; refuse them.
  const serverDied = server?.died();
  if (serverDied !== undefined) {
    throw new Error(`the local server exited (${serverDied}) during the runs`);
  }

  const runs = readReports(work);
  if (live !== undefined || process.env.LIGHTHOUSE_DIAGNOSTICS_SMOKE === "1") {
    const confirmedAt = process.env.LIGHTHOUSE_GATE_CONFIRMED_AT;
    // Printing diagnostics never changes the gate's verdict (the live server-response rule reads cache status directly).
    try {
      for (const page of pages) {
        const pageRuns = runs.get(new URL(page.path, base).href) ?? [];
        const lines = navigationDiagnosticLines(
          page,
          pageRuns,
          confirmedAt,
          live === undefined ? LOCAL_BUILT : parsed.built,
        );
        const built = live === undefined ? LOCAL_BUILT : parsed.built;
        lines.push(...policyDiagnosticLines(page, pageRuns, built, photos));
        lines.push(...unknownAddressLines(page, pageRuns, base, built, photos));
        for (const line of lines) console.log(printable(line));
      }
    } catch (error) {
      console.log(
        printable(`diagnostics: could not be printed (${error instanceof Error ? error.message : String(error)})`),
      );
    }
  }
  // Pages that match can still load a newer release's script or drawing; check what the runs loaded.
  const allRuns = [...runs.values()].flat();
  await requireLiveBuild("after the runs", loadedRequests(allRuns));
  const bodyProblems = receivedBodyProblems(siteDir, base, allRuns, photos);
  for (const problem of bodyProblems) console.error(printable(problem));
  if (bodyProblems.length > 0) throw new Error(receivedBodyFailure(allRuns));
  const headLoaded = baseSnapshot ? await siteSnapshot(siteDir) : undefined;
  const headSnapshot = headLoaded?.ok ? headLoaded.snapshot : undefined;
  if (headLoaded && !headLoaded.ok) {
    console.log("lighthouse: pull request build could not be snapshotted; the two speed budgets will fail as today");
  }

  interface PageOutcome {
    page: LighthousePage;
    runs: readonly RunMetrics[];
    mode: ReturnType<typeof speedBudgetMode>;
    result: ReturnType<typeof evaluatePage>;
    warnableFailed: ReturnType<typeof warnableFailures>;
    compared: boolean;
  }
  const outcomes: PageOutcome[] = [];
  for (const page of pages) {
    const pageRuns = runs.get(new URL(page.path, base).href) ?? [];
    const mode = speedBudgetMode(page, pageRuns, base, baseSnapshot, headSnapshot, warnReason);
    if (mode.note) console.log(printable(`lighthouse: ${page.name} (${page.path}): ${mode.note}`));
    const opts = { warnReason: mode.warnReason, live: liveServerResponseRule, oneRun };
    const result = evaluatePage(page, pageRuns, siteDir, opts);
    for (const line of result.lines) console.log(printable(line));
    outcomes.push({
      page,
      runs: pageRuns,
      mode,
      result,
      warnableFailed: warnableFailures(page, pageRuns, opts),
      compared: false,
    });
  }

  const candidates = outcomes.filter((o) => o.warnableFailed.length > 0);
  if (
    candidates.length > 0 &&
    baseRoot !== undefined &&
    baseSnapshot !== undefined &&
    headSnapshot !== undefined &&
    live === undefined &&
    interrupted === undefined
  ) {
    const compareDeadline = Date.now() + COMPARE_DEADLINE_MS;
    const remainingMs = (): number => compareDeadline - Date.now();
    try {
      const baseBuilt = join(baseRoot, "apps", "web", "dist", "client");
      const baseServe = join(baseRoot, "e2e", "serve.ts");
      let baseReady = false;
      try {
        baseReady =
          statSync(baseRoot).isDirectory() && statSync(baseBuilt).isDirectory() && statSync(baseServe).isFile();
      } catch {
        baseReady = false;
      }
      if (!baseReady) throw new Error("base folder or its built site is unavailable");
      const basePhotos = readPhotos(baseRoot);
      const compareTargets: PageOutcome[] = [];
      for (const candidate of candidates) {
        if (builtPageExists(baseBuilt, candidate.page.path)) {
          compareTargets.push(candidate);
        } else {
          console.log(
            printable(
              `lighthouse: ${candidate.page.name} (${candidate.page.path}) is new (not in base); first-pass failure stands`,
            ),
          );
        }
      }
      if (compareTargets.length > 0) {
        if (!(await portIsFree(COMPARE_BASE_PORT))) {
          throw new Error(`127.0.0.1:${COMPARE_BASE_PORT} is already in use`);
        }
        const baseOrigin = `http://127.0.0.1:${COMPARE_BASE_PORT}`;
        console.log(
          printable(
            `lighthouse: comparing ${compareTargets.length} changed page(s) against base over ${COMPARE_ROUNDS} alternating rounds at ${baseOrigin}`,
          ),
        );
        baseServer = startLocalServer(baseRoot, COMPARE_BASE_PORT);
        const firstCompare = compareTargets[0] as PageOutcome;
        const waitSeconds = Math.min(60, Math.max(0, remainingMs() / 1000));
        const baseUp = await waitForServer(
          `${baseOrigin}${firstCompare.page.path}`,
          waitSeconds,
          baseServer,
          "base",
          () => {
            if (remainingMs() <= 0) throw new Error("comparison timed out after 15 minutes");
            const prDied = server?.died();
            if (prDied !== undefined) throw new Error(`the local server exited (${prDied}) before comparison started`);
          },
        );
        if (!baseUp) throw new Error(`base server at ${baseOrigin}${firstCompare.page.path} did not answer in time`);
        const compareWork = join(work, "compare");
        mkdirSync(compareWork);
        const compareFlags = chromeFlags(process.platform, process.env, [base, baseOrigin]);
        const comparePages = compareTargets.map((o) => o.page);
        await runCollect(
          compareWork,
          compareCollectArgs(base, baseOrigin, compareFlags, comparePages),
          chrome,
          (proc) => {
            compareCollect = proc;
          },
          remainingMs(),
        );
        const prDiedAfter = server?.died();
        if (prDiedAfter !== undefined) throw new Error(`the local server exited (${prDiedAfter}) during comparison`);
        const baseDiedAfter = baseServer.died();
        if (baseDiedAfter !== undefined) throw new Error(`the base server exited (${baseDiedAfter}) during comparison`);
        if (remainingMs() <= 0) throw new Error("comparison timed out after 15 minutes");

        const compareRuns = readReports(compareWork);
        const expectedUrls = new Set(
          comparePages.flatMap((page) => [new URL(page.path, base).href, new URL(page.path, baseOrigin).href]),
        );
        for (const url of compareRuns.keys()) {
          if (!expectedUrls.has(url)) {
            throw new Error(`comparison collected an unexpected URL (${safeUrl(url, siteDir)})`);
          }
        }
        const prCompareAll: RunMetrics[] = [];
        const baseCompareAll: RunMetrics[] = [];
        for (const page of comparePages) {
          const prList = compareRuns.get(new URL(page.path, base).href) ?? [];
          const baseList = compareRuns.get(new URL(page.path, baseOrigin).href) ?? [];
          if (prList.length !== COMPARE_ROUNDS || baseList.length !== COMPARE_ROUNDS) {
            throw new Error(
              `${page.name} (${page.path}) comparison produced ${prList.length} PR and ${baseList.length} base runs, expected ${COMPARE_ROUNDS} each`,
            );
          }
          prCompareAll.push(...prList);
          baseCompareAll.push(...baseList);
        }
        const prBodyProblems = receivedBodyProblems(siteDir, base, prCompareAll, photos);
        const baseBodyProblems = receivedBodyProblems(baseBuilt, baseOrigin, baseCompareAll, basePhotos);
        for (const problem of [...prBodyProblems, ...baseBodyProblems]) console.error(printable(problem));
        if (prBodyProblems.length > 0 || baseBodyProblems.length > 0) {
          throw new Error(receivedBodyFailure([...prCompareAll, ...baseCompareAll]));
        }
        if (remainingMs() <= 0) throw new Error("comparison timed out after 15 minutes");

        for (const outcome of compareTargets) {
          const prList = compareRuns.get(new URL(outcome.page.path, base).href) ?? [];
          const baseList = compareRuns.get(new URL(outcome.page.path, baseOrigin).href) ?? [];
          const judged = comparePageWithBase(outcome.page, outcome.runs, prList, baseList, siteDir, {
            warnReason: outcome.mode.warnReason,
            live: liveServerResponseRule,
          });
          for (const line of judged.lines) console.log(printable(line));
          outcome.result = judged;
          outcome.compared = true;
        }
      }
    } catch (error) {
      if (interrupted !== undefined) throw error;
      console.error(
        printable(
          redactUrls(
            `lighthouse: comparison against base failed (${error instanceof Error ? error.message : String(error)}); first-pass failure stands`,
            siteDir,
          ),
        ),
      );
    } finally {
      if (compareCollect !== undefined && !(await compareCollect.settle(COLLECT_GRACE_MS))) {
        console.error(
          `lighthouse: comparison Lighthouse CI processes were still running ${COLLECT_GRACE_MS / 1000} s after stopping; killed`,
        );
      }
      compareCollect = undefined;
      if (baseServer !== undefined) {
        await baseServer.stop();
        baseServer = undefined;
      }
    }
  }

  const failures = outcomes.flatMap((o) => o.result.failures);
  const warnings = outcomes.flatMap((o) => o.result.warnings);
  for (const warning of warnings) {
    console.warn(printable(warning));
    if (process.env.GITHUB_ACTIONS === "true") console.log(warningAnnotation(warning));
  }
  for (const failure of failures) console.error(printable(failure));
  // A check cut short by an interrupt is no pass, however the checks before it went.
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  status = failures.length === 0 ? 0 : 1;
  const elapsed = Math.round((Date.now() - started) / 1000);
  const hasComparedWarnings = outcomes.some((o) => o.compared && o.result.warnings.length > 0);
  const hasUnchangedWarnings = outcomes.some((o) => !o.compared && o.result.warnings.length > 0);
  const summaryLabel =
    warnReason !== undefined
      ? WARN_REASON_LABELS[warnReason]
      : hasComparedWarnings && hasUnchangedWarnings
        ? "unchanged from base or within 20 ms of base"
        : hasComparedWarnings
          ? "within 20 ms of base"
          : baseSnapshot !== undefined
            ? WARN_REASON_LABELS["identical-to-base"]
            : undefined;
  const summary =
    failures.length > 0
      ? `${failures.length} check(s) failed${warnings.length > 0 ? ` (${warnings.length} speed-budget warning(s))` : ""}`
      : warnings.length > 0 && summaryLabel !== undefined
        ? `passed with ${warnings.length} speed-budget warning(s) (${summaryLabel})`
        : "every check passed";
  console.log(`lighthouse: ${summary} in ${elapsed} s`);
  if (live !== undefined) {
    printDiagnostics(() =>
      [
        `lighthouse: processor ${cpus()[0]?.model.trim() || "unknown"}`,
        ...outcomes.flatMap((o) => loadSummaryLines(o.page, o.runs, siteDir)),
      ].map(printable),
    );
  }
} catch (error) {
  console.error(
    printable(redactUrls(`lighthouse: ${error instanceof Error ? error.message : String(error)}`, siteDir)),
  );
} finally {
  // Lighthouse CI exits at once on SIGINT; its Lighthouse processes take a moment to close their Chromium first.
  for (const active of [collect, compareCollect]) {
    if (active !== undefined && interrupted !== undefined && !(await active.settle(COLLECT_GRACE_MS))) {
      console.error(
        `lighthouse: Lighthouse CI's processes were still running ${COLLECT_GRACE_MS / 1000} s after ${interrupted}; killed`,
      );
    }
  }
  if (baseServer !== undefined) await baseServer.stop();
  if (server !== undefined) await server.stop();
  if (status === 0 && interrupted === undefined) rmSync(work, { recursive: true, force: true });
  else console.error(`lighthouse: reports kept in ${work}`);
}
process.exit(interrupted === "SIGINT" ? 130 : interrupted === "SIGTERM" ? 143 : status);
