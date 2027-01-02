import { expect, it } from "vitest";

// By address, as the browser tests are outside this package's TypeScript project.
const { inRuns } = (await import(new URL("../../../e2e/parts.ts", import.meta.url).href)) as {
  inRuns: (total: number) => { name: string; from: number; to: number }[];
};

it("walks every place once in runs of at most 25, the one before a run included", () => {
  for (let total = 1; total <= 200; total++) {
    const runs = inRuns(total);
    expect(runs.flatMap(({ from, to }) => Array.from({ length: to - from }, (_, i) => from + i))).toEqual(
      Array.from({ length: total }, (_, i) => i),
    );
    for (const { from, to } of runs) {
      expect(to).toBeGreaterThan(from);
      expect(to - Math.max(from - 1, 0)).toBeLessThanOrEqual(25);
    }
  }
});

it("still gives one run, an empty one, for nothing to walk", () => {
  expect(inRuns(0)).toEqual([{ name: "(part 1 of 1)", from: 0, to: 0 }]);
});
