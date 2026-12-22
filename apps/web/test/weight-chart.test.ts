import type { WeightChart } from "@cj/schema";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

it("picks the bag under the finger when the browser moves the tap's click onto a close neighbour", async () => {
  // A far larger bag leaves the first two a few pixels apart.
  const models: WeightChart["models"] = [
    ["near", "Near bag", "Near bag", 0, [[27, 1440, 0, "3.2 lb"]]],
    ["beside", "Beside bag", "Beside bag", 0, [[28, 1440, 0, "3.2 lb"]]],
    ["far", "Far bag", "Far bag", 1, [[70, 1300, 0, "2.9 lb"]]],
  ];
  const data: WeightChart = { models, phone: [], wide: [] };
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(data)));
  vi.stubGlobal("Option", function option(text: string, value: string) {
    return Object.assign(document.createElement("option"), { text, value });
  });
  document.body.innerHTML = `<div id="vplot" data-json="/chart.json" data-integrity="sha256-x">
    <div class="plot-controls"></div>
    <div>${"<button></button>".repeat(5)}<div>${"<button></button>".repeat(4)}</div></div>
    <div><svg class="chart"></svg></div></div>`;
  const svg = document.querySelector("svg") as SVGSVGElement;
  Object.defineProperties(svg, { clientWidth: { value: 348 }, clientHeight: { value: 1000 } });
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 348, 1000);
  (SVGElement.prototype as SVGTextElement).getComputedTextLength = () => 0;
  document.elementFromPoint = () => null;
  await import("../src/scripts/weight-chart.ts");
  await vi.waitFor(() => expect(svg.ariaBusy).toBe("false"));

  const spot = (i: number) => {
    const dot = svg.querySelector(`[data-point="${i}"] .build-dot`);
    return { clientX: Number(dot?.getAttribute("cx")), clientY: Number(dot?.getAttribute("cy")), bubbles: true };
  };
  expect(spot(1).clientX - spot(0).clientX).toBeLessThan(11);
  for (const [finger, neighbour] of [
    [0, 1],
    [1, 0],
  ] as const) {
    const mark = svg.querySelector(`[data-point="${neighbour}"] .build-dot`);
    mark?.dispatchEvent(new PointerEvent("pointerup", spot(finger)));
    mark?.dispatchEvent(new MouseEvent("click", spot(neighbour)));
    expect(document.querySelector("select")?.value).toBe(String(finger));
  }
});
