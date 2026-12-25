import { expect, it } from "vitest";
import { largeList } from "../large.ts";
import { copied } from "./names.ts";

it("copies bags that can render at the shared scale, including the last crossbody", () => {
  const [first, second] = largeList(2);
  if (!first || !second) throw new Error("Missing synthetic bags");
  const fitted = { ...first, slug: "dsptch-unit-shoulder-bag", category: "sling" as const };
  const plain = { ...second, category: "crossbody" as const };
  expect(copied([fitted, plain], 26, 40)).toBe(plain);
  expect(copied([{ ...fitted, category: "crossbody" }, plain], 40, 40)).toBe(plain);
});
