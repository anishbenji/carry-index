import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { writeFallbackErrorArtifact } from "../src/cli/speed-check.ts";
import { pagesToMeasure } from "../src/lighthouse.ts";
import type { ShadowRunArtifact } from "../src/shadow.ts";
import type { TraceEvent } from "../src/speed-check.ts";
import {
  analyzeTrace,
  assertNavigationResponse,
  detectRunnerCloud,
  evaluateAwsDrift,
  evaluateSpeedPage,
  formatCalibrationSummary,
  MissingLcpError,
  measureWithSingleLcpRetry,
  resolveSelectedPages,
  resultLines,
  runSpeedCheck,
  SPEED_CHECK_CONSTANTS,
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

  it("enforces text (85 ms) vs image (300 ms) limits, 4x sum-TBT, zero-variance invariants, and 3/3 controls", () => {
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
    expect(missingControls.controlsMatchedLoads).toBe(0);
    expect(missingControls.totalLoads).toBe(1);
    expect(missingControls.failures.some((f) => f.includes("controls script did not match filename pattern"))).toBe(
      true,
    );

    const partialControls = evaluateSpeedPage(
      { name: "backpacks", path: "/backpacks", lead: "text", listing: true },
      [
        { ...base, postFcpTasks: [], controlsMatched: true },
        { ...base, postFcpTasks: [], controlsMatched: false },
        { ...base, postFcpTasks: [], controlsMatched: false },
      ],
      SPEED_CHECK_CONSTANTS.refBlinkMs,
      SPEED_CHECK_CONSTANTS.refJsMs,
    );
    expect(partialControls.controlsMatched).toBe(false);
    expect(partialControls.controlsMatchedLoads).toBe(1);
    expect(partialControls.totalLoads).toBe(3);
    expect(partialControls.failures.some((f) => f.includes("matched 1/3 loads"))).toBe(true);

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
    expect(() => analyzeTrace(noPaintTrace, URL)).toThrow(MissingLcpError);
    expect(() => analyzeTrace(noPaintTrace, URL, false)).not.toThrow();
  });

  describe("when the trace has no start mark for the page itself", () => {
    const inProcess = (pid: number, e: TraceEvent): TraceEvent => ({ ...e, pid, tid: pid });
    const loadEvent = (tsMs: number, frame: string) =>
      inProcess(2, { ...ev("loadEventStart", "R", tsMs), args: { frame } });
    const blankMark = { documentLoaderURL: "", isLoadingMainFrame: true };
    const pageEvents = [
      ev("ResourceSendRequest", "I", 1010, undefined, undefined, { requestId: "1", url: URL }),
      ev("ResourceReceiveResponse", "I", 1020, undefined, undefined, { requestId: "1" }),
      ev("RunTask", "X", 1030, 40, 40),
      { ...ev("firstContentfulPaint", "R", 1100), args: { frame: "page" } },
      ev("largestContentfulPaint::Candidate", "R", 1100),
    ].map((e) => inProcess(2, e));
    const missedMark: TraceEvent[] = [
      inProcess(1, ev("navigationStart", "R", 999, undefined, undefined, blankMark)),
      inProcess(2, ev("navigationStart", "R", 1040, undefined, undefined, blankMark)),
      loadEvent(1045, "blank"),
      loadEvent(1080, "page"),
      ...pageEvents,
    ];
    const pageTimes = { mainFrameId: "page", loadEventStartMs: 80, fcpMs: 100, responseStartMs: 18 };

    it("works the start out from the page's load event and reads the same as with the mark", () => {
      const ownMark = inProcess(2, ev("navigationStart", "R", 1000, undefined, undefined, { documentLoaderURL: URL }));
      const withMark = analyzeTrace([ownMark, ...missedMark], URL, true, pageTimes);
      expect(withMark.startRecoveredFrom).toBeNull();
      expect(withMark.wallLcpAfterTtfbMs).toBe(80);
      expect(withMark.preLcpBlinkMs).toBe(40);
      expect(analyzeTrace(missedMark, URL, true, pageTimes)).toEqual({ ...withMark, startRecoveredFrom: "load event" });
    });

    it("takes the first byte from the page when the trace lost the response too", () => {
      const noResponse = missedMark.filter((e) => !e.name.startsWith("Resource"));
      expect(analyzeTrace(noResponse, URL, true, pageTimes).wallLcpAfterTtfbMs).toBe(82);
    });

    it("falls back to the first paint when the trace lost the page's load event too", () => {
      const noPageLoad = missedMark.filter((e) => e.name !== "loadEventStart" || e.args?.frame !== "page");
      const r = analyzeTrace(noPageLoad, URL, true, pageTimes);
      expect(r).toEqual({ ...analyzeTrace(missedMark, URL, true, pageTimes), startRecoveredFrom: "first paint" });
      expect(() => analyzeTrace(noPageLoad, URL, false, pageTimes)).toThrow(/start mark/);
    });

    it("recovers a calibration load, whose trace ends before any paint", () => {
      const noPaint = missedMark.filter((e) => !/ContentfulPaint/.test(e.name));
      const r = analyzeTrace(noPaint, URL, false, pageTimes);
      expect(r.startRecoveredFrom).toBe("load event");
      expect(r.totalBlinkMs).toBe(40);
    });

    it("fails naming the start mark, never using another document's, when neither anchor can give the start", () => {
      const read = (events: TraceEvent[], loadEventStartMs: number) => () =>
        analyzeTrace(events, URL, true, { ...pageTimes, loadEventStartMs, fcpMs: 0 });
      const noPageLoad = missedMark.filter((e) => e.name !== "loadEventStart" || e.args?.frame !== "page");
      expect(read(noPageLoad, 80)).toThrow(/start mark/);
      expect(read(noPageLoad, 80)).toThrow(MissingLcpError);
      expect(read([...missedMark, loadEvent(1090, "page")], 80)).toThrow(/start mark/);
      expect(read(missedMark, 0)).toThrow(/start mark/);
    });
  });

  describe("the figures saved for each load", () => {
    const CONTROLS = "http://127.0.0.1:8828/assets/listing-controls-abc12345.js";
    /** The first byte is at 2 ms and the first commit ends at 45 ms; times below are the trace's own. */
    const load = (controlsMs: number | null, paintMs: number): TraceEvent[] =>
      [
        ev("navigationStart", "R", 0, undefined, undefined, { documentLoaderURL: URL }),
        ev("ResourceSendRequest", "I", 1, undefined, undefined, { requestId: "1", url: URL }),
        ev("ResourceReceiveResponse", "I", 2, undefined, undefined, { requestId: "1" }),
        ev("RunTask", "X", 5, 20, 16),
        ev("EvaluateScript", "X", 10, 4, 3, { url: URL }),
        ev("RunTask", "X", 40, 5, 5),
        ev("Commit", "X", 40, 5, 5),
        ...(controlsMs === null
          ? []
          : [
              ev("RunTask", "X", controlsMs - 1, 9, 8),
              ev("v8.evaluateModule", "X", controlsMs, 6, 5, { url: CONTROLS }),
            ]),
        ev("RunTask", "X", 60, 8, 8),
        ev("FunctionCall", "X", 62, 2, 2, { url: URL }),
        ev("firstContentfulPaint", "R", 70),
        ev("largestContentfulPaint::Candidate", "R", paintMs),
      ].sort((a, b) => a.ts - b.ts);
    const page = { name: "backpacks", path: "/backpacks", lead: "text" as const, listing: true };
    const dom = { blockingCount: 0, preloadFonts: 0, fontBlockRules: 0 };
    // Readings and verdicts recorded from the check as it was before it saved any figures.
    const cases = [
      [
        "the paint 35 ms after the commit: counting stops at the controls",
        load(48, 80),
        {
          idle: 36,
          blink: 18.889,
          js: 3,
          tasks: [
            [2.111, 5],
            [6, 2],
          ],
          scaledLcpMs: 66.6,
          scaledTbtMs: 0,
          failures: [],
        },
      ],
      [
        "the paint just over 35 ms after the commit",
        load(48, 80.001),
        {
          idle: 36.001,
          blink: 27,
          js: 10,
          tasks: [
            [2.111, 5],
            [6, 2],
          ],
          scaledLcpMs: 87.8,
          scaledTbtMs: 0,
          failures: ["scaled LCP-TTFB=87.8 ms (limit <85 ms)"],
        },
      ],
      [
        "the controls before the commit ended",
        load(30, 80),
        {
          idle: 36,
          blink: 27,
          js: 10,
          tasks: [
            [2.111, 5],
            [5, 0],
            [6, 2],
          ],
          scaledLcpMs: 87.8,
          scaledTbtMs: 0,
          failures: ["scaled LCP-TTFB=87.8 ms (limit <85 ms)"],
        },
      ],
      [
        "the controls as the commit ended",
        load(45, 80),
        { idle: 45, blink: 18, js: 3, tasks: [[6, 2]], scaledLcpMs: 74.4, scaledTbtMs: 0, failures: [] },
      ],
      [
        "the controls after the paint",
        load(90, 75),
        { idle: 40, blink: 24, js: 5, tasks: [[3, 5]], scaledLcpMs: 80.6, scaledTbtMs: 0, failures: [] },
      ],
      [
        "no controls script",
        load(null, 80),
        {
          idle: 45,
          blink: 24,
          js: 5,
          tasks: [],
          scaledLcpMs: 85.6,
          scaledTbtMs: 0,
          failures: [
            "scaled LCP-TTFB=85.6 ms (limit <85 ms)",
            "controls script did not match filename pattern (matched 0/1 loads)",
          ],
        },
      ],
    ] as const;

    it.each(cases)("leaves the reading and the verdict as they were: %s", (_name, trace, before) => {
      const r = analyzeTrace(trace, URL);
      const { scaledLcpMs, scaledTbtMs, failures } = evaluateSpeedPage(
        page,
        [{ ...r, ...dom }],
        SPEED_CHECK_CONSTANTS.refBlinkMs / 1.4,
        SPEED_CHECK_CONSTANTS.refJsMs / 1.4,
      );
      const round = (ms: number) => Number(ms.toFixed(3));
      expect({
        idle: round(r.idleWaitMs),
        blink: round(r.preLcpBlinkMs),
        js: round(r.preLcpJsMs),
        tasks: r.postFcpTasks.map((t) => [round(t.blinkMs), round(t.jsMs)]),
        scaledLcpMs,
        scaledTbtMs,
        failures,
      }).toEqual(before);
    });

    it.each([
      ["cut", load(48, 80)],
      ["paint-late", load(48, 80.001)],
      ["controls-before-commit", load(30, 80)],
      ["cut", load(45, 80)],
      ["controls-after-paint", load(90, 75)],
      ["no-controls", load(null, 80)],
      ["paint-late", load(30, 80.001)],
    ] as const)("names how the counting ended: %s", (counting, trace) => {
      expect(analyzeTrace(trace, URL).figures.counting).toBe(counting);
    });

    it("gives the times from the first byte and the work with and without the cut", () => {
      const cut = analyzeTrace(load(48, 80), URL);
      expect(cut.figures).toEqual({
        commitMs: 43,
        controlsMs: 46,
        firstPaintMs: 68,
        paintMs: 78,
        counting: "cut",
        blinkToPaintMs: 27,
        jsToPaintMs: 10,
        blinkFromControlsMs: expect.closeTo(8.111, 3),
        jsFromControlsMs: 7,
        controlsOwnJsMs: 5,
      });
      const full = analyzeTrace(load(48, 80.001), URL);
      expect([full.preLcpBlinkMs, full.preLcpJsMs]).toEqual([full.figures.blinkToPaintMs, full.figures.jsToPaintMs]);
      expect(analyzeTrace(load(null, 80), URL).figures).toMatchObject({
        controlsMs: null,
        blinkFromControlsMs: 0,
        jsFromControlsMs: 0,
        controlsOwnJsMs: 0,
      });
      expect(analyzeTrace(load(90, 75), URL).figures).toMatchObject({
        controlsMs: 88,
        blinkFromControlsMs: 0,
        jsFromControlsMs: 0,
        controlsOwnJsMs: 0,
      });
    });

    it("prints one line a page, before the verdicts, when a page fails", () => {
      const cal = [SPEED_CHECK_CONSTANTS.refBlinkMs / 1.4, SPEED_CHECK_CONSTANTS.refJsMs / 1.4] as const;
      const readings = [load(48, 80), load(48, 80.001), load(30, 80)].map((t, i) => ({
        ...analyzeTrace(t, URL),
        ...dom,
        order: i * 14 + 1,
      }));
      const verdict = evaluateSpeedPage(page, readings, ...cal);
      expect(verdict.failures).toHaveLength(1);
      const lines = resultLines({
        ok: false,
        cloud: "AWS",
        calBlinkMs: cal[0],
        calJsMs: cal[1],
        calSamples: [{ blinkMs: 17.15, jsMs: 11.94 }],
        pages: [verdict],
        loads: [{ path: page.path, readings }],
        replacedLoads: [],
        recoveredLoads: [],
      });
      expect(lines).toEqual([
        "speed-check: calibration samples, layout and script ms: [[17.15,11.94]]",
        "speed-check: figures of each load, ms from the first byte: order,counting,score,commit,controls,firstPaint,paint,idle,timer,layout,script,layoutToPaint,scriptToPaint,layoutFromControls,scriptFromControls,controlsOwn",
        'speed-check: loads /backpacks [[1,"cut",66.64,43,46,68,78,36,0,18.89,3,27,10,8.11,7,5],[15,"paint-late",87.8,43,46,68,78,36,0,27,10,27,10,8.11,7,5],[29,"controls-before-commit",87.8,43,28,68,78,36,0,27,10,27,10,13.11,7,5]]',
        "  /backpacks                           scaledLcp=87.8ms/<85ms scaledTbt=0ms wall=78ms idle=36ms controls=3/3 FAIL (scaled LCP-TTFB=87.8 ms (limit <85 ms))",
      ]);
    });
  });

  it("fails on non-200 HTTP status, missing response, or unexpected redirect", () => {
    expect(() => assertNavigationResponse(URL, URL, undefined, false)).toThrow(/no HTTP response/i);
    expect(() => assertNavigationResponse(URL, URL, 404, false)).toThrow(/HTTP 404/);
    expect(() => assertNavigationResponse(URL, URL, 500, false)).toThrow(/HTTP 500/);
    expect(() => assertNavigationResponse(URL, URL, 200, true)).toThrow(/redirect/i);
    expect(() => assertNavigationResponse(URL, "http://127.0.0.1:8828/other", 200, false)).toThrow(/redirect/i);
    expect(() => assertNavigationResponse(URL, URL, 200, false)).not.toThrow();
  });

  /** Nothing is built here: these pages need no build. */
  const NO_SITE = "/nonexistent";

  it("rejects empty page lists, and finds pages with an address of their own without a build", async () => {
    expect(() => resolveSelectedPages("", NO_SITE)).toThrow(/empty/i);
    expect(() => resolveSelectedPages(" , ", NO_SITE)).toThrow(/empty/i);
    expect(resolveSelectedPages("/backpacks,/backpacks/uhmwpe", NO_SITE).map((p) => p.path)).toEqual([
      "/backpacks",
      "/backpacks/uhmwpe",
    ]);
    await expect(runSpeedCheck({ baseUrl: "http://127.0.0.1:1", pages: [] })).rejects.toThrow(/empty/i);
  });

  it("measures the pages Lighthouse lists for the same build, or those asked for", () => {
    const site = mkdtempSync(join(tmpdir(), "cj-speed-pages-"));
    try {
      expect(() => resolveSelectedPages(undefined, site)).toThrow(/no bag page/);
      const pages = { "bags/pack-a": 1, "bags/pack-b": 2, "fabrics/cloth": 1, "journal/a-post": 1, slings: 1 };
      for (const [path, size] of Object.entries(pages)) {
        mkdirSync(join(site, path, ".."), { recursive: true });
        writeFileSync(join(site, `${path}.html`), "x".repeat(size));
      }
      const all = resolveSelectedPages(undefined, site);
      expect(all).toEqual(pagesToMeasure(false, site));
      for (const path of ["/bags/pack-b", "/fabrics/cloth", "/journal/a-post", "/slings"]) {
        expect(all.map((p) => p.path)).toContain(path);
        expect(resolveSelectedPages(path, site).map((p) => p.path)).toEqual([path]);
      }
      // Asked for by address, a page is measured as it is, with nothing left to settle.
      expect(resolveSelectedPages("/bags/pack-a", site)).toEqual([
        { name: "bag page", path: "/bags/pack-a", lead: "text", listing: false },
      ]);
      expect(() => resolveSelectedPages("/does-not-exist", site)).toThrow(/unknown page/i);
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });

  it("detects cloud, prints reference figures and drift, and avoids noisy 5% per-run AWS alarms", () => {
    expect(detectRunnerCloud("Amazon EC2 m8id.xlarge")).toBe("AWS");
    expect(detectRunnerCloud("Microsoft Corporation Virtual Machine")).toBe("Azure");
    expect(detectRunnerCloud("")).toBe("Other");

    const healthy = formatCalibrationSummary("AWS", 22.1, 16.89, "Intel(R) Xeon(R) 6975P-C");
    expect(healthy.line).toContain("cloud=AWS cpu=Intel(R) Xeon(R) 6975P-C ");
    expect(healthy.line).toContain("ref 24.01");
    expect(healthy.line).toContain("ref 16.72");
    expect(healthy.line).toContain("-8.0%");
    expect(healthy.warning).toBeUndefined();

    const severe = formatCalibrationSummary("AWS", 20.5, 16.72, "Intel(R) Xeon(R) 6975P-C");
    expect(severe.warning).toMatch(/drift/i);

    const gh50AwsHealthy = [22.75, 23.27, 24.57, 23.4, 24.2, 22.1, 25.04, 23.08, 22.46, 23.68, 24.01].map((b) => ({
      calBlinkMs: b,
      calJsMs: 16.51,
    }));
    expect(evaluateAwsDrift(gh50AwsHealthy)).toBeUndefined();

    const drifted10 = Array.from({ length: 10 }, () => ({ calBlinkMs: 26.0, calJsMs: 16.72 }));
    expect(evaluateAwsDrift(drifted10)).toMatch(/median drift/i);
  });

  it("retries a single missing-LCP load once per run, reports replacement before repeating, and fails on a second missing paint", async () => {
    const replaced: Array<{ path: string; round: number }> = [];
    const reported: Array<Array<{ path: string; round: number }>> = [];
    let calls = 0;
    const miss = () => new MissingLcpError("http://127.0.0.1:8828/backpacks/uhmwpe");
    const ok = await measureWithSingleLcpRetry(
      "/backpacks/uhmwpe",
      1,
      replaced,
      async () => (++calls === 1 ? Promise.reject(miss()) : "reading"),
      () => reported.push([...replaced]),
    );
    expect(ok).toBe("reading");
    expect(calls).toBe(2);
    expect(replaced).toEqual([{ path: "/backpacks/uhmwpe", round: 1 }]);
    expect(reported).toEqual([[{ path: "/backpacks/uhmwpe", round: 1 }]]);

    const both: Array<{ path: string; round: number }> = [];
    const beforeFail: Array<Array<{ path: string; round: number }>> = [];
    await expect(
      measureWithSingleLcpRetry(
        "/backpacks/uhmwpe",
        1,
        both,
        () => Promise.reject(miss()),
        () => beforeFail.push([...both]),
      ),
    ).rejects.toThrow(MissingLcpError);
    expect(beforeFail).toEqual([[{ path: "/backpacks/uhmwpe", round: 1 }]]);

    await expect(
      measureWithSingleLcpRetry(
        "/backpacks",
        2,
        replaced,
        () => Promise.reject(miss()),
        () => {},
      ),
    ).rejects.toThrow(MissingLcpError);
    expect(replaced).toHaveLength(1);
    const fresh: Array<{ path: string; round: number }> = [];
    await expect(
      measureWithSingleLcpRetry(
        "/learn",
        1,
        fresh,
        () => Promise.reject(new Error("HTTP 500")),
        () => {},
      ),
    ).rejects.toThrow(/HTTP 500/);
    expect(fresh).toEqual([]);
  });

  it("exits 0 with a warning and v2 shadow artifact in --warn-only mode on measurement error, crash, or watchdog timeout", () => {
    const dir = mkdtempSync(join(tmpdir(), "speed-check-warn-"));
    const cli = join(import.meta.dirname, "../src/cli/speed-check.ts");
    const baseEnv = { ...process.env, GITHUB_ACTIONS: "" };
    try {
      const errArtifact = join(dir, "err.json");
      const errProc = spawnSync(
        "bun",
        [cli, "--warn-only", "--pages", "/does-not-exist", "--artifact-out", errArtifact],
        {
          env: {
            ...baseEnv,
            SPEED_CHECK_HEAD_SHA: "a".repeat(40),
            SPEED_CHECK_PR: "42",
            SPEED_CHECK_EVENT: "pull_request",
          },
          encoding: "utf8",
        },
      );
      expect(errProc.status).toBe(0);
      expect(errProc.stdout).toContain("warning:");
      const parsedErr = JSON.parse(readFileSync(errArtifact, "utf8")) as ShadowRunArtifact;
      expect(parsedErr.version).toBe(2);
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
            SPEED_CHECK_HEAD_SHA: "b".repeat(40),
            SPEED_CHECK_EVENT: "push",
          },
          encoding: "utf8",
        },
      );
      expect(crashProc.status).toBe(0);
      expect(crashProc.stdout).toContain("warning:");
      const parsedCrash = JSON.parse(readFileSync(crashArtifact, "utf8")) as ShadowRunArtifact;
      expect(parsedCrash.version).toBe(2);
      expect(parsedCrash.ok).toBe(false);
      expect(parsedCrash.errors.length).toBeGreaterThan(0);

      const hangArtifact = join(dir, "timeout.json");
      const hungBrowser = join(dir, "hung-browser");
      writeFileSync(hungBrowser, "#!/bin/sh\nexec sleep 10\n", { mode: 0o755 });
      const hangProc = spawnSync(
        "bun",
        [
          cli,
          "--warn-only",
          "--pages",
          "/backpacks",
          "--base-url",
          "http://127.0.0.1:1",
          "--artifact-out",
          hangArtifact,
        ],
        {
          env: {
            ...baseEnv,
            CHROME_PATH: hungBrowser,
            SPEED_CHECK_TIMEOUT_MS: "1200",
            SPEED_CHECK_HEAD_SHA: "c".repeat(40),
            SPEED_CHECK_EVENT: "pull_request",
            SPEED_CHECK_PR: "99",
          },
          encoding: "utf8",
          timeout: 10_000,
        },
      );
      expect(hangProc.status).toBe(0);
      expect(hangProc.stdout).toContain("timeout");
      const parsedHang = JSON.parse(readFileSync(hangArtifact, "utf8")) as ShadowRunArtifact;
      expect(parsedHang.version).toBe(2);
      expect(parsedHang.ok).toBe(false);
      expect(parsedHang.errors.some((e) => e.includes("timeout"))).toBe(true);

      const fallbackPath = join(dir, "fallback.json");
      writeFallbackErrorArtifact(
        fallbackPath,
        {
          runId: 124,
          attempt: 1,
          headSha: "a".repeat(40),
          checkedOutSha: "b".repeat(40),
          baseSha: "c".repeat(40),
          event: "pull_request",
          prNumber: 42,
          cloud: "AWS",
          cpuModel: "Intel Xeon 6975P-C",
          calibration: { calBlinkMs: 24.1, calJsMs: 16.7 },
          replacedLoads: [{ path: "/backpacks/uhmwpe", round: 1 }],
          recoveredLoads: [{ path: "/learn", round: 2, from: "load event" }],
        },
        "no largest contentful paint recorded",
      );
      const fb = JSON.parse(readFileSync(fallbackPath, "utf8")) as ShadowRunArtifact;
      expect({
        ok: fb.ok,
        cloud: fb.cloud,
        b: fb.calBlinkMs,
        j: fb.calJsMs,
        r: fb.replacedLoads,
        s: fb.recoveredLoads,
      }).toEqual({
        ok: false,
        cloud: "AWS",
        b: 24.1,
        j: 16.7,
        r: [{ path: "/backpacks/uhmwpe", round: 1 }],
        s: [{ path: "/learn", round: 2, from: "load event" }],
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
