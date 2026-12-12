import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { Length, Litres, PerLitre, PerLitreRange, VolumeSpread, Weight, WeightSpread } from "../src/measures.tsx";
import { BOOT_SCRIPT } from "../src/scripts/boot.ts";
import { UNITS_KEY } from "../src/scripts/prefs.ts";
import type { MeasureUnit } from "../src/scripts/units.ts";

/** U+202F, the narrow no-break space between a number and its unit, and between thousands. */
const N = " ";

const IMPERIAL: readonly (readonly [MeasureUnit, number, string])[] = [
  ["g", 340, `12.0${N}oz`],
  ["g", 520, `1.15${N}lb`],
  ["mm", 480, `18.9${N}in`],
  ["gpl", 36.4, `12.5${N}L/lb`],
];

describe("imperial values", () => {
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

  it("show one measurement, convertible by the scripts, when both ends match", () => {
    const root = document.createElement("div");
    const dispose = render(() => <WeightSpread grams={[812, 812]} pounds={[`1.79${N}lb`, `1.79${N}lb`]} />, root);
    expect(root.querySelector('[data-unit="g"]')?.textContent).toBe(`812${N}g`);
    expect(root.querySelector(".u-m")).toBeNull();
    dispose();
  });
});
