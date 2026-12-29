import { expect, it } from "vitest";
import { allowListRow } from "../src/allow-list.ts";

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const details = { makers: ["Example"], fabrics: ["Gridstop"], bags: [[0, null, [["", 0, "$90", 1]]]] };

it("publishes the chart's details file only when it holds the known fields", () => {
  const row = allowListRow("assets/chart-details-0a1b2c3d.json");
  expect(row?.kind).toBe("weight chart details");
  expect(row?.accepts(bytes(details))).toBe(true);
  expect(row?.accepts(bytes({ ...details, notes: "x" }))).toBe(false);
  expect(row?.accepts(new TextEncoder().encode("not json"))).toBe(false);
});

it.each([
  "assets/chart-details-0a1b2c3.json",
  "assets/chart-details-0a1b2c3g.json",
  "assets/chart-details-extra-0a1b2c3d.json",
  "assets/chart-details-0a1b2c3d.svg",
  "assets/chart-details-0a1b2c3d.json.map",
  "data/chart-details-0a1b2c3d.json",
  "chart-details-0a1b2c3d.json",
])("does not publish a file at a near miss, %s", (path) => {
  expect(allowListRow(path)).toBeUndefined();
});
