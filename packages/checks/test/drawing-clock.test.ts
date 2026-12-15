import { describe, expect, it } from "vitest";
import type { DrawingTiming } from "../src/drawing-clock.ts";
import { evaluateDrawingClock } from "../src/drawing-clock.ts";

const drawing = (over: Partial<DrawingTiming> & Pick<DrawingTiming, "src">): DrawingTiming => ({
  requestStep: 0,
  shownStep: 12,
  encodedBytes: 20_000,
  ...over,
});

describe("evaluateDrawingClock", () => {
  it("passes when every drawing arrives before the step it first shows, ignoring drawings already decoded at load", () => {
    const result = evaluateDrawingClock([
      drawing({
        src: "/drawings/a-front.svg",
        requestStep: 0,
        shownStep: 0,
        encodedBytes: 80_000,
        decodedAtLoad: true,
      }),
      drawing({ src: "/drawings/b-front.svg", requestStep: 0, shownStep: 10, encodedBytes: 30_000 }),
      drawing({ src: "/drawings/b-side.svg", requestStep: 0, shownStep: 10, encodedBytes: 20_000 }),
      drawing({ src: "/drawings/c-front.svg", requestStep: 6, shownStep: 18, encodedBytes: 40_000 }),
    ]);
    expect(result.late).toEqual([]);
    expect(result.closest?.src).toBe("/drawings/b-front.svg");
    expect(result.closest?.marginSeconds).toBeCloseTo(10 / 6 - 0.4, 5);
  });

  it("fails on a late request that arrives after the step it first shows", () => {
    const result = evaluateDrawingClock([
      drawing({ src: "/drawings/late.svg", requestStep: 9, shownStep: 10, encodedBytes: 40_000 }),
    ]);
    expect(result.late).toHaveLength(1);
    expect(result.late[0]?.src).toBe("/drawings/late.svg");
    expect(result.late[0]?.arrivalSeconds).toBeCloseTo(1.85, 5);
    expect(result.late[0]?.shownSeconds).toBeCloseTo(10 / 6, 5);
    expect(result.late[0]?.marginSeconds).toBeLessThan(0);
  });

  it("fails on a slow response even when the request started early", () => {
    const result = evaluateDrawingClock([
      drawing({
        src: "/drawings/stalled.svg",
        requestStep: 0,
        shownStep: 10,
        encodedBytes: 10_000,
        responseDelaySeconds: 1.8,
      }),
    ]);
    expect(result.late).toHaveLength(1);
    expect(result.late[0]?.src).toBe("/drawings/stalled.svg");
    expect(result.late[0]?.arrivalSeconds).toBeCloseTo(2.0, 5);
    expect(result.late[0]?.marginSeconds).toBeCloseTo(10 / 6 - 2.0, 5);
  });

  it("fails when two large cards compete on the shared slow-4G connection even though each would fit alone", () => {
    const result = evaluateDrawingClock([
      drawing({ src: "/drawings/card1.svg", requestStep: 0, shownStep: 10, encodedBytes: 240_000 }),
      drawing({ src: "/drawings/card2.svg", requestStep: 2, shownStep: 12, encodedBytes: 240_000 }),
    ]);
    expect(result.late.map((entry) => entry.src)).toEqual(["/drawings/card1.svg", "/drawings/card2.svg"]);
    expect(result.late[1]?.arrivalSeconds).toBeCloseTo(2.55, 5);
  });

  it("shares the connection equally between drawings downloading at once", () => {
    const result = evaluateDrawingClock([
      drawing({ src: "/drawings/first.svg", shownStep: 2 }),
      drawing({ src: "/drawings/second.svg", shownStep: 12 }),
    ]);
    expect(result.arrivals.map((entry) => entry.arrivalSeconds)).toEqual([
      expect.closeTo(0.35, 5),
      expect.closeTo(0.35, 5),
    ]);
    expect(result.late.map((entry) => entry.src)).toEqual(["/drawings/first.svg"]);
  });

  it("refuses a recording that lacks a drawing's size", () => {
    for (const encodedBytes of [0, Number.NaN]) {
      expect(() => evaluateDrawingClock([drawing({ src: "/drawings/unsized.svg", encodedBytes })])).toThrow(
        "/drawings/unsized.svg",
      );
    }
  });

  it("reports a drawing that was never requested or never shown", () => {
    const result = evaluateDrawingClock([
      drawing({ src: "/drawings/missing-req.svg", requestStep: null, shownStep: 5 }),
      drawing({ src: "/drawings/missing-show.svg", requestStep: 0, shownStep: null }),
    ]);
    expect(result.late.map((entry) => entry.src)).toEqual(["/drawings/missing-req.svg", "/drawings/missing-show.svg"]);
  });
});
