/**
 * Brings the lines of a set's drawings in the private store of raw ones up to a mean width, given for each view in the units of its viewBox:
 *
 *   bun tools/drawings/line-weight-cli.ts <set> <store> <view>=<units> [<view>=<units>…]
 *
 * For a line that is to be w px wide in a drawing shown h px high, that is w times the viewBox's height over h. No line
 * gets thinner, and a drawing already at its weight is left alone. Then prepare the set with `prepare-cli.ts`;
 * `bun run size` checks the files.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { imageSource } from "./compare-cli.ts";
import { atWeight } from "./line-weight.ts";
import { readSketch, setArguments, sketchName } from "./sketches.ts";

const usage = "line-weight-cli.ts <set> <store> <view>=<units> [<view>=<units>…]";
/** The longer side of the render the lines are measured on, in px. */
const RENDER_PX = 2400;

const { set, folder: store, rest } = setArguments(process.argv.slice(2), usage);
if (!rest.length) throw new Error(`usage: bun tools/drawings/${usage}`);
const goals = rest.map((argument) => {
  const [, view, units] = /^([a-z0-9-]+)=(\d+(?:\.\d+)?)$/.exec(argument) ?? [];
  if (!view || !Number(units)) throw new Error(`usage: bun tools/drawings/${usage}`);
  return { name: sketchName(set, view), goal: Number(units) };
});

const { chromium } = await import("@playwright/test");
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  /** Twice the ink's area over the length of its edges. An edge at any angle crosses 4/π px sides for each px it runs. */
  const measure = (svg: string): Promise<number> =>
    page.evaluate(
      async ({ src, width, height, side }) => {
        const image = new Image();
        image.src = src;
        await image.decode();
        const scale = side / Math.max(width, height);
        const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
        const context = new OffscreenCanvas(w, h).getContext("2d");
        if (!context) throw new Error("no canvas");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, w, h);
        context.drawImage(image, 0, 0, w, h);
        const { data } = context.getImageData(0, 0, w, h);
        const ink = (x: number, y: number) => (data[(y * w + x) * 4] as number) < 128;
        let [area, edges] = [0, 0];
        for (let y = 1; y < h; y++)
          for (let x = 1; x < w; x++) {
            const here = ink(x, y);
            if (here) area++;
            if (here !== ink(x - 1, y)) edges++;
            if (here !== ink(x, y - 1)) edges++;
          }
        return (2 * area) / ((edges * Math.PI) / 4) / scale;
      },
      { ...imageSource(svg), side: RENDER_PX },
    );

  const folder = join(store, set);
  for (const { name, goal } of goals) {
    const svg = readSketch(folder, name);
    if (svg === undefined) throw new Error(`${name}: missing`);
    const {
      svg: next,
      before,
      after,
    } = await atWeight(svg, goal, measure).catch((error: Error) => {
      throw new Error(`${name}: ${error.message}`);
    });
    if (next !== svg) writeFileSync(join(folder, name), next);
    console.log(`${name}: ${before.toFixed(1)} to ${after.toFixed(1)} units, ${next.length - svg.length} B more`);
  }
} finally {
  await browser.close();
}
