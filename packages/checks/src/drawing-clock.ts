/** Slow-4G drawing arrival model on a fixed scroll clock (600 px/s, 150 ms RTT, 200,000 B/s). */
export interface DrawingTiming {
  src: string;
  requestStep: number | null;
  shownStep: number | null;
  encodedBytes: number;
  decodedAtLoad?: boolean;
  responseDelaySeconds?: number;
}

export interface DrawingClockOptions {
  stepPx?: number;
  scrollPxPerSecond?: number;
  latencySeconds?: number;
  bytesPerSecond?: number;
}

export interface DrawingArrival {
  src: string;
  requestStep: number | null;
  shownStep: number | null;
  encodedBytes: number;
  arrivalSeconds: number;
  shownSeconds: number;
  marginSeconds: number;
}

export interface DrawingClockResult {
  arrivals: DrawingArrival[];
  late: DrawingArrival[];
  closest: DrawingArrival | null;
}

export const DRAWING_CLOCK_DEFAULTS = {
  stepPx: 100,
  scrollPxPerSecond: 600,
  latencySeconds: 0.15,
  bytesPerSecond: 200_000,
} as const;

/**
 * Computes when each drawing finishes downloading over one shared slow-4G connection, and compares
 * that arrival time against the fixed-clock scroll step when the drawing first enters the viewport.
 */
export function evaluateDrawingClock(
  drawings: readonly DrawingTiming[],
  options: DrawingClockOptions = {},
): DrawingClockResult {
  const stepPx = options.stepPx ?? DRAWING_CLOCK_DEFAULTS.stepPx;
  const scrollPxPerSecond = options.scrollPxPerSecond ?? DRAWING_CLOCK_DEFAULTS.scrollPxPerSecond;
  const latencySeconds = options.latencySeconds ?? DRAWING_CLOCK_DEFAULTS.latencySeconds;
  const bytesPerSecond = options.bytesPerSecond ?? DRAWING_CLOCK_DEFAULTS.bytesPerSecond;
  const stepSeconds = stepPx / scrollPxPerSecond;

  const unmeasured = drawings.filter((item) => !(Number.isFinite(item.encodedBytes) && item.encodedBytes > 0));
  if (unmeasured.length > 0) throw new Error(`no size recorded for ${unmeasured.map((item) => item.src).join(", ")}`);

  const arrivals: DrawingArrival[] = [];
  const late: DrawingArrival[] = [];

  const waiting = drawings
    .filter((item) => !item.decodedAtLoad && item.requestStep !== null)
    .map((item) => ({
      src: item.src,
      start: (item.requestStep ?? 0) * stepSeconds + latencySeconds + (item.responseDelaySeconds ?? 0),
      left: item.encodedBytes,
    }))
    .sort((a, b) => a.start - b.start);

  // Every open download gets an equal share, so a drawing never counts as arriving early because of its place in a queue.
  const arrivalBySrc = new Map<string, number>();
  let open: typeof waiting = [];
  let now = 0;
  while (open.length > 0 || waiting.length > 0) {
    if (open.length === 0) now = Math.max(now, waiting[0]?.start ?? now);
    while (waiting[0] && waiting[0].start <= now) open.push(...waiting.splice(0, 1));
    const share = bytesPerSecond / open.length;
    const smallest = Math.min(...open.map((item) => item.left));
    const finish = now + smallest / share;
    const joins = waiting[0]?.start ?? Number.POSITIVE_INFINITY;
    const until = Math.min(finish, joins);
    const taken = finish <= joins ? smallest : (until - now) * share;
    now = until;
    for (const item of open) item.left -= taken;
    for (const item of open) if (item.left <= 0) arrivalBySrc.set(item.src, now);
    open = open.filter((item) => item.left > 0);
  }

  let closest: DrawingArrival | null = null;
  for (const item of drawings) {
    const shownSeconds = item.shownStep === null ? Number.NaN : item.shownStep * stepSeconds;
    const arrivalSeconds = item.decodedAtLoad ? 0 : (arrivalBySrc.get(item.src) ?? Number.POSITIVE_INFINITY);
    const marginSeconds =
      item.requestStep === null || item.shownStep === null ? Number.NEGATIVE_INFINITY : shownSeconds - arrivalSeconds;
    const entry: DrawingArrival = {
      src: item.src,
      requestStep: item.requestStep,
      shownStep: item.shownStep,
      encodedBytes: item.encodedBytes,
      arrivalSeconds,
      shownSeconds,
      marginSeconds,
    };
    arrivals.push(entry);
    if (item.requestStep === null || item.shownStep === null || arrivalSeconds > shownSeconds) {
      late.push(entry);
    }
    if (!item.decodedAtLoad && (closest === null || entry.marginSeconds < closest.marginSeconds)) {
      closest = entry;
    }
  }

  return { arrivals, late, closest };
}
