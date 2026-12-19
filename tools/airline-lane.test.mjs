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
