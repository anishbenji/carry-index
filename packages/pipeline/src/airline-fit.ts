import type { Airline } from "../../schema/src/airlines.ts";

type Piece = Airline["co"];
type Allowance = Airline["ckg"];
const descending = (a: number, b: number) => b - a;
const hundredths = (cm: number) => Math.round(cm * 100);

export function limits({ d, l }: Piece) {
  const values = Array.isArray(d)
    ? d
        .map((cm, source) => ({ source, limit: hundredths(cm) }))
        .sort((a, b) => b.limit - a.limit)
        .map((value, index) => ({ ...value, index }))
    : [];
  if (typeof l === "number") values.push({ source: 3, index: 3, limit: hundredths(l) });
  return values;
}

/** Both sides and gaps are in hundredths of a centimetre. A total is an independent fourth test. */
export function size(piece: Piece, sides: readonly number[]) {
  const actual = sides.toSorted(descending);
  actual.push(sides.reduce((a, b) => a + b, 0));
  let worst = { band: piece.d === "inf" || piece.l === "inf" ? 0 : 3, gap: -Infinity, index: -1 };
  for (const { index, limit } of limits(piece)) {
    const gap = (actual[index] as number) - limit;
    // Scale both terms to keep the inclusive boundaries exact.
    const margin = index === 3 ? Math.max(30000, 3 * limit) : Math.max(15000, 5 * limit);
    const band = gap * 100 <= -margin ? 0 : gap * 100 <= margin ? 1 : 2;
    if (worst.index === -1 || band > worst.band || (band === worst.band && gap > worst.gap))
      worst = { band, index, gap };
  }
  return worst;
}

export function weight(piece: Allowance, shared: Allowance, grams: number) {
  const kg = piece ?? shared;
  if (kg === null) return 3;
  if (kg === "inf") return 0;
  return grams < 150 * kg ? 0 : grams <= 250 * kg ? 1 : 2;
}

/** Carry-on size, carry-on weight, personal item size, personal item weight. Band 3 is No data. */
export function counts(airlines: readonly Airline[], sides: readonly number[], grams: number) {
  const bars = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  for (const a of airlines) {
    for (const [i, piece] of [a.co, a.pi].entries()) {
      const held = !a.v || (i === 1 && a.pi.no);
      const bands = [held ? 3 : size(piece, sides).band, held ? 3 : weight(piece.kg, a.ckg, grams)];
      for (const [j, band] of bands.entries()) {
        const bar = bars[2 * i + j] as number[];
        bar[band] = (bar[band] ?? 0) + 1;
      }
    }
  }
  return bars;
}
