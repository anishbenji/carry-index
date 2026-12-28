import { describe, expect, it } from "vitest";
import type { TraceEvent } from "../src/speed-check.ts";
import { analyzeTrace, evaluateSpeedPage, resultLines } from "../src/speed-check.ts";
import { diagnosticLines, loadDiagnostics } from "../src/speed-diagnostics.ts";

const URL = "http://127.0.0.1:8828/backpacks";
const FONT = "http://127.0.0.1:8828/assets/archivo-abc12345.woff2";
const page = { name: "backpacks", path: "/backpacks", lead: "text" as const, listing: true };

const ev = (name: string, ms: number, durMs?: number, data?: Record<string, unknown>): TraceEvent => ({
  name,
  ph: durMs === undefined ? "I" : "X",
  ts: ms * 1000,
  ...(durMs === undefined ? {} : { dur: durMs * 1000 }),
  pid: 1,
  tid: 1,
  ...(data ? { args: { data } } : {}),
});

const START = [
  ev("navigationStart", 0, undefined, { documentLoaderURL: URL }),
  ev("ResourceSendRequest", 1, undefined, { requestId: "1", url: URL }),
  ev("ResourceReceiveResponse", 10, undefined, { requestId: "1" }),
];
const FONT_EVENTS = [
  ev("ResourceSendRequest", 20, undefined, { requestId: "2", url: FONT }),
  ev("ResourceFinish", 41, undefined, { requestId: "2" }),
];
const PAINT = ev("largestContentfulPaint::Candidate", 80);
const LOAD = [
  ...START,
  ...FONT_EVENTS,
  ev("RunTask", 25, 22),
  ev("ThreadControllerImpl::RunTask", 25.5, 21),
  ev("UpdateLayoutTree", 26, 6),
  ev("Layout", 32, 15),
  ev("RunTask", 50, 13),
  ev("Layout", 52, 9.26),
  ev("RunTask", 64, 5),
  ev("Layout", 65, 0.4),
  PAINT,
  ev("RunTask", 90, 30),
  ev("UpdateLayoutTree", 91, 2),
  ev("Layout", 95, 20),
];

describe("loadDiagnostics", () => {
  it("counts layouts and styles up to the paint, the font's response end and each long task once", () => {
    expect(loadDiagnostics(LOAD, URL)).toEqual({
      layouts: {
        count: 3,
        ms: 24.7,
        longest: [
          [22, 15],
          [42, 9.3],
          [55, 0.4],
        ],
      },
      styles: { count: 1, ms: 6 },
      fontResponseEndMs: 31,
      longTasks: {
        count: 3,
        longest: [
          [15, 22],
          [40, 13],
          [80, 30],
        ],
      },
    });
  });

  it("keeps the longest four layouts and three tasks, in order of start", () => {
    const many = Array.from({ length: 9 }, (_, i) => [
      ev("RunTask", 20 + i * 50, 20 + i),
      ev("Layout", 21 + i * 50, 1 + i),
    ]);
    const read = loadDiagnostics([...START, ...many.flat(), ev("largestContentfulPaint::Candidate", 900)], URL);
    expect(read?.layouts?.count).toBe(9);
    expect(read?.layouts?.longest.map(([, ms]) => ms)).toEqual([6, 7, 8, 9]);
    expect(read?.longTasks.count).toBe(9);
    expect(read?.longTasks.longest.map(([, ms]) => ms)).toEqual([26, 27, 28]);
  });

  it("ignores another thread's and another page's work", () => {
    const other = { ...ev("Layout", 33, 40), tid: 2 };
    expect(loadDiagnostics([...LOAD, other, { ...other, tid: 1, pid: 2 }], URL)).toEqual(loadDiagnostics(LOAD, URL));
  });

  it("says null for what the trace lacks", () => {
    const without = (...gone: TraceEvent[]) =>
      loadDiagnostics(
        LOAD.filter((e) => !gone.includes(e)),
        URL,
      );
    expect(without(...FONT_EVENTS)?.fontResponseEndMs).toBeNull();
    expect(without(FONT_EVENTS[1] as TraceEvent)?.fontResponseEndMs).toBeNull();
    expect(without(PAINT)).toMatchObject({ layouts: null, styles: null, longTasks: { count: 3 } });
    expect(without(START[0] as TraceEvent)).toBeNull();
    expect(without(START[2] as TraceEvent)).toBeNull();
    expect(loadDiagnostics([], URL)).toBeNull();
  });

  it("never throws on events of another shape", () => {
    const odd = [null, {}, { name: 1 }, { name: "Layout", args: null }, { ...ev("Layout", 30), ph: "X" }];
    for (const event of odd) {
      expect(() => loadDiagnostics([...LOAD, event] as unknown as TraceEvent[], URL)).not.toThrow();
    }
  });
});

describe("diagnosticLines", () => {
  const readings = [
    { order: 1, diagnostics: loadDiagnostics(LOAD, URL) },
    { order: 15, diagnostics: null },
    { order: 29 },
  ];

  it("prints one line a page, and null for a load with nothing to read", () => {
    expect(diagnosticLines([{ path: "/backpacks", readings }])).toEqual([
      "speed-check: more on each load, for the log only, ms from the first byte: order,layoutsBeforePaint,layoutMs,longestLayouts[start,ms],stylesBeforePaint,styleMs,fontResponseEnd,tasksOver12.5ms,longestTasks[start,ms]",
      "speed-check: more /backpacks [[1,3,24.7,[[22,15],[42,9.3],[55,0.4]],1,6,31,3,[[15,22],[40,13],[80,30]]],[15,null],[29,null]]",
    ]);
  });

  it("changes neither the verdict nor the lines printed before it", () => {
    const dom = { blockingCount: 0, preloadFonts: 0, fontBlockRules: 0 };
    const judge = (extra: object) => {
      const loads = [1, 2, 3].map((order) => ({ ...analyzeTrace(LOAD, URL), ...dom, order, ...extra }));
      const verdict = evaluateSpeedPage(page, loads, 10, 10);
      const lines = resultLines({
        ok: false,
        cloud: "AWS",
        calBlinkMs: 10,
        calJsMs: 10,
        calSamples: [],
        pages: [verdict],
        replacedLoads: [],
        recoveredLoads: [],
        loads: [{ path: page.path, readings: loads }],
      });
      return { verdict, lines };
    };
    const plain = judge({});
    expect(plain.verdict.failures).not.toEqual([]);
    expect(judge({ diagnostics: loadDiagnostics(LOAD, URL) })).toEqual(plain);
    expect(judge({ diagnostics: null })).toEqual(plain);
  });
});
