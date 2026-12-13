import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { answersOk, waitForOk } from "../lighthouse.ts";
import { spawnGroup } from "../process-group.ts";
import type { SpeedCheckResult } from "../speed-check.ts";
import {
  buildShadowArtifact,
  detectProcessorModel,
  detectRunnerCloud,
  formatCalibrationSummary,
  resolveSelectedPages,
  runSpeedCheck,
} from "../speed-check.ts";
import { REPO_ROOT } from "./root.ts";

function emitWarning(message: string): void {
  const clean = message.replace(/[\r\n]+/g, " ");
  console.log(process.env.GITHUB_ACTIONS === "true" ? `::warning::${clean}` : `warning: ${clean}`);
}

function writeJsonFile(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function parsePrNumber(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

async function freePort(): Promise<number> {
  return await new Promise((resolve, reject) => {
    const s = createServer();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
  });
}

function parseRawArtifactOut(args: readonly string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--artifact-out") return args[i + 1];
    if (a?.startsWith("--artifact-out=")) return a.slice("--artifact-out=".length);
  }
  return undefined;
}

const rawArgs = Bun.argv.slice(2);
const warnOnly = rawArgs.includes("--warn-only");
const rawArtifactOut = parseRawArtifactOut(rawArgs);

const commit = (process.env.SPEED_CHECK_SHA || process.env.GITHUB_SHA || "local").trim();
const event = (process.env.SPEED_CHECK_EVENT || process.env.GITHUB_EVENT_NAME || "local").trim();
const prNumber = parsePrNumber(process.env.SPEED_CHECK_PR);
const cloud = detectRunnerCloud();
const cpuModel = detectProcessorModel();

function saveShadowRecord(
  artifactOut: string | undefined,
  result?: SpeedCheckResult,
  errors?: readonly string[],
): void {
  if (!artifactOut) return;
  try {
    writeJsonFile(artifactOut, buildShadowArtifact({ commit, event, prNumber, cloud, cpuModel, result, errors }));
  } catch (writeErr) {
    emitWarning(
      `speed-check (shadow): failed to write artifact: ${writeErr instanceof Error ? writeErr.message : String(writeErr)}`,
    );
  }
}

let server: ReturnType<typeof spawnGroup> | undefined;
let artifactOut = rawArtifactOut;

if (warnOnly) {
  const onFatal = (err: unknown): void => {
    const msg = err instanceof Error ? err.message : String(err);
    emitWarning(`speed-check (shadow) crash: ${msg}`);
    saveShadowRecord(artifactOut, undefined, [msg]);
    server?.interrupt();
    process.exit(0);
  };
  process.on("uncaughtException", onFatal);
  process.on("unhandledRejection", onFatal);
}
try {
  const { values } = parseArgs({
    args: rawArgs,
    options: {
      "base-url": { type: "string" },
      pages: { type: "string" },
      "json-out": { type: "string" },
      "artifact-out": { type: "string" },
      "warn-only": { type: "boolean", default: false },
    },
  });
  artifactOut = values["artifact-out"] ?? rawArtifactOut;

  const selectedPages = resolveSelectedPages(values.pages);

  let baseUrl = values["base-url"];
  if (!baseUrl) {
    const port = await freePort();
    baseUrl = `http://127.0.0.1:${port}`;
    server = spawnGroup("bun", [join(REPO_ROOT, "e2e", "serve.ts"), String(port)], {
      cwd: REPO_ROOT,
      stdio: ["ignore", "ignore", "pipe"],
    });
    const ready = await waitForOk(`${baseUrl}/`, 30, {
      now: Date.now,
      probe: (target, timeoutMs) => answersOk(target, AbortSignal.timeout(timeoutMs)),
      sleep: (ms) => Bun.sleep(ms),
      check: () => {},
    });
    if (!ready) throw new Error("speed-check: local server did not become ready within 30 s");
  }

  const result = await runSpeedCheck({ baseUrl, pages: selectedPages });
  if (values["json-out"]) writeJsonFile(values["json-out"], result);
  saveShadowRecord(artifactOut, result, []);

  const summary = formatCalibrationSummary(result.cloud, result.calBlinkMs, result.calJsMs);
  console.log(summary.line);
  if (summary.warning) emitWarning(summary.warning);

  for (const r of result.pages) {
    const status = r.failures.length === 0 ? "PASS" : `FAIL (${r.failures.join("; ")})`;
    console.log(
      `  ${r.page.path.padEnd(36)} scaledLcp=${r.scaledLcpMs}ms/<${r.lcpLimitMs}ms scaledTbt=${r.scaledTbtMs}ms wall=${r.wallLcpMs}ms idle=${r.idleWaitMs}ms ${status}`,
    );
  }

  if (!result.ok) {
    const summaryFailures = result.pages
      .filter((p) => p.failures.length > 0)
      .map((p) => `${p.page.path}: ${p.failures.join("; ")}`)
      .join(" | ");
    if (warnOnly) {
      emitWarning(`speed-check (shadow) limit missed: ${summaryFailures}`);
    } else {
      process.exitCode = 1;
    }
  }
} catch (error) {
  const msg = error instanceof Error ? error.message : String(error);
  if (warnOnly) {
    emitWarning(`speed-check (shadow) error: ${msg}`);
    saveShadowRecord(artifactOut, undefined, [msg]);
    process.exitCode = 0;
  } else {
    console.error(msg);
    process.exitCode = msg.includes("unknown page") || msg.includes("page list is empty") ? 2 : 1;
  }
} finally {
  if (server) {
    server.interrupt();
    await server.settle(3000);
  }
}
