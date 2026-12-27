import { expect, it } from "vitest";
import { largeList } from "../large.ts";
import { copied } from "./names.ts";

it("copies bags with one set of drawings, the last of them a crossbody", () => {
  const [first, second] = largeList(2);
  if (!first || !second) throw new Error("Missing synthetic bags");
  const row = { view: "front" as const, file: "drawings/x/sketch/x-sketch-front.svg", version: "white" };
  const several = { ...first, category: "sling" as const, drawings: [row] };
  const plain = { ...second, category: "crossbody" as const };
  expect(copied([several, plain], 26, 40)).toBe(plain);
  expect(copied([{ ...several, category: "crossbody" }, plain], 40, 40)).toBe(plain);
});
