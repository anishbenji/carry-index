import { describe, expect, it } from "vitest";
import { atWeight, thicken } from "../../../tools/drawings/line-weight.ts";
import { compactDrawing } from "../build/drawings.ts";

const stroked = (outline: number, detail: number) =>
  `<svg viewBox="0 0 100 100"><path fill="none" stroke="#111" stroke-width="${outline}" d="M1 1L9 9"/><path fill="none" stroke="#111" stroke-width="${detail}" d="M2 1L9 8"/></svg>`;
const outlined =
  '<svg viewBox="0 0 100 100"><path fill="#fff" d="M1 1L9 9L1 9Z"/><path fill="#111" fill-rule="evenodd" d="M1 1L9 9L1 9Z"/></svg>';
const widths = (svg: string) => [...svg.matchAll(/stroke-width="([^"]*)"/g)].map(([, width]) => Number(width));
/** Stands in for the browser: the mean of the strokes, over the 4 units a filled outline draws by itself. */
const mean = async (svg: string) => {
  const all = widths(svg);
  const own = svg.includes("evenodd") ? 4 : 0;
  return own + all.reduce((sum, width) => sum + width, 0) / (all.length || 1);
};

describe("thicken", () => {
  it("grows every stroke by one factor, so the outline stays as much heavier than the detail", () => {
    expect(thicken(stroked(8, 4), 3, 6)).toBe(stroked(12, 6));
  });

  it("puts one stroke round lines drawn as filled outlines, and none round a white shape", () => {
    const next = thicken(outlined, 2.04, 4);
    expect(next).toContain('<path fill="#fff" d=');
    expect(next).toContain('<path stroke="#111" stroke-width="2" stroke-linejoin="round" fill="#111"');
  });

  const points = (svg: string) => svg.match(/\sd="[^"]*"/g);

  it("moves no point of a drawing it need not put a stroke on", () => {
    expect(points(thicken(stroked(8, 4), 3, 6))).toEqual(points(stroked(8, 4)));
  });

  it("puts the points of a filled outline on whole units, so the site can still serve it in short steps", () => {
    const line = (d: string) => `<svg viewBox="0 0 2500 2500"><path fill="#111" fill-rule="evenodd" d="${d}"/></svg>`;
    const next = thicken(line("M1.2 1.3L9.8 -9.2Q3 4.6 5.5 6Z"), 2, 4);
    expect(points(next)).toEqual([' d="M1 1L10 -9Q3 5 6 6Z"']);
    const long = Array.from({ length: 400 }, (_, i) => `${(1500.1 + i * 0.7).toFixed(1)} ${(1900.3 - i).toFixed(1)}`);
    expect(points(compactDrawing(thicken(line(`M${long.join(" ")}Z`), 2, 4)))?.[0]).not.toMatch(/[A-Z]/);
  });

  it("refuses to round a filled outline drawn in steps, which would add the rounding up", () => {
    expect(() => thicken('<svg viewBox="0 0 9 9"><path fill-rule="evenodd" d="m1 1l.3 .3z"/></svg>', 1, 1)).toThrow(
      "absolute",
    );
  });

  it("refuses a drawing with nothing to thicken", () => {
    expect(() => thicken('<svg viewBox="0 0 1 1"><path fill="#fff" d="M0 0"/></svg>', 1, 1)).toThrow("no strokes");
  });
});

describe("atWeight", () => {
  it("reaches the weight asked for, and a second run changes nothing", async () => {
    for (const svg of [stroked(8, 4), outlined]) {
      const first = await atWeight(svg, 9, mean);
      expect(first.after).toBeCloseTo(9, 0);
      expect(await atWeight(first.svg, 9, mean)).toEqual({ svg: first.svg, before: first.after, after: first.after });
    }
  });

  it("never thins a heavier drawing", async () => {
    const svg = stroked(20, 10);
    expect((await atWeight(svg, 9, mean)).svg).toBe(svg);
  });

  it("refuses a drawing that cannot reach the weight", async () => {
    await expect(atWeight(stroked(8, 4), 9, async () => 6)).rejects.toThrow("not 9");
  });
});
