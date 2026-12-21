import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { airlinesSchema } from "../../schema/src/airlines.ts";
import { counts, size, weight } from "../src/airline-fit.ts";

const airlines = airlinesSchema.parse(
  JSON.parse(readFileSync(new URL("./fixtures/airlines-2026-12-19.txt", import.meta.url), "utf8")),
);
it.each([1440, 1390])("CT21 Plus, %i g", (grams) => {
  expect(counts(airlines, [4750, 3400, 2150], grams)).toEqual([
    [123, 62, 12, 1],
    [65, 107, 11, 15],
    [0, 2, 108, 88],
    [29, 23, 26, 120],
  ]);
});
it.each([
  [11155, 0],
  [11500, 1],
  [11845, 1],
  [11846, 2],
] as const)("Peach total %i", (total, band) => {
  const peach = airlines.find((a) => a.n === "Peach");
  if (!peach) throw Error("missing Peach");
  const sides = [total - 6000, 4000, 2000];
  expect(size(peach.co, sides)).toEqual({ band, gap: total - 11500, index: 3 });
  expect(counts([peach], sides, 1440)[0]?.[band]).toBe(1);
});
it("sorts sides, includes zero, applies both margins and takes the worst band before the largest gap", () => {
  const piece = { d: [23, 55, 40] as [number, number, number], l: null, kg: null };
  expect(size(piece, [0, 3800, 5225])).toEqual({ band: 0, index: 1, gap: -200 });
  expect(size(piece, [2450, 4200, 5775])).toEqual({ band: 1, index: 0, gap: 275 });
  expect(size({ ...piece, l: 125 }, [2451, 4200, 5775])).toEqual({ band: 2, index: 2, gap: 151 });
  expect(size({ ...piece, d: "inf" }, [0, 0, 0]).band).toBe(0);
  expect(size({ ...piece, d: null, l: "inf" }, [0, 0, 0]).band).toBe(0);
  expect(size({ ...piece, d: null, l: 80 }, [4000, 3000, 700]).band).toBe(0);
  expect(size({ ...piece, d: null, l: 80 }, [4000, 3000, 1301]).band).toBe(2);
});
it("uses a piece allowance first, then shared weight", () => {
  expect([1499, 1500, 2500, 2501].map((g) => weight(10, 7, g))).toEqual([0, 1, 1, 2]);
  expect(weight(null, 10, 1500)).toBe(1);
  expect(weight(null, null, 1500)).toBe(3);
  expect(weight("inf", null, 1500)).toBe(0);
});

it("counts a two-region airline once and never applies shared weight to a prohibited item", () => {
  const a = airlines[0];
  if (!a) throw Error("missing fixture");
  const record = { ...a, r: ["Asia", "Europe"] as typeof a.r, ckg: 10, pi: { ...a.pi, no: true } };
  expect(counts([record], [3000, 2000, 1000], 1000)).toEqual([
    [1, 0, 0, 0],
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 0, 0, 1],
  ]);
  expect(counts([{ ...record, v: null }], [3000, 2000, 1000], 1000)).toEqual([
    [1, 0, 0, 0],
    [1, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 0, 0, 1],
  ]);
});
