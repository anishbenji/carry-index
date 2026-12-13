import { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readPhotos } from "../../../pipeline/src/catalogue.ts";
import {
  answersOk,
  chromeFlags,
  collectArgs,
  collectFailureLines,
  evaluatePage,
  lhciEnv,
  liveBuildProblems,
  liveServerResponseRuleApplies,
  loadBaseSite,
  loadedRequests,
  navigationDiagnosticLines,
  pagesToMeasure,
  parseLighthouseArgs,
  printable,
  receivedBodyProblems,
  redactUrls,
  runsByPage,
  speedBudgetMode,
  waitForOk,
  warningAnnotation,
} from "../lighthouse.ts";
import type { LiveClock } from "../live-size.ts";
import { LIVE_REQUEST_TIMEOUT_MS, liveClock, rawFetch } from "../live-size.ts";
import type { GroupProcess } from "../process-group.ts";
import { spawnGroup } from "../process-group.ts";
import { siteSnapshot, WARN_REASON_LABELS } from "../site-fingerprint.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * `bun run lighthouse`: Lighthouse CI (mobile profile: phone screen, simulated slow 4G and 4x CPU slowdown), three
 * runs of each page in `pagesToMeasure`, every check judged on each page's representative run (`../lighthouse.ts`
 * has the budgets). With `--warn-speed-budgets live` and `--base-url` together, as `deploy-public.yml` passes them,
 * server response alone is judged on all three runs instead (`liveServerResponseRuleApplies`,
 * docs/adr/amendments/0017-live-server-response.md); `--base-url` alone keeps it on the representative run.
 *
 * - No argument: serves the built site sealed by the deploy gate (`e2e/serve.ts`, run `bun run build` first) on
 *   127.0.0.1 and measures that. Nothing leaves this machine. Port 8828 must be free: the command stops at once if
 *   something else holds it, and fails as soon as the server exits.
 * - `--base-url https://<host> --built <folder>`: measures the live site at that origin instead (the deploy workflow,
 *   after a deploy). Just before the runs, each measured page and each file its built HTML names in a `src` must be
 *   that built folder's file; just after, those again and every same-origin request the runs made, before or after
 *   the largest paint, with no query string, a 200 and the built file's size in the run (`liveBuildProblems`,
 *   `loadedRequests`), or the command fails: the result belongs to that build only. Those fetches are the live site's
 *   readiness check, each bounded by `LIVE_REQUEST_TIMEOUT_MS`; before the runs only, a file an edge still serves from
 *   the previous release is asked for again within `LIVE_FRESH_WINDOW_MS`.
 * - `--warn-speed-budgets main|live` or `--base-site <file>`: downgrades only text-led LCP minus TTFB and content-page
 *   TBT to warnings (all pages for `main`/`live`, or per-page when loaded files, `_redirects`, config and normalized
 *   `_headers` match `<file>`; docs/adr/amendments/0017-speed-budgets-page-by-page.md). Every other check fails.
 *
 *   The live photo bag still fails at 300 ms for LCP minus TTFB.
 *
 * Any other argument exits with 2 before anything starts (`parseLighthouseArgs`).
 *
 * Either way, every Lighthouse run uses `../lighthouse-config.ts` (`collectArgs`): only the four categories the gate
 * reads, and the SHA-256 of every response body Chromium received. After the runs each same-origin body must be its
 * built file's, byte for byte (`receivedBodyProblems`; the built folder, or locally `apps/web/dist/client`, which the
 * sealed build is copied from), or a photo the bag rows list (its hash, within its size cap), or the command fails; so must the robots.txt and each page's `X-Robots-Tag` the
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

const parsed = parseLighthouseArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(2);
}
const live = parsed.live;
const warnReason = parsed.warnReason;
const liveServerResponseRule = liveServerResponseRuleApplies(parsed);
const photos = readPhotos(REPO_ROOT);
const pages = pagesToMeasure(live !== undefined, photos);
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
const server =
  live === undefined
    ? Bun.spawn(["bun", join(REPO_ROOT, "e2e", "serve.ts"), String(LOCAL_PORT)], {
        cwd: REPO_ROOT,
        stdio: ["ignore", "ignore", "inherit"],
      })
    : undefined;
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
 * side of the runs this is. With a `clock` it waits for files that are not the build's yet (`liveBuildProblems`).
 */
async function requireLiveBuild(
  when: string,
  loaded: Parameters<typeof liveBuildProblems>[3] = [],
  clock?: LiveClock,
): Promise<void> {
  if (!parsed.ok || parsed.live === undefined) return;
  const fetch = rawFetch(LIVE_REQUEST_TIMEOUT_MS, undefined, undefined, stop.signal);
  const problems = await liveBuildProblems(parsed.built, parsed.live, fetch, loaded, stop.signal, clock, photos, pages);
  if (problems.length === 0) return;
  for (const problem of problems) console.error(printable(problem));
  throw new Error(`the live site is not the build in ${parsed.built} ${when}, so this result is not that build's`);
}

