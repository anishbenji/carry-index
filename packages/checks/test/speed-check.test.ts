import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ShadowRunArtifact, TraceEvent } from "../src/speed-check.ts";
import {
  analyzeTrace,
  assertNavigationResponse,
  buildShadowArtifact,
  detectProcessorModel,
  detectRunnerCloud,
  evaluateAwsDrift,
  evaluateSpeedPage,
  formatCalibrationSummary,
  resolveSelectedPages,
  runSpeedCheck,
  SPEED_CHECK_CONSTANTS,
  summarizeShadowRuns,
} from "../src/speed-check.ts";

const PID = 1;
const TID = 1;
const URL = "http://127.0.0.1:8828/backpacks";

function ev(
  name: string,
  ph: string,
  tsMs: number,
  durMs?: number,
  tdurMs?: number,
  data?: Record<string, unknown>,
): TraceEvent {
  return {
    name,
    ph,
    ts: tsMs * 1000,
    ...(durMs !== undefined ? { dur: durMs * 1000 } : {}),
    ...(tdurMs !== undefined ? { tdur: tdurMs * 1000 } : {}),
    pid: PID,
    tid: TID,
    ...(data ? { args: { data } } : {}),
  };
}

describe("speed-check trace analysis and evaluation", () => {
  it("splits Blink and JS tdur and preserves parallel TimerInstall->TimerFire wait", () => {
    const trace: TraceEvent[] = [
      ev("navigationStart", "R", 0, undefined, undefined, { documentLoaderURL: URL }),
      ev("ResourceSendRequest", "I", 1, undefined, undefined, { requestId: "1", url: URL }),
      ev("ResourceReceiveResponse", "I", 2, undefined, undefined, { requestId: "1" }),
      ev("RunTask", "X", 3, 20, 15),
      ev("EvaluateScript", "X", 8, 6, 5, { url: "http://127.0.0.1:8828/assets/listing-controls-abc12345.js" }),
      ev("TimerInstall", "I", 10, undefined, undefined, { timerId: 7, timeout: 150 }),
      ev("RunTask", "X", 25, 95, 80),
      ev("Commit", "X", 110, 5, 5),
      ev("RunTask", "X", 160, 15, 12),
      ev("TimerFire", "X", 160, 2, 2, { timerId: 7 }),
      ev("largestContentfulPaint::Candidate", "R", 175),
    ];
    const r = analyzeTrace(trace, URL);
    expect(r.preLcpBlinkMs).toBeCloseTo(102, 0);
    expect(r.preLcpJsMs).toBeCloseTo(5, 0);
    expect(r.maxTimerWaitMs).toBeCloseTo(150, 0);
    expect(r.controlsMatched).toBe(true);

    const page = { name: "backpacks", path: "/backpacks", lead: "text" as const, listing: true };
    const evaluated = evaluateSpeedPage(
      page,
      [{ ...r, blockingCount: 0, preloadFonts: 0, fontBlockRules: 0 }],
      SPEED_CHECK_CONSTANTS.refBlinkMs * 2,
      SPEED_CHECK_CONSTANTS.refJsMs * 2,
    );
    expect(evaluated.scaledLcpMs).toBe(150);
    expect(evaluated.failures.some((f) => f.includes("scaled LCP-TTFB=150 ms"))).toBe(true);
  });

  it("enforces text (85 ms) vs image (300 ms) limits, 4x sum-TBT, and zero-variance invariants", () => {
    const base = {
      wallLcpAfterTtfbMs: 70,
      idleWaitMs: 5,
      preLcpBlinkMs: 50,
      preLcpJsMs: 2,
      totalBlinkMs: 55,
      totalJsMs: 20,
      maxTimerWaitMs: 0,
      forcedReflowPrePaint: 0,
      controlsMatched: true,
      postFcpTasks: [
        { blinkMs: 0, jsMs: 20 },
        { blinkMs: 0, jsMs: 20 },
      ],
      blockingCount: 0,
      preloadFonts: 0,
      fontBlockRules: 0,
    };
    const imgRes = evaluateSpeedPage(
      { name: "photo bag", path: "/bags/example", lead: "image", listing: false },
      [{ ...base, preLcpBlinkMs: 120, postFcpTasks: [] }],
      SPEED_CHECK_CONSTANTS.refBlinkMs,
      SPEED_CHECK_CONSTANTS.refJsMs,
    );
    expect(imgRes.lcpLimitMs).toBe(300);
    expect(imgRes.failures).toEqual([]);

    const tbtRes = evaluateSpeedPage(
      { name: "backpacks", path: "/backpacks", lead: "text", listing: true },
      [base],
      SPEED_CHECK_CONSTANTS.refBlinkMs,
      SPEED_CHECK_CONSTANTS.refJsMs,
    );
    expect(tbtRes.scaledTbtMs).toBe(60);
    expect(tbtRes.failures.some((f) => f.includes("scaled TBT=60 ms"))).toBe(true);

    const missingControls = evaluateSpeedPage(
      { name: "backpacks", path: "/backpacks", lead: "text", listing: true },
      [{ ...base, postFcpTasks: [], controlsMatched: false }],
      SPEED_CHECK_CONSTANTS.refBlinkMs,
      SPEED_CHECK_CONSTANTS.refJsMs,
    );
    expect(missingControls.controlsMatched).toBe(false);
    expect(missingControls.failures).toContain("controls script did not match filename pattern");

    const optionalControls = evaluateSpeedPage(
      { name: "backpacks", path: "/backpacks", lead: "text", listing: true },
      [{ ...base, postFcpTasks: [], controlsMatched: false }],
      SPEED_CHECK_CONSTANTS.refBlinkMs,
      SPEED_CHECK_CONSTANTS.refJsMs,
      false,
    );
    expect(optionalControls.failures).toEqual([]);
  });

  it("fails when largest contentful paint is missing on a measured page", () => {
    const noPaintTrace: TraceEvent[] = [
      ev("navigationStart", "R", 0, undefined, undefined, { documentLoaderURL: URL }),
      ev("ResourceSendRequest", "I", 1, undefined, undefined, { requestId: "1", url: URL }),
      ev("ResourceReceiveResponse", "I", 2, undefined, undefined, { requestId: "1" }),
      ev("Commit", "X", 5, 2, 2),
      ev("firstContentfulPaint", "R", 8),
    ];
    expect(() => analyzeTrace(noPaintTrace, URL)).toThrow(/largest contentful paint/i);
    // Calibration page loads do not require LCP (only totalBlinkMs/totalJsMs).
    expect(() => analyzeTrace(noPaintTrace, URL, false)).not.toThrow();
  });

  it("fails on non-200 HTTP status, missing response, or unexpected redirect", () => {
    expect(() => assertNavigationResponse(URL, URL, undefined, false)).toThrow(/no HTTP response/i);
    expect(() => assertNavigationResponse(URL, URL, 404, false)).toThrow(/HTTP 404/);
    expect(() => assertNavigationResponse(URL, URL, 500, false)).toThrow(/HTTP 500/);
    expect(() => assertNavigationResponse(URL, URL, 200, true)).toThrow(/redirect/i);
    expect(() => assertNavigationResponse(URL, "http://127.0.0.1:8828/other", 200, false)).toThrow(/redirect/i);
    expect(() => assertNavigationResponse(URL, URL, 200, false)).not.toThrow();
  });

  it("rejects empty page lists and unknown page names", async () => {
    expect(() => resolveSelectedPages("")).toThrow(/empty/i);
    expect(() => resolveSelectedPages(" , ")).toThrow(/empty/i);
    expect(() => resolveSelectedPages("/does-not-exist")).toThrow(/unknown page/i);
    expect(resolveSelectedPages("/backpacks,/uhmwpe-backpacks").map((p) => p.path)).toEqual([
      "/backpacks",
      "/uhmwpe-backpacks",
    ]);
    await expect(runSpeedCheck({ baseUrl: "http://127.0.0.1:1", pages: [] })).rejects.toThrow(/empty/i);
  });

  it("detects cloud, prints reference figures and drift, and avoids noisy 5% per-run AWS alarms", () => {
    expect(detectRunnerCloud("Amazon EC2 m8id.xlarge")).toBe("AWS");
    expect(detectRunnerCloud("Microsoft Corporation Virtual Machine")).toBe("Azure");
    expect(detectRunnerCloud("")).toBe("Other");

    // 22.10 vs 24.01 (-8.0%) occurred in 3/11 healthy AWS runs in gh-50: must NOT trigger a single-run warning.
    const healthy = formatCalibrationSummary("AWS", 22.1, 16.89);
    expect(healthy.line).toContain("cloud=AWS");
    expect(healthy.line).toContain("ref 24.01");
    expect(healthy.line).toContain("ref 16.72");
    expect(healthy.line).toContain("-8.0%");
    expect(healthy.warning).toBeUndefined();

    // Severe single-run AWS shift (>12%) triggers an immediate warning.
    const severe = formatCalibrationSummary("AWS", 20.5, 16.72);
    expect(severe.warning).toMatch(/drift/i);

    // Multi-run AWS median drift (>5% over >=10 AWS runs) triggers the steady drift warning.
    const gh50AwsHealthy = [22.75, 23.27, 24.57, 23.4, 24.2, 22.1, 25.04, 23.08, 22.46, 23.68, 24.01].map((b) => ({
      calBlinkMs: b,
      calJsMs: 16.51,
    }));
    expect(evaluateAwsDrift(gh50AwsHealthy)).toBeUndefined();

    const drifted10 = Array.from({ length: 10 }, () => ({ calBlinkMs: 26.0, calJsMs: 16.72 }));
    expect(evaluateAwsDrift(drifted10)).toMatch(/median drift/i);
  });

  it("parses processor model strings and builds shadow run artifacts", () => {
    expect(detectProcessorModel("processor\t: 0\nmodel name\t: AMD EPYC 9R14 Processor\n")).toBe(
      "AMD EPYC 9R14 Processor",
    );
    expect(detectProcessorModel("no model line here")).not.toBe("");

    const page = evaluateSpeedPage(
      { name: "backpacks", path: "/backpacks", lead: "text", listing: true },
      [
        {
          wallLcpAfterTtfbMs: 30,
          idleWaitMs: 4,
          preLcpBlinkMs: 18,
          preLcpJsMs: 2,
          totalBlinkMs: 22,
          totalJsMs: 10,
          maxTimerWaitMs: 0,
          forcedReflowPrePaint: 0,
          controlsMatched: true,
          postFcpTasks: [],
          blockingCount: 0,
          preloadFonts: 0,
          fontBlockRules: 0,
        },
      ],
      SPEED_CHECK_CONSTANTS.refBlinkMs,
      SPEED_CHECK_CONSTANTS.refJsMs,
    );

    const artifact = buildShadowArtifact({
      commit: "abc1234",
      event: "pull_request",
      prNumber: 150,
      cloud: "AWS",
      cpuModel: "AMD EPYC 9R14 Processor",
      recordedAt: "2026-12-13T10:00:00.000Z",
      result: {
        ok: true,
        cloud: "AWS",
        cpuModel: "AMD EPYC 9R14 Processor",
        calBlinkMs: 24.5,
        calJsMs: 16.5,
        calSamples: [{ blinkMs: 24.5, jsMs: 16.5 }],
        pages: [page],
      },
    });

    expect(artifact.version).toBe(1);
    expect(artifact.prNumber).toBe(150);
    expect(artifact.calBlinkMs).toBe(24.5);
    expect(artifact.calJsMs).toBe(16.5);
    expect(artifact.refBlinkMs).toBe(24.01);
    expect(artifact.refJsMs).toBe(16.72);
    expect(artifact.blinkDiffPct).toBe(2.04);
    expect(artifact.jsDiffPct).toBe(-1.32);
    expect(artifact.pages).toHaveLength(1);
    expect(artifact.errors).toEqual([]);
  });

  it("summarizes shadow runs against switch-over marks and calls evaluateAwsDrift", () => {
    const mkRun = (
      i: number,
      cloud: "AWS" | "Azure",
      blinkMs: number,
      jsMs: number,
      opts?: { prNumber?: number | null; pageFailure?: string; error?: string },
    ): ShadowRunArtifact => ({
      version: 1,
      recordedAt: "2026-12-13T10:00:00.000Z",
      commit: `sha${i}`,
      event: opts?.prNumber === null ? "push" : "pull_request",
      prNumber: opts?.prNumber === undefined ? i + 1 : opts.prNumber,
      cloud,
      cpuModel: "AMD EPYC 9R14 Processor",
      refBlinkMs: SPEED_CHECK_CONSTANTS.refBlinkMs,
      refJsMs: SPEED_CHECK_CONSTANTS.refJsMs,
      calBlinkMs: opts?.error ? null : blinkMs,
      calJsMs: opts?.error ? null : jsMs,
      blinkDiffPct: opts?.error ? null : Number((((blinkMs - 24.01) / 24.01) * 100).toFixed(2)),
      jsDiffPct: opts?.error ? null : Number((((jsMs - 16.72) / 16.72) * 100).toFixed(2)),
      ok: !opts?.pageFailure && !opts?.error,
      pages: opts?.error
        ? []
        : [
            {
              page: { name: "backpacks", path: "/backpacks", lead: "text", listing: true },
              scaledLcpMs: 20,
              lcpLimitMs: 85,
              scaledTbtMs: 0,
              wallLcpMs: 20,
              idleWaitMs: 4,
              preLcpBlinkMs: 14,
              preLcpJsMs: 2,
              maxTimerWaitMs: 0,
              forcedReflowPrePaint: 0,
              blockingCount: 0,
              preloadFonts: 0,
              fontBlockRules: 0,
              controlsMatched: true,
              failures: opts?.pageFailure ? [opts.pageFailure] : [],
            },
          ],
      errors: opts?.error ? [opts.error] : [],
    });

    const readyRuns: ShadowRunArtifact[] = [
      ...Array.from({ length: 10 }, (_, i) => mkRun(i, "AWS", 24.1, 16.7)),
      ...Array.from({ length: 15 }, (_, i) => mkRun(i + 10, "Azure", 29.0, 21.0)),
    ];
    const ready = summarizeShadowRuns(readyRuns);
    expect(ready.distinctPrs).toBe(25);
    expect(ready.awsRuns).toBe(10);
    expect(ready.runsWithPageFailures).toBe(0);
    expect(ready.measurementErrors).toBe(0);
    expect(ready.awsDriftWarning).toBeUndefined();
    expect(ready.readyForPr2).toBe(true);

    const driftedRuns: ShadowRunArtifact[] = [
      ...Array.from({ length: 10 }, (_, i) => mkRun(i, "AWS", 26.2, 16.7)),
      ...Array.from({ length: 15 }, (_, i) => mkRun(i + 10, "Azure", 29.0, 21.0)),
    ];
    const drifted = summarizeShadowRuns(driftedRuns);
    expect(drifted.awsDriftWarning).toMatch(/median drift/i);
    expect(drifted.readyForPr2).toBe(false);

    const errored = summarizeShadowRuns([
      ...readyRuns,
      mkRun(99, "AWS", 24.0, 16.7, { prNumber: null, error: "HTTP 500" }),
    ]);
    expect(errored.measurementErrors).toBe(1);
    expect(errored.readyForPr2).toBe(false);
  });

  it("exits 0 with a warning and shadow artifact in --warn-only mode on measurement error or crash", () => {
    const dir = mkdtempSync(join(tmpdir(), "speed-check-warn-"));
    const cli = join(import.meta.dirname, "../src/cli/speed-check.ts");
    const baseEnv = { ...process.env, GITHUB_ACTIONS: "" };
    try {
      const errArtifact = join(dir, "err.json");
      const errProc = spawnSync(
        "bun",
        [cli, "--warn-only", "--pages", "/does-not-exist", "--artifact-out", errArtifact],
        {
          env: { ...baseEnv, SPEED_CHECK_SHA: "deadbeef", SPEED_CHECK_PR: "42", SPEED_CHECK_EVENT: "pull_request" },
          encoding: "utf8",
        },
      );
      expect(errProc.status).toBe(0);
      expect(errProc.stdout).toContain("warning:");
      const parsedErr = JSON.parse(readFileSync(errArtifact, "utf8")) as ShadowRunArtifact;
      expect(parsedErr.ok).toBe(false);
      expect(parsedErr.prNumber).toBe(42);
      expect(parsedErr.errors.length).toBeGreaterThan(0);

      const crashArtifact = join(dir, "crash.json");
      const crashProc = spawnSync(
        "bun",
        [cli, "--warn-only", "--base-url", "http://127.0.0.1:1", "--artifact-out", crashArtifact],
        {
          env: {
            ...baseEnv,
            CHROME_PATH: "/nonexistent/chrome-binary-for-test",
            SPEED_CHECK_SHA: "cafebabe",
            SPEED_CHECK_EVENT: "push",
          },
          encoding: "utf8",
        },
      );
      expect(crashProc.status).toBe(0);
      expect(crashProc.stdout).toContain("warning:");
      const parsedCrash = JSON.parse(readFileSync(crashArtifact, "utf8")) as ShadowRunArtifact;
      expect(parsedCrash.ok).toBe(false);
      expect(parsedCrash.errors.length).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
