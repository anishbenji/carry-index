import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { viewSize } from "../src/drawing-scale.ts";

const APP = resolve(import.meta.dirname, "..");
const css = ["card.css", "bag.css"].map((file) => readFileSync(resolve(APP, "src", file), "utf8")).join("\n");

beforeAll(() => {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
});
afterAll(() => {
  document.head.innerHTML = "";
  document.body.innerHTML = "";
});

/** The ¾ on a bag page, as Card.tsx builds it, with the page's drawing styles. */
function isoImage(panel: string, box: { width: number; height: number }): HTMLImageElement {
  document.body.innerHTML = `<div class="spec-sheet"><figure class="${panel}"><div class="dviews v-bi"><div class="vw"><a><img width="${box.width}" height="${box.height}" alt=""></a></div></div></figure></div>`;
  return document.querySelector("img") as HTMLImageElement;
}

it("paints a wide bag's ¾ at its intended height, a tall one whose width rounds up included", () => {
  // A ¾ taller than wide: its box's width is rounded up a whole pixel, which a height following the width would carry
  // into the height (up to its height over width, here 1.67 px).
  const tall = { src: "/drawings/x/sketch/x-sketch-iso.svg", width: 600, height: 1000 };
  const off: string[] = [];
  for (let heightPx = 60; heightPx <= 200; heightPx++) {
    const box = viewSize(tall, heightPx);
    const img = isoImage("draw wide-bag", box);
    // A box whose height follows its width takes the drawing's own shape; otherwise it is the attributes' box, which
    // object-fit: contain fills by its height (viewSize rounds the width up so the height binds).
    const painted =
      getComputedStyle(img).height === "auto"
        ? (box.width * tall.height) / tall.width
        : Math.min(box.height, (box.width * tall.height) / tall.width);
    if (Math.abs(painted - heightPx) > 0.5) off.push(`${heightPx} px: ${painted.toFixed(2)} px`);
  }
  expect(off).toEqual([]);
});

it("lets a two-row bag's ¾ shrink whole when its row is short", () => {
  const img = isoImage("draw", { width: 120, height: 100 });
  expect(getComputedStyle(img).height).toBe("auto");
});

it("keeps a back without a ¾ beside it at its intended height, to scale with the front", () => {
  document.body.innerHTML = `<div class="spec-sheet"><figure class="draw"><div class="dviews v-bi"><div class="vw"><div class="im"><a><img width="97" height="160" alt=""></a></div></div></div></figure></div>`;
  expect(getComputedStyle(document.querySelector("img") as HTMLImageElement).height).not.toBe("auto");
});
