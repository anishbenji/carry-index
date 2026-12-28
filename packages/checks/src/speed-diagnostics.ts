import type { TraceEvent } from "./speed-check.ts";

/** A main-thread span: its start, in ms from the first byte, and its length in ms. */
type Span = readonly [startMs: number, ms: number];

/** What a load's trace says about its layouts, font and long tasks, for the log only: no verdict reads it. */
export interface LoadDiagnostics {
  /** Layouts that started before the largest paint; null when the trace has no such paint. */
  layouts: { count: number; ms: number; longest: Span[] } | null;
  /** Style passes that started before the largest paint; null when the trace has no such paint. */
  styles: { count: number; ms: number } | null;
  /** When the first font's response ended. The font may be applied later, or not at all. Null when the trace lacks it. */
  fontResponseEndMs: number | null;
  /** The longest tasks of at least `LONG_TASK_MS`, before or after the paint. */
  longTasks: { count: number; longest: Span[] };
}

/** At the 4x slowdown the blocking-time budget assumes, a task this long takes 50 ms. */
const LONG_TASK_MS = 12.5;
const LAYOUTS_PRINTED = 4;
const TASKS_PRINTED = 3;

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;
const dataOf = (event: TraceEvent, key: string): unknown => field(field(event.args, "data"), key);
const rounded = (ms: number): number => Number(ms.toFixed(1));

/**
 * Reads a finished trace the speed check has already judged. It never throws: null means the trace has no start mark or
 * no first byte to count from.
 */
export function loadDiagnostics(events: readonly TraceEvent[], navUrl: string): LoadDiagnostics | null {
  try {
    const start = events.find((e) => e.name === "navigationStart" && dataOf(e, "documentLoaderURL") === navUrl);
    const request = events.find((e) => e.name === "ResourceSendRequest" && dataOf(e, "url") === navUrl);
    const requestId = request && dataOf(request, "requestId");
    const firstByte = events.find(
      (e) => e.name === "ResourceReceiveResponse" && requestId !== undefined && dataOf(e, "requestId") === requestId,
    );
    if (!start || !firstByte) return null;

    const main = events.filter((e) => e.pid === start.pid && e.tid === start.tid && e.ts >= firstByte.ts);
    const spans = (...names: string[]): Span[] =>
      main
        .filter((e) => names.includes(e.name) && e.ph === "X" && Number.isFinite(e.dur))
        .map((e) => [(e.ts - firstByte.ts) / 1000, (e.dur ?? 0) / 1000] as const);
    const longest = (list: readonly Span[], count: number): Span[] =>
      [...list]
        .sort((a, b) => b[1] - a[1])
        .slice(0, count)
        .sort((a, b) => a[0] - b[0])
        .map(([at, ms]) => [rounded(at), rounded(ms)]);

    const paint = main.findLast((e) => e.name === "largestContentfulPaint::Candidate");
    const beforePaint = (name: string): Span[] | null =>
      paint ? spans(name).filter(([at]) => at < (paint.ts - firstByte.ts) / 1000) : null;
    const total = (list: readonly Span[]) => ({
      count: list.length,
      ms: rounded(list.reduce((sum, [, ms]) => sum + ms, 0)),
    });
    const layouts = beforePaint("Layout");
    const styles = beforePaint("UpdateLayoutTree");

    const fonts = new Set(
      events
        .filter((e) => e.name === "ResourceSendRequest" && /\.woff2(?:$|\?)/.test(String(dataOf(e, "url"))))
        .map((e) => dataOf(e, "requestId")),
    );
    const fontEnd = events.find((e) => e.name === "ResourceFinish" && fonts.has(dataOf(e, "requestId")));

    // A trace can hold each task twice, one inside the other under its two names.
    const tasks: Span[] = [];
    let end = Number.NEGATIVE_INFINITY;
    for (const [at, ms] of spans("RunTask", "ThreadControllerImpl::RunTask").sort(
      (a, b) => a[0] - b[0] || b[1] - a[1],
    )) {
      if (at < end) continue;
      end = at + ms;
      if (ms >= LONG_TASK_MS) tasks.push([at, ms]);
    }

    return {
      layouts: layouts && { ...total(layouts), longest: longest(layouts, LAYOUTS_PRINTED) },
      styles: styles && total(styles),
      fontResponseEndMs: fontEnd ? rounded((fontEnd.ts - firstByte.ts) / 1000) : null,
      longTasks: { count: tasks.length, longest: longest(tasks, TASKS_PRINTED) },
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
    `speed-check: more on each load, for the log only, ms from the first byte: order,layoutsBeforePaint,layoutMs,longestLayouts[start,ms],stylesBeforePaint,styleMs,fontResponseEnd,tasksOver${LONG_TASK_MS}ms,longestTasks[start,ms]`,
    ...loads.map(({ path, readings }) => {
      const rows = readings.map(({ order, diagnostics: d }) =>
        d
          ? [
              order,
              d.layouts?.count ?? null,
              d.layouts?.ms ?? null,
              d.layouts?.longest ?? null,
              d.styles?.count ?? null,
              d.styles?.ms ?? null,
              d.fontResponseEndMs,
              d.longTasks.count,
              d.longTasks.longest,
            ]
          : [order, null],
      );
      return `speed-check: more ${path} ${JSON.stringify(rows)}`;
    }),
  ];
}
