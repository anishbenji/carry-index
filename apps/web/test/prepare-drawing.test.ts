// @vitest-environment node
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { absolutePoints, rawProblem } from "../../../tools/drawings/against-raw.ts";
import { cutAtItsFrame } from "../../../tools/drawings/paint.ts";
import type { Paint } from "../../../tools/drawings/prepare.ts";
import { allSets, prepareDrawing, prepareSet } from "../../../tools/drawings/prepare.ts";
import {
  checkPrepared,
  checkPreparedSet,
  compactDrawing,
  gridDrawing,
  inkFrame,
  inRawFrame,
  loadDrawings,
  reframe,
  servedDrawing,
  viewBoxOf,
} from "../build/drawings.ts";
import type { PreparedRow } from "../build/prepared-drawings.ts";
import { digest, measureMark, PREPARED_ROWS, readRows, writeRows } from "../build/prepared-drawings.ts";
import { edgeBytes } from "../build/site.ts";

const svg = (d: string, viewBox = "10 20 400 400") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}"><path fill="#111" fill-rule="evenodd" d="${d}"/></svg>`;

const ring = (cx: number, cy: number, r: number, points = 90): string =>
  `M${Array.from({ length: points }, (_, i) => {
    const angle = (2 * Math.PI * i) / points;
    return `${+(cx + r * Math.cos(angle)).toFixed(1)} ${+(cy + r * Math.sin(angle)).toFixed(1)}`;
  }).join(" ")}Z`;

/** Rounding to the grid makes this one smaller to download. */
const ROUND = svg([50, 80, 110, 140].map((r) => ring(210, 220, r)).join(""));
/** Whole coordinates: the grid only makes them longer. */
const SQUARE = svg("M30 40 330 40 330 390 30 390ZM60 70 300 70 300 360 60 360Z");
const STROKED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#ddd" d="M0 0 100 0 100 100Z"/><path fill="none" stroke="#111" stroke-width="2.5" d="M10.5 10 90 90Q95 95 90 20"/></svg>`;

/** `ROUND` as it would be prepared off the grid, which downloads larger. */
const ungridded = () => {
  const text = reframe(compactDrawing(ROUND), viewBoxOf(ROUND), inkFrame(ROUND));
  const row: PreparedRow = { raw: digest(ROUND), frame: [10, 20, 400, 400], grid: 1, file: digest(text) };
  return { text, row };
};

describe("prepareDrawing", () => {
  it("gives the bytes the site serves today, with the frame and grid they no longer show", () => {
    for (const [raw, grid] of [
      [ROUND, 3],
      [SQUARE, 1],
    ] as const) {
      const { text, row } = prepareDrawing(raw);
      expect(text).toBe(reframe(servedDrawing(raw), viewBoxOf(raw), inkFrame(raw)));
      expect(row).toEqual({ raw: digest(raw), frame: [10, 20, 400, 400], grid, file: digest(text) });
      expect(viewBoxOf(text).map((n) => n / row.grid)).toEqual(inkFrame(raw));
    }
  });

  it("puts a prepared drawing back in its raw frame, at its own grid", () => {
    const { text, row } = prepareDrawing(ROUND);
    expect(inRawFrame(text, row)).toBe(servedDrawing(ROUND));
  });

  it("writes paths at least 30 % shorter than a raw drawing's", () => {
    // Four-digit coordinates to a tenth in steps of about two units, as raw drawings have.
    const raw = svg([500, 530].map((r) => ring(2210, 1220, r, 1600)).join(""), "1000 0 2500 2500");
    expect(compactDrawing(raw).length).toBeLessThan(raw.length * 0.7);
    expect(prepareDrawing(raw).text.length).toBeLessThan(raw.length * 0.7);
  });

  it("takes the form that is smaller to download", () => {
    const size = ({ text }: { text: string }) => edgeBytes(text);
    expect(size(prepareDrawing(ROUND))).toBeLessThan(size(ungridded()));
  });

  it("refuses a drawing that was not cleaned, and a frame in fractions", () => {
    expect(() => prepareDrawing(ROUND.replace("<path", "<metadata>x</metadata><path"))).toThrow(/not cleaned/);
    expect(() => prepareDrawing(ROUND.replace("10 20 400 400", "10 20 400.5 400"))).toThrow(/whole/);
  });
});

