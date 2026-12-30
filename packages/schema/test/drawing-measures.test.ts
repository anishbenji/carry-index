import { describe, expect, it } from "vitest";
import { drawingMeasuresSchema } from "../src/drawing-measures.ts";

const of = "0a1b2c3d";
const body = { of, top: 2, bottom: 18, middle: 5 };
const whole = { front: body, side: body, back: body };
const passes = (measures: object) => drawingMeasuresSchema.safeParse(measures).success;
/** Which views the refusal is about. */
const refusedAt = (measures: object) =>
  drawingMeasuresSchema.safeParse(measures).error?.issues.map(({ path }) => path.join("."));

describe("drawingMeasuresSchema", () => {
  it("takes a front, a side and a back, each optional figure, and a set that leaves views out on purpose", () => {
    expect(passes(whole)).toBe(true);
    expect(passes({ front: body, side: body }), "a back not drawn yet").toBe(true);
    expect(passes({ ...whole, front: { ...body, left: 1, right: 9, angle: -40 }, back: { ...body, angle: 40 } })).toBe(
      true,
    );
    expect(passes({ ...whole, iso: { of, length: 21 } })).toBe(true);
    expect(passes({ none: ["side"], front: body, back: body })).toBe(true);
    expect(passes({ none: ["side", "back"], front: body, iso: { of, length: 21 } })).toBe(true);
    expect(passes({ none: ["side", "back", "iso"], front: body })).toBe(true);
    expect(passes({ none: ["front", "side", "back"] })).toBe(true);
  });

  it("refuses any other list of views left out", () => {
    for (const none of [[], ["front"], ["back"], ["iso"], ["back", "side"], ["side", "iso"], ["side", "side"], ["top"]])
      expect(refusedAt({ none }), none.join()).toContain(none[0] === "top" ? "none.0" : "none");
  });

  it("refuses a view that is neither measured nor left out, and one that is both", () => {
    expect(refusedAt({ side: body })).toEqual(["front"]);
    expect(refusedAt({ front: body })).toEqual(["side"]);
    expect(refusedAt({ none: ["side"], front: body })).toEqual(["back"]);
    expect(refusedAt({ none: ["side"], ...whole })).toEqual(["side"]);
    expect(refusedAt({ none: ["side", "back"], front: body, back: body })).toEqual(["back"]);
    expect(refusedAt({ none: ["side", "back", "iso"], front: body, iso: { of, length: 21 } })).toEqual(["iso"]);
  });

  it("refuses a view without its mark or one of its three figures", () => {
    for (const field of ["of", "top", "bottom", "middle"])
      expect(refusedAt({ ...whole, side: { ...body, [field]: undefined } }), field).toEqual([`side.${field}`]);
    for (const wrong of ["0a1b2c3", "0A1B2C3D", "0a1b2c3d4"])
      expect(refusedAt({ ...whole, side: { ...body, of: wrong } }), wrong).toEqual(["side.of"]);
  });

  it("refuses one edge without the other, and edges or an angle on a view that has none", () => {
    for (const edge of [{ left: 1 }, { right: 9 }])
      expect(refusedAt({ ...whole, front: { ...body, ...edge } })).toEqual(["front"]);
    expect(refusedAt({ ...whole, side: { ...body, angle: 40 } })).toEqual(["side"]);
    expect(refusedAt({ ...whole, back: { ...body, left: 1, right: 9 } })).toEqual(["back"]);
  });

  it("measures no body on a ¾, only a length above 0", () => {
    expect(refusedAt({ ...whole, iso: body })).toContain("iso");
    for (const length of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(refusedAt({ ...whole, iso: { of, length } }), String(length)).toEqual(["iso.length"]);
  });

  it("refuses a field it does not know", () => {
    expect(refusedAt({ ...whole, note: "x" })).toEqual([""]);
    expect(refusedAt({ ...whole, front: { ...body, width: 5 } })).toEqual(["front"]);
  });
});
