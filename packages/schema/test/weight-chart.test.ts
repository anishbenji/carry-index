import { describe, expect, it } from "vitest";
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

describe("the two shapes of a chart's scale", () => {
  const light = Array(6).fill("#123456");
  const metric = { rates: [40, 35], day: light.slice(0, 2), night: light.slice(0, 2) };
  const rest = {
    x0: 17,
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
  const grows = [
    "example-pack",
    "Example Pack",
    "Pack",
    1,
    [[20, 750, 0, "1.65 lb"]],
    "20 L, expands to 29 L",
    750,
    29,
  ];
  const label = [0, 110, 127, "left", false, null];
  const chart = (scale: object, models: unknown[] = [grows]) => ({
    scale: { ...rest, ...scale },
    models,
    phone: [label],
    wide: [],
  });
  const to = (litres: number) => [[...grows.slice(0, 7), litres]];
  // Both axes end at 30 L. Today's leaves out 21 to 25 L and draws two of them as the strip.
  const today = { from: 21, skip: 4, dx: 9 };
  const todayWhole = { from: 0, skip: 0, dx: 13 };
  const next = { from: 21, to: 27, skip: 5.7, beside: [20, 29], dx: 8 };
  const nextWhole = { from: 0, to: 1, skip: 0, beside: [], dx: 13 };
  const passes = (data: unknown) => checkedChart.safeParse(data).success;

  it.each([
    ["today's, with an omitted stretch", today],
    ["today's, with a whole axis", todayWhole],
    ["the new one, with an omitted stretch", next],
    ["the new one, with a whole axis", nextWhole],
    ["the new one, with ends at half litres", { ...next, from: 21.5, to: 26.5, skip: 4.7, dx: 9 }],
  ])("accepts %s", (_, scale) => {
    const data = chart(scale);
    expect(checkedChart.parse(data)).toEqual(data);
  });

  it.each([
    ["today's with the second end", { ...today, to: 27 }],
    ["today's with the volumes beside", { ...today, beside: [20, 29] }],
    ["today's whole axis with the second end", { ...todayWhole, to: 1 }],
    ["today's whole axis with the volumes beside", { ...todayWhole, beside: [] }],
    ["today's with a half-litre end", { ...today, from: 21.5 }],
    ["today's with a fraction omitted", { ...today, skip: 4.5 }],
    ["today's with a fractional length", { ...today, dx: 9.5 }],
    ["the new one without the second end", { ...next, to: undefined }],
    ["the new one without the volumes beside", { ...next, beside: undefined }],
    ["the new whole axis without the second end", { ...nextWhole, to: undefined }],
    ["the new whole axis without the volumes beside", { ...nextWhole, beside: undefined }],
    ["a field of neither", { ...next, other: 1 }],
  ])("refuses a mix: %s", (_, scale) => {
    // As a file holds it: a field left out is not there.
    expect(passes(JSON.parse(JSON.stringify(chart(scale))))).toBe(false);
  });

  it("holds each shape to its own rule for a bar past the end of the axis", () => {
    expect(passes(chart(today, to(31)))).toBe(true);
    expect(passes(chart(next, to(31)))).toBe(false);
  });

  it("refuses in today's shape what it refused before", () => {
    for (const change of [{ from: 17 }, { from: 28 }, { from: 0 }, { skip: 0 }, { skip: -1 }, { dx: 0 }, { dx: 2 }])
      expect(passes(chart({ ...today, ...change })), JSON.stringify(change)).toBe(false);
    expect(passes(chart(today, to(24))), "an end inside the omitted stretch").toBe(false);
  });

  it("refuses in the new shape what its own rules refuse", () => {
    for (const change of [
      { to: 21 },
      { to: 31 },
      { from: 17 },
      { from: 21.25 },
      { to: 27.25 },
      { to: 27.1 },
      { beside: [] },
      { beside: [20] },
      { beside: [20, 28, 29] },
      { skip: 6 },
      { skip: 0 },
      { skip: -1 },
      { dx: 0 },
      { dx: 2 },
    ])
      expect(passes(chart({ ...next, ...change })), JSON.stringify(change)).toBe(false);
    for (const change of [{ from: 19 }, { beside: [20, 29] }, { dx: 2 }])
      expect(passes(chart({ ...nextWhole, ...change })), JSON.stringify(change)).toBe(false);
    expect(passes(chart(next, to(24))), "an end inside the omitted stretch").toBe(false);
  });

  it.each([
    ["today's", today],
    ["the new one", next],
  ])("holds %s to the rules both share", (_, scale) => {
    for (const change of [
      { low: -1 },
      { night: ["bad", ...light.slice(1)] },
      { steps: Array(11).fill(0) },
      { steps: [...rest.steps.slice(0, 10), 20] },
      { metric: { ...metric, day: [] } },
      { metric: { ...metric, night: light.slice(0, 1) } },
      { imperial: { ...metric, day: light.slice(0, 3) } },
    ])
      expect(passes(chart({ ...scale, ...change })), JSON.stringify(change)).toBe(false);
    const data = chart(scale);
    for (const changed of [
      { ...data, other: 1 },
      { ...data, models: [[...grows.slice(0, 6), 760, 29]] },
      { ...data, models: [grows.slice(0, 7)] },
      { ...data, phone: [label, label] },
      { ...data, wide: [[1, ...label.slice(1)]] },
    ])
      expect(passes(changed)).toBe(false);
  });
});
