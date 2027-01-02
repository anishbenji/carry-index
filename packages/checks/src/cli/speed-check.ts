import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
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
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : args.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1);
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

export interface FallbackState {
  runId: number | null;
  attempt: number | null;
  headSha: string;
  checkedOutSha: string;
  baseSha: string | null;
  event: string;
  prNumber: number | null;
  cloud: "AWS" | "Azure" | "Other" | "Local";
  cpuModel: string;
  calibration: { calBlinkMs: number; calJsMs: number } | null;
  replacedLoads: readonly { path: string; round: number }[];
  recoveredLoads: readonly { path: string; round: number; from: string }[];
}

export function writeFallbackErrorArtifact(target: string | undefined, s: FallbackState, errMsg: string): void {
  if (!target) return;
  try {
    const { calibration, replacedLoads, recoveredLoads, ...meta } = s;
    const calBlinkMs = calibration?.calBlinkMs ?? null;
    const calJsMs = calibration?.calJsMs ?? null;
    const pct = (v: number | null, ref: number) => (v === null ? null : Number((((v - ref) / ref) * 100).toFixed(2)));
    writeJsonFile(target, {
      version: 2,
      recordedAt: new Date().toISOString(),
      ...meta,
      refBlinkMs: REF_BLINK_MS,
      refJsMs: REF_JS_MS,
      calBlinkMs,
      calJsMs,
      blinkDiffPct: pct(calBlinkMs, REF_BLINK_MS),
      jsDiffPct: pct(calJsMs, REF_JS_MS),
      ok: false,
      pages: [],
      replacedLoads: [...replacedLoads],
      recoveredLoads: [...recoveredLoads],
      errors: [sanitizeLine(errMsg)],
      lighthouse: null,
      siteSnapshot: null,
    });
  } catch (e) {
    emitWarning(`speed-check (shadow): failed to write artifact: ${e instanceof Error ? e.message : String(e)}`);
  }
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

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);
  const warnOnly = rawArgs.includes("--warn-only");
  let artifactOut = parseRawFlag(rawArgs, "--artifact-out");

  const checkedOutSha = gitRev("HEAD") ?? "local";
  const state: FallbackState = {
    runId: parsePositiveInt(process.env.SPEED_CHECK_RUN_ID || process.env.GITHUB_RUN_ID),
    attempt: parsePositiveInt(process.env.SPEED_CHECK_RUN_ATTEMPT || process.env.GITHUB_RUN_ATTEMPT),
    headSha: (process.env.SPEED_CHECK_HEAD_SHA || process.env.GITHUB_SHA || checkedOutSha).trim(),
    checkedOutSha,
    baseSha: resolveBaseSha(process.env.SPEED_CHECK_BASE_SHA),
    event: (process.env.SPEED_CHECK_EVENT || process.env.GITHUB_EVENT_NAME || "local").trim(),
    prNumber: parsePositiveInt(process.env.SPEED_CHECK_PR),
    cloud: process.platform === "linux" ? "Other" : "Local",
    cpuModel: cpus()[0]?.model.trim() || "unknown",
    calibration: null,
    replacedLoads: [],
    recoveredLoads: [],
  };

  const activeChildren: Array<{ interrupt: () => void }> = [];
  let finalized = false;

  const exitWarnOnFatal = (kind: "crash" | "timeout", err: unknown): never => {
    if (finalized) process.exit(0);
    finalized = true;
    const msg = err instanceof Error ? err.message : String(err);
    emitWarning(`speed-check (shadow) ${kind}: ${msg}`);
    writeFallbackErrorArtifact(artifactOut, state, `${kind}: ${msg}`);
    for (const child of activeChildren) {
      try {
        child.interrupt();
      } catch {
        // Best-effort cleanup before exit.
      }
    }
    process.exit(0);
  };

  let watchdog: ReturnType<typeof setTimeout> | undefined;
  if (warnOnly) {
    process.on("uncaughtException", (err) => exitWarnOnFatal("crash", err));
    process.on("unhandledRejection", (err) => exitWarnOnFatal("crash", err));
    const timeoutMs = parsePositiveInt(process.env.SPEED_CHECK_TIMEOUT_MS) ?? DEFAULT_WATCHDOG_MS;
    watchdog = setTimeout(() => exitWarnOnFatal("timeout", `exceeded ${timeoutMs} ms watchdog`), timeoutMs);
    watchdog.unref();
  }

  let server: { interrupt: () => void; settle: (ms: number) => Promise<boolean> } | undefined;

  try {
    const { values } = parseArgs({
      args: rawArgs,
      options: {
        "base-url": { type: "string" },
        pages: { type: "string" },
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
      { detectRunnerCloud, formatCalibrationSummary, resolveSelectedPages, resultLines, runSpeedCheck },
      { diagnosticLines, paintLines, printDiagnostics },
      { settlePagesAt },
    ] = await Promise.all([
      import("./root.ts"),
      import("../lighthouse.ts"),
      import("../process-group.ts"),
      import("../shadow.ts"),
      import("../site-fingerprint.ts"),
      import("../speed-check.ts"),
      import("../speed-diagnostics.ts"),
      import("../largest-paint.ts"),
    ]);

    state.cloud = detectRunnerCloud();
    state.cpuModel = detectProcessorModel();
    const siteDir = join(REPO_ROOT, "apps", "web", "dist", "client");
    const listedPages = resolveSelectedPages(values.pages, siteDir);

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

    const { chromium } = await import("@playwright/test");
    const selectedPages = await settlePagesAt(
      baseUrl.replace(/\/$/, ""),
      listedPages,
      process.env.CHROME_PATH?.trim() || chromium.executablePath(),
    );

    const result = await runSpeedCheck({
      baseUrl,
      pages: selectedPages,
      onProgress: (p) => {
        state.calibration = { calBlinkMs: p.calBlinkMs, calJsMs: p.calJsMs };
        state.replacedLoads = p.replacedLoads;
        state.recoveredLoads = p.recoveredLoads;
      },
    });
    state.calibration = { calBlinkMs: result.calBlinkMs, calJsMs: result.calJsMs };
    state.replacedLoads = result.replacedLoads;
    state.recoveredLoads = result.recoveredLoads;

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

    if (artifactOut) {
      writeJsonFile(
        artifactOut,
        buildShadowArtifact({
          ...state,
          result,
          errors: [],
          lighthouse: lighthouseSummary,
          siteSnapshot: headSnapshotText,
        }),
      );
    }

    const summary = formatCalibrationSummary(result.cloud, result.calBlinkMs, result.calJsMs, state.cpuModel);
    console.log(sanitizeLine(summary.line));
    if (summary.warning) emitWarning(summary.warning);
    if (result.replacedLoads.length > 0) {
      const desc = result.replacedLoads.map((l) => `${l.path} (round ${l.round})`).join(", ");
      console.log(`speed-check: replaced ${result.replacedLoads.length} missing-LCP load(s): ${desc}`);
    }
    if (result.recoveredLoads.length > 0) {
      const desc = result.recoveredLoads.map((l) => `${l.path} (round ${l.round}, from its ${l.from})`).join(", ");
      console.log(`speed-check: recovered the start of ${result.recoveredLoads.length} load(s): ${desc}`);
    }

    for (const line of resultLines(result)) console.log(line);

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
    printDiagnostics(() => diagnosticLines(result.loads));
    printDiagnostics(() => paintLines(result.loads));
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (warnOnly) {
      emitWarning(`speed-check (shadow) error: ${msg}`);
      writeFallbackErrorArtifact(artifactOut, state, msg);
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
}

if (import.meta.main) {
  await main();
}
