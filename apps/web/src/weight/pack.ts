import type { WeightChart } from "@cj/schema";
import { GRAMS_PER_POUND } from "../scripts/units.ts";

/**
 * The interactive chart's download: the bags in columns, with what the rest gives back left out. The build checks that
 * `unpackChart` returns exactly what went in.
 */
export interface PackedChart {
  /** Makers, each bag's maker and its name. */
  a: string[];
  b: number[];
  n: string[];
  /** One digit a bag: its class. Then how many versions it has. */
  c: string;
  k: number[];
  /** Per version, bag by bag: litres, grams and one digit for the fabric. */
  l: number[];
  g: number[];
  f: string;
  /** By bag, a slug or a short name that does not follow from its name, and by version a weight in pounds that does not
   *  follow from its grams. */
  s: Record<string, string>;
  h: Record<string, string>;
  p: Record<string, string>;
  /** Per version, its name, on a list of one fabric. */
  v?: string[];
  phone: WeightChart["phone"];
  wide: WeightChart["wide"];
}

export const slugOf = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const poundsText = (grams: number) => `${(grams / GRAMS_PER_POUND).toFixed(2)}\u202flb`;

export function unpackChart({ a, b, n, c, k, l, g, f, s, h, p, v: names, phone, wide }: PackedChart): WeightChart {
  let v = 0;
  const models = n.map((name, i): WeightChart["models"][number] => {
    const full = `${a[b[i] as number]} ${name}`;
    return [
      s[i] ?? slugOf(full),
      full,
      h[i] ?? name,
      Number(c[i]),
      Array.from({ length: k[i] as number }, () => {
        const grams = g[v] as number;
        const [litres, fabric, pounds, name] = [l[v] as number, Number(f[v]), p[v] ?? poundsText(grams), names?.[v]];
        v++;
        return name === undefined ? [litres, grams, fabric, pounds] : [litres, grams, fabric, pounds, name];
      }),
    ];
  });
  return { models, phone, wide };
}
