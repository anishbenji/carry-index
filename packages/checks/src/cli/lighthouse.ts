import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { LocalServer, PairedPage } from "../lighthouse.ts";
import {
  checksFor,
  chromeFlags,
  collectArgs,
  collectRuns,
  evaluatePage,
  LIGHTHOUSE_PAGES,
  lhciEnv,
  liveBuildProblems,
  loadBaseSite,
  loadedRequests,
  pairedLines,
  pairingPlan,
  parseLighthouseArgs,
  portIsFree,
  printable,
  receivedBodyProblems,
  redactUrls,
  runPairedStage,
  STAGE_1_DEADLINE_MS,
  speedBudgetMode,
  startServer,
  summaryText,
  tearDown,
  waitForServer,
  warningAnnotation,
} from "../lighthouse.ts";
import type { LiveClock } from "../live-size.ts";
import { LIVE_REQUEST_TIMEOUT_MS, liveClock, rawFetch } from "../live-size.ts";
import type { WarnReason } from "../site-fingerprint.ts";
import { siteSnapshot } from "../site-fingerprint.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * `bun run lighthouse`: Lighthouse CI (mobile profile: phone screen, simulated slow 4G and 4x CPU slowdown), three
 * runs of each page in `LIGHTHOUSE_PAGES`, every check judged on each page's representative run (`../lighthouse.ts`
 * has the budgets).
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
 * - `--base-site <file> --base-dir <folder>`: also, when those two budgets are all that failed and the pages that
 *   missed them really changed, loads each of those pages in up to 15 pairs from the base checkout in `<folder>` and
 *   from this one, on ports 8828 and 8829, and fails only a budget the pairs confirm slower (`runPairedStage`;
 *   docs/adr/amendments/0017-speed-budgets-paired.md).
 *
 * Any other argument exits with 2 before anything starts (`parseLighthouseArgs`).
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
 * after `GRACE_MS`, and stops every local server's group the same way before the command exits; an interrupted command
 * never passes.
 */
const LOCAL_PORT = 8828;
/** The folder `e2e/serve.ts` seals and serves locally. */
const LOCAL_BUILT = join(REPO_ROOT, "apps", "web", "dist", "client");
const parsed = parseLighthouseArgs(process.argv.slice(2));
if (!parsed.ok) {
  console.error(parsed.error);
  process.exit(2);
}
const live = parsed.live;
const warnReason = parsed.warnReason;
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
const baseDir = parsed.baseDir === undefined ? undefined : resolve(parsed.baseDir);
/** The local servers running now; `runPairedStage` replaces the first with its own two. */
const servers: LocalServer[] = [];

let interrupted: NodeJS.Signals | undefined;
/** Aborted on an interrupt: ends every wait, request and Lighthouse CI run, the one in flight included. */
const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = signal;
    stop.abort(new Error(`stopped by ${signal}`));
    for (const server of servers) server.group.interrupt();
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
  const problems = await liveBuildProblems(parsed.built, parsed.live, fetch, loaded, stop.signal, clock);
  if (problems.length === 0) return;
  for (const problem of problems) console.error(printable(problem));
  throw new Error(`the live site is not the build in ${parsed.built} ${when}, so this result is not that build's`);
}

const say = (line: string): void => console.error(printable(line));

