import { expect, it, vi } from "vitest";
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
    ["55 × 35 × 20 cm · < 115 cm total", "22 × 14 × 8 in · < ≈45.3 in total"],
    ["8 kg shared", "≈17.6 lb shared"],
  ]);
});
it("allows fresh dates and gives an undated airline the same rules as a dated one", () => {
  const units = a.co.units;
  if (!units) throw Error("missing units");
  const fresh = { ...a, v: today, co: { ...a.co, units: { ...units, read: today } } };
  expect(bind([fresh], [c], today)[0]?.[2]).toBe(today);
  const undated = bind([{ ...fresh, v: null }], [c], today)[0];
  expect(undated?.[2]).toBeNull();
  expect(undated?.[4]).toEqual(bind([fresh], [c], today)[0]?.[4]);
  expect(undated?.[5]).toEqual([4, "", 8, 0, 0, ["8 kg shared", "≈17.6 lb shared"]]);
  const none = { ...fresh, v: null, pi: { ...a.pi, no: true } };
  expect(bind([none], [{ ...c, evidence: evidence(none) }], today)[0]?.[5]).toEqual([5, "", 0, 0, 0, 0]);
});
it("names the airline when evidence changes or coverage differs", () => {
  const units = a.co.units;
  if (!units) throw Error("missing units");
  for (const patch of [
    { quote: "changed" },
    { co: { ...a.co, units: { ...units, printed: { ...units.printed, d: null } } } },
    { ckg: 7 },
    { co: { ...a.co, l: 114 } },
    { co: { ...a.co, units: { ...units, lb: 22 } } },
    { notes: { ...a.notes, co: ["Business"] } },
  ]) {
    expect(() => bind([{ ...a, ...patch }], [c], today)).toThrow(/Sample Air/);
  }
  expect(() => bind([a], [], today)).toThrow(/Sample Air/);
  expect(() => bind([a], [c, c], today)).toThrow(/Sample Air/);
  expect(() => bind([], [c], today)).toThrow(/Sample Air/);
});

it("accepts a page confirmation with unchanged figures, quote and printed units", () => {
  const units = a.co.units;
  if (!units) throw Error("missing units");
  const page = { ...a, v: today, co: { ...a.co, units: { ...units, read: today, from: "page" as const } } };
  expect(bind([page], [c], today)).toEqual(bind([{ ...a, v: today }], [c], today));
});

it("reports both changed airlines with their new evidence in one error", () => {
  const first = { ...a, quote: "revised" };
  const other = { ...a, n: "Second Air" };
  const second = { ...other, ckg: 10 };
  const comments = [c, { ...c, airline: other.n, evidence: evidence(other) }];
  expect(() => bind([first, second], comments, today)).toThrow(
    new RegExp(`Sample Air.*${evidence(first)}\\nSecond Air.*${evidence(second)}`),
  );
});

it("warns once on the expiry date and still builds both pieces", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    const before = bind([a], [c], "2027-02-01");
    expect(warn).not.toHaveBeenCalled();
    expect(bind([a], [c], "2027-02-02")).toEqual(before);
    expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/Sample Air.*2027-02-02/));
  } finally {
    warn.mockRestore();
  }
});
