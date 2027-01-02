/**
 * The lines on the charts of every list but the backpacks, densest first: g/L, and the L/lb line beside it. The two
 * share a row only where each is the other's closest.
 * Each g/L value is about 1.4 times the next, so the lines fan evenly. Whole L/lb cannot do that at the dense end: the
 * step from 1 to 2 L/lb stays wide. A chart draws the values from just past its densest mark to just past its lightest,
 * where the list reaches that far.
 */
export const COMPACT_LINES: readonly (readonly [gramsPerLitre: number | null, litresPerPound: number | null])[] = [
  [1000, null],
  [800, null],
  [560, null],
  [400, 1],
  [280, null],
  [200, 2],
  [140, 3],
  [null, 4],
  [100, 5],
  [70, 7],
  [50, 10],
  [35, 15],
  [25, 20],
  [20, null],
  [15, 30],
  [10, 45],
  [7, 65],
  [5, 90],
];
