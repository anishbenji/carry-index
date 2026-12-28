import { describe, expect, it } from "vitest";
import type { PageTimes, TraceEvent } from "../src/speed-check.ts";
import { analyzeTrace } from "../src/speed-check.ts";
import { diagnosticLines } from "../src/speed-diagnostics.ts";

const URL = "http://127.0.0.1:8828/backpacks";
const FONT = "http://127.0.0.1:8828/assets/archivo-abc12345.woff2";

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
  // Finished at 41 ms on the trace's clock; the page was told at 47.
  ev("ResourceFinish", 47, undefined, { requestId: "2", didFail: false, finishTime: 0.041 }),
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

const read = (events: readonly TraceEvent[], pageTimes?: PageTimes) =>
  analyzeTrace(events, URL, true, pageTimes).diagnostics ?? null;

describe("a load's diagnostics", () => {
  it("print as one line a page, with each long task once and null for a load with nothing to read", () => {
    const readings = [{ order: 1, diagnostics: read(LOAD) }, { order: 15, diagnostics: null }, { order: 29 }];
    const [heading, ...lines] = diagnosticLines([{ path: "/backpacks", readings }]);
    expect(heading).toContain("layouts and styles are whole spans that started before the paint");
    expect(lines).toEqual([
      "speed-check: more /backpacks [[1,3,24.7,[[22,15],[42,9.3],[55,0.4]],1,6,31,3,[[15,22],[40,13],[80,30]]],[15,null],[29,null]]",
    ]);
  });

  it("keeps the longest four layouts and three tasks, in order of start", () => {
    const many = Array.from({ length: 9 }, (_, i) => [
      ev("RunTask", 20 + i * 50, 20 + i),
      ev("Layout", 21 + i * 50, 1 + i),
    ]);
    const kept = read([...START, ...many.flat(), ev("largestContentfulPaint::Candidate", 900)]);
    expect(kept?.layouts.count).toBe(9);
    expect(kept?.layouts.longest.map(([, ms]) => ms)).toEqual([6, 7, 8, 9]);
    expect(kept?.longTasks.count).toBe(9);
    expect(kept?.longTasks.longest.map(([, ms]) => ms)).toEqual([26, 27, 28]);
  });

  it("stops at the paint the score uses when a load has two candidates", () => {
    const reading = analyzeTrace([...LOAD, ev("largestContentfulPaint::Candidate", 120)], URL);
    expect(reading.wallLcpAfterTtfbMs).toBe(110);
    expect(reading.diagnostics?.layouts).toMatchObject({ count: 4, ms: 44.7 });
  });

  it("reads the same from a start the check had to recover", () => {
    const load = { ...ev("loadEventStart", 60), args: { frame: "page" } };
    const pageTimes = { mainFrameId: "page", loadEventStartMs: 60, fcpMs: 0, responseStartMs: 10 };
    const recovered = analyzeTrace([...LOAD.slice(1), load], URL, true, pageTimes);
    expect(recovered.startRecoveredFrom).toBe("load event");
    expect(recovered.diagnostics).toEqual(read(LOAD));
  });

  it("ignores another thread's, another page's and another frame's work", () => {
    const other = { ...ev("Layout", 33, 40), tid: 2 };
    const framed = { ...ev("Layout", 33, 40), args: { beginData: { frame: "embed" } } };
    const pageTimes = { mainFrameId: "page", loadEventStartMs: 60, fcpMs: 0, responseStartMs: 10 };
    expect(read([...LOAD, other, { ...other, tid: 1, pid: 2 }, framed], pageTimes)).toEqual(read(LOAD));
  });

  it("skips a failed font response, and says null without a finish time", () => {
    const finish = (requestId: string, data: object) => ev("ResourceFinish", 47, undefined, { requestId, ...data });
    const font = (...events: TraceEvent[]) =>
      read([...LOAD.filter((e) => !FONT_EVENTS.includes(e)), FONT_EVENTS[0] as TraceEvent, ...events])
        ?.fontResponseEndMs;
    const failed = finish("2", { didFail: true, finishTime: 0.03 });
    const retry = ev("ResourceSendRequest", 48, undefined, { requestId: "3", url: FONT });
    expect(font(failed)).toBeNull();
    expect(font(failed, retry, finish("3", { didFail: false, finishTime: 0.06 }))).toBe(50);
    expect(font(finish("2", { didFail: false }))).toBeNull();
    expect(font()).toBeNull();
  });

  it("skips spans whose length is no length", () => {
    const odd = [Number.NaN, Number.POSITIVE_INFINITY, -5].map((ms) => ev("Layout", 34, ms));
    expect(read([...LOAD, ...odd])?.layouts).toEqual(read(LOAD)?.layouts);
  });

  it("is null when reading it throws, and leaves the rest of the reading alone", () => {
    const args = {
      get beginData() {
        throw new Error("broken");
      },
    };
    const broken = LOAD.map((e) => (e.name === "Layout" ? { ...e, args } : e));
    expect(analyzeTrace(broken, URL)).toEqual({ ...analyzeTrace(LOAD, URL), diagnostics: null });
  });
});
