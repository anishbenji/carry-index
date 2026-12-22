import type { WeightChart } from "@cj/schema";
import { expect, it } from "vitest";
import type { Shape } from "../src/weight/draw.ts";
import { draw, records } from "../src/weight/draw.ts";

/** Forty bags of 15 to 36 L at 20 to 90 g/L, and one of 70 L. */
const models: WeightChart["models"] = [
  ...Array.from({ length: 40 }, (_, i): WeightChart["models"][number] => {
    const litres = 15 + ((i * 8) % 22);
    return [
      `bag-${i}`,
      `Bag ${i}`,
      `Bag ${i}`,
      0,
      [[litres, Math.min(2000, litres * (20 + ((i * 27) % 71))), 0, "1 lb"]],
    ];
  }),
  ["far", "Far bag", "Far bag", 1, [[70, 1300, 0, "2.9 lb"]]],
];

const all = (shapes: readonly Shape[]): Shape[] =>
  shapes.flatMap((s) => [s, ...(typeof s[2] === "object" ? all(s[2]) : [])]);

it.each([false, true])(
  "puts each guide's label nearest its own line beside a far larger bag, imperial %s",
  async (imperial) => {
    const bags = records(models);
    for (let width = 278; width <= 1100; width += 3) {
      const { shapes } = await draw(bags, width, 1000, null, imperial, false, async () => {}, []);
      const drawn = all(shapes);
      const lines = drawn
        .filter(([, { class: name }]) => name === "ray")
        .map(([, { d }]) => String(d).slice(1).split(/[ L]/).map(Number));
      const labels = drawn.filter(([, , text]) => typeof text === "string" && /(g\/L|L\/lb)$/.test(text));
      expect(labels).toHaveLength(lines.length);
      expect(lines.length).toBeGreaterThan(4);
      labels.forEach(([, at, text], own) => {
        const [x, y] = [Number(at.x) - 18, Number(at.y) - 4];
        const away = lines.map(([x1 = 0, y1 = 0, x2 = 0, y2 = 0]) =>
          Math.abs(((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) / Math.hypot(x2 - x1, y2 - y1)),
        );
        expect(away.indexOf(Math.min(...away)), `${text} at ${width}px`).toBe(own);
      });
    }
  },
);
