import { describe, expect, it } from "vitest";
import { formatCapacity, formatWeight } from "../src/format.ts";
import * as units from "../src/scripts/units.ts";
import {
  formatImperial,
  GRAMS_PER_OUNCE,
  GRAMS_PER_POUND,
  MM_PER_INCH,
  parseCanonicalValue,
  parseUnit,
} from "../src/scripts/units.ts";
import { formatGramsPerLitre } from "../src/view.ts";

describe("unit and value parsing", () => {
  it("accepts only g, mm and gpl as canonical units: litres are never converted (units rule 5)", () => {
    expect(parseUnit("g")).toBe("g");
    expect(parseUnit("mm")).toBe("mm");
    expect(parseUnit("gpl")).toBe("gpl");
    for (const bad of [null, undefined, "", "l", "kg", "L", "G", "cm", "in", "oz", "lb"]) {
      expect(parseUnit(bad), String(bad)).toBeNull();
    }
  });

  it("parses non-negative finite decimal strings and rejects empty or malformed values", () => {
    expect(parseCanonicalValue("0")).toBe(0);
    expect(parseCanonicalValue("520")).toBe(520);
    expect(parseCanonicalValue("20.5")).toBe(20.5);
    for (const bad of [null, undefined, "", " ", "-5", "520 g", "1e3", "NaN", "Infinity", ".5", "5."]) {
      expect(parseCanonicalValue(bad), String(bad)).toBeNull();
    }
  });
});

describe("formatImperial", () => {
  it("uses exact international conversion factors", () => {
    expect(GRAMS_PER_POUND).toBe(453.59237);
    expect(GRAMS_PER_OUNCE).toBeCloseTo(453.59237 / 16, 12);
    expect(MM_PER_INCH).toBe(25.4);
  });

  it("converts grams below 1 lb (453.59237 g) to ounces rounded to 1 decimal place", () => {
    expect(formatImperial("g", 0)).toBe("0.0\u202foz");
    expect(formatImperial("g", 100)).toBe("3.5\u202foz");
    expect(formatImperial("g", 250)).toBe("8.8\u202foz");
    expect(formatImperial("g", 340)).toBe("12.0\u202foz");
    expect(formatImperial("g", 453)).toBe("16.0\u202foz");
  });

  it("converts grams at or above 1 lb to pounds rounded to 2 decimal places", () => {
    expect(formatImperial("g", 454)).toBe("1.00\u202flb");
    expect(formatImperial("g", 520)).toBe("1.15\u202flb");
    expect(formatImperial("g", 812)).toBe("1.79\u202flb");
    expect(formatImperial("g", 1000)).toBe("2.20\u202flb");
    expect(formatImperial("g", 1234)).toBe("2.72\u202flb");
  });

  it("has no volume case and no cubic-inch factor: volume stays in litres in both units (units rule 5)", () => {
    expect(Object.keys(units)).not.toContain("CUBIC_INCHES_PER_LITRE");
    // @ts-expect-error "l" is not a MeasureUnit: there is nothing to convert a volume to.
    expect(() => formatImperial("l", 30)).toThrow();
  });

  it("converts millimetres to inches rounded to 1 decimal place", () => {
    expect(formatImperial("mm", 0)).toBe("0.0\u202fin");
    expect(formatImperial("mm", 25)).toBe("1.0\u202fin");
    expect(formatImperial("mm", 254)).toBe("10.0\u202fin");
    expect(formatImperial("mm", 480)).toBe("18.9\u202fin");
    expect(formatImperial("mm", 500)).toBe("19.7\u202fin");
  });
});

// formatMetric went with the controls' data-v fallback (they restore the metric text from data-m): the metric text a
// unit label starts with comes from the build's formatters, each number joined to its unit by U+202F.
describe("metric text of a unit label", () => {
  it("matches the site's static metric rendering for g, l and gpl", () => {
    expect(formatWeight(520)).toBe("520\u202fg");
    expect(formatWeight(1000)).toBe("1.00\u202fkg");
    expect(formatWeight(1005)).toBe("1.01\u202fkg");
    expect(formatWeight(1234)).toBe("1.23\u202fkg");
    expect(formatCapacity(30)).toBe("30\u202fL");
    expect(formatCapacity(20.5)).toBe("20.5\u202fL");
    expect(formatGramsPerLitre(36.4)).toBe("36.4\u202fg/L");
    expect(formatGramsPerLitre(40)).toBe("40.0\u202fg/L");
  });
});

describe('grams per litre (data-unit="gpl")', () => {
  it("is a unit of its own", () => {
    expect(parseUnit("gpl")).toBe("gpl");
  });

  it("shows litres per pound in imperial, as v29 does, to one decimal: the higher, the lighter for its size", () => {
    expect(formatImperial("gpl", 36.4)).toBe("12.5\u202fL/lb");
    expect(formatImperial("gpl", 17.3)).toBe("26.2\u202fL/lb");
    expect(formatImperial("gpl", 56.1)).toBe("8.1\u202fL/lb");
  });
});
