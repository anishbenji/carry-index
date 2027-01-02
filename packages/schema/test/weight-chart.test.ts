import { expect, it } from "vitest";
import { checkedChart } from "../src/weight-chart.ts";

it("accepts only known fabrics and shapes and integer tenths for saved chart positions", () => {
  const point = [20, 750, 0, "1.65 lb"];
  const label = [0, 110, 127, "left", false, [100, 100, 105, 120]];
  const light = Array(6).fill("#123456");
  const metric = { rates: [40, 35], day: light.slice(0, 2), night: light.slice(0, 2) };
  const scale = {
    from: 0,
    to: 1,
    skip: 0,
    beside: [],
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
  // The axis runs on to 30 L, with 21 to 27 L left out.
  const broken = { from: 21, to: 27, skip: 5.7, beside: [20, 29], dx: 8 };
  const grows = ["example-pack", "Example Pack", "Pack", 1, [point], "20 L, expands to 29 L", 750, 29];
  const wide = { ...data, scale: { ...scale, ...broken }, models: [grows] };
  expect(checkedChart.parse(wide)).toEqual(wide);
  const halves = { ...wide, scale: { ...wide.scale, from: 21.5, to: 26.5, skip: 4.7, dx: 9 } };
  expect(checkedChart.parse(halves)).toEqual(halves);
  const beyond = (litres: number) => [[...grows.slice(0, 7), litres]];
  for (const changed of [
    // An end inside the omitted stretch, and one past the end of the axis.
    { ...wide, models: beyond(24) },
    { ...wide, models: beyond(31) },
    ...[
      { to: 21 },
      { to: 31 },
      { from: 17 },
      { from: 21.25 },
      { to: 27.25 },
      { to: 27.1 },
      { beside: [] },
      { beside: [20] },
      { skip: 6 },
      { skip: 0 },
    ].map((change) => ({ ...wide, scale: { ...wide.scale, ...change } })),
    { ...data, other: 1 },
    ...[
      { skip: -1 },
      { from: 19, skip: 20 },
      { from: 19 },
      { beside: [20, 29] },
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
