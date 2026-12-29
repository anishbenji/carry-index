/** The most bags one test takes. On a busy laptop 34 pages took up to 28 s of the 30 s limit. */
const MOST = 25;

/** Shares `all` out among as many tests as it needs, so new bags add a test and never make one longer. */
export function inParts<T>(all: readonly T[]): { name: string; items: T[] }[] {
  // At least one part, so a test that finds nothing to open still runs, and fails.
  const count = Math.max(1, Math.ceil(all.length / MOST));
  return Array.from({ length: count }, (_, part) => ({
    name: `(part ${part + 1} of ${count})`,
    items: all.filter((_, i) => i % count === part),
  }));
}
