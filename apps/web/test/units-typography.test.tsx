import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { chartGeometry } from "../src/chart.ts";
import { formatCapacity, formatGrams, formatWeight } from "../src/format.ts";
import { formatCm, formatLaptop } from "../src/listing-view.ts";
import { Length, Litres, PerLitre, PerLitreRange, VolumeSpread, Weight, WeightSpread } from "../src/measures.tsx";
import { BOOT_SCRIPT } from "../src/scripts/boot.ts";
import { UNITS_KEY } from "../src/scripts/prefs.ts";
import type { MeasureUnit } from "../src/scripts/units.ts";
import {
  formatCardWeight,
  formatImperial,
  formatInches,
  formatPounds,
  formatWeightDifference,
} from "../src/scripts/units.ts";
import { formatGramsPerLitre } from "../src/view.ts";

/** U+202F, the narrow no-break space between a number and its unit, and between thousands. */
const N = " ";

describe("metric values", () => {
  it("keep every number on one line with its unit", () => {
    expect(formatGrams(520)).toBe(`520${N}g`);
    expect(formatGrams(1480)).toBe(`1${N}480${N}g`);
    expect(formatWeight(812)).toBe(`812${N}g`);
    expect(formatWeight(1234)).toBe(`1.23${N}kg`);
    expect(formatCapacity(20.5)).toBe(`20.5${N}L`);
    expect(formatCm(482, false)).toBe(`48.2${N}cm`);
    expect(formatGramsPerLitre(27.1)).toBe(`27.1${N}g/L`);
    // The metric text of each unit label (formatMetric went with the controls' data-v fallback, units rule 1).
    expect(formatWeight(520)).toBe(`520${N}g`);
    expect(formatWeight(1234)).toBe(`1.23${N}kg`);
    expect(formatCapacity(30)).toBe(`30${N}L`);
    expect(formatCm(480, false)).toBe(`48${N}cm`);
    expect(formatGramsPerLitre(36.4)).toBe(`36.4${N}g/L`);
  });

  it("writes a laptop size with a double prime", () => {
    expect(formatLaptop(16)).toBe("16″");
    expect(formatLaptop(15.5)).toBe("15.5″");
  });

  it("writes the chart's ticks and rate labels the same way", () => {
    const chart = chartGeometry([
      { x: 20, y: 600 },
      { x: 30, y: 1500 },
    ] as Parameters<typeof chartGeometry>[0]);
    expect(chart.xTicks[0]?.label).toMatch(/^\d+ L$/);
    expect(chart.yTicks.map((t) => t.label)).toContain(`1${N}000${N}g`);
    for (const tick of chart.yTicksLb) expect(tick.label).toMatch(/^\d\.\d lb$/);
    const metric = chart.slots.flatMap((slot) => slot.metric ?? []);
    const imperial = chart.slots.flatMap((slot) => slot.imperial ?? []);
    expect(metric.length).toBeGreaterThan(0);
    expect(imperial.length).toBeGreaterThan(0);
    for (const ray of metric) expect(ray.label).toBe(`${ray.rate}${N}g/L`);
    for (const ray of imperial) expect(ray.label).toBe(`${ray.rate}${N}L/lb`);
  });
});

const IMPERIAL: readonly (readonly [MeasureUnit, number, string])[] = [
  ["g", 340, `12.0${N}oz`],
  ["g", 520, `1.15${N}lb`],
  ["mm", 480, `18.9${N}in`],
  ["gpl", 36.4, `12.5${N}L/lb`],
];

