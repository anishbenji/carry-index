/** The most bag pages one test opens. On a laptop 47 took up to 21 s of the 30 s limit, and a busy one is half as slow again. */
const MOST_PAGES = 35;

/** Shares `all` out, at most `most` a test, among as many tests as it needs: new bags add tests, never make one longer. */
export function inParts<T>(all: readonly T[], most = MOST_PAGES): { name: string; items: T[] }[] {
  // At least one part, so a test that finds nothing to open still runs, and fails.
  const count = Math.max(1, Math.ceil(all.length / most));
  return Array.from({ length: count }, (_, part) => ({
    name: `(part ${part + 1} of ${count})`,
    items: all.filter((_, i) => i % count === part),
  }));
}
