/** How far, as a share of the weight asked for, a drawing's mean line width may be off it. */
export const WEIGHT_TOLERANCE = 0.03;

/**
 * A drawing with about `by` units more on its mean line width, `mean` now: every edge of a line goes out by half of it.
 * Strokes all grow by one factor, which keeps the outline as much heavier than the detail as it was. Lines drawn as
 * filled outlines have no width to multiply, so each gets the same stroke round it, and its points go to the nearest
 * whole unit: `compactDrawing` writes a stroked path's points out in full wherever short steps would drift, which
 * doubles these files. Whole units add up exactly and lie on the build's grid of thirds, which moves a half by a sixth.
 */
export function thicken(svg: string, by: number, mean: number): string {
  const tenth = (units: number) => `${+units.toFixed(1)}`;
  if (/\sstroke-width="/.test(svg))
    return svg.replace(
      /(\sstroke-width=")([^"]*)/g,
      (_, name: string, width: string) => name + tenth((Number(width) * (mean + by)) / mean),
    );
  const outlined = svg.replace(
    /<path\b(?=[^>]*\sfill-rule="evenodd")/g,
    `$& stroke="#111" stroke-width="${tenth(by)}" stroke-linejoin="round"`,
  );
  if (outlined === svg) throw new Error("no strokes and no filled outlines to thicken");
  return outlined.replace(/(\sd=")([^"]*)/g, (_, name: string, d: string) => {
    if (/[^MLQZ\d\s,.-]/.test(d)) throw new Error("a filled outline has path data other than absolute M, L, Q and Z");
    return name + d.replace(/-?(?:\d+\.?\d*|\.\d+)/g, (n) => `${Math.round(Number(n))}`);
  });
}

/**
 * The drawing at a mean line width of `goal` units, or as it is where it has that already, so a second run changes
 * nothing. `measure` gives a drawing's mean line width. Where lines close up on each other the mean grows faster than
 * the lines do, so the width to add is searched for.
 */
export async function atWeight(
  svg: string,
  goal: number,
  measure: (svg: string) => Promise<number>,
): Promise<{ svg: string; before: number; after: number }> {
  const before = await measure(svg);
  if (before >= goal * (1 - WEIGHT_TOLERANCE)) return { svg, before, after: before };
  let [low, high] = [0, 2 * (goal - before)];
  let best = { svg, before, after: before };
  for (let step = 0; step < 8; step++) {
    const by = (low + high) / 2;
    const next = thicken(svg, by, before);
    const after = await measure(next);
    if (Math.abs(after - goal) < Math.abs(best.after - goal)) best = { svg: next, before, after };
    if (after < goal) low = by;
    else high = by;
  }
  if (Math.abs(best.after / goal - 1) > WEIGHT_TOLERANCE)
    throw new Error(`its lines come to ${best.after.toFixed(1)} units, not ${goal}`);
  return best;
}
