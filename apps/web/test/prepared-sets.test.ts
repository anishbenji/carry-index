// @vitest-environment node

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { checkTracked } from "../../../tools/drawings/prepare.ts";
import { DRAWINGS } from "./drawing-tables.ts";
import { prepareFixtures } from "./prepare-fixtures.ts";

const RAW = '<svg viewBox="0 0 10 20"><path d="M0 0L10 0L10 20L0 20Z"/></svg>';

it("holds only prepared drawings in the repository, each with its row", { timeout: 60_000 }, () => {
  const sets = checkTracked(join(import.meta.dirname, "../../.."));
  expect(sets).toEqual(expect.arrayContaining(Object.values(DRAWINGS)));
});

it("refuses a drawing without a row, a row without a drawing and one out of place, in a set no bag names", () => {
  const repo = mkdtempSync(join(tmpdir(), "cj-tracked-"));
  const sketch = join(repo, "drawings/no-bag/sketch");
  const [front, side] = [join(sketch, "no-bag-sketch-front.svg"), join(sketch, "no-bag-sketch-side.svg")];
  const check = () => {
    execFileSync("git", ["add", "-A"], { cwd: repo });
    return checkTracked(repo);
  };
  try {
    execFileSync("git", ["init", "-q"], { cwd: repo });
    mkdirSync(sketch, { recursive: true });
    writeFileSync(front, RAW);
    expect(check, "no rows at all").toThrow("no-bag-sketch-front.svg: it has no row");
    prepareFixtures(repo);
    expect(check()).toEqual(["no-bag"]);

    writeFileSync(side, RAW);
    expect(check, "a raw drawing added").toThrow("no-bag-sketch-side.svg: it has no row");
    prepareFixtures(repo);
    writeFileSync(side, RAW);
    expect(check, "a raw drawing in place of its prepared one").toThrow("no-bag-sketch-side.svg: it is not the file");
    rmSync(side);
    expect(check, "a drawing deleted").toThrow("no-bag-sketch-side.svg: it has a row in prepared.json but no file");
    rmSync(front);
    expect(check, "only the rows left").toThrow("it has a row in prepared.json but no file");
    rmSync(join(sketch, "prepared.json"));

    writeFileSync(join(repo, "drawings/no-bag/loose.svg"), RAW);
    expect(check, "a drawing out of place").toThrow("drawings/no-bag/loose.svg: a drawing belongs in");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
