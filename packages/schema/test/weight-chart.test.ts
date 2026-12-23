import { expect, it } from "vitest";
import { checkedChart } from "../src/weight-chart.ts";

it("accepts only known fabrics and shapes and integer tenths for saved chart positions", () => {
  const point = [20, 750, 0, "1.65 lb"];
  const label = [0, 110, 127, "left", false, [100, 100, 105, 120]];
  const light = Array(6).fill("#123456");
  const metric = { rates: [40, 35], day: light.slice(0, 2), night: light.slice(0, 2) };
  const scale = {
    from: 0,
    skip: 0,
    x0: 17,
    dx: 6,
    low: 650,
    dy: 230,
    fabrics: ["Nylon", "X-Pac", "UHMWPE", "ECOPAK", "Canvas", "Polyester"],
    light,
    night: light,
    steps: [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50],
    grams: 200,
    pounds: 0.5,
    metric,
    imperial: { ...metric, rates: [12, 14] },
  };
  const data = { scale, models: [["example-pack", "Example Pack", "Pack", 1, [point]]], phone: [label], wide: [] };
  expect(checkedChart.parse(data)).toEqual(data);
  const named = { ...data, models: [["example-pack", "Example Pack", "Pack", 1, [[...point, "Ultra"]]]] };
  expect(checkedChart.parse(named)).toEqual(named);
  for (const changed of [
    { ...data, other: 1 },
    ...[
      { skip: -1 },
      { from: 19, skip: 20 },
      { from: 19 },
      { dx: 2 },
      { dx: 0 },
      { low: -1 },
      { night: ["bad", ...light.slice(1)] },
      { advances: [1] },
      { steps: Array(11).fill(0) },
      { steps: [...scale.steps.slice(0, 10), 20] },
      { metric: { ...metric, day: [] } },
      { metric: { ...metric, night: light.slice(0, 1) } },
      { imperial: { ...metric, day: light.slice(0, 3) } },
      { other: 1 },
    ].map((change) => ({ ...data, scale: { ...scale, ...change } })),
    { ...data, models: [["example-pack", "Example Pack", "Pack", 3, [point]]] },
    { ...data, models: [["example-pack", "Example Pack", "Pack", 1, [[20, 750, 6, "1.65 lb"]]]] },
    { ...data, phone: [[0, 11.1, 127, "left", false, null]] },
    { ...data, wide: [[1, 110, 127, "left", false, null]] },
    { ...data, phone: [label, label] },
  ])
    expect(checkedChart.safeParse(changed).success).toBe(false);
});
