import { expect, it } from "vitest";
import { checkedDetails } from "../src/chart-details.ts";

const front = "/drawings/example-pack/sketch/example-pack-sketch-front.svg?v=0a1b2c";
const details = {
  makers: ["Example"],
  fabrics: ["Ultra 200X", "Gridstop"],
  bags: [
    [0, front, [["", 0, "$100", 1]]],
    [
      0,
      null,
      [
        ["Large", 0, "", 1],
        ["Small", 1, "$90", 2],
      ],
    ],
  ],
};
const withDrawing = (address: unknown) => ({ ...details, bags: [[0, address, [["", 0, "", 1]]]] });
const withVersion = (version: unknown) => ({ ...details, bags: [[0, null, [version]]] });

it("accepts each bag's maker, front drawing and versions", () => {
  expect(checkedDetails.parse(details)).toEqual(details);
});

it.each([
  ["another host", `https://example.com${front}`],
  ["another host with no scheme", `//example.com${front}`],
  ["a climb out of the folder", "/drawings/../sketch/..-sketch-front.svg?v=0a1b2c"],
  ["a climb between the folders", "/drawings/example-pack/../example-pack-sketch-front.svg?v=0a1b2c"],
  ["another set's file", "/drawings/example-pack/sketch/other-pack-sketch-front.svg?v=0a1b2c"],
  ["another view", front.replace("front", "back")],
  ["another file type", front.replace(".svg", ".png")],
  ["no version", front.replace("?v=0a1b2c", "")],
  ["more after the version", `${front}&x=1`],
  ["a line after it", `${front}\n`],
  ["an empty address", ""],
])("refuses a drawing at %s", (_, address) => {
  expect(checkedDetails.safeParse(withDrawing(front)).success).toBe(true);
  expect(checkedDetails.safeParse(withDrawing(address)).success).toBe(false);
});

it.each([
  ["a field of its own", { ...details, notes: [] }],
  ["a fifth value in a version", withVersion(["", 0, "", 1, "more"])],
  ["a fourth value in a bag", { ...details, bags: [[0, null, [["", 0, "", 1]], "more"]] }],
  ["a bag with no version", { ...details, bags: [[0, null, []]] }],
  ["a maker that is not listed", { ...details, bags: [[1, null, [["", 0, "", 1]]]] }],
  ["a fabric that is not listed", withVersion(["", 2, "", 1])],
  ["a version with no point on the chart", withVersion(["", 0, "", 0])],
])("refuses %s", (_, changed) => {
  expect(checkedDetails.safeParse(changed).success).toBe(false);
});
