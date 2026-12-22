import { DRAWINGS } from "../apps/web/src/drawings.ts";

/**
 * Every drawn bag dealt into `count` tests, so one test does not walk the whole catalogue and grow with it until it
 * passes its time limit. Each part names its bags in an annotation: `packages/checks/test/e2e-once.test.ts` reads those
 * from Playwright's own list and fails unless a test's parts hold every bag exactly once.
 */
export function bagParts(count: number) {
  const bags = Object.entries(DRAWINGS);
  return Array.from({ length: count }, (_, n) => {
    const own = bags.filter((_, i) => i % count === n);
    return {
      name: `part ${n + 1} of ${count}`,
      bags: own,
      annotation: { type: "bags", description: own.map(([slug]) => slug).join(" ") },
    };
  });
}
