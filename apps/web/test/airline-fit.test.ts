import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { fitAssets, pack } from "../build/fit.ts";
import type { Piece, Row } from "../src/scripts/airlines.ts";
import airlines, { compare } from "../src/scripts/airlines.ts";
import { add, checkedDate, speaker, unpack } from "../src/scripts/fit.ts";

it("builds pinned summary and rules descriptors whose hex paths and SRI digests match emitted bytes", () => {
  const base = mkdtempSync(join(tmpdir(), "cj-fit-assets-"));
  try {
    const exportPath = join(base, "site.catalogue.json");
    const fitDir = `${exportPath}.fit`;
    mkdirSync(fitDir);
    const writeRaw = (kind: string, payload: unknown) => {
      const raw = JSON.stringify(payload);
      const hex = createHash("sha256").update(raw).digest("hex");
      writeFileSync(join(fitDir, `${kind}-${hex}.json`), raw);
    };
    writeRaw("summary", { sample: [] });
    writeRaw("rules", { bags: { sample: [] }, rows: [] });
    const { files, summary } = fitAssets(exportPath, { summary: ".s{}", rules: ".r{}" });
    expect(Object.keys(summary).sort((a, b) => a.localeCompare(b))).toEqual(["integrity", "url"]);
    const summaryText = files.get(summary.url.slice(1));
    expect(summaryText).toBeDefined();
    const summaryHash = createHash("sha256")
      .update(summaryText as string)
      .digest();
    expect(summary).toEqual({
      url: `/assets/summary-${summaryHash.toString("hex")}.json`,
      integrity: `sha256-${summaryHash.toString("base64")}`,
    });
    const parsedSummary = JSON.parse(summaryText as string) as {
      rules: { url: string; integrity: string };
      css: string;
    };
    expect(parsedSummary.css).toBe(".s{}");
    const rulesText = files.get(parsedSummary.rules.url.slice(1));
    expect(rulesText).toBeDefined();
    const rulesHash = createHash("sha256")
      .update(rulesText as string)
      .digest();
    expect(parsedSummary.rules).toEqual({
      url: `/assets/rules-${rulesHash.toString("hex")}.json`,
      integrity: `sha256-${rulesHash.toString("base64")}`,
    });
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

it("scores independent totals inclusively and chooses the largest signed gap in a tie", () => {
  for (const [total, rank] of [
    [11155, 0],
    [11500, 1],
    [11845, 1],
    [11846, 2],
  ] as const) {
    expect(compare([[3, 11500, 115, 45]], [0, 0, 0, total])).toMatchObject({ rank, gap: total - 11500 });
  }
  expect(
    compare(
      [
        [0, 5500, 55, 22],
        [1, 4000, 40, 16],
      ],
      [5400, 4100],
    ),
  ).toMatchObject({ rank: 1, gap: 100 });
});

it("keeps a strict total at equality Close and counts undated airlines like dated ones", () => {
  const panel = document.createElement("div");
  const date = "2026-12-19";
  const data: Parameters<typeof airlines>[1] = {
    help: "",
    bags: { sample: [[[5000, 4000, 2500], 1500, date, date]] },
    rows: [
      [
        "A",
        "https://example.org",
        date,
        ["Europe"],
        [[[3, 11500, 115, 45]], "", 10, 1, ["< 115 cm", "< 45 in"], ["10 kg", "22 lb"]],
        [5, "", 0, 0, 0, 0],
      ],
      [
        "B",
        "https://example.com",
        null,
        ["Europe"],
        [[[0, 5500, 55, 22]], "", 5, 0, ["55 cm", "22 in"], ["5 kg", "11 lb"]],
        [4, "", 0, 0, 0, 0],
      ],
      [
        "C",
        "https://example.net",
        null,
        ["Asia"],
        [[[0, 4500, 45, 18]], "", 10, 0, ["45 cm", "18 in"], ["10 kg", "22 lb"]],
        [5, "", 0, 0, 0, 0],
      ],
    ],
  };
  let bars: number[][] = [];
  airlines(
    panel,
    data,
    "sample",
    () => 0,
    add,
    (counts) => {
      bars = counts;
    },
    checkedDate,
    speaker,
  );
  expect(panel.textContent).toContain("Checked 19 Dec 2026");
  expect(bars).toEqual([
    [1, 1, 1, 0],
    [0, 2, 1, 0],
    [0, 0, 0, 3],
    [0, 0, 0, 3],
  ]);
  expect(panel.textContent).toContain("must be below the limit");
  expect(panel.textContent).toContain("Medium 15%");
  const text = (selector: string) => [...panel.querySelectorAll(selector)].map((e) => e.textContent);
  expect(text("tbody th span:last-child")).toEqual(["Checked 19 Dec 2026", "Undated", "Undated"]);
  expect(text("tbody tr:nth-child(2) td b")).toEqual(["Fits", "Heavy 30%", "No published size", "No published weight"]);
  expect(text("tbody tr:nth-child(3) td b")).toEqual(["No", "Medium 15%", "No personal item"]);
  [...panel.querySelectorAll("button")].find((b) => b.textContent === "Checked only")?.click();
  expect(text("tbody th a")).toEqual(["A"]);
});

it("shows the count at every key but has a screen reader hear it once, after a pause", () => {
  vi.useFakeTimers();
  try {
    const panel = document.createElement("div");
    const date = "2026-12-19";
    const none: Piece = [5, "", 0, 0, 0, 0];
    const row = (name: string): Row => [name, "https://example.org", date, ["Europe"], none, none];
    const drawn = vi.fn();
    airlines(
      panel,
      {
        help: "",
        bags: { sample: [[[5000, 4000, 2500], 1500, date, date]] },
        rows: ["Bird Air", "Birdsong", "Finch"].map(row),
      },
      "sample",
      () => 0,
      add,
      drawn,
      checkedDate,
      speaker,
    );
    vi.runAllTimers();
    const live = () => [...panel.querySelectorAll("*")].filter((e) => e.ariaLive === "polite");
    const heard = () => live().map((e) => e.textContent);
    const status = panel.querySelector("output") as HTMLOutputElement;
    const search = panel.querySelector("input") as HTMLInputElement;
    expect(live()).not.toContain(status);
    const before = heard();
    expect(before.join()).toContain("3 of 3 airlines");
    for (const [text, matches] of [
      ["b", 2],
      ["bi", 2],
      ["bird", 2],
      ["bird a", 1],
    ] as const) {
      search.value = text;
      search.oninput?.(new InputEvent("input"));
      vi.advanceTimersByTime(0);
      expect(status.textContent).toBe(`${matches} of ${matches} airlines`);
      vi.advanceTimersByTime(300);
      expect(heard()).toEqual(before);
    }
    vi.advanceTimersByTime(1000);
    expect(heard()).toEqual(["1 of 1 airlines, Bird Air"]);
    // The bars keep to the airlines chosen, so nothing above the box changes at a key.
    expect(drawn).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("packs the rules download smaller and unpacks it to exactly what the pipeline wrote", () => {
  const rules: Omit<Parameters<typeof airlines>[1], "help"> = {
    rows: [
      [
        "A",
        "https://example.org",
        "2026-12-19",
        ["Europe", "Asia"],
        [
          [
            [0, 5500, 55, 22],
            [1, 3500, 35, 14],
            [2, 2000, 20, 8],
            [3, 11500, 115, "≈45.3"],
          ],
          "Economy",
          8,
          1,
          ["55 × 35 × 20 cm · < 115 cm total", "22 × 14 × 8 in · < ≈45.3 in total"],
          ["8 kg shared", "≈17.6 lb shared"],
        ],
        [
          [[3, 11500, "≈115", 45]],
          "",
          4,
          0,
          ["≤ ≈115 cm total", "≤ 45 in total"],
          ["4 kg · in the cabin", "≈8.8 lb · in the cabin"],
        ],
      ],
      ["B", "https://example.com", null, ["Asia"], [0, "", "inf", 0, 0, 0], [5, "", 0, 0, 0, 0]],
      [
        "C",
        "https://example.net",
        null,
        ["Europe"],
        [4, "Basic fare", 7, 0, 0, ["7 kg", "≈15.4 lb"]],
        [4, "", 0, 0, 0, 0],
      ],
    ],
    bags: {
      same: [
        [[2100, 1150, 200], 180, "2026-12-21", "2026-12-21"],
        [[2100, 1150, 200], 180, "2026-12-21", "2026-12-21"],
        [[2100, 1150, 200], 180, "2026-12-21", "2026-12-21"],
      ],
      mixed: [
        [[5000, 4000, 2500], 1500, "2026-12-04", "2026-12-07"],
        [[5200, 4000, 2500], 1600, "2026-12-04", "2026-12-04"],
        null,
        [[5000, 4000, 2500], 1500, "2026-12-04", "2026-12-07"],
        null,
      ],
      none: [],
    },
  };
  const text = JSON.stringify(pack(rules));
  expect(JSON.parse(text).bags.mixed.filter((v: unknown) => v === null)).toHaveLength(2);
  expect(text.length).toBeLessThan(JSON.stringify(rules).length);
  expect(unpack({ help: "", ...JSON.parse(text) })).toEqual({ help: "", ...rules });
  const [row] = rules.rows;
  if (!row) throw new Error("missing row");
  const misprinted = [...row.slice(0, 4), [...row[4].slice(0, 4), ["55 × 35 cm", "22 × 14 in"], row[4][5]], row[5]];
  expect(() => pack({ ...rules, rows: [misprinted as typeof row] })).toThrow("A: printed size does not follow");
});
