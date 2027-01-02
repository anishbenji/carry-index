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
    expect(passes({ ...whole, front: { ...body, left: 1, right: 9 } })).toBe(true);
    expect(passes({ ...whole, iso: { of, length: 21 } })).toBe(true);
    expect(passes({ none: ["back"], front: body, side: body })).toBe(true);
    expect(passes({ none: ["side"], front: body, back: body })).toBe(true);
    expect(passes({ none: ["side", "iso"], front: body, back: body })).toBe(true);
    expect(passes({ none: ["side", "back"], front: body, iso: { of, length: 21 } })).toBe(true);
    expect(passes({ none: ["side", "back", "iso"], front: body })).toBe(true);
    expect(passes({ none: ["front", "side", "back"] })).toBe(true);
    expect(passes({ none: ["front", "back", "iso"], side: body })).toBe(true);
  });

  it("refuses any other list of views left out", () => {
    for (const none of [
      [],
      ["front"],
      ["iso"],
      ["back", "iso"],
      ["front", "back"],
      ["front", "iso"],
      ["back", "side"],
      ["iso", "side"],
      ["side", "side"],
      ["top"],
    ])
      expect(refusedAt({ none }), none.join()).toContain(none[0] === "top" ? "none.0" : "none");
  });

  it("refuses a view that is neither measured nor left out, and one that is both", () => {
    expect(refusedAt({ side: body })).toEqual(["front"]);
    expect(refusedAt({ front: body })).toEqual(["side"]);
    expect(refusedAt({ none: ["back"], front: body })).toEqual(["side"]);
    expect(refusedAt({ none: ["back"], side: body })).toEqual(["front"]);
    expect(refusedAt({ none: ["back"], ...whole })).toEqual(["back"]);
    expect(refusedAt({ none: ["side"], front: body })).toEqual(["back"]);
    expect(refusedAt({ none: ["side", "iso"], front: body })).toEqual(["back"]);
    expect(refusedAt({ none: ["side", "iso"], back: body })).toEqual(["front"]);
    expect(refusedAt({ none: ["side", "iso"], front: body, back: body, iso: { of, length: 21 } })).toEqual(["iso"]);
    expect(refusedAt({ none: ["front", "back", "iso"] })).toEqual(["side"]);
    expect(refusedAt({ none: ["front", "back", "iso"], ...whole })).toEqual(["front", "back"]);
    expect(refusedAt({ none: ["side"], ...whole })).toEqual(["side"]);
    expect(refusedAt({ none: ["side", "back"], front: body, back: body })).toEqual(["back"]);
    expect(refusedAt({ none: ["side", "back", "iso"], front: body, iso: { of, length: 21 } })).toEqual(["iso"]);
  });

  it("takes how full the set is drawn, in litres, and nothing that is no volume", () => {
    expect(passes({ ...whole, volume: 62 })).toBe(true);
    for (const volume of [0, -1, "62 L"]) expect(refusedAt({ ...whole, volume }), String(volume)).toEqual(["volume"]);
  });

  it("refuses a view without its mark or one of its three figures", () => {
    for (const field of ["of", "top", "bottom", "middle"])
      expect(refusedAt({ ...whole, side: { ...body, [field]: undefined } }), field).toEqual([`side.${field}`]);
    for (const wrong of ["0a1b2c3", "0A1B2C3D", "0a1b2c3d4"])
      expect(refusedAt({ ...whole, side: { ...body, of: wrong } }), wrong).toEqual(["side.of"]);
  });

  it("refuses one edge without the other, and edges on a view that has none", () => {
    for (const edge of [{ left: 1 }, { right: 9 }])
      expect(refusedAt({ ...whole, front: { ...body, ...edge } })).toEqual(["front"]);
    expect(refusedAt({ ...whole, side: { ...body, left: 1, right: 9 } })).toEqual(["side"]);
    expect(refusedAt({ ...whole, back: { ...body, left: 1, right: 9 } })).toEqual(["back"]);
  });

  it("takes a back whose upright line is the depth only with both its edges", () => {
    const lying = { ...body, upright: "depth", left: 1, right: 9 };
    expect(passes({ ...whole, back: lying })).toBe(true);
    for (const lost of ["upright", "left", "right"])
      expect(refusedAt({ ...whole, back: { ...lying, [lost]: undefined } }), lost).toEqual(["back"]);
    expect(refusedAt({ ...whole, back: { ...lying, upright: "width" } })).toEqual(["back.upright"]);
    for (const view of ["front", "side"]) expect(refusedAt({ ...whole, [view]: lying }), view).toEqual([view]);
  });

  it("measures no body on a ¾, only a length above 0", () => {
    expect(refusedAt({ ...whole, iso: body })).toContain("iso");
    for (const length of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(refusedAt({ ...whole, iso: { of, length } }), String(length)).toEqual(["iso.length"]);
  });

  it("takes the versions drawn off their published proportions only with a reason", () => {
    const [versions, reason] = [["example-sling-black"], "Drawn as its photo shows it."];
    expect(passes({ ...whole, proportions: { versions, reason } })).toBe(true);
    for (const blank of [undefined, "", " \n"])
      expect(refusedAt({ ...whole, proportions: { versions, reason: blank } })).toEqual(["proportions.reason"]);
    for (const wrong of [undefined, [], "example-sling-black"])
      expect(refusedAt({ ...whole, proportions: { versions: wrong, reason } })).toEqual(["proportions.versions"]);
    expect(refusedAt({ ...whole, proportions: { versions: [""], reason } })).toEqual(["proportions.versions.0"]);
    expect(refusedAt({ ...whole, proportions: { versions, reason, share: 1.2 } })).toEqual(["proportions"]);
  });

  it("takes the product a bag is one size of, as text with no space at its ends", () => {
    expect(passes({ ...whole, product: "Example Duffel" })).toBe(true);
    for (const product of ["", " ", "Example Duffel ", 400, ["example-duffel-20l"]])
      expect(refusedAt({ ...whole, product }), String(product)).toEqual(["product"]);
  });

  it("takes one choice with its reason, a class or a length", () => {
    const reason = "Drawn rolled.";
    for (const choice of [{ class: 400 }, { length: 475 }])
      for (const set of [whole, { none: ["front", "side", "back"] }])
        expect(passes({ ...set, chosen: { ...choice, reason } })).toBe(true);
    for (const both of [{}, { class: 400, length: 475 }])
      expect(refusedAt({ ...whole, chosen: { ...both, reason } })).toEqual(["chosen"]);
    for (const wrong of [350, "400", 0])
      expect(refusedAt({ ...whole, chosen: { class: wrong, reason } }), String(wrong)).toEqual(["chosen.class"]);
    for (const wrong of [0, -475, 475.5, Number.POSITIVE_INFINITY])
      expect(refusedAt({ ...whole, chosen: { length: wrong, reason } }), String(wrong)).toContain("chosen.length");
    for (const blank of [undefined, "", " \n"])
      expect(refusedAt({ ...whole, chosen: { length: 475, reason: blank } })).toEqual(["chosen.reason"]);
    expect(refusedAt({ ...whole, chosen: { length: 475, reason, note: "x" } })).toEqual(["chosen"]);
  });

  it("refuses a field it does not know", () => {
    expect(refusedAt({ ...whole, note: "x" })).toEqual([""]);
    expect(refusedAt({ ...whole, front: { ...body, width: 5 } })).toEqual(["front"]);
  });
});
