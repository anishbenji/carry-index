import { expect, it } from "vitest";
import { airlinesSchema, commentsSchema } from "../../schema/src/airlines.ts";
import { bind, evidence } from "../src/airline-data.ts";

const [a] = airlinesSchema.parse([
  {
    n: "Sample Air",
    r: ["Asia"],
    v: "2026-12-01",
    seed: null,
    src: "https://example.org/bags",
    quote: "Cabin allowance",
    notes: { co: [], pi: [], gen: [] },
    ckg: 8,
    co: {
      d: [20, 55, 35],
      l: 115,
      kg: null,
      units: {
        printed: { d: ["metric", "imperial"], l: null, kg: null },
        converted: [],
        from: "quote",
        read: "2026-12-01",
        d_in: [8, 22, 14],
        l_in: null,
        lb: null,
      },
    },
    pi: { d: null, l: null, kg: null, us: true, no: false },
  },
]);
if (!a?.co.units) throw Error("missing airline");
const [c] = commentsSchema.parse([
  {
    airline: a.n,
    checked: a.v,
    evidence: evidence(a),
    co: { size: "Economy", weight: "" },
    pi: { size: "", weight: "" },
    belowTotal: true,
    expires: "2027-02-02",
  },
]);
if (!c) throw Error("missing comment");
const today = "2026-12-19";
it("rejects missing or unexpected fields, malformed limits, invalid dates and credentials", () => {
  for (const patch of [
    { seed: undefined },
    { extra: true },
    { co: { ...a.co, d: [1, 2] } },
    { v: "2026-13-15" },
    { src: "https://user@example.org" },
  ]) {
    expect(airlinesSchema.safeParse([{ ...a, ...patch }]).success).toBe(false);
  }
  expect(commentsSchema.safeParse([{ ...c, pi: { ...c.pi, extra: true } }]).success).toBe(false);
});
it("keeps printed pairs together and shows a strict total without suppressing the comparison", () => {
  const row = bind([a], [c], today)[0];
  expect(row?.[4]).toEqual([
    [
      [0, 5500, 55, 22],
      [1, 3500, 35, 14],
      [2, 2000, 20, 8],
      [3, 11500, 115, "≈45.3"],
    ],
    "Economy",
    8,
    1,
    0,
    ["55 × 35 × 20 cm · < 115 cm total", "22 × 14 × 8 in · < ≈45.3 in total"],
    ["8 kg shared", "≈17.6 lb shared"],
  ]);
});
it("allows fresh dates and keeps undated figures only as unverified text", () => {
  const units = a.co.units;
  if (!units) throw Error("missing units");
  const fresh = { ...a, v: today, co: { ...a.co, units: { ...units, read: today } } };
  expect(bind([fresh], [c], today)[0]?.[2]).toBe(today);
  expect(bind([{ ...fresh, v: null }], [c], today)[0]?.[5]).toEqual([
    6,
    "",
    0,
    0,
    [
      "Earlier · reference only · unverified · under seat · 8 kg shared",
      "Earlier · reference only · unverified · under seat · ≈17.6 lb shared",
    ],
    0,
    0,
  ]);
});
it("names the airline when evidence changes, a decision expires or coverage differs", () => {
  const units = a.co.units;
  if (!units) throw Error("missing units");
  for (const patch of [
    { quote: "changed" },
    { ckg: 7 },
    { co: { ...a.co, l: 114 } },
    { co: { ...a.co, units: { ...units, lb: 22 } } },
    { notes: { ...a.notes, co: ["Business"] } },
  ]) {
    expect(() => bind([{ ...a, ...patch }], [c], today)).toThrow(/Sample Air/);
  }
  expect(() => bind([a], [c], "2027-02-02")).toThrow(/Sample Air/);
  expect(() => bind([a], [], today)).toThrow(/Sample Air/);
  expect(() => bind([a], [c, c], today)).toThrow(/Sample Air/);
  expect(() => bind([], [c], today)).toThrow(/Sample Air/);
});
