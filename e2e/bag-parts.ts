import { DRAWINGS } from "../apps/web/src/drawings.ts";

/**
 * Every drawn bag dealt into `count` tests, so one test does not walk the whole catalogue and grow with it until it
 * passes its time limit. Each part's title is in `e2e/once.json`, so a missing part fails
 * `packages/checks/test/e2e-once.test.ts`, which also checks that the parts hold every bag exactly once.
 */
export function bagParts(count: number) {
  const bags = Object.entries(DRAWINGS);
  return Array.from({ length: count }, (_, n) => {
    return { name: `part ${n + 1} of ${count}`, bags: bags.filter((_, i) => i % count === n) };
  });
}
