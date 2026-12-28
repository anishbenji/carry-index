import type { WeightChart } from "@cj/schema";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { chartScale } from "../build/weight-scale.ts";
import type { Plot } from "../src/scripts/weight-chart.ts";
import { records } from "../src/weight/draw.ts";

let svg: SVGSVGElement;
let fetched: string[];

beforeEach(async () => {
  // Keep a continuous scale with two marks only a few pixels apart.
  const models: WeightChart["models"] = [
    ["near", "Near bag", "Near bag", 0, [[27, 1440, 0, "3.2 lb"]]],
    ["beside", "Beside bag", "Beside bag", 0, [[28, 1440, 0, "3.2 lb"]]],
    ["far", "Far bag", "Far bag", 0, [[70, 1300, 0, "2.9 lb"]]],
    [
      "middle",
      "Middle bag",
      "Middle bag",
      0,
      [
        [42, 1200, 0, "2.6 lb"],
        [56, 1500, 0, "3.3 lb"],
      ],
    ],
  ];
  const data: WeightChart = { models, phone: [], wide: [], scale: chartScale(records(models)) };
  fetched = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    fetched.push(input instanceof Request ? input.url : String(input));
    return new Response(JSON.stringify(data));
  });
  vi.stubGlobal("Option", function option(text: string, value: string) {
    return Object.assign(document.createElement("option"), { text, value });
  });
  document.body.innerHTML = `<div id="vplot" data-json="/chart.json" data-integrity="sha256-x">
    <div class="plot-controls" inert>
      <div><b></b><button hidden>Clear filters</button></div><select></select>
      <div class="held"></div><output></output><strong hidden></strong><span></span>
    </div>
    <div>${"<button></button>".repeat(5)}<div>${"<button></button>".repeat(4)}</div></div>
    <div class="chart-wrap"><div><svg class="chart"></svg></div><svg class="touch-axes"></svg></div></div>`;
  svg = document.querySelector("svg") as SVGSVGElement;
  Object.defineProperties(svg, { clientWidth: { value: 348 }, clientHeight: { value: 1000 } });
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 348, 1000);
  (SVGElement.prototype as SVGTextElement).getComputedTextLength = () => 0;
  document.elementFromPoint = () => null;
  vi.resetModules();
  await import("../src/scripts/weight-chart.ts");
  await vi.waitFor(() => expect(svg.ariaBusy).toBe("false"));
});
afterEach(() => vi.unstubAllGlobals());

const mark = (i: number) => svg.querySelector(`[data-point="${i}"] .build-dot`) as Element;
const spot = (i: number) => ({
  clientX: Number(mark(i).getAttribute("cx")),
  clientY: Number(mark(i).getAttribute("cy")),
  bubbles: true,
});
/** A tap at bag `finger`, whose click the browser moves onto `clicked`. */
const tap = (finger: number, clicked = finger) => {
  mark(clicked).dispatchEvent(new PointerEvent("pointerup", spot(finger)));
  mark(clicked).dispatchEvent(new MouseEvent("click", { ...spot(clicked), detail: 1 }));
};
/** A click with no pointer, as from voice control or a screen reader. */
const activate = (i: number) => mark(i).dispatchEvent(new MouseEvent("click", { bubbles: true }));
const picked = () => document.querySelector("select")?.value;

it("fetches the data file its frame names and nothing else, whatever the reader does", async () => {
  expect(fetched).toEqual(["/chart.json"]);
  const { dataset } = document.documentElement;
  dataset.units = "imperial";
  dataset.theme = "dark";
  (document.querySelector("#vplot") as Plot).refresh?.();
  tap(0);
  await vi.waitFor(() => expect(document.querySelector("output")?.textContent).toContain("lb"));
  await vi.waitFor(() => expect(svg.ariaBusy).toBe("false"));
  delete dataset.units;
  delete dataset.theme;
  expect(fetched).toEqual(["/chart.json"]);
});

it("picks the bag under the finger when the browser moves the tap's click onto a close neighbour", () => {
  expect(spot(1).clientX - spot(0).clientX).toBeLessThan(11);
  tap(0, 1);
  expect(picked()).toBe("0");
  tap(1, 0);
  expect(picked()).toBe("1");
});

it("picks the bag a click with no pointer names, after a tap on another", () => {
  tap(0);
  expect(picked()).toBe("0");
  // Not the close neighbour, which a second tap in one place moves on to.
  activate(2);
  expect(picked()).toBe("2");
});

it("picks the bag a click with no pointer names, without zooming, after a tap on empty space", async () => {
  const empty = { clientX: 250, clientY: 800, bubbles: true };
  svg.dispatchEvent(new PointerEvent("pointerup", empty));
  svg.dispatchEvent(new MouseEvent("click", { ...empty, detail: 1 }));
  expect(picked()).toBe("-1");
  activate(1);
  expect(picked()).toBe("1");
  expect(document.querySelector("[id=vplot] > div:nth-child(2) > button")?.ariaDisabled).toBe("true");
});

it("zooms on a double tap whose releases both come before its clicks", async () => {
  const empty = { clientX: 250, clientY: 800, bubbles: true };
  for (const _ of [1, 2]) svg.dispatchEvent(new PointerEvent("pointerup", empty));
  for (const detail of [1, 2]) svg.dispatchEvent(new MouseEvent("click", { ...empty, detail }));
  await vi.waitFor(() =>
    expect(document.querySelector("[id=vplot] > div:nth-child(2) > button")?.ariaDisabled).toBe("false"),
  );
});

it("gives each click its own tap when two releases both come before the clicks", () => {
  const empty = { clientX: 250, clientY: 800, bubbles: true };
  const zoomOut = document.querySelector("[id=vplot] > div:nth-child(2) > button");
  const click = (at: MouseEventInit) => svg.dispatchEvent(new MouseEvent("click", { ...at, detail: 1 }));
  for (const [first, second, picks] of [
    [spot(0), empty, ["0", "-1"]],
    [spot(0), spot(2), ["0", "2"]],
  ] as const) {
    for (const at of [first, second]) svg.dispatchEvent(new PointerEvent("pointerup", at));
    click(first);
    expect(picked()).toBe(picks[0]);
    click(second);
    expect(picked()).toBe(picks[1]);
    expect(zoomOut?.ariaDisabled).toBe("true");
  }
});

it("picks the bag a click with no pointer names, after a drag", () => {
  (document.querySelector("[id=vplot] > div:nth-child(2) > button:nth-child(2)") as HTMLButtonElement).click();
  const at = (clientX: number) => ({ clientX, clientY: 500, bubbles: true, buttons: 1, pointerId: 1 });
  svg.dispatchEvent(new PointerEvent("pointerdown", at(200)));
  svg.dispatchEvent(new PointerEvent("pointermove", at(180)));
  svg.dispatchEvent(new PointerEvent("pointerup", at(180)));
  svg.dispatchEvent(new MouseEvent("click", { ...at(180), detail: 1 }));
  expect(picked()).toBe("-1");
  activate(1);
  expect(picked()).toBe("1");
});
