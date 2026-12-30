// @vitest-environment node
import { expect, it } from "vitest";
import { drawingTables } from "../build/drawing-tables.ts";
import { REAL, REAL_INPUTS } from "./drawing-tables.ts";

const row = (code: string, more: object = {}) => ({
  view: "front",
  file: `drawings/${code}/sketch/${code}-sketch-front.svg`,
  ...more,
});
const tables =
  (...declared: { slug: string; drawings: ReturnType<typeof row>[] }[]) =>
  () =>
    drawingTables({ declared, measures: {} });

it("finds every real set's folder", () => {
  expect(drawingTables(REAL_INPUTS)).toEqual(REAL);
});

it("gives a bag's own set and those of its versions, its expanded size and its states a folder each", () => {
  const drawings = [
    row("bag"),
    row("bag", { view: "open" }),
    row("bag-white", { version: "bag-white" }),
    row("bag-open", { expanded: true }),
    row("bag-46l", { state: "46 L" }),
  ];
  expect(tables({ slug: "bag", drawings })().folders).toEqual({
    bag: "bag",
    "bag#bag-white": "bag-white",
    "bag#expanded": "bag-open",
    "bag#46 L": "bag-46l",
  });
});

it("stops on a set with drawings in two folders", () => {
  expect(tables({ slug: "bag", drawings: [row("bag"), row("other")] })).toThrow(
    "bag: its drawings are in two folders, bag and other",
  );
});

it("stops on a folder two sets name", () => {
  const second = "drawings/bag: both bag and tote name it";
  expect(tables({ slug: "bag", drawings: [row("bag")] }, { slug: "tote", drawings: [row("bag")] })).toThrow(second);
  expect(tables({ slug: "bag", drawings: [row("bag"), row("bag", { version: "bag-white" })] })).toThrow(
    "drawings/bag: both bag and bag#bag-white name it",
  );
});

it("stops on a drawing outside a set's sketch folder", () => {
  for (const file of ["drawings/bag/front.svg", "bag/sketch/front.svg", "drawings/bag/sketch/old/front.svg"])
    expect(tables({ slug: "bag", drawings: [{ ...row("bag"), file }] }), file).toThrow(`bag: ${file} is not in`);
});
