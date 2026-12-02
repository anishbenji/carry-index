import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import type { RunMetrics } from "../lighthouse.ts";
import { baseUrlFromArgs, evaluatePage, LIGHTHOUSE_PAGES, LIGHTHOUSE_RUNS, readRun } from "../lighthouse.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * `bun run lighthouse`: Lighthouse CI (mobile profile: phone screen, simulated slow 4G and 4x CPU slowdown), three
 * runs of each page in `LIGHTHOUSE_PAGES`, each metric judged on its median over the three runs (`../lighthouse.ts`
 * has the budgets).
 *
 * - No argument: serves the built site sealed by the deploy gate (`e2e/serve.ts`, run `bun run build` first) on
 *   127.0.0.1 and measures that. Nothing leaves this machine. Port 8828 must be free: the command stops at once if
 *   something else holds it, and fails as soon as the server exits.
 * - `--base-url https://<host>`: measures the live site at that origin instead (the deploy workflow, after a deploy).
 *   Any other argument exits with 2 before anything starts (`baseUrlFromArgs`).
 *
 * Chromium is `CHROME_PATH` when set and not blank, else Playwright's. The reports go to a temp folder, removed when
 * every check passes and kept (its path printed) when one fails. Ctrl-C or SIGTERM stops Lighthouse CI and the local
 * server before the command exits.
 */
const LOCAL_PORT = 8828;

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

let collect: ReturnType<typeof Bun.spawn> | undefined;
let interrupted: NodeJS.Signals | undefined;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    interrupted = signal;
    collect?.kill();
    server?.kill();
  });
}

/** Waits up to `seconds` for `url` to answer 200; throws as soon as the local server exits. */
async function waitFor(url: string, seconds: number): Promise<boolean> {
  for (let i = 0; i < seconds; i++) {
    if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
    if (serverExit !== undefined) throw new Error(`the local server exited with ${serverExit} before it answered`);
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(5000) })).ok) return true;
    } catch {
      // Not listening yet.
    }
    await Promise.race([Bun.sleep(1000), serverGone]);
  }
  if (serverExit !== undefined) throw new Error(`the local server exited with ${serverExit} before it answered`);
  return false;
}

let status = 1;
const work = mkdtempSync(join(tmpdir(), "carry-lighthouse-"));
try {
  const first = LIGHTHOUSE_PAGES[0];
  if (first === undefined || !(await waitFor(`${base}${first.path}`, 60))) {
    throw new Error(`${base}${first?.path ?? "/"} did not answer within 60 s`);
  }
  console.log(`lighthouse: ${live === undefined ? "the sealed build, served locally" : "the live site"} at ${base}`);
  // GitHub's Ubuntu 24.04 runners stop Chromium's sandbox from starting (AppArmor limits user namespaces); the
  // pages are this site's own.
  const flags = process.platform === "linux" ? ["--settings.chromeFlags=--no-sandbox"] : [];
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  // Not spawnSync: the signal handlers above must be able to run, and stop it, while it works.
  collect = Bun.spawn(
    [
      join(REPO_ROOT, "node_modules", ".bin", "lhci"),
      "collect",
      `--numberOfRuns=${LIGHTHOUSE_RUNS}`,
      ...LIGHTHOUSE_PAGES.map((page) => `--url=${base}${page.path}`),
      ...flags,
    ],
    {
      cwd: work,
      env: { ...process.env, CHROME_PATH: process.env.CHROME_PATH?.trim() || chromium.executablePath() },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  const collected = await collect.exited;
  if (interrupted !== undefined) throw new Error(`stopped by ${interrupted}`);
  if (collected !== 0) throw new Error(`lhci collect exited with ${collected}`);
  // A server that died during the runs leaves reports of error pages; refuse them.
  if (server !== undefined && (server.exitCode !== null || server.signalCode !== null)) {
    throw new Error(`the local server exited (${server.exitCode ?? server.signalCode}) during the runs`);
  }

  const results = join(work, ".lighthouseci");
  const runs = new Map<string, RunMetrics[]>();
  for (const name of readdirSync(results).filter((file) => /^lhr-.*\.json$/.test(file))) {
    const lhr: unknown = JSON.parse(readFileSync(join(results, name), "utf8"));
    const requested = (lhr as { requestedUrl?: unknown }).requestedUrl;
    const path = typeof requested === "string" ? URL.parse(requested)?.pathname : undefined;
    if (path === undefined) throw new Error(`${name} has no requested URL`);
    runs.set(path, [...(runs.get(path) ?? []), readRun(lhr)]);
  }
  const failures: string[] = [];
  for (const page of LIGHTHOUSE_PAGES) {
    const result = evaluatePage(page, runs.get(page.path) ?? []);
    for (const line of result.lines) console.log(line);
    failures.push(...result.failures);
  }
  for (const failure of failures) console.error(failure);
  status = failures.length === 0 ? 0 : 1;
  console.log(
    `lighthouse: ${failures.length === 0 ? "every check passed" : `${failures.length} check(s) failed`} in ${Math.round((Date.now() - started) / 1000)} s`,
  );
} catch (error) {
  console.error(`lighthouse: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  if (server !== undefined) {
    server.kill();
    await server.exited;
  }
  if (status === 0) rmSync(work, { recursive: true, force: true });
  else console.error(`lighthouse: reports kept in ${work}`);
}
process.exit(interrupted === "SIGINT" ? 130 : interrupted === "SIGTERM" ? 143 : status);