describe("imperial values", () => {
  it("keep every number on one line with its unit", () => {
    for (const [unit, value, expected] of IMPERIAL) expect(formatImperial(unit, value)).toBe(expected);
  });

  it("keep the maker's own figures and the differences on one line with their units too (units rule 1)", () => {
    const printedPounds = { pounds: 2.6, asPrinted: null, converted: false };
    const printedOunces = { pounds: 3.22, asPrinted: "3 lb 3.5 oz", converted: false };
    expect(formatPounds(printedPounds)).toBe(`2.6${N}lb`);
    expect(formatPounds({ pounds: 1.71, asPrinted: null, converted: true })).toBe(`1.71${N}lb`);
    expect(formatCardWeight(printedPounds)).toBe(`2.6${N}lb`);
    expect(formatCardWeight(printedOunces)).toBe(`3${N}lb 3.5${N}oz (3.22${N}lb)`);
    expect(formatInches(19.25, false)).toBe(`19.25${N}in`);
    expect(formatInches(20.5, true)).toBe(`20.5${N}in`);
    const a = { pounds: 1.94, asPrinted: "31 oz", converted: false };
    const b = { pounds: 1.71, asPrinted: "27.4 oz", converted: false };
    expect(formatWeightDifference(a, b, 102)).toBe(`3.6${N}oz`);
  });

  it("never convert a volume: there are no cubic inches (units rule 5)", () => {
    // @ts-expect-error "l" is not a MeasureUnit: a volume reads in litres in both unit systems.
    expect(() => formatImperial("l", 22)).toThrow();
  });

  it("are written the same way by the boot snippet, from the build's own markup", () => {
    const root = document.createElement("div");
    const dispose = render(
      () => (
        <>
          <Weight g={340} />
          <Weight g={520} />
          <Length mm={480} converted={false} />
          <PerLitre v={36.4} />
          <Litres l={22} />
        </>
      ),
      root,
    );
    document.body.innerHTML = root.innerHTML;
    dispose();
    localStorage.setItem(UNITS_KEY, "imperial");
    try {
      new Function(BOOT_SCRIPT)();
      const spans = [...document.body.querySelectorAll("span")];
      expect(spans.slice(0, IMPERIAL.length).map((el) => el.textContent)).toEqual(IMPERIAL.map(([, , text]) => text));
      expect(spans[IMPERIAL.length]?.textContent).toBe(`22${N}L`);
    } finally {
      localStorage.clear();
      delete document.documentElement.dataset.units;
      document.body.innerHTML = "";
    }
  });
});

function ranges(view: () => JSX.Element): [string | undefined, string | undefined] {
  const root = document.createElement("div");
  const dispose = render(view, root);
  const out: [string | undefined, string | undefined] = [
    root.querySelector(".u-m")?.textContent ?? undefined,
    root.querySelector(".u-i")?.textContent ?? undefined,
  ];
  dispose();
  return out;
}

describe("ranges", () => {
  it("write a shared unit once, with a closed en dash, in both unit systems", () => {
    expect(ranges(() => <WeightSpread grams={[520, 1480]} pounds={[`1.15${N}lb`, `3.26${N}lb`]} />)).toEqual([
      `520–1${N}480${N}g`,
      `1.15–3.26${N}lb`,
    ]);
    expect(ranges(() => <WeightSpread grams={[520, 1480]} pounds={[`1.1${N}lb`, `3.26${N}lb`]} />)).toEqual([
      `520–1${N}480${N}g`,
      `1.1–3.26${N}lb`,
    ]);
    expect(ranges(() => <PerLitreRange range={[20, 40]} />)).toEqual([`20.0–40.0${N}g/L`, `11.3–22.7${N}L/lb`]);
  });

  it("write a volume range once, in litres, the same in both unit systems (units rule 5)", () => {
    const root = document.createElement("div");
    const dispose = render(() => <VolumeSpread range={[22, 30]} />, root);
    expect(root.querySelector(".litres")?.textContent).toBe(`22–30${N}L`);
    expect(root.querySelector(".u-m, .u-i, [data-unit]")).toBeNull();
    dispose();
  });

  it("keep both units, spaced, when the ends differ in unit", () => {
    expect(ranges(() => <WeightSpread grams={[340, 520]} pounds={[`12.0${N}oz`, `1.15${N}lb`]} />)[1]).toBe(
      `12.0${N}oz – 1.15${N}lb`,
    );
  });

  it("give a grams-per-litre range its litres-per-pound copy in the markup, so no script converts it", () => {
    const root = document.createElement("div");
    const dispose = render(() => <PerLitreRange range={[42.6, 44.1]} />, root);
    // The imperial copy is L/lb, ends swapped (the inverse), not the metric range reversed; and it holds no
    // measurement span for a script to convert, so it reads the same with or without script.
    expect(root.querySelector(".u-i")?.textContent).toBe(`10.3–10.6${N}L/lb`);
    expect(root.querySelector(".u-i")?.textContent).not.toContain("g/L");
    expect(root.querySelector(".u-i [data-unit], .u-m [data-unit]")).toBeNull();
    dispose();
    expect(ranges(() => <PerLitreRange range={[17.3, 36.4]} sep=" to " />)).toEqual([
      `17.3 to 36.4${N}g/L`,
      `12.5 to 26.2${N}L/lb`,
    ]);
  });

  it("keep a worded range's word, with the unit once", () => {
    expect(ranges(() => <PerLitreRange range={[20, 40]} sep=" to " />)[0]).toBe(`20.0 to 40.0${N}g/L`);
  });

  it("show one measurement, convertible by the scripts, when both ends match", () => {
    const root = document.createElement("div");
    const dispose = render(() => <WeightSpread grams={[812, 812]} pounds={[`1.79${N}lb`, `1.79${N}lb`]} />, root);
    expect(root.querySelector('[data-unit="g"]')?.textContent).toBe(`812${N}g`);
    expect(root.querySelector(".u-m")).toBeNull();
    dispose();
  });
});
