import { describe, expect, it } from "vitest";
import {
  CUBIC_INCHES_PER_LITRE,
  formatImperial,
  formatMetric,
  GRAMS_PER_OUNCE,
  GRAMS_PER_POUND,
  MM_PER_INCH,
  parseCanonicalValue,
  parseUnit,
} from "../src/scripts/units.ts";

describe("unit and value parsing", () => {
  it("accepts only g, l and mm as canonical units", () => {
    expect(parseUnit("g")).toBe("g");
    expect(parseUnit("l")).toBe("l");
    expect(parseUnit("mm")).toBe("mm");
    for (const bad of [null, undefined, "", "kg", "L", "G", "cm", "in", "oz", "lb"]) {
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
    expect(CUBIC_INCHES_PER_LITRE).toBeCloseTo(1_000_000 / 25.4 ** 3, 12);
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

  it("converts litres to whole cubic inches rounded to the nearest integer, thousands separated by U+202F", () => {
    expect(formatImperial("l", 0)).toBe("0\u202fcu\u202fin");
    expect(formatImperial("l", 15)).toBe("915\u202fcu\u202fin");
    expect(formatImperial("l", 20.5)).toBe("1\u202f251\u202fcu\u202fin");
    expect(formatImperial("l", 30)).toBe("1\u202f831\u202fcu\u202fin");
  });

  it("converts millimetres to inches rounded to 1 decimal place", () => {
    expect(formatImperial("mm", 0)).toBe("0.0\u202fin");
    expect(formatImperial("mm", 25)).toBe("1.0\u202fin");
    expect(formatImperial("mm", 254)).toBe("10.0\u202fin");
    expect(formatImperial("mm", 480)).toBe("18.9\u202fin");
    expect(formatImperial("mm", 500)).toBe("19.7\u202fin");
  });
});

describe("formatMetric", () => {
  it("matches the site's static metric rendering for g, l and mm", () => {
    expect(formatMetric("g", 520)).toBe("520\u202fg");
    expect(formatMetric("g", 1000)).toBe("1.00\u202fkg");
    expect(formatMetric("g", 1005)).toBe("1.01\u202fkg");
    expect(formatMetric("g", 1234)).toBe("1.23\u202fkg");
    expect(formatMetric("l", 30)).toBe("30\u202fL");
    expect(formatMetric("l", 20.5)).toBe("20.5\u202fL");
    expect(formatMetric("mm", 480)).toBe("480\u202fmm");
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

  it("falls back to grams per litre to one decimal in metric", () => {
    expect(formatMetric("gpl", 36.4)).toBe("36.4\u202fg/L");
    expect(formatMetric("gpl", 40)).toBe("40.0\u202fg/L");
  });
});
