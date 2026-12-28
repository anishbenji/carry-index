import type { TraceEvent } from "./speed-check.ts";

/** Some spans of a load: how many, their ms in all, and the longest as [start, length], in order of start. */
interface Spans {
  count: number;
  ms: number;
  longest: [startMs: number, ms: number][];
}

/** What a load's trace says about its layouts, font and long tasks, for the log only: no verdict reads it. */
export interface LoadDiagnostics {
  layouts: Spans;
  styles: Spans;
  /** When the page's font had arrived, which is not when it was used. Null when the trace does not say. */
  fontResponseEndMs: number | null;
  longTasks: Spans;
}

/** At the 4x slowdown the blocking-time budget assumes, a task this long takes 50 ms. */
const LONG_TASK_MS = 12.5;

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const dataOf = (event: TraceEvent, key: string): unknown => field(field(event.args, "data"), key);
const toMs = (us: number): number => Number((us / 1000).toFixed(1));

/** Reads what `analyzeTrace` has already picked out of a trace, on its clock. Never throws: null when it cannot. */
export function loadDiagnostics(trace: {
  events: readonly TraceEvent[];
  /** The main thread's finished events, and its tasks without those inside another. */
  complete: readonly TraceEvent[];
  topTasks: readonly TraceEvent[];
  firstByteTs: number;
  paintTs: number;
  /** The page's own frame, when known. */
  frame: string | undefined;
}): LoadDiagnostics | null {
  try {
    const { events, firstByteTs, paintTs } = trace;
    const inPage = (frame: unknown) => trace.frame === undefined || frame === undefined || frame === trace.frame;
    const spans = (list: readonly TraceEvent[], keep: number, atLeastMs = 0): Spans => {
      const kept = list.flatMap(({ ts, dur = Number.NaN }) =>
        ts >= firstByteTs && dur >= atLeastMs * 1000 && Number.isFinite(ts + dur) ? [{ ts, dur }] : [],
      );
      const longest = [...kept].sort((a, b) => b.dur - a.dur).slice(0, keep);
      return {
        count: kept.length,
        ms: toMs(kept.reduce((sum, { dur }) => sum + dur, 0)),
        longest: longest.sort((a, b) => a.ts - b.ts).map(({ ts, dur }) => [toMs(ts - firstByteTs), toMs(dur)]),
      };
    };
    const beforePaint = (name: string) =>
      trace.complete.filter(
        (e) => e.name === name && e.ts < paintTs && inPage(field(field(e.args, "beginData"), "frame")),
      );

    const fonts = new Set<unknown>();
    let fontResponseEndMs: number | null = null;
    for (const e of events) {
      const id = dataOf(e, "requestId");
      if (typeof id !== "string") continue;
      if (
        e.name === "ResourceSendRequest" &&
        String(dataOf(e, "url")).endsWith(".woff2") &&
        inPage(dataOf(e, "frame"))
      ) {
        fonts.add(id);
      }
      // In seconds on the trace's clock; the event's own time is only when the page was told.
      const end = Number(dataOf(e, "finishTime")) * 1_000_000;
      const finished = e.name === "ResourceFinish" && fonts.has(id) && dataOf(e, "didFail") !== true;
      if (finished && end >= firstByteTs && Number.isFinite(end)) fontResponseEndMs ??= toMs(end - firstByteTs);
    }
    return {
      layouts: spans(beforePaint("Layout"), 4),
      styles: spans(beforePaint("UpdateLayoutTree"), 0),
      fontResponseEndMs,
      longTasks: spans(trace.topTasks, 3, LONG_TASK_MS),
    };
  } catch {
    return null;
  }
}

/** One line a page, with a row for each load; `null` stands for what its trace did not have. */
export function diagnosticLines(
  loads: readonly {
    path: string;
    readings: readonly { order: number; diagnostics?: LoadDiagnostics | null }[];
  }[],
): string[] {
  return [
    `speed-check: more on each load, for the log only, elapsed ms from the first byte; layouts and styles are whole spans that started before the paint, tasks are whole: order,layouts,layoutMs,longestLayouts[start,ms],styles,styleMs,fontResponseEnd,tasksOf${LONG_TASK_MS}msOrMore,longestTasks[start,ms]`,
    ...loads.map(({ path, readings }) => {
      const rows = readings.map(({ order, diagnostics: d }) => {
        if (!d) return [order, null];
        const { layouts, styles, fontResponseEndMs: font, longTasks: tasks } = d;
        return [
          order,
          layouts.count,
          layouts.ms,
          layouts.longest,
          styles.count,
          styles.ms,
          font,
          tasks.count,
          tasks.longest,
        ];
      });
      return `speed-check: more ${path} ${JSON.stringify(rows)}`;
    }),
  ];
}

/** Prints lines for the log only: an error in making them costs those lines, never the check's result. */
export function printDiagnostics(lines: () => readonly string[]): void {
  try {
    for (const line of lines()) console.log(line);
  } catch {
    console.log("diagnostics: the extra lines could not be made");
  }
}
