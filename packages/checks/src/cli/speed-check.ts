import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { cpus } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";

// Bootstrap-only constants so crash and watchdog handlers work before any project module loads.
const DEFAULT_WATCHDOG_MS = 8 * 60 * 1000;
const REF_BLINK_MS = 24.01;
const REF_JS_MS = 16.72;

function sanitizeLine(message: string): string {
  // Strip C0/C1 control characters and newlines before printing or annotating.
  let out = "";
  for (let i = 0; i < message.length; i++) {
    const code = message.charCodeAt(i);
    if (code === 10 || code === 13) out += " ";
    else if (code >= 32 && code !== 127 && (code < 128 || code > 159)) out += message[i];
  }
  return out;
}

function emitWarning(message: string): void {
  const clean = sanitizeLine(message);
  console.log(process.env.GITHUB_ACTIONS === "true" ? `::warning::${clean}` : `warning: ${clean}`);
}

function writeJsonFile(filePath: string, data: unknown): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseRawFlag(args: readonly string[], flag: string): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === flag) return args[i + 1];
    if (a?.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
  }
  return undefined;
}

function gitRev(rev: string): string | null {
  try {
    const out = execFileSync("git", ["rev-parse", "--verify", rev], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return /^[0-9a-f]{40}$/.test(out) ? out : null;
  } catch {
    return null;
  }
}

function resolveBaseSha(envBase: string | undefined): string | null {
  // On GitHub pull_request checkouts (fetch-depth: 2), HEAD is the merge commit and HEAD^1 is the exact base commit.
  const parent = gitRev("HEAD^1");
  if (parent) return parent;
  const trimmed = envBase?.trim() ?? "";
  return /^[0-9a-f]{40}$/.test(trimmed) ? trimmed : null;
}

const rawArgs = process.argv.slice(2);
const warnOnly = rawArgs.includes("--warn-only");
let artifactOut = parseRawFlag(rawArgs, "--artifact-out");

const runId = parsePositiveInt(process.env.SPEED_CHECK_RUN_ID || process.env.GITHUB_RUN_ID);
const attempt = parsePositiveInt(process.env.SPEED_CHECK_RUN_ATTEMPT || process.env.GITHUB_RUN_ATTEMPT);
const checkedOutSha = gitRev("HEAD") ?? "local";
const headSha = (process.env.SPEED_CHECK_HEAD_SHA || process.env.GITHUB_SHA || checkedOutSha).trim();
const baseSha = resolveBaseSha(process.env.SPEED_CHECK_BASE_SHA);
const event = (process.env.SPEED_CHECK_EVENT || process.env.GITHUB_EVENT_NAME || "local").trim();
const prNumber = parsePositiveInt(process.env.SPEED_CHECK_PR);
function detectBootstrapCloud(): "AWS" | "Azure" | "Other" | "Local" {
  if (process.platform !== "linux") return "Local";
  const parts: string[] = [];
  for (const file of [
    "/sys/class/dmi/id/sys_vendor",
    "/sys/class/dmi/id/product_name",
    "/sys/class/dmi/id/bios_vendor",
  ]) {
    try {
      parts.push(readFileSync(file, "utf8").trim());
    } catch {
      // Ignore unavailable sysfs files.
    }
  }
  const text = parts.join(" ");
  if (/amazon|ec2|aws/i.test(text)) return "AWS";
  if (/microsoft|azure|hyper-v/i.test(text)) return "Azure";
  return "Other";
}

function detectBootstrapCpu(): string {
  if (process.platform === "linux") {
    try {
      const m = /^model name\s*:\s*(.+)$/m.exec(readFileSync("/proc/cpuinfo", "utf8"));
      if (m?.[1]) return m[1].trim();
    } catch {
      // Fall back to os.cpus().
    }
  }
  return cpus()[0]?.model.trim() || "unknown";
}

let knownCloud: "AWS" | "Azure" | "Other" | "Local" = detectBootstrapCloud();
let knownCpuModel = detectBootstrapCpu();
let knownCalibration: { calBlinkMs: number; calJsMs: number } | null = null;
let knownReplacedLoads: Array<{ path: string; round: number }> = [];

const activeChildren: Array<{ interrupt: () => void }> = [];
let finalized = false;

function writeFallbackErrorArtifact(target: string | undefined, errMsg: string): void {
  if (!target) return;
  try {
    const calBlinkMs = knownCalibration?.calBlinkMs ?? null;
    const calJsMs = knownCalibration?.calJsMs ?? null;
    const blinkDiffPct =
      calBlinkMs === null ? null : Number((((calBlinkMs - REF_BLINK_MS) / REF_BLINK_MS) * 100).toFixed(2));
    const jsDiffPct = calJsMs === null ? null : Number((((calJsMs - REF_JS_MS) / REF_JS_MS) * 100).toFixed(2));
    writeJsonFile(target, {
      version: 2,
      recordedAt: new Date().toISOString(),
      runId,
      attempt,
      headSha,
      checkedOutSha,
      baseSha,
      event,
      prNumber,
      cloud: knownCloud,
      cpuModel: knownCpuModel,
      refBlinkMs: REF_BLINK_MS,
      refJsMs: REF_JS_MS,
      calBlinkMs,
      calJsMs,
      blinkDiffPct,
      jsDiffPct,
      ok: false,
      pages: [],
      replacedLoads: [...knownReplacedLoads],
      errors: [sanitizeLine(errMsg)],
      lighthouse: null,
      siteSnapshot: null,
    });
  } catch (writeErr) {
    emitWarning(
      `speed-check (shadow): failed to write artifact: ${writeErr instanceof Error ? writeErr.message : String(writeErr)}`,
    );
  }
}

function exitWarnOnFatal(kind: "crash" | "timeout", err: unknown): never {
  if (finalized) process.exit(0);
  finalized = true;
  const msg = err instanceof Error ? err.message : String(err);
  emitWarning(`speed-check (shadow) ${kind}: ${msg}`);
  writeFallbackErrorArtifact(artifactOut, `${kind}: ${msg}`);
  for (const child of activeChildren) {
    try {
      child.interrupt();
    } catch {
      // Best-effort cleanup before exit.
    }
  }
  process.exit(0);
}

let watchdog: ReturnType<typeof setTimeout> | undefined;
if (warnOnly) {
  process.on("uncaughtException", (err) => exitWarnOnFatal("crash", err));
  process.on("unhandledRejection", (err) => exitWarnOnFatal("crash", err));
  const rawTimeout = parsePositiveInt(process.env.SPEED_CHECK_TIMEOUT_MS);
  const timeoutMs = rawTimeout ?? DEFAULT_WATCHDOG_MS;
  watchdog = setTimeout(() => exitWarnOnFatal("timeout", `exceeded ${timeoutMs} ms watchdog`), timeoutMs);
  watchdog.unref();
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

let server: { interrupt: () => void; settle: (ms: number) => Promise<boolean> } | undefined;

try {
  const { values } = parseArgs({
    args: rawArgs,
    options: {
      "base-url": { type: "string" },
      pages: { type: "string" },
      "json-out": { type: "string" },
      "artifact-out": { type: "string" },
      "warn-only": { type: "boolean", default: false },
      "with-lighthouse": { type: "boolean", default: false },
    },
  });
  artifactOut = values["artifact-out"] ?? artifactOut;

  // Dynamic imports run AFTER crash and watchdog handlers are installed.
  const [
    { REPO_ROOT },
    { answersOk, waitForOk },
    { spawnGroup },
    { buildShadowArtifact, detectProcessorModel, runOneRunLighthouse },
    { serializeSiteSnapshot, siteSnapshot },
    { detectRunnerCloud, formatCalibrationSummary, resolveSelectedPages, runSpeedCheck },
  ] = await Promise.all([
    import("./root.ts"),
    import("../lighthouse.ts"),
    import("../process-group.ts"),
    import("../shadow.ts"),
    import("../site-fingerprint.ts"),
    import("../speed-check.ts"),
  ]);

  const cloud = detectRunnerCloud();
  const cpuModel = detectProcessorModel();
  knownCloud = cloud;
  knownCpuModel = cpuModel;
  const selectedPages = resolveSelectedPages(values.pages);
  const siteDir = join(REPO_ROOT, "apps", "web", "dist", "client");

  let baseUrl = values["base-url"];
  if (!baseUrl) {
    const port = await freePort();
    baseUrl = `http://127.0.0.1:${port}`;
    const proc = spawnGroup("bun", [join(REPO_ROOT, "e2e", "serve.ts"), String(port)], {
      cwd: REPO_ROOT,
      stdio: ["ignore", "ignore", "pipe"],
    });
    server = proc;
    activeChildren.push(proc);
    const ready = await waitForOk(`${baseUrl}/`, 30, {
      now: Date.now,
      probe: (target, timeoutMs) => answersOk(target, AbortSignal.timeout(timeoutMs)),
      sleep: (ms) => Bun.sleep(ms),
      check: () => {},
    });
    if (!ready) throw new Error("speed-check: local server did not become ready within 30 s");
  }

  const result = await runSpeedCheck({
    baseUrl,
    pages: selectedPages,
    onProgress: (p) => {
      knownCalibration = { calBlinkMs: p.calBlinkMs, calJsMs: p.calJsMs };
      knownReplacedLoads = p.replacedLoads;
    },
  });
  knownCalibration = { calBlinkMs: result.calBlinkMs, calJsMs: result.calJsMs };
  knownReplacedLoads = result.replacedLoads;

  let headSnapshotObj = null;
  let headSnapshotText: string | null = null;
  let lighthouseSummary = null;
  if (values["with-lighthouse"]) {
    const snap = await siteSnapshot(siteDir);
    if (snap.ok) {
      headSnapshotObj = snap.snapshot;
      headSnapshotText = serializeSiteSnapshot(snap.snapshot);
    }
    try {
      lighthouseSummary = await runOneRunLighthouse({
        repoRoot: REPO_ROOT,
        baseUrl,
        siteDir,
        pages: selectedPages,
        headSnapshot: headSnapshotObj,
        onSpawn: (proc) => activeChildren.push(proc),
      });
    } catch (lhErr) {
      lighthouseSummary = {
        ok: false,
        pages: [],
        bodyProblems: [],
        error: sanitizeLine(lhErr instanceof Error ? lhErr.message : String(lhErr)),
      };
    }
  }

  if (values["json-out"]) writeJsonFile(values["json-out"], result);
  if (artifactOut) {
    writeJsonFile(
      artifactOut,
      buildShadowArtifact({
        runId,
        attempt,
        headSha,
        checkedOutSha,
        baseSha,
        event,
        prNumber,
        cloud,
        cpuModel,
        result,
        errors: [],
        lighthouse: lighthouseSummary,
        siteSnapshot: headSnapshotText,
      }),
    );
  }

  const summary = formatCalibrationSummary(result.cloud, result.calBlinkMs, result.calJsMs);
  console.log(summary.line);
  if (summary.warning) emitWarning(summary.warning);
  if (result.replacedLoads.length > 0) {
    const desc = result.replacedLoads.map((l) => `${l.path} (round ${l.round})`).join(", ");
    console.log(`speed-check: replaced ${result.replacedLoads.length} missing-LCP load(s): ${desc}`);
  }

  for (const r of result.pages) {
    const status = r.failures.length === 0 ? "PASS" : `FAIL (${r.failures.join("; ")})`;
    console.log(
      `  ${r.page.path.padEnd(36)} scaledLcp=${r.scaledLcpMs}ms/<${r.lcpLimitMs}ms scaledTbt=${r.scaledTbtMs}ms wall=${r.wallLcpMs}ms idle=${r.idleWaitMs}ms controls=${r.controlsMatchedLoads}/${r.totalLoads} ${status}`,
    );
  }

  if (lighthouseSummary) {
    if (lighthouseSummary.error) {
      emitWarning(`speed-check (shadow) 1-run lighthouse error: ${lighthouseSummary.error}`);
    } else {
      for (const lp of lighthouseSummary.pages) {
        const st = lp.failures.length === 0 ? "PASS" : `FAIL (${lp.failures.join("; ")})`;
        console.log(
          `  lh1 ${lp.path.padEnd(32)} perf=${lp.performance} a11y=${lp.accessibility} bp=${lp.bestPractices} seo=${lp.seo} cls=${lp.cls} ttfb=${lp.serverResponseMs}ms ${st}`,
        );
      }
      if (!lighthouseSummary.ok) {
        const lhFails = [
          ...lighthouseSummary.bodyProblems,
          ...lighthouseSummary.pages.flatMap((p) => p.failures.map((f) => `${p.path}: ${f}`)),
        ].join(" | ");
        emitWarning(`speed-check (shadow) 1-run lighthouse non-timing failure: ${lhFails}`);
      }
    }
  }

  const anyFail = !result.ok || (lighthouseSummary !== null && !lighthouseSummary.ok);
  if (anyFail) {
    if (!result.ok) {
      const summaryFailures = result.pages
        .filter((p) => p.failures.length > 0)
        .map((p) => `${p.page.path}: ${p.failures.join("; ")}`)
        .join(" | ");
      if (warnOnly) emitWarning(`speed-check (shadow) limit missed: ${summaryFailures}`);
    }
    if (!warnOnly) process.exitCode = 1;
  }
} catch (error) {
  const msg = error instanceof Error ? error.message : String(error);
  if (warnOnly) {
    emitWarning(`speed-check (shadow) error: ${msg}`);
    writeFallbackErrorArtifact(artifactOut, msg);
    process.exitCode = 0;
  } else {
    console.error(msg);
    process.exitCode = msg.includes("unknown page") || msg.includes("page list is empty") ? 2 : 1;
  }
} finally {
  if (watchdog) clearTimeout(watchdog);
  if (server) {
    server.interrupt();
    await server.settle(3000);
  }
}
