import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import type { RunMetrics } from "../lighthouse.ts";
import { evaluatePage, LIGHTHOUSE_PAGES, LIGHTHOUSE_RUNS, readRun } from "../lighthouse.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * `bun run lighthouse`: Lighthouse CI (mobile profile: phone screen, simulated slow 4G and 4x CPU slowdown), three
 * runs of each page in `LIGHTHOUSE_PAGES`, judged on the median run (`../lighthouse.ts` has the budgets).
 *
 * - No argument: serves the built site sealed by the deploy gate (`e2e/serve.ts`, run `bun run build` first) on
 *   127.0.0.1 and measures that. Nothing leaves this machine.
 * - `--base-url https://<host>`: measures the live site at that origin instead (the deploy workflow, after a deploy).
 *
 * Chromium is `CHROME_PATH` when set, else Playwright's. The reports go to a temp folder, removed when every check
 * passes and kept (its path printed) when one fails.
 */
const LOCAL_PORT = 8828;

function baseUrlFromArgs(args: readonly string[]): string | undefined {
  if (args.length === 0) return undefined;
  const [flag, value, ...rest] = args;
  if (flag !== "--base-url" || value === undefined || rest.length > 0) {
    console.error("usage: lighthouse.ts [--base-url https://<host>]");
    process.exit(2);
  }
  const url = URL.parse(value);
  if (
    url === null ||
    url.protocol !== "https:" ||
    url.pathname !== "/" ||
    url.search !== "" ||
    url.hash !== "" ||
    url.username !== "" ||
    url.password !== ""
  ) {
    console.error(`lighthouse: --base-url must be an https origin with no path, got ${JSON.stringify(value)}`);
    process.exit(2);
  }
  return url.origin;
}

async function waitFor(url: string, seconds: number): Promise<boolean> {
  for (let i = 0; i < seconds; i++) {
    try {
      if ((await fetch(url)).ok) return true;
    } catch {
      // Not listening yet.
    }
    await Bun.sleep(1000);
  }
  return false;
}

const started = Date.now();
const live = baseUrlFromArgs(process.argv.slice(2));
const base = live ?? `http://127.0.0.1:${LOCAL_PORT}`;
const server =
  live === undefined
    ? Bun.spawn(["bun", join(REPO_ROOT, "e2e", "serve.ts"), String(LOCAL_PORT)], {
        cwd: REPO_ROOT,
        stdio: ["ignore", "ignore", "inherit"],
      })
    : undefined;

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
  const collect = Bun.spawnSync(
    [
      join(REPO_ROOT, "node_modules", ".bin", "lhci"),
      "collect",
      `--numberOfRuns=${LIGHTHOUSE_RUNS}`,
      ...LIGHTHOUSE_PAGES.map((page) => `--url=${base}${page.path}`),
      ...flags,
    ],
    {
      cwd: work,
      env: { ...process.env, CHROME_PATH: process.env.CHROME_PATH ?? chromium.executablePath() },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  if (collect.exitCode !== 0) throw new Error(`lhci collect exited with ${collect.exitCode}`);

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
process.exit(status);
