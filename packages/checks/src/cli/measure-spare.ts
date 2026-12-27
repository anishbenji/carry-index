/**
 * TEMPORARY, never merged: loads pages with and without the spare-renderer switch in turn, one attempt each, and prints
 * one `measure-spare {json}` line per load. `judge.py` reads the lines of every shard and applies the pass marks.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus } from "node:os";
import { dirname, join } from "node:path";
import type { LighthousePage } from "../lighthouse.ts";
import { LIGHTHOUSE_CONFIG, lhciEnv, readRun } from "../lighthouse.ts";
import type { GroupProcess } from "../process-group.ts";
import { spawnGroup } from "../process-group.ts";

/** Pairs a shard makes: 40 on each of 2 shards, in 2 runs, is 160 loads each way. */
const PAIRS = Number(process.env.MEASURE_PAIRS ?? 40);
/** Busy loops beside each load. With any, only the margins and crashes count, never the scores. */
const STRESS = Number(process.env.MEASURE_STRESS ?? 0);
const SPARE = ",SpareRendererForSitePerProcess";

interface TraceEvent {
  name: string;
  cat?: string;
  ph: string;
  pid: number;
  ts: number;
  args?: { data?: Record<string, unknown> };
}

/**
 * Microseconds from the recorder's first event in the page's process to the page's start there (`CommitLoad`, just after
 * the marks Lighthouse needs), and to the browser's commit. The second exists only when the process was already running
 * at the commit: a process still starting then is named later, by `ProcessReadyInBrowser`.
 */
function margin(events: readonly TraceEvent[], url: string) {
  const commit = events.findLast((e) => e.name === "FrameCommittedInBrowser" && e.args?.data?.url === url);
  if (commit === undefined) return {};
  const running = commit.args?.data?.processId;
  const pseudo = commit.args?.data?.processPseudoId;
  const ready = events.find((e) => e.name === "ProcessReadyInBrowser" && e.args?.data?.processPseudoId === pseudo);
  const pid = running ?? ready?.args?.data?.processId;
  if (typeof pid !== "number") return {};
  const start = events.find((e) => e.name === "TracingStartedInBrowser");
  const frames = start?.args?.data?.frames as { processId?: number }[] | undefined;
  // User timing marks are written later with an earlier time, and metadata has none.
  const own = events.filter((e) => e.pid === pid && e.ts > 0 && e.ph !== "M" && !e.cat?.includes("blink.user_timing"));
  const first = own.reduce((least, e) => Math.min(least, e.ts), Number.POSITIVE_INFINITY);
  const load = own.find((e) => e.name === "CommitLoad" && e.ts >= commit.ts - 1000);
  return {
    swapped: frames?.[0]?.processId !== pid,
    running: running !== undefined,
    ...(running === undefined ? {} : { toCommitUs: commit.ts - first }),
    ...(load === undefined ? {} : { toPageStartUs: load.ts - first }),
  };
}

export async function measureSpare(
  base: string,
  flags: readonly string[],
  pages: readonly LighthousePage[],
  chrome: string,
  dir: string,
  setActive: (proc: GroupProcess) => void,
): Promise<void> {
  const chromeFlags = (flags[0] ?? "").replace("--settings.chromeFlags=", "");
  if (!chromeFlags.includes(SPARE)) throw new Error("measure-spare: the switch is not in chromeFlags");
  const cli = join(
    dirname(createRequire(createRequire(import.meta.url).resolve("@lhci/cli/package.json")).resolve("lighthouse")),
    "../cli/index.js",
  );
  const out = join(dir, "measure");
  mkdirSync(out);
  const stress = Array.from({ length: STRESS }, () => spawnGroup("node", ["-e", "for(;;);"], { stdio: "ignore" }));
  console.log(`measure-spare: ${PAIRS} pairs, ${cpus().length} CPUs (${cpus()[0]?.model}), stress ${STRESS}`);
  try {
    for (let pair = 0; pair < PAIRS; pair++) {
      const page = pages[pair % pages.length] as LighthousePage;
      const url = new URL(page.path, base).href;
      const order = Math.floor(pair / pages.length) % 2 === 0 ? [false, true] : [true, false];
      for (const off of order) {
        const path = join(out, `${pair}-${off}`);
        const settings = {
          chromeFlags: `${off ? chromeFlags : chromeFlags.replace(SPARE, "")} --headless=new`,
          configPath: LIGHTHOUSE_CONFIG,
          enableErrorReporting: false,
        };
        writeFileSync(`${path}.flags.json`, JSON.stringify(settings));
        const proc = spawnGroup(
          "node",
          [
            cli,
            url,
            "--output=json",
            `--output-path=${path}.json`,
            "--save-assets",
            `--cli-flags-path=${path}.flags.json`,
          ],
          { cwd: out, env: lhciEnv(process.env, chrome), stdio: "ignore" },
        );
        setActive(proc);
        const exit = await proc.exited;
        const row: Record<string, unknown> = { page: page.path, pair, off, exit, stress: STRESS };
        try {
          const lhr = JSON.parse(readFileSync(`${path}.json`, "utf8")) as { runtimeError?: { code: string } };
          const trace = JSON.parse(readFileSync(`${path}-0.trace.json`, "utf8")) as { traceEvents: TraceEvent[] };
          row.error = lhr.runtimeError?.code ?? null;
          Object.assign(row, margin(trace.traceEvents, url));
          if (lhr.runtimeError === undefined) {
            const run = readRun(lhr, true);
            row.performance = run.performance;
            row.performanceWithoutBlocking = run.performanceWithoutBlocking;
            row.serverResponse = run.serverResponse;
          }
        } catch (error) {
          row.unread = (error as { code?: string }).code ?? "result not readable";
        }
        console.log(`measure-spare ${JSON.stringify(row)}`);
        for (const file of [".json", ".flags.json", "-0.trace.json", "-0.devtoolslog.json"]) {
          rmSync(`${path}${file}`, { force: true });
        }
      }
    }
  } finally {
    for (const proc of stress) await proc.settle(1000);
  }
}
