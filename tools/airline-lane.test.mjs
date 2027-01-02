import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, checkRun } from "./airline-lane.mjs";

const row = { n: "Example", co: { d: [55, 40, 20] }, pi: {}, quote: "Personal article 40 × 20", v: "2026-11-01" };
const base = [[row], [{ airline: row.n }], [], []];
for (const [label, change, result] of [
  ["date", { v: "2026-12-01" }, "routine"],
  ["units", { co: { ...row.co, units: { d_in: [22, 16, 8], read: row.v } } }, "routine"],
  ["normalization", { quote: "personal ITEM 40x20" }, "routine"],
  ["quote", { quote: "Personal article 40x20 business only" }, "held"],
  ["limit", { ckg: 8 }, "held"],
  ["missing", null, "held"],
  ["backdated", { v: "2026-10-01" }, "held"],
])
  test(label, () => assert.deepEqual(compare(base, [change ? [{ ...row, ...change }] : [], ...base.slice(1)])[result], [row.n]));
test("malformed", () => assert.throws(() => compare(base, [[{}], ...base.slice(1)])));
test("first verification needs review", () => {
  assert.deepEqual(compare([[{ ...row, v: null }], ...base.slice(1)], base).held, [row.n]);
});
test("quiet days refresh checker and pending files without rebuilding airlines", () => {
  const today = "2026-12-19";
  const mtime = (file) => new Date(file.endsWith("/airlines.json") ? row.v : today);
  checkRun((path) => path, today, mtime);
  assert.throws(() => checkRun((path) => path, today, () => new Date(row.v)), /missed checker run/);
});

const printed = ["metric", "imperial"];
const reading = { read: row.v, from: "page", lb: null, converted: [] };
const measured = {
  ...row,
  src: "https://example.com/bags",
  co: {
    ...row.co,
    l: 115,
    units: { ...reading, d_in: [22, 16, 8], l_in: 45.3, printed: { d: printed, l: printed, kg: null } },
  },
  pi: {
    d: [40, 30, 15],
    l: 85,
    units: { ...reading, d_in: [16, 12, 6], l_in: 33.5, printed: { d: printed, l: printed, kg: null } },
  },
  ckg: 10,
  cku: { ...reading, lb: 22, printed: { kg: printed } },
};
const catalogue = (airline) => [[airline], ...base.slice(1)];

test("removing a units object still holds the row", () => {
  const next = structuredClone(measured);
  delete next.pi.units;
  assert.deepEqual(compare(catalogue(measured), catalogue(next)), { routine: [], held: [row.n] });
});

for (const [piece, field, converted] of [["carry-on", "d", "d_in"], ["carry-on", "l", "l_in"],
  ["personal item", "d", "d_in"], ["shared weight", "kg", "lb"]]) {
  test(`${piece} holds when a printed ${field} figure becomes a conversion`, () => {
    const next = structuredClone(measured);
    const units = piece === "carry-on" ? next.co.units : piece === "personal item" ? next.pi.units : next.cku;
    units.read = "2026-12-01";
    units.printed[field] = ["metric"];
    units.converted.push(converted);
    assert.deepEqual(compare(catalogue(measured), catalogue(next)), { routine: [], held: [row.n] });
  });
}

test("dropping only a printed flag stays routine when the displayed figures stay the same", () => {
  const next = structuredClone(measured);
  next.pi.units.printed.d = null;
  assert.deepEqual(compare(catalogue(measured), catalogue(next)), { routine: [row.n], held: [] });
});

test("a routine loss of a printed flag does not let the next refresh relabel the figure", () => {
  const firstRefresh = structuredClone(measured);
  firstRefresh.v = "2026-12-01";
  firstRefresh.pi.units.printed.d = null;
  const secondRefresh = structuredClone(firstRefresh);
  secondRefresh.v = "2026-12-02";
  secondRefresh.pi.units.converted = ["d"];
  assert.deepEqual(compare(catalogue(measured), catalogue(firstRefresh)), { routine: [row.n], held: [] });
  assert.deepEqual(compare(catalogue(firstRefresh), catalogue(secondRefresh)), { routine: [], held: [row.n] });
});

test("marking a previously printed value converted holds even if the flag stays", () => {
  const next = structuredClone(measured);
  next.cku.converted.push("kg");
  assert.deepEqual(compare(catalogue(measured), catalogue(next)), { routine: [], held: [row.n] });
});

test("a changed printed weight holds even within conversion tolerance", () => {
  const old = structuredClone(measured);
  old.ckg = 8;
  old.cku.lb = 17;
  const next = structuredClone(old);
  next.cku.lb = 18.5;
  assert.deepEqual(compare(catalogue(old), catalogue(next)), { routine: [], held: [row.n] });
});

test("a changed printed dimension holds even within conversion tolerance", () => {
  const next = structuredClone(measured);
  next.co.units.d_in[0] = 21.5;
  assert.deepEqual(compare(catalogue(measured), catalogue(next)), { routine: [], held: [row.n] });
});

test("adding provenance for a previously converted value can be routine", () => {
  const old = structuredClone(measured);
  old.co.units.printed.d = ["metric"];
  old.co.units.converted.push("d_in");
  const next = structuredClone(measured);
  next.co.units.read = "2026-12-01";
  assert.deepEqual(compare(catalogue(old), catalogue(next)), { routine: [row.n], held: [] });
});

const priorCheck = {
  name: measured.n,
  checked: measured.v,
  status: "verified",
  source: measured.src,
  quote: measured.quote,
  carryOn: { dims_cm: measured.co.d, linear_cm: measured.co.l, weight_kg: null, units: measured.co.units },
  personal: { dims_cm: measured.pi.d, linear_cm: measured.pi.l, weight_kg: null, units: measured.pi.units, allowed: true },
  combined_kg: measured.ckg,
  combinedUnits: measured.cku,
};
const freshCheck = { ...priorCheck, checked: "2026-12-01" };
const refreshed = { ...measured, v: freshCheck.checked };

test("an otherwise unchanged forward checker refresh can be routine", () => {
  assert.deepEqual(compare([[measured], base[1], [priorCheck], []], [[refreshed], base[1], [freshCheck], []]),
    { routine: [row.n], held: [] });
});

test("an exactly matched forward manual date refresh is still held", () => {
  assert.deepEqual(compare([[measured], base[1], [], [priorCheck]], [[refreshed], base[1], [], [freshCheck]]),
    { routine: [], held: [row.n] });
});