let status = 1;
const work = mkdtempSync(join(tmpdir(), "carry-lighthouse-"));
try {
  if (live === undefined) {
    const server = startServer(REPO_ROOT, LOCAL_PORT);
    servers.push(server);
    await waitForServer(server, LIGHTHOUSE_PAGES[0]?.path ?? "/", stop.signal);
  }
  console.log(`lighthouse: ${live === undefined ? "the sealed build, served locally" : "the live site"} at ${base}`);
  await requireLiveBuild("before the runs", [], liveClock);
  const flags = chromeFlags(process.platform, process.env, base);
  stop.signal.throwIfAborted();
  console.log("lighthouse: running Lighthouse CI; its output goes to lhci.log in the reports folder");
  // Imported only here: loading Playwright is slow on a cold runner, and a bad argument must exit before it.
  const chrome = process.env.CHROME_PATH?.trim() || (await import("@playwright/test")).chromium.executablePath();
  const lhci = join(REPO_ROOT, "node_modules", ".bin", "lhci");
  const env = lhciEnv(process.env, chrome);
  const runs = await collectRuns({
    lhci,
    args: collectArgs(base, flags),
    env,
    folder: work,
    signal: stop.signal,
    servers,
    deadlineMs: baseDir === undefined ? undefined : STAGE_1_DEADLINE_MS,
    say,
  });
  // Pages that match can still show a newer release's drawing, which keeps its URL; check what the runs loaded.
  const allRuns = [...runs.values()].flat();
  await requireLiveBuild("after the runs", loadedRequests(allRuns));
  const siteDir = live === undefined ? LOCAL_BUILT : parsed.built;
  const bodyProblems = receivedBodyProblems(siteDir, base, allRuns);
  for (const problem of bodyProblems) console.error(printable(problem));
  if (bodyProblems.length > 0) throw new Error("a run received a response that is not this build's file");
  const headLoaded = baseSnapshot ? await siteSnapshot(siteDir) : undefined;
  const headSnapshot = headLoaded?.ok ? headLoaded.snapshot : undefined;
  if (headLoaded && !headLoaded.ok) {
    console.log("lighthouse: pull request build could not be snapshotted; the two speed budgets will fail as today");
  }
  const failures: string[] = [];
  const warnings: string[] = [];
  const reasons = new Set<WarnReason>();
  const judged = LIGHTHOUSE_PAGES.map((page) => {
    const pageRuns = runs.get(new URL(page.path, base).href) ?? [];
    const mode = speedBudgetMode(page, pageRuns, base, baseSnapshot, headSnapshot, warnReason, baseDir !== undefined);
    const { failures, speedMisses } = evaluatePage(page, pageRuns, siteDir, { warnReason: mode.warnReason });
    return { page, pageRuns, ...mode, failures, speedMisses };
  });
  const { note } = pairingPlan(judged, baseDir);
  // 96c trial, never merged: stage 2 runs for TRIAL_PAGE's blocking time only, whatever stage 1 read. Other missed
  // speed budgets are held and dropped; a hard failure or an invalid record on the page ends the trial as an error.
  const trial = judged.find(({ page }) => page.path === process.env.TRIAL_PAGE);
  const tbt = trial && checksFor(trial.page).find(({ metric }) => metric === "total blocking time");
  if (!trial?.pairable || !tbt) throw new Error("trial: the target page cannot go to paired loads");
  if (judged.some((entry) => entry.failures.length > entry.speedMisses.length)) {
    for (const { failures } of judged) for (const failure of failures) say(failure);
    throw new Error("trial: a check failed that paired loads cannot clear");
  }
  const { metric, value, format } = tbt;
  const targets = [{ ...trial, speedMisses: [{ metric, value, format, reading: `${metric} (forced by the trial)` }] }];
  for (const entry of judged) {
    const { page, pageRuns, warnReason } = entry;
    if (entry.note) console.log(printable(`lighthouse: ${page.name} (${page.path}): ${entry.note}`));
    const result = evaluatePage(page, pageRuns, siteDir, { warnReason, held: true });
    for (const line of result.lines) console.log(printable(line));
    failures.push(...result.failures);
    warnings.push(...result.warnings);
    if (result.warnings.length > 0 && warnReason !== undefined) reasons.add(warnReason);
  }
  if (note) console.log(printable(`lighthouse: ${note}`));
  if (targets.length > 0) {
    // `speedBudgetMode` marks no page pairable without all three; a held budget must never go undecided.
    if (baseDir === undefined || !baseSnapshot || !headSnapshot) throw new Error("no base to load in pairs");
    console.log(
      `lighthouse: loading ${targets.map(({ page }) => page.name).join(" and ")} in pairs, from base and from this build`,
    );
    const pairsStarted = Date.now();
    let paired: PairedPage[];
    try {
      paired = await runPairedStage({
        targets,
        sides: {
          base: { checkout: baseDir, built: baseSnapshot, snapshot: baseSnapshot },
          "pull request": { checkout: REPO_ROOT, built: LOCAL_BUILT, snapshot: headSnapshot },
        },
        servers,
        lhci,
        env,
        work,
        signal: stop.signal,
        say: (line) => console.log(printable(line)),
      });
    } catch (error) {
      for (const { page, speedMisses } of targets) {
        for (const { reading } of speedMisses) say(`lighthouse: not decided ${page.name} (${page.path}) ${reading}`);
      }
      throw error;
    }
    const [budget] = paired[0]?.budgets ?? [];
    const seconds = Math.round((Date.now() - pairsStarted) / 1000);
    writeFileSync(
      process.env.TRIAL_VERDICT ?? "",
      JSON.stringify({ ...budget?.count, verdict: budget?.verdict, seconds }),
    );
    for (const page of paired) {
      const lines = pairedLines(page);
      for (const line of lines.undecided) console.log(line);
      failures.push(...lines.failures);
      warnings.push(...lines.warnings);
      if (lines.warnings.length > 0) reasons.add("paired-with-base");
    }
    console.log(`lighthouse: paired loads took ${Math.round((Date.now() - pairsStarted) / 1000)} s`);
  }
  for (const warning of warnings) {
    console.warn(printable(warning));
    if (process.env.GITHUB_ACTIONS === "true") console.log(warningAnnotation(warning));
  }
  for (const failure of failures) console.error(printable(failure));
  // A check cut short by an interrupt is no pass, however the checks before it went.
  stop.signal.throwIfAborted();
  status = failures.length === 0 ? 0 : 1;
  const elapsed = Math.round((Date.now() - started) / 1000);
  console.log(`lighthouse: ${summaryText(failures.length, warnings.length, reasons)} in ${elapsed} s`);
} catch (error) {
  console.error(printable(redactUrls(`lighthouse: ${error instanceof Error ? error.message : String(error)}`)));
}
process.exit(await tearDown({ servers, work, status, interrupted: () => interrupted, say }));
