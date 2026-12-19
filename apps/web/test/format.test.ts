import { describe, expect, it } from "vitest";
import { formatCapacity, formatFabric, formatGrams } from "../src/format.ts";

describe("formatCapacity", () => {
  it("shows litres with the unit, keeping a published half litre", () => {
    expect(formatCapacity(30)).toBe("30\u202fL");
    expect(formatCapacity(20.5)).toBe("20.5\u202fL");
  });
});

describe("formatFabric", () => {
  it("names each listed fabric as it is written", () => {
    expect(formatFabric("uhmwpe")).toBe("UHMWPE");
    expect(formatFabric("ecopak")).toBe("EcoPak");
    expect(formatFabric("x-pac")).toBe("X-Pac");
    expect(formatFabric("nylon")).toBe("Nylon");
    expect(formatFabric("polyester")).toBe("Polyester");
    expect(formatFabric("canvas")).toBe("Canvas");
  });
});

describe("formatGrams", () => {
  it("shows whole grams, as v29 does, with a narrow no-break space between thousands", () => {
    expect(formatGrams(520)).toBe("520\u202fg");
    expect(formatGrams(1150)).toBe("1\u202f150\u202fg");
    expect(formatGrams(12345)).toBe("12\u202f345\u202fg");
  });
});
