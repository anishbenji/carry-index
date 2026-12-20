import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { fitAssets } from "../build/fit.ts";
import airlines, { compare } from "../src/scripts/airlines.ts";
import { add, checkedDate } from "../src/scripts/fit.ts";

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

it("keeps a strict total at equality Close and undated figures out of every band", () => {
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
        [[[3, 11500, 115, 45]], "", 10, 1, 0, ["< 115 cm", "< 45 in"], ["10 kg", "22 lb"]],
        [5, "", 0, 0, 0, 0, 0],
      ],
      [
        "B",
        "https://example.com",
        null,
        ["Europe"],
        [6, "", 0, 0, ["Earlier", "Earlier"], 0, 0],
        [6, "", 0, 0, ["Earlier", "Earlier"], 0, 0],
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
  );
  expect(panel.textContent).toContain("Checked 19 Dec 2026");
  expect(bars).toEqual([
    [0, 1, 0, 1],
    [0, 1, 0, 1],
    [0, 0, 0, 2],
    [0, 0, 0, 2],
  ]);
  expect(panel.textContent).toContain("must be below the limit");
  expect(panel.textContent).toContain("Medium 15%");
  expect(panel.textContent).toContain("Being checked");
});
