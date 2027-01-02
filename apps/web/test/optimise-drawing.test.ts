// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  fitDrawing,
  inkDifference,
  limitFor,
  servedSize,
  simplifyDrawing,
  simplifyPathData,
  TOLERANCES,
} from "../../../tools/drawings/optimise.ts";
import {
  absentViews,
  optimiseSet,
  readSketch,
  SERVED_VIEWS,
  setArguments,
  sketchName,
} from "../../../tools/drawings/sketches.ts";
import { compactDrawing, viewBoxOf } from "../build/drawings.ts";

const REPO = new URL("../../../", import.meta.url).pathname;

const drawing = (d: string, viewBox = "0 0 100 100") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><path fill="#111" fill-rule="evenodd" d="${d}"/></svg>`;

type Point = [number, number];

const subpaths = (d: string): Point[][] =>
  [...d.matchAll(/M([^MZ]*)/g)].map(([, body = ""]) => {
    const n = body.trim().split(/\s+/).map(Number);
    return Array.from({ length: n.length / 2 }, (_, i): Point => [n[2 * i] ?? Number.NaN, n[2 * i + 1] ?? Number.NaN]);
  });

const circle = (cx: number, cy: number, r: number, points: number): string =>
  `M${Array.from({ length: points }, (_, i) => {
    const angle = (2 * Math.PI * i) / points;
    return `${(cx + r * Math.cos(angle)).toFixed(2)} ${(cy + r * Math.sin(angle)).toFixed(2)}`;
  }).join(" ")}Z`;

function distanceToRing(p: Point, ring: Point[]): number {
  return Math.min(
    ...ring.map((a, i) => {
      const b = ring[(i + 1) % ring.length] as Point;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const length = dx * dx + dy * dy;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    }),
  );
}

describe("simplifyPathData", () => {
  it("rounds to whole tenths and drops the points a straight edge does not need", () => {
    expect(simplifyPathData("M10.04 10.01 20.02 10.12 30.01 9.98 30.00 30.00 10.00 30.00Z", 0.3)).toBe(
      "M10 10 30 10 30 30 10 30Z",
    );
  });

  it("keeps a corner that stands out by more than the tolerance and drops one that does not", () => {
    expect(simplifyPathData("M0 0 10 0.4 20 0 20 20 0 20Z", 0.3)).toBe("M0 0 10 0.4 20 0 20 20 0 20Z");
    expect(simplifyPathData("M0 0 10 0.4 20 0 20 20 0 20Z", 0.5)).toBe("M0 0 20 0 20 20 0 20Z");
  });

  it.each(TOLERANCES)("keeps every point of a curve within %d of the new outline", (tolerance) => {
    const d = circle(50, 50, 30, 400);
    const [before = []] = subpaths(d);
    const [after = []] = subpaths(simplifyPathData(d, tolerance) ?? "");
    expect(after.length).toBeGreaterThan(8);
    expect(after.length).toBeLessThan(before.length / 4);
    for (const p of before) expect(distanceToRing(p, after)).toBeLessThanOrEqual(tolerance + Math.hypot(0.05, 0.05));
  });

  it("keeps the tip of a hairpin, which lies on the line through its ends", () => {
    expect(simplifyPathData("M0 0 50 0 10 0", 0.6)).toBe("M0 0 50 0 10 0");
  });

  it("keeps every outline: one too small for the tolerance keeps its points", () => {
    expect(simplifyPathData("M5 5 5.4 5 5.4 5.4 5 5.4ZM0 0 9 0 9 9Z", 0.6)).toBe(
      "M5 5 5.4 5 5.4 5.4 5 5.4ZM0 0 9 0 9 9Z",
    );
  });

  it("holds both ends of an open line", () => {
    expect(simplifyPathData("M0 0 5 0.1 10 0", 0.3)).toBe("M0 0 10 0");
  });

  it.each([
    ["a curve", "M0 0 Q5 5 10 0Z"],
    ["a relative command", "M0 0h10v10h-10z"],
    ["an odd number of coordinates", "M0 0 10 0 10Z"],
    ["a moveto without coordinates", "MZ"],
    ["a number it cannot read", "M0 0 1e3 0 10 10Z"],
    ["anything before the first moveto", "5 5M0 0 10 0 10 10Z"],
    ["two commas between numbers", "M0 0 10 0,, 10 10Z"],
    ["a comma after a command", "M,0 0 10 0 10 10Z"],
    ["a line after a closed outline", "M0 0 10 0 10 10Z L5 5"],
  ])("does not touch path data with %s", (_, d) => {
    expect(simplifyPathData(d, 0.3)).toBeUndefined();
  });
});

describe("simplifyDrawing", () => {
  it("changes only the path data: the viewBox, the fill and the fill rule stay", () => {
    const before = drawing("M10.04 10.01 20.02 10.12 30.01 9.98 30.00 30.00 10.00 30.00Z", "5 6 70 80");
    const after = simplifyDrawing(before, 0.3);
    expect(after).toBe(drawing("M10 10 30 10 30 30 10 30Z", "5 6 70 80"));
    expect(viewBoxOf(after)).toEqual([5, 6, 70, 80]);
  });

  it.each([
    ["a newline before d", (svg: string) => svg.replace(" d=", "\nd=")],
    ["spaces around =", (svg: string) => svg.replace(" d=", " d = ")],
  ])("finds the path data with %s, as the build does", (_, respell) => {
    const before = respell(drawing("M10.04 10.01 20.02 10.12 30.01 9.98 30.00 30.00 10.00 30.00Z"));
    expect(simplifyDrawing(before, 0.3)).toBe(respell(drawing("M10 10 30 10 30 30 10 30Z")));
  });

  it("reads only a d attribute as path data", () => {
    const title = '<title>a d="M0 0 5 0.1 10 0"</title><path';
    const before = drawing("M0 0 5 0.1 10 0 10 10Z").replace("<path", title);
    expect(simplifyDrawing(before, 0.3)).toBe(drawing("M0 0 10 0 10 10Z").replace("<path", title));
  });

  it("writes what the build can rewrite to relative commands, which the handoff's precision prevents", () => {
    const before = drawing(circle(50, 50, 30, 400));
    expect(compactDrawing(before)).toBe(before);
    expect(compactDrawing(simplifyDrawing(before, 0.3))).toContain(' d="m');
  });

  it.each([
    [
      "an element the build refuses",
      drawing("M0 0 9 0 9 9Z").replace("<path", "<script/><path"),
      "not a plain drawing",
    ],
    ["no viewBox", drawing("M0 0 9 0 9 9Z").replace(' viewBox="0 0 100 100"', ""), "no viewBox"],
    ["a viewBox of negative width", drawing("M0 0 9 0 9 9Z", "0 0 -9 9"), "no viewBox"],
    ["a curve", drawing("M0 0 Q5 5 10 0Z"), "only M, lines and Z"],
    ["malformed path data", drawing("M0 0 10 0,, 10 10Z"), "only M, lines and Z"],
    [
      "one path it cannot read beside one it can",
      drawing('M0 0 9 0 9 9Z"/><path d="M0 0h9v9h-9Z'),
      "only M, lines and Z",
    ],
    ["no path", '<svg viewBox="0 0 9 9"><title>empty</title></svg>', "only M, lines and Z"],
  ])("refuses a drawing with %s", (_, svg, reason) => {
    expect(() => simplifyDrawing(svg, 0.3)).toThrow(reason);
  });
});

describe("fitDrawing", () => {
  const before = drawing(Array.from({ length: 30 }, (_, i) => circle(50, 50, 10 + i * 1.23, 300)).join(""));

  it("stops at the smallest tolerance that fits", () => {
    const sizes = TOLERANCES.map((tolerance) => servedSize(simplifyDrawing(before, tolerance)));
    const limit = sizes[2] ?? 0;
    const expected = sizes.findIndex((size) => size <= limit);
    expect(expected).toBeGreaterThan(0);
    expect(fitDrawing(before, limit)).toMatchObject({ tolerance: TOLERANCES[expected], size: limit, fits: true });
    expect(fitDrawing(before, Number.POSITIVE_INFINITY).tolerance).toBe(0.3);
  });

  it("says so when the drawing is over its limit at 0.6, and never goes further", () => {
    expect(fitDrawing(before, 10)).toMatchObject({ tolerance: 0.6, fits: false });
    expect(Math.max(...TOLERANCES)).toBe(0.6);
  });
});

describe("limitFor", () => {
  const rows = [{ path: "apps/web/dist/client/drawings/**/*-{front,side}.svg", limit: "2 kB" }];

  it("takes the smaller of the two size checks that cover a drawing", () => {
    const front = limitFor(REPO, "drawings/abc/sketch/abc-sketch-front.svg", rows);
    const back = limitFor(REPO, "drawings/abc/sketch/abc-sketch-back.svg", rows);
    expect(front).toBe(2000);
    expect(back).toBeGreaterThan(2000);
    expect(limitFor(REPO, "drawings/abc/sketch/abc-sketch-front.svg", [])).toBe(back);
  });

  it("refuses a file no limit covers, and a limit it cannot read", () => {
    expect(() => limitFor(REPO, "elsewhere/abc.svg", rows)).toThrow("no readable size limit");
    const unreadable = [{ path: "apps/web/dist/client/drawings/**/*.svg", limit: "small" }];
    expect(() => limitFor(REPO, "drawings/abc/sketch/abc-sketch-front.svg", unreadable)).toThrow(
      "no readable size limit",
    );
  });
});

describe("inkDifference", () => {
  it("counts pixels that turn from ink to paper or back, over the original's ink", () => {
    expect(inkDifference([0, 0, 0, 0, 255, 255], [0, 0, 0, 255, 0, 255])).toBe(0.5);
    expect(inkDifference([0, 100, 255], [20, 127, 128])).toBe(0);
  });

  it("refuses renders it cannot compare", () => {
    expect(() => inkDifference([0, 0], [0])).toThrow("different sizes");
    expect(() => inkDifference([255], [0])).toThrow("no ink");
  });
});

describe("the command line's inputs", () => {
  it("names the files of a set", () => {
    expect(sketchName("cpp2-20", "front")).toBe("cpp2-20-sketch-front.svg");
    expect(sketchName("cpp2", "")).toBe("cpp2-sketch.svg");
  });

  it("takes only a plain set name, which becomes a folder", () => {
    expect(setArguments(["cpp2-20", "in", "x"], "u")).toEqual({ set: "cpp2-20", folder: "in", rest: ["x"] });
    for (const args of [[], ["cpp2"], ["../cpp2", "in"], ["a/b", "in"], ["", "in"]]) {
      expect(() => setArguments(args, "u")).toThrow("usage");
    }
  });

  it("refuses a file larger than the build takes, and returns nothing for a missing one", () => {
    const folder = mkdtempSync(join(tmpdir(), "cj-sketch-"));
    try {
      writeFileSync(join(folder, "a.svg"), "x".repeat(1_000_001));
      expect(() => readSketch(folder, "a.svg")).toThrow("larger than");
      expect(readSketch(folder, "b.svg")).toBeUndefined();
    } finally {
      rmSync(folder, { recursive: true });
    }
  });
});

describe("optimiseSet", () => {
  const view = drawing(circle(50, 50, 40, 300));
  const VIEWS = SERVED_VIEWS.map((name) => sketchName("abc", name));
  const SHEET = sketchName("abc", "");
  let root: string;
  let folder: string;
  let out: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "cj-set-"));
    folder = join(root, "in");
    out = join(root, "out");
    mkdirSync(folder);
    mkdirSync(out);
    for (const name of VIEWS) writeFileSync(join(folder, name), view);
    for (const name of [...VIEWS, SHEET]) writeFileSync(join(out, name), "replaced");
  });
  afterEach(() => rmSync(root, { recursive: true }));

  const contents = () =>
    Object.fromEntries(readdirSync(out).map((name) => [name, readFileSync(join(out, name), "utf8")]));
  const optimised = simplifyDrawing(view, 0.3);

  it.each(["side", "back"] as const)("imports just three views only for an explicitly absent %s", (left) => {
    const absent = sketchName("abc", left);
    const three = () => optimiseSet("abc", folder, out, () => 10000, [], [left]);
    rmSync(join(folder, absent));
    rmSync(join(out, absent));
    expect(() => optimiseSet("abc", folder, out, () => 10000)).toThrow(`${absent}: not in`);
    expect(three().fits).toBe(true);
    expect(new Set(readdirSync(out))).toEqual(new Set(VIEWS.filter((name) => name !== absent)));
    writeFileSync(join(folder, absent), view);
    expect(three).toThrow(`${absent}: conflicts`);
    rmSync(join(folder, absent));
    rmSync(join(folder, sketchName("abc", "iso")));
    expect(three).toThrow(/sketch-iso/);
  });

  it("imports a front and ¾ alone only for an explicitly absent side and back", () => {
    const [side, back] = [sketchName("abc", "side"), sketchName("abc", "back")];
    const pair = () => optimiseSet("abc", folder, out, () => 10000, [], ["side", "back"]);
    for (const name of [side, back]) for (const at of [folder, out]) rmSync(join(at, name));
    expect(() => optimiseSet("abc", folder, out, () => 10000, [], ["side"])).toThrow(/sketch-back/);
    expect(pair().fits).toBe(true);
    expect(new Set(readdirSync(out))).toEqual(new Set(["front", "iso"].map((view) => sketchName("abc", view))));
    writeFileSync(join(folder, back), view);
    expect(pair).toThrow(/sketch-back.*conflicts/);
  });

  it("imports a side alone only for an explicitly absent front, back and ¾", () => {
    const alone = () => optimiseSet("abc", folder, out, () => 10000, [], ["front", "back", "iso"]);
    const others = VIEWS.filter((name) => name !== sketchName("abc", "side"));
    for (const name of others) for (const at of [folder, out]) rmSync(join(at, name));
    expect(() => optimiseSet("abc", folder, out, () => 10000)).toThrow(/sketch-front/);
    expect(alone().fits).toBe(true);
    expect(readdirSync(out)).toEqual([sketchName("abc", "side")]);
    writeFileSync(join(folder, sketchName("abc", "iso")), view);
    expect(alone).toThrow(/sketch-iso.*conflicts/);
  });

  it("reads the views left out from the set's measures.json, and stops on a list it does not know", () => {
    const write = (measures: object) =>
      writeFileSync(join(root, "drawings/abc/sketch/measures.json"), JSON.stringify(measures));
    expect(absentViews(root, "abc"), "a new set").toEqual([]);
    mkdirSync(join(root, "drawings/abc/sketch"), { recursive: true });
    write({ front: { of: "00000000" } });
    expect(absentViews(root, "abc"), "every view drawn, though not all measured yet").toEqual([]);
    for (const none of [["back"], ["side", "back"], ["front", "back", "iso"]]) {
      write({ none });
      expect(absentViews(root, "abc")).toEqual(none);
    }
    for (const none of ["side", ["iso"], ["back", "side"], ["top"]]) {
      write({ none });
      expect(() => absentViews(root, "abc"), JSON.stringify(none)).toThrow("drawings/abc/sketch/measures.json: none");
    }
  });

  it("refuses a measures.json that is a link, is too large or is malformed, without repeating its text", () => {
    const set = join(root, "drawings/abc");
    const file = join(set, "sketch/measures.json");
    const outside = join(root, "outside");
    const refused = () => {
      try {
        absentViews(root, "abc");
      } catch (error) {
        return (error as Error).message;
      }
      return "accepted";
    };
    mkdirSync(join(set, "sketch"), { recursive: true });
    mkdirSync(join(outside, "sketch"), { recursive: true });
    writeFileSync(join(outside, "sketch/measures.json"), JSON.stringify({ none: ["side", "back"] }));

    const at = "drawings/abc/sketch/measures.json";
    for (const [text, reason] of [
      ['{ "none": private-words }', "is not valid JSON"],
      ["", "is not valid JSON"],
      ["[]", "is not an object"],
      ["null", "is not an object"],
      ['"private-words"', "is not an object"],
      ['{ "none": ["private-words"] }', "none is not a list of views to leave out"],
      ['{ "none": null }', "none is not a list of views to leave out"],
    ] as const) {
      writeFileSync(file, text);
      expect(refused(), text).toBe(`${at}: ${reason}`);
    }
    writeFileSync(file, '{ "none": ["side", "back"] }'.padEnd(1_000_001));
    expect(refused(), "too large").toBe(`${at}: it is larger than 1,000,000 bytes`);

    rmSync(file);
    symlinkSync(join(outside, "sketch/measures.json"), file);
    expect(refused(), "a linked file").toMatch(/^drawings\/abc\/sketch\/measures\.json: .*link/);
    rmSync(set, { recursive: true });
    symlinkSync(outside, set);
    expect(refused(), "a linked folder").toMatch(/^drawings\/abc.*link/);
  });

  it("imports numbered interiors together and refuses gaps and a fourth drawing", () => {
    const add = (suffix: string) => writeFileSync(join(folder, sketchName("abc", suffix)), view);
    add("open");
    add("open-3");
    expect(() => optimiseSet("abc", folder, out, () => 10000)).toThrow(/open-2/);
    add("open-2");
    expect(optimiseSet("abc", folder, out, () => 10000).fits).toBe(true);
    expect(readdirSync(out)).toHaveLength(VIEWS.length + 3);
    add("open-4");
    expect(() => optimiseSet("abc", folder, out, () => 10000)).toThrow(/open-4/);
  });

  it("refuses a set with both open and packed drawings before writing", () => {
    const before = contents();
    for (const extra of ["open", "packed"]) writeFileSync(join(folder, sketchName("abc", extra)), view);
    expect(() => optimiseSet("abc", folder, out, () => 10000)).toThrow("only one unscaled drawing allowed");
    expect(contents()).toEqual(before);
  });

  for (const extra of ["open", "packed"] as const) {
    it(`${extra}: writes five views when only the signed-off input has the extra view`, () => {
      const name = sketchName("abc", extra);
      writeFileSync(join(folder, name), view);
      expect(optimiseSet("abc", folder, out, () => 10000).fits).toBe(true);
      expect(contents()).toEqual(Object.fromEntries([...VIEWS, name].map((key) => [key, optimised])));
    });

    it.each(["output", "approval"])(
      `${extra}: stops before replacing anything when only %s has the extra view`,
      (side) => {
        const name = sketchName("abc", extra);
        if (side === "output") writeFileSync(join(out, name), view);
        const before = contents();
        expect(() => optimiseSet("abc", folder, out, () => 10000, side === "approval" ? [extra] : [])).toThrow(
          new RegExp(extra),
        );
        expect(contents()).toEqual(before);
      },
    );

    it(`${extra}: applies the same size gate to the extra view and writes all five together`, () => {
      const name = sketchName("abc", extra);
      for (const dir of [folder, out]) writeFileSync(join(dir, name), view);
      const before = contents();
      expect(optimiseSet("abc", folder, out, (key) => (key === name ? 10 : 10000)).fits).toBe(false);
      expect(contents()).toEqual(before);
      expect(optimiseSet("abc", folder, out, () => 10000).fits).toBe(true);
      expect(contents()).toEqual(Object.fromEntries([...VIEWS, name].map((key) => [key, optimised])));
    });
  }
  it("writes the four views and the sheet", () => {
    writeFileSync(join(folder, SHEET), view);
    expect(optimiseSet("abc", folder, out, () => 10_000).fits).toBe(true);
    expect(contents()).toEqual(Object.fromEntries([...VIEWS, SHEET].map((name) => [name, optimised])));
  });

  it.each([
    [
      "is larger than the build takes",
      `${view}${" ".repeat(1_000_000)}`,
      /abc-sketch\.svg: skipped, not served: .*larger/,
    ],
    [
      "has nothing to simplify",
      drawing("M0 0 Q5 5 10 0Z"),
      /abc-sketch\.svg: skipped, not served: .*only M, lines and Z/,
    ],
    ["is missing", undefined, /abc-sketch\.svg: the replaced file is removed/],
  ])("writes the four views and leaves no replaced sheet when the new one %s", (_, sheet, line) => {
    if (sheet) writeFileSync(join(folder, SHEET), sheet);
    const { fits, report } = optimiseSet("abc", folder, out, () => 10_000);
    expect(fits).toBe(true);
    expect(contents()).toEqual(Object.fromEntries(VIEWS.map((name) => [name, optimised])));
    expect(report.join("\n")).toMatch(line);
  });

  it("changes nothing when one served view is over its limit, or missing", () => {
    const before = contents();
    const back = sketchName("abc", "back");
    const { fits, report } = optimiseSet("abc", folder, out, (name) => (name === back ? 10 : 10_000));
    expect(fits).toBe(false);
    expect(report.join("\n")).toMatch(/abc-sketch-back\.svg: .*OVER at the largest tolerance, 0\.6/);
    expect(contents()).toEqual(before);
    rmSync(join(folder, back));
    expect(() => optimiseSet("abc", folder, out, () => 10_000)).toThrow("abc-sketch-back.svg: not in");
    expect(contents()).toEqual(before);
  });

  it("changes nothing when a served view has no viewBox", () => {
    const before = contents();
    writeFileSync(join(folder, sketchName("abc", "iso")), view.replace(/ viewBox="[^"]*"/, ""));
    expect(() => optimiseSet("abc", folder, out, () => 10_000)).toThrow("abc-sketch-iso.svg: drawing has no viewBox");
    expect(contents()).toEqual(before);
  });

  it("removes and reports every other old sketch of the set, and nothing else", () => {
    writeFileSync(join(out, "abc-sketch-with-frame.svg"), "replaced");
    const kept = ["abc-sketch.png", "abcd-sketch.svg", "notes.svg"];
    for (const name of kept) writeFileSync(join(out, name), "kept");
    const older = join(out, "_prev", "abc-sketch-with-frame.svg");
    mkdirSync(join(out, "_prev"));
    writeFileSync(older, "kept");
    mkdirSync(join(out, "abc-sketch-folder.svg"));
    const { report } = optimiseSet("abc", folder, out, () => 10_000);
    expect(report).toContain("abc-sketch-with-frame.svg: the replaced file is removed");
    expect(readdirSync(out).sort((a, b) => a.localeCompare(b, "en"))).toEqual(
      [...VIEWS, ...kept, "_prev", "abc-sketch-folder.svg"].sort((a, b) => a.localeCompare(b, "en")),
    );
    expect(readFileSync(older, "utf8")).toBe("kept");
  });

  it("removes no old sketch when a served view is over its limit", () => {
    writeFileSync(join(out, "abc-sketch-with-frame.svg"), "replaced");
    const before = contents();
    expect(optimiseSet("abc", folder, out, () => 10).fits).toBe(false);
    expect(contents()).toEqual(before);
  });

  it("refuses to overwrite the signed-off files: the same folder, a link to it, or a link to one file", () => {
    for (const name of VIEWS) writeFileSync(join(out, name), view);
    const before = contents();
    const link = join(root, "link");
    symlinkSync(out, link);
    const back = sketchName("abc", "back");
    rmSync(join(folder, back));
    symlinkSync(join(out, back), join(folder, back));
    for (const source of [out, link, folder]) {
      expect(() => optimiseSet("abc", source, out, () => 10_000)).toThrow("signed-off file itself");
      expect(contents()).toEqual(before);
    }
  });
});
