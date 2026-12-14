/** Slow-4G drawing arrival model on a fixed scroll clock (600 px/s, 150 ms RTT, 200,000 B/s). */
export interface DrawingTiming {
  src: string;
  requestStep: number | null;
  requestOrder: number | null;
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
 * Computes when each drawing finishes downloading over one shared slow-4G connection in request order, and compares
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

  const arrivals: DrawingArrival[] = [];
  const late: DrawingArrival[] = [];

  const queued = drawings
    .filter((item) => !item.decodedAtLoad && item.requestStep !== null)
    .sort((a, b) => {
      const stepDiff = (a.requestStep ?? 0) - (b.requestStep ?? 0);
      return stepDiff !== 0 ? stepDiff : (a.requestOrder ?? 0) - (b.requestOrder ?? 0);
    });

  const arrivalBySrc = new Map<string, number>();
  let pipeFreeAt = 0;
  for (const item of queued) {
    const requestTime = (item.requestStep ?? 0) * stepSeconds;
    const earliestBody = requestTime + latencySeconds + (item.responseDelaySeconds ?? 0);
    const bodyStart = Math.max(pipeFreeAt, earliestBody);
    const arrivalSeconds = bodyStart + item.encodedBytes / bytesPerSecond;
    pipeFreeAt = arrivalSeconds;
    arrivalBySrc.set(item.src, arrivalSeconds);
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
