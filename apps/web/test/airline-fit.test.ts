import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import airlines, { compare } from "../src/scripts/airlines.ts";
import { add, checkedDate } from "../src/scripts/fit.ts";
import { digestAsset } from "../src/scripts/verified-asset.ts";

it("derives full hex and short base64url asset paths from one SHA-256 base64 digest", () => {
  // Include bytes whose base64 prefix contains both '+' (0xfb) and '/' (0xff) to verify base64url translation.
  const raw = Buffer.concat([
    Buffer.from([0xfb, 0xff, 0xfe]),
    createHash("sha256").update("sample").digest().subarray(3),
  ]);
  const b64 = raw.toString("base64");
  expect(digestAsset("summary", "json", b64, true)).toEqual({
    url: `/assets/summary-${raw.toString("hex")}.json`,
    integrity: `sha256-${b64}`,
  });
  expect(digestAsset("viewer", "css", b64)).toEqual({
    url: `/assets/viewer-${raw.toString("base64url").slice(0, 8)}.css`,
    integrity: `sha256-${b64}`,
  });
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