describe("a set's rows", () => {
  const rows = { "bag-sketch-iso.svg": prepareDrawing(ROUND).row, "bag-sketch-front.svg": prepareDrawing(SQUARE).row };
  const text = writeRows(rows);

  it("reads back what it writes, in name order", () => {
    expect(readRows("bag", text)).toEqual(rows);
    expect(Object.keys(JSON.parse(text))).toEqual(["bag-sketch-front.svg", "bag-sketch-iso.svg"]);
  });

  it.each([
    ["a second key for one file", text.replace("{\n", `{\n  "bag-sketch-iso.svg": {},\n`)],
    ["an extra field", text.replace('"grid": 1,', '"grid": 1,\n    "note": "x",')],
    ["another grid", text.replace('"grid": 1', '"grid": 2')],
    ["a frame in fractions", text.replace("[10, 20, 400, 400]", "[10, 20, 400.5, 400]")],
    ["a frame with no height", text.replace("[10, 20, 400, 400]", "[10, 20, 400, 0]")],
    ["a short digest", text.replace(/"file": "\w{10}/, '"file": "')],
    ["another set's drawing", text.replace("bag-sketch-front", "sack-sketch-front")],
    ["other spacing", text.replaceAll("\n", "")],
    ["no drawings", "{}\n"],
    ["no object", "[]\n"],
    ["no JSON", ""],
  ])("refuses %s", (_, changed) => {
    expect(changed).not.toBe(text);
    expect(() => readRows("bag", changed)).toThrow(/drawings\/bag\/sketch\/prepared\.json: /);
  });
});

describe("absolutePoints", () => {
  it("reads curves whole, among relative steps", () => {
    expect(absolutePoints("M1 2Q3 4 5 6C1 1 2 2 9 9S3 3 4 4l1 1ZL7 7")).toEqual([
      { cmd: "M", pts: [1, 2] },
      { cmd: "Q", pts: [3, 4, 5, 6] },
      { cmd: "C", pts: [1, 1, 2, 2, 9, 9] },
      { cmd: "S", pts: [3, 3, 4, 4] },
      { cmd: "L", pts: [5, 5] },
      { cmd: "Z", pts: [] },
      { cmd: "L", pts: [7, 7] },
    ]);
  });
});

describe("rawProblem", () => {
  /** `text` with the numbers of its first path's first point after `M` or `m` replaced. */
  const shifted = (text: string, by: number) =>
    text.replace(/(d="[Mm])(-?[\d.]+)/, (_, start: string, x: string) => `${start}${+(Number(x) + by).toFixed(1)}`);
  const onGrid = prepareDrawing(ROUND);
  const plain = ungridded();

  it("passes both forms, and a stroked path beside a filled one", () => {
    for (const [raw, { text, row }] of [
      [ROUND, onGrid],
      [ROUND, plain],
      [SQUARE, prepareDrawing(SQUARE)],
      [STROKED, prepareDrawing(STROKED)],
    ] as const)
      expect(rawProblem(raw, text, row)).toBeUndefined();
  });

  it("refuses a point more than 0.05 of a unit away, or 1/3 on the grid", () => {
    expect(rawProblem(ROUND, shifted(plain.text, 0.1), { grid: 1 })).toMatch(/path 1 .*more than 0\.05/);
    expect(rawProblem(ROUND, shifted(onGrid.text, 2), { grid: 3 })).toMatch(/path 1 .*more than 1\/3/);
  });

  it("refuses an outline that is gone or added, and one with a corner cut off", () => {
    const three = svg([50, 80, 110].map((r) => ring(210, 220, r)).join(""));
    const five = svg([50, 80, 110, 140, 170].map((r) => ring(210, 220, r)).join(""));
    for (const { row } of [onGrid, plain])
      for (const other of [three, five]) {
        const text = row.grid === 3 ? gridDrawing(other) : compactDrawing(other);
        expect(rawProblem(ROUND, text, row)).toMatch(/outlines, not 4|commands differ/);
      }
    const cut = svg("M90 40 330 40 330 390 30 390 30 100Z");
    const whole = svg("M30 40 330 40 330 390 30 390Z");
    expect(rawProblem(whole, gridDrawing(cut), { grid: 3 })).toMatch(/more than 1\/3/);
  });

  it("refuses a curve in place of a grid line, even one whose first handle is where the line ends", () => {
    const line = svg("M30 40 330 40 330 390 30 390Z");
    for (const curve of ["C990 120 9 9 999 999", "S990 120 999 999", "Q990 120 999 999"]) {
      const text = svg(`M90 120${curve}L990 1170 90 1170Z`, "30 60 1200 1200");
      expect(rawProblem(line, text, { grid: 3 }), curve).toMatch(/curve/);
    }
  });

  it("refuses an outline left open where the raw one is closed", () => {
    const open = compactDrawing(gridDrawing(ROUND)).replace(/z"/, '"');
    expect(rawProblem(ROUND, open, { grid: 3 })).toMatch(/more than 1\/3/);
  });

  it("refuses any other change: a colour, a line's width, a path more or less", () => {
    const { text, row } = prepareDrawing(STROKED);
    for (const changed of [
      text.replace("#111", "#222"),
      text.replace('stroke-width="2.5"', 'stroke-width="3"'),
      text.replace("</svg>", '<path fill="#111" d="M0 0 1 1"/></svg>'),
      text.replace(/<path[^>]*>/, ""),
    ]) {
      expect(changed).not.toBe(text);
      expect(rawProblem(STROKED, changed, row)).toMatch(/more than its frame/);
    }
  });

  it("refuses a change to a path it only copies, one with curves the site leaves alone", () => {
    const raw = svg("M10 20C30 40 50 60 70 80Z");
    expect(rawProblem(raw, raw, { grid: 1 })).toBeUndefined();
    expect(rawProblem(raw, raw.replace("30 40", "30 40.01"), { grid: 1 })).toMatch(/changed, not copied/);
  });

  it("refuses one longer than the raw drawing", () => {
    expect(rawProblem(SQUARE, SQUARE.replace("M30 40 ", "M30.00 40.00 "), { grid: 1 })).toMatch(/longer/);
  });
});

describe("checkPrepared", () => {
  const drawing = prepareDrawing(ROUND);
  /** A changed file or row, with the digest that makes the row match the file. */
  const check =
    (text: string, row: Partial<PreparedRow> = {}) =>
    () =>
      checkPrepared(text, { ...drawing.row, file: digest(text), ...row }, "bag-sketch-iso.svg");
  const framed = (viewBox: string) => drawing.text.replace(/(viewBox=")[^"]*/, `$1${viewBox}`);

  it("takes what the import tool writes, stroked and filled, on either grid", () => {
    for (const { text, row } of [drawing, ungridded(), prepareDrawing(SQUARE), prepareDrawing(STROKED)])
      expect(() => checkPrepared(text, row, "bag-sketch-iso.svg")).not.toThrow();
  });

  it("refuses a file that is not the one in its row", () => {
    expect(() => checkPrepared(framed("390 420 480 481"), drawing.row, "bag-sketch-iso.svg")).toThrow(/not the file/);
  });

  it("refuses a raw drawing, and one the site would not serve", () => {
    expect(check(ROUND, { grid: 1 })).toThrow(/shortened/);
    expect(check(drawing.text.replace("<path", "<metadata>x</metadata><path"))).toThrow(/cleaned/);
  });

  it("refuses a drawing whose ink cannot be measured, at import and in the build", () => {
    const moved = (text: string) => text.replace(/<path.*\/>/, '<g transform="translate(1 1)">$&</g>');
    const found = 'cannot trim its frame to its ink: found transform="translate(1 1)"';
    expect(() => prepareDrawing(moved(ROUND))).toThrow(found);
    expect(check(moved(drawing.text))).toThrow(found);
  });

  it("refuses another grid or raw frame than its own", () => {
    expect(viewBoxOf(ungridded().text)[0] % 3).not.toBe(0);
    expect(check(ungridded().text, { grid: 3 })).toThrow(/grid/);
    expect(check(drawing.text, { grid: 1 })).toThrow(/frame/);
    expect(check(drawing.text, { frame: [10, 20, 300, 400] })).toThrow(/frame/);
  });

  it("refuses a frame that was not trimmed to the ink, and one that cuts it", () => {
    const [x, y, width, height] = viewBoxOf(drawing.text);
    expect(check(framed([x - 6, y, width + 6, height].join(" ")))).toThrow(/ink/);
    expect(check(framed([x, y, width, height - 3].join(" ")))).toThrow(/ink/);
  });
});

describe("checkPreparedSet", () => {
  const [front, iso] = [prepareDrawing(SQUARE), prepareDrawing(ROUND)];
  const rows = { "bag-sketch-front.svg": front.row, "bag-sketch-iso.svg": iso.row };
  const texts = new Map([
    ["bag-sketch-front.svg", front.text],
    ["bag-sketch-iso.svg", iso.text],
  ]);

  it("gives the rows of a set whose files all match", () => {
    expect(checkPreparedSet("bag", texts, writeRows(rows))).toEqual(rows);
  });

  it("refuses a set without rows, a file without one, a row without a file, and two files swapped", () => {
    const only = { "bag-sketch-front.svg": front.row };
    expect(() => checkPreparedSet("bag", texts, undefined)).toThrow(/bag-sketch-front\.svg: .*no row/);
    expect(() => checkPreparedSet("bag", texts, writeRows(only))).toThrow(/bag-sketch-iso\.svg: .*no row/);
    expect(() => checkPreparedSet("bag", new Map([...texts].slice(0, 1)), writeRows(rows))).toThrow(
      /bag-sketch-iso\.svg: .*no file/,
    );
    const swapped = new Map([
      ["bag-sketch-front.svg", iso.text],
      ["bag-sketch-iso.svg", front.text],
    ]);
    expect(() => checkPreparedSet("bag", swapped, writeRows(rows))).toThrow(/bag-sketch-front\.svg: .*not the file/);
  });
});

/** Stands in for the browser: `e2e/prepared-drawings.spec.ts` tests the painting itself. */
const passes: Paint = async () => [];

describe("with a store", () => {
  let [root, repo, store] = ["", "", ""];
  const put = (folder: string, set: string, view: string, text: string) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${set}-sketch-${view}.svg`), text);
  };
  const raw = (set: string, view: string, text: string) => put(join(store, set), set, view, text);
  const sketch = (set: string) => join(repo, "drawings", set, "sketch");
  const read = (set: string, name: string) => readFileSync(join(sketch(set), name), "utf8");

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "prepare-"));
    [repo, store] = [join(root, "repo"), join(root, "store")];
    for (const folder of [join(repo, "drawings"), store]) mkdirSync(folder, { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  describe("prepareSet", () => {
    it("writes every drawing of the set and its rows, and removes one the store no longer has", async () => {
      raw("bag", "front", SQUARE);
      raw("bag", "iso", ROUND);
      put(join(store, "bag", "original"), "bag", "side", ROUND);
      put(sketch("bag"), "bag", "back", SQUARE);
      await prepareSet(repo, store, "bag", passes);
      expect(readdirSync(sketch("bag")).sort()).toEqual(["bag-sketch-front.svg", "bag-sketch-iso.svg", PREPARED_ROWS]);
      const rows = readRows("bag", read("bag", PREPARED_ROWS));
      expect(rows["bag-sketch-iso.svg"]).toEqual(prepareDrawing(ROUND).row);
      expect(read("bag", "bag-sketch-iso.svg")).toBe(prepareDrawing(ROUND).text);
    });

    it("paints each drawing in its raw frame against the raw one, and writes nothing when one fails", async () => {
      raw("bag", "front", SQUARE);
      raw("bag", "iso", ROUND);
      const paint = vi.fn<Paint>(async (_, shown) => (shown === servedDrawing(ROUND) ? ["a line moved"] : []));
      await expect(prepareSet(repo, store, "bag", paint)).rejects.toThrow(/bag-sketch-iso\.svg: a line moved/);
      for (const drawing of [SQUARE, ROUND]) {
        const { text, row } = prepareDrawing(drawing);
        expect(paint).toHaveBeenCalledWith(drawing, servedDrawing(drawing), cutAtItsFrame(text, row));
      }
      expect(existsSync(sketch("bag"))).toBe(false);
    });

    /** `SQUARE` with its ink this many units outside the raw frame, over the top and to the left. */
    const outside = (top: number, left = 0) =>
      SQUARE.replace(/viewBox="[^"]*"/, `viewBox="${30 + left} ${40 + top} 400 400"`);

    it("refuses ink too far outside the raw frame, as the build does, and writes nothing", async () => {
      raw("bag", "front", outside(2));
      await prepareSet(repo, store, "bag", passes);
      raw("other", "front", outside(3));
      await expect(prepareSet(repo, store, "other", passes)).rejects.toThrow(
        "other-sketch-front.svg: its frame passes the raw frame in its row",
      );
      expect(existsSync(sketch("other"))).toBe(false);
    });

    it("lets two named drawings go 4 units over the top edge, and no further", async () => {
      const set = "matador-30l-packable-duffel";
      raw(set, "front", outside(4));
      raw(set, "iso", outside(4));
      await prepareSet(repo, store, set, passes);
      for (const [view, text] of [
        ["front", outside(5)],
        ["iso", outside(5)],
        ["front", outside(0, 4)],
        ["side", outside(4)],
      ] as const) {
        raw(set, view, text);
        await expect(prepareSet(repo, store, set, passes), view).rejects.toThrow(
          `${set}-sketch-${view}.svg: its frame`,
        );
        raw(set, view, outside(0));
      }
    });

    it("writes those two so that the build loads them", async () => {
      const set = "matador-30l-packable-duffel";
      raw(set, "front", outside(4));
      raw(set, "iso", outside(4));
      await prepareSet(repo, store, set, passes);
      const views = { front: "front", iso: "three-quarter" } as const;
      const drawings = Object.entries(views).map(([name, view]) => ({
        view,
        file: `drawings/${set}/sketch/${set}-sketch-${name}.svg`,
      }));
      const rowsFile = join(repo, "drawings", set, "sketch", PREPARED_ROWS);
      const row = readRows(set, readFileSync(rowsFile, "utf8"))[`${set}-sketch-front.svg`];
      if (!row) throw new Error("the front has no row");
      const front = { of: measureMark(row), top: 0, bottom: row.frame[3], middle: 200 };
      const measures = { [set]: { none: ["side" as const, "back" as const], front } };
      const { files } = loadDrawings(repo, [{ slug: set, drawings }], { folders: { [set]: set }, measures }, {}, {});
      expect(new Set(files.keys())).toEqual(new Set(drawings.map(({ file }) => file)));
    });

    it("refuses a set the store does not have, and a file that is not one of its drawings", async () => {
      await expect(prepareSet(repo, store, "bag", passes)).rejects.toThrow(/bag/);
      raw("bag", "front", SQUARE);
      writeFileSync(join(store, "bag", "notes.svg"), SQUARE);
      await expect(prepareSet(repo, store, "bag", passes)).rejects.toThrow(/notes\.svg/);
    });
  });

  it("refuses a sketch folder that is a link, and writes nothing through it", async () => {
    raw("bag", "front", SQUARE);
    const outside = join(root, "outside");
    put(outside, "bag", "front", ROUND);
    mkdirSync(join(repo, "drawings", "bag"));
    symlinkSync(outside, sketch("bag"));
    await expect(prepareSet(repo, store, "bag", passes)).rejects.toThrow(/drawings\/bag\/sketch is a link/);
    expect(readdirSync(outside)).toEqual(["bag-sketch-front.svg"]);
    expect(readFileSync(join(outside, "bag-sketch-front.svg"), "utf8")).toBe(ROUND);
  });

  // The merge check, the daily check and an import are all this one call, followed by a comparison of the files.
  describe("preparing a set again", () => {
    const files = () => Object.fromEntries(readdirSync(sketch("bag")).map((name) => [name, read("bag", name)]));
    let before: Record<string, string> = {};
    beforeEach(async () => {
      raw("bag", "front", SQUARE);
      raw("bag", "iso", ROUND);
      await prepareSet(repo, store, "bag", passes);
      before = files();
    });
    const commit = (texts: Record<string, string>, rows: Record<string, PreparedRow>) => {
      for (const [view, text] of Object.entries(texts)) put(sketch("bag"), "bag", view, text);
      const all = { ...readRows("bag", read("bag", PREPARED_ROWS)), ...rows };
      writeFileSync(join(sketch("bag"), PREPARED_ROWS), writeRows(all));
    };
    const [iso, front] = [prepareDrawing(ROUND), prepareDrawing(SQUARE)];

    it("changes nothing in one that is right", async () => {
      await prepareSet(repo, store, "bag", passes);
      expect(files()).toEqual(before);
    });

    it.each([
      [
        "a damaged drawing whose hand-written row matches it",
        () => {
          const damaged = iso.text.replace(/(d="m\d+ \d+ 0) 11/, "$1 31");
          expect(damaged).not.toBe(iso.text);
          const row = { ...iso.row, file: digest(damaged) };
          expect(() => checkPrepared(damaged, row, "bag-sketch-iso.svg")).not.toThrow();
          commit({ iso: damaged }, { "bag-sketch-iso.svg": row });
        },
      ],
      [
        "the form that downloads larger, with its own row",
        () => {
          const { text, row } = ungridded();
          expect(() => checkPrepared(text, row, "bag-sketch-iso.svg")).not.toThrow();
          commit({ iso: text }, { "bag-sketch-iso.svg": row });
        },
      ],
      [
        "two views swapped with their rows",
        () =>
          commit(
            { front: iso.text, iso: front.text },
            { "bag-sketch-front.svg": iso.row, "bag-sketch-iso.svg": front.row },
          ),
      ],
      [
        "a row changed alone",
        () => commit({}, { "bag-sketch-iso.svg": { ...iso.row, raw: digest("another raw file") } }),
      ],
      ["a drawing deleted", () => rmSync(join(sketch("bag"), "bag-sketch-front.svg"))],
    ])("puts back %s, so the files differ from the committed ones", async (_, damage) => {
      damage();
      expect(files()).not.toEqual(before);
      await prepareSet(repo, store, "bag", passes);
      expect(files()).toEqual(before);
    });

    it("follows a raw file replaced in the store, and one removed from it", async () => {
      raw("bag", "iso", SQUARE);
      await prepareSet(repo, store, "bag", passes);
      expect(read("bag", "bag-sketch-iso.svg")).toBe(front.text);
      rmSync(join(store, "bag", "bag-sketch-iso.svg"));
      await prepareSet(repo, store, "bag", passes);
      expect(readdirSync(sketch("bag")).sort()).toEqual(["bag-sketch-front.svg", PREPARED_ROWS]);
    });
  });

  it("lists the sets of the repository and the store, so one the store lacks stops an import of all", async () => {
    put(sketch("old"), "old", "front", SQUARE);
    mkdirSync(join(repo, "drawings", "notes"));
    raw("new", "front", SQUARE);
    mkdirSync(join(store, ".git"));
    expect(allSets(repo, store)).toEqual(new Set(["new", "old"]));
    await expect(prepareSet(repo, store, "old", passes)).rejects.toThrow(/the store has no drawings of old/);
  });
});
