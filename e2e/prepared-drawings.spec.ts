import { expect, test } from "@playwright/test";
import { cleanDrawing, inRawFrame } from "../apps/web/build/drawings.ts";
import { cutAtItsFrame, paintDifference } from "../tools/drawings/paint.ts";
import { prepareDrawing } from "../tools/drawings/prepare.ts";

const svg = (d: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 400 400"><path fill="#111" fill-rule="evenodd" d="${d}"/></svg>`;

const ring = (cx: number, cy: number, r: number): string =>
  `M${Array.from({ length: 90 }, (_, i) => {
    const angle = (2 * Math.PI * i) / 90;
    return `${+(cx + r * Math.cos(angle)).toFixed(1)} ${+(cy + r * Math.sin(angle)).toFixed(1)}`;
  }).join(" ")}Z`;

test("the import tool's painted comparison passes a prepared drawing and fails a damaged one", {
  tag: "@once",
}, async ({ page }) => {
  await page.setContent("<!doctype html><title>compare</title>");
  const cases = [
    { grid: 3, raw: svg([50, 53, 110, 113].map((r) => ring(210, 220, r)).join("")) },
    { grid: 1, raw: svg("M30 40 330 40 330 390 30 390ZM33 43 327 43 327 387 33 387Z") },
  ];
  for (const { grid, raw } of cases) {
    const { text, row } = prepareDrawing(raw);
    expect(row.grid).toBe(grid);
    const shown = inRawFrame(text, row);
    expect((await paintDifference(page, raw, shown, cutAtItsFrame(text, row))).problems).toEqual([]);
    const block = `M${60 * grid} ${60 * grid}h${8 * grid}v${8 * grid}h${-8 * grid}Z`;
    const damaged = {
      "an added block": shown.replace('"/>', `${block}"/>`),
      "a missing outline": shown.replace(/(d="[^zZ]*[zZ])[^"]*/, "$1"),
      "a moved drawing": shown.replace(/ viewBox="(\d+)/, (_, x: string) => ` viewBox="${Number(x) + grid}`),
      "nothing drawn": shown.replace(/ d="[^"]*"/, ' d="M0 0Z"'),
    };
    for (const [fault, drawing] of Object.entries(damaged)) {
      expect(drawing, fault).not.toBe(shown);
      expect((await paintDifference(page, raw, drawing, drawing)).problems, `${fault}, grid ${grid}`).not.toEqual([]);
    }
  }
});

test("the import tool's painted comparison refuses a frame that cuts the point of a sharp corner", {
  tag: "@once",
}, async ({ page }) => {
  await page.setContent("<!doctype html><title>compare</title>");
  const line = 'fill="none" stroke="#111" stroke-width="10" d="M10 75L50 48 60 20 70 48 110 75"';
  const raw = (join: string) =>
    cleanDrawing(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -20 130 120"><path ${join}${line}/></svg>`);
  const problems = async (drawing: string) => {
    const { text, row } = prepareDrawing(drawing);
    return (await paintDifference(page, drawing, inRawFrame(text, row), cutAtItsFrame(text, row))).problems;
  };
  expect(await problems(raw('stroke-linejoin="round" '))).toEqual([]);
  expect(await problems(raw(""))).toEqual([expect.stringContaining("its frame cuts off ink")]);
});
