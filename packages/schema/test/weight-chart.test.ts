import { expect, it } from "vitest";
import { checkedChart } from "../src/weight-chart.ts";

it("accepts only known fabrics and shapes and integer tenths for saved chart positions", () => {
  const point = [20, 750, 0, "1.65 lb"];
  const label = [0, 110, 127, "left", false, [100, 100, 105, 120]];
  const data = { models: [["example-pack", "Example Pack", "Pack", 1, [point]]], phone: [label], wide: [] };
  expect(checkedChart.parse(data)).toEqual(data);
  const named = { ...data, models: [["example-pack", "Example Pack", "Pack", 1, [[...point, "Ultra"]]]] };
  expect(checkedChart.parse(named)).toEqual(named);
  for (const changed of [
    { ...data, other: 1 },
    { ...data, models: [["example-pack", "Example Pack", "Pack", 3, [point]]] },
    { ...data, models: [["example-pack", "Example Pack", "Pack", 1, [[20, 750, 6, "1.65 lb"]]]] },
    { ...data, phone: [[0, 11.1, 127, "left", false, null]] },
    { ...data, wide: [[1, 110, 127, "left", false, null]] },
    { ...data, phone: [label, label] },
  ])
    expect(checkedChart.safeParse(changed).success).toBe(false);
});
