/** The most bags one test takes. On a busy laptop 34 pages took up to 28 s of the 30 s limit. */
const MOST = 25;

/** At least one part, so a test that finds nothing to open still runs, and fails. */
const partsFor = (total: number, most: number): number => Math.max(1, Math.ceil(total / most));

/** Shares `all` out among as many tests as it needs, so new bags add a test and never make one longer. */
export function inParts<T>(all: readonly T[]): { name: string; items: T[] }[] {
  const count = partsFor(all.length, MOST);
  return Array.from({ length: count }, (_, part) => ({
    name: `(part ${part + 1} of ${count})`,
    items: all.filter((_, i) => i % count === part),
  }));
}

/**
 * The same for a walk whose order matters, such as along a chart: each part takes neighbours, from place `from` up to,
 * but not including, `to`. One fewer than the most, so a part that starts on the bag before its own keeps to it too.
 */
export function inRuns(total: number): { name: string; from: number; to: number }[] {
  const count = partsFor(total, MOST - 1);
  return Array.from({ length: count }, (_, part) => ({
    name: `(part ${part + 1} of ${count})`,
    from: Math.floor((total * part) / count),
    to: Math.floor((total * (part + 1)) / count),
  }));
}
