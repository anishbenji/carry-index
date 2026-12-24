import { closeSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromeFlags, collectArgs, LIGHTHOUSE_CONFIG, lhciEnv, pagesToMeasure } from "../lighthouse.ts";
import { REPO_ROOT } from "./root.ts";

/**
 * Throwaway probe, never merged: does a load on a local copy cure the slow first live Lighthouse load on a runner?
 * Run by `.github/workflows/warmup-probe.yml`, which holds the reading rule, written before the run.
 * `warmup-probe.ts <local|none|neutral> <machine>`: every arm copies the live page with plain fetches, then `local`
 * loads that copy once, `neutral` loads https://example.com once and `none` loads nothing, then all load the live page
 * three times. Prints one PROBE line of JSON a load.
 */
const LIVE = "https://carryjournal.com";
const PATH = "/backpacks/x-pac";
const PORT = 8828;
const [arm, machine] = process.argv.slice(2);
if (arm !== "local" && arm !== "none" && arm !== "neutral") throw new Error("usage: warmup-probe.ts <arm> <machine>");
const chrome = process.env.CHROME_PATH ?? "";
if (chrome === "") throw new Error("CHROME_PATH is not set");
const page = pagesToMeasure(true, []).find(({ path }) => path === PATH);
if (page === undefined) throw new Error(`${PATH} is not a measured page`);

const began = Date.now();
const copy = new Map<string, { body: ArrayBuffer; headers: Record<string, string> }>();
async function keep(path: string): Promise<string> {
  const reply = await fetch(`${LIVE}${path}`, { signal: AbortSignal.timeout(30_000) });
  if (reply.status !== 200) throw new Error(`${path} answered ${reply.status}`);
  const body = await reply.arrayBuffer();
  const headers: Record<string, string> = {};
  for (const name of ["content-type", "content-security-policy", "cache-control"]) {
    const value = reply.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  copy.set(path, { body, headers });
  return /html|css|javascript/.test(headers["content-type"] as string) ? new TextDecoder().decode(body) : "";
}
const html = await keep(PATH);
const named = (text: string): string[] => [
  ...new Set(
    [...text.matchAll(/\/(?:[\w@.-]+\/)*[\w@.-]+\.(?:css|js|woff2|svg|avif|webp|png|jpe?g|ico)\b/g)].map((m) => m[0]),
  ),
];
const assets = named(html).filter((path) => html.includes(`"${path}`) || html.includes(` ${path}`));
await Promise.all(assets.map((path) => keep(path).catch(() => "")));
await keep("/robots.txt");

const work = mkdtempSync(join(tmpdir(), "warmup-probe-"));
interface Report {
  fetchTime: string;
  environment: { benchmarkIndex: number; hostUserAgent: string };
  runtimeError?: { code: string };
  audits: Record<
    string,
    { numericValue?: number; details?: { items?: { url?: string; startTime: number; duration: number }[] } }
  >;
}
/** The load before the live ones. As in the fix it stands for, a failure is reported and the live loads go ahead. */
async function first(kind: string, args: string[]): Promise<void> {
  await load(kind, args, 1).catch((error: Error) => {
    console.log(`PROBE ${JSON.stringify({ arm, machine, kind, failed: error.message })}`);
  });
}
async function load(kind: string, args: string[], expected: number): Promise<void> {
  const dir = join(work, kind);
  mkdirSync(dir);
  const log = openSync(join(dir, "lhci.log"), "w");
  const proc = Bun.spawn([join(REPO_ROOT, "node_modules", ".bin", "lhci"), ...args], {
    cwd: dir,
    env: lhciEnv(process.env, chrome),
    stdio: ["ignore", log, log],
  });
  const code = await proc.exited;
  closeSync(log);
  const results = join(dir, ".lighthouseci");
  const reports = readdirSync(results)
    .filter((name) => /^lhr-.*\.json$/.test(name))
    .map((name) => JSON.parse(readFileSync(join(results, name), "utf8")) as Report)
    .sort((a, b) => a.fetchTime.localeCompare(b.fetchTime));
  for (const [i, report] of reports.entries()) {
    const ms = (id: string): number | null => {
      const value = report.audits[id]?.numericValue;
      return value === undefined ? null : Math.round(value);
    };
    const row = {
      arm,
      machine,
      kind,
      load: i + 1,
      tbt: ms("total-blocking-time"),
      lcp: ms("largest-contentful-paint"),
      benchmarkIndex: report.environment.benchmarkIndex,
      startedAfterMs: Date.parse(report.fetchTime) - began,
      chrome: /Chrome\/([\d.]+)/.exec(report.environment.hostUserAgent)?.[1],
      image: process.env.ImageVersion,
      error: report.runtimeError?.code,
      longTasks: (report.audits["long-tasks"]?.details?.items ?? []).map((task) => [
        Math.round(task.startTime),
        Math.round(task.duration),
        task.url?.replace(LIVE, "") ?? "",
      ]),
    };
    console.log(`PROBE ${JSON.stringify(row)}`);
  }
  if (code !== 0 || reports.length !== expected) {
    console.log(readFileSync(join(dir, "lhci.log"), "utf8").slice(-1500));
    throw new Error(`${kind}: lhci exited with ${code} and ${reports.length} of ${expected} reports`);
  }
}

const sha = new Bun.CryptoHasher("sha256").update(copy.get(PATH)?.body ?? "").digest("hex");
console.log(`PROBE ${JSON.stringify({ arm, machine, page: PATH, html: sha.slice(0, 12), files: copy.size })}`);
if (arm === "local") {
  const missed: string[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: PORT,
    fetch(request) {
      const { pathname } = new URL(request.url);
      const file = copy.get(pathname);
      if (file === undefined) missed.push(pathname);
      return file === undefined
        ? new Response("", { status: 404 })
        : new Response(file.body, { headers: file.headers });
    },
  });
  const origin = `http://127.0.0.1:${PORT}`;
  await first("warm-up", collectArgs(origin, chromeFlags(process.platform, process.env, origin), [page], 1));
  await server.stop(true);
  console.log(`PROBE ${JSON.stringify({ arm, machine, missed })}`);
}
if (arm === "neutral") {
  const origin = "https://example.com";
  await first("neutral", [
    "collect",
    "--no-lighthouserc",
    "--numberOfRuns=1",
    `--url=${origin}/`,
    `--settings.configPath=${LIGHTHOUSE_CONFIG}`,
    "--no-settings.enableErrorReporting",
    ...chromeFlags(process.platform, process.env, origin),
  ]);
}
await load("live", collectArgs(LIVE, chromeFlags(process.platform, process.env, LIVE), [page], 3), 3);
// Last, because starting Chrome for its version would itself be a first use.
const version = Bun.spawnSync([chrome, "--version"]).stdout.toString().trim();
console.log(`PROBE ${JSON.stringify({ arm, machine, version, image: process.env.ImageVersion })}`);