/** Waits up to `seconds` in all for the local server to answer `url` with 200; throws as soon as it exits. */
function waitForLocal(url: string, seconds: number): Promise<boolean> {
  return waitForOk(url, seconds, {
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

let status = 1;
const work = mkdtempSync(join(tmpdir(), "carry-lighthouse-"));
try {
  const first = pages[0];
  if (live === undefined && (first === undefined || !(await waitForLocal(`${base}${first.path}`, 60)))) {
    throw new Error(`${base}${first?.path ?? "/"} did not answer within 60 s`);
  }
  console.log(`lighthouse: ${live === undefined ? "the sealed build, served locally" : "the live site"} at ${base}`);
  await requireLiveBuild("before the runs", [], liveClock);
  const flags = chromeFlags(process.platform, process.env, base);
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  console.log("lighthouse: running Lighthouse CI; its output goes to lhci.log in the reports folder");
  // Imported only here: loading Playwright is slow on a cold runner, and a bad argument must exit before it.
  const chrome = process.env.CHROME_PATH?.trim() || (await import("@playwright/test")).chromium.executablePath();
  // A signal that came while Playwright loaded found no collector to stop: it must not start one now.
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  const logPath = join(work, "lhci.log");
  const log = openSync(logPath, "w");
  try {
    // Not spawnSync: the signal handlers above must be able to run, and stop it, while it works.
    collect = spawnGroup(join(REPO_ROOT, "node_modules", ".bin", "lhci"), collectArgs(base, flags, pages), {
      cwd: work,
      env: lhciEnv(process.env, chrome),
      stdio: ["ignore", log, log],
    });
  } finally {
    closeSync(log);
  }
  const collected = await collect.exited;
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  if (collected !== 0) {
    for (const line of collectFailureLines(readFileSync(logPath, "utf8"), process.env)) console.error(line);
    throw new Error(`lhci collect exited with ${collected}`);
  }
  // A server that died during the runs leaves reports of error pages; refuse them.
  if (server !== undefined && (server.exitCode !== null || server.signalCode !== null)) {
    throw new Error(`the local server exited (${server.exitCode ?? server.signalCode}) during the runs`);
  }

  const results = join(work, ".lighthouseci");
  const runs = runsByPage(
    readdirSync(results)
      .filter((file) => /^lhr-.*\.json$/.test(file))
      .map((name) => ({ name, lhr: JSON.parse(readFileSync(join(results, name), "utf8")) as unknown })),
  );
  if (live !== undefined || process.env.LIGHTHOUSE_DIAGNOSTICS_SMOKE === "1") {
    const confirmedAt = process.env.LIGHTHOUSE_GATE_CONFIRMED_AT;
    // Diagnostics are logging only: a fault in them must never change the gate's verdict.
    try {
      for (const page of pages) {
        const pageRuns = runs.get(new URL(page.path, base).href) ?? [];
        for (const line of navigationDiagnosticLines(page, pageRuns, confirmedAt)) console.log(printable(line));
      }
    } catch (error) {
      console.log(
        printable(`diagnostics: could not be printed (${error instanceof Error ? error.message : String(error)})`),
      );
    }
  }
  // Pages that match can still show a newer release's drawing, which keeps its URL; check what the runs loaded.
  const allRuns = [...runs.values()].flat();
  await requireLiveBuild("after the runs", loadedRequests(allRuns));
  const siteDir = live === undefined ? LOCAL_BUILT : parsed.built;
  const bodyProblems = receivedBodyProblems(siteDir, base, allRuns, photos);
  for (const problem of bodyProblems) console.error(printable(problem));
  if (bodyProblems.length > 0) throw new Error("a run received a response that is not this build's file");
  const headLoaded = baseSnapshot ? await siteSnapshot(siteDir) : undefined;
  const headSnapshot = headLoaded?.ok ? headLoaded.snapshot : undefined;
  if (headLoaded && !headLoaded.ok) {
    console.log("lighthouse: pull request build could not be snapshotted; the two speed budgets will fail as today");
  }
  const failures: string[] = [];
  const warnings: string[] = [];
  for (const page of pages) {
    const pageRuns = runs.get(new URL(page.path, base).href) ?? [];
    const mode = speedBudgetMode(page, pageRuns, base, baseSnapshot, headSnapshot, warnReason);
    if (mode.note) console.log(printable(`lighthouse: ${page.name} (${page.path}): ${mode.note}`));
    const result = evaluatePage(page, pageRuns, siteDir, { warnReason: mode.warnReason, live: liveServerResponseRule });
    for (const line of result.lines) console.log(printable(line));
    failures.push(...result.failures);
    warnings.push(...result.warnings);
  }
  for (const warning of warnings) {
    console.warn(printable(warning));
    if (process.env.GITHUB_ACTIONS === "true") console.log(warningAnnotation(warning));
  }
  for (const failure of failures) console.error(printable(failure));
  // A check cut short by an interrupt is no pass, however the checks before it went.
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  status = failures.length === 0 ? 0 : 1;
  const elapsed = Math.round((Date.now() - started) / 1000);
  const summaryReason = warnReason ?? (baseSnapshot !== undefined ? "identical-to-base" : undefined);
  const summary =
    failures.length > 0
      ? `${failures.length} check(s) failed${warnings.length > 0 ? ` (${warnings.length} speed-budget warning(s))` : ""}`
      : warnings.length > 0 && summaryReason !== undefined
        ? `passed with ${warnings.length} speed-budget warning(s) (${WARN_REASON_LABELS[summaryReason]})`
        : "every check passed";
  console.log(`lighthouse: ${summary} in ${elapsed} s`);
} catch (error) {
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
  if (status === 0 && interrupted === undefined) rmSync(work, { recursive: true, force: true });
  else console.error(`lighthouse: reports kept in ${work}`);
}
process.exit(interrupted === "SIGINT" ? 130 : interrupted === "SIGTERM" ? 143 : status);
