import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sizesFile } from "../../../packages/deploy/src/airline-sizes.ts";
import { fitAssets, pack, packBag, SIZES_FILES, sizesFiles } from "../build/fit.ts";
import type { Piece, Row } from "../src/scripts/airlines.ts";
import airlines, { compare } from "../src/scripts/airlines.ts";
import { add, checkedDate, matching, speaker, unpack } from "../src/scripts/fit.ts";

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
      sizes: { url: string; integrity: string }[];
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
    expect(parsedSummary.sizes).toHaveLength(SIZES_FILES);
    for (const named of parsedSummary.sizes) {
      const sizesHash = createHash("sha256")
        .update(files.get(named.url.slice(1)) as string)
        .digest();
      expect(named).toEqual({
        url: `/assets/sizes-${sizesHash.toString("hex")}.json`,
        integrity: `sha256-${sizesHash.toString("base64")}`,
      });
    }
    const holding = parsedSummary.sizes[sizesFile("sample", SIZES_FILES)];
    expect(JSON.parse(files.get(holding?.url.slice(1) as string) as string)).toEqual({ sample: [] });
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
    bag: [[[5000, 4000, 2500], 1500, date, date]],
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
    () => 0,
    add,
    (counts) => {
      bars = counts;
    },
    checkedDate,
    speaker,
    matching,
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
        bag: [[[5000, 4000, 2500], 1500, date, date]],
        rows: ["Bird Air", "Birdsong", "Finch"].map(row),
      },
      () => 0,
      add,
      drawn,
      checkedDate,
      speaker,
      matching,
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

/** The airline list for these names, dated or not, as a reader and a screen reader meet it. Needs fake timers. */
function openAirlines(names: Record<string, string | null>) {
  const panel = document.createElement("div");
  const none: Piece = [5, "", 0, 0, 0, 0];
  airlines(
    panel,
    {
      help: "",
      bag: [[[5000, 4000, 2500], 1500, "2026-12-19", "2026-12-19"]],
      rows: Object.entries(names).map(([name, date]) => [name, "https://example.org", date, ["Europe"], none, none]),
    },
    () => 0,
    add,
    () => {},
    checkedDate,
    speaker,
    matching,
  );
  const search = panel.querySelector("input") as HTMLInputElement;
  const offers = search.nextElementSibling as HTMLElement;
  const texts = (from: ParentNode, selector: string) => [...from.querySelectorAll(selector)].map((e) => e.textContent);
  return {
    type(text: string) {
      search.value = text;
      search.oninput?.(new InputEvent("input"));
      vi.advanceTimersByTime(0);
    },
    typed: () => search.value,
    press: (key: string) => search.onkeydown?.(new KeyboardEvent("keydown", { key })),
    click: (label: string) =>
      [...panel.querySelectorAll("button")].find((b) => label === (b.ariaLabel || b.textContent))?.click(),
    offered: () => texts(offers, "button"),
    shown: () => texts(panel, "tbody th a"),
    count: () => panel.querySelector("output")?.textContent,
    heard() {
      vi.advanceTimersByTime(1000);
      return [...panel.querySelectorAll("*")].find((e) => e.ariaLive === "polite")?.textContent;
    },
  };
}

describe("finding an airline by name", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("offers only airlines the rows can show while Checked only is on", () => {
    const { type, press, click, offered, shown, count } = openAirlines({ "Bird Air": null, Birdsong: "2026-12-19" });
    type("bird");
    expect(offered()).toEqual(["Bird Air", "Birdsong"]);
    click("Checked only");
    expect(offered()).toEqual(["Birdsong"]);
    type("bird air");
    expect(count()).toBe("No airlines match.");
    expect(offered()).toEqual([]);
    press("Enter");
    expect(count()).toBe("No airlines match.");
    click("Checked only");
    expect(offered()).toEqual(["Bird Air"]);
    expect(shown()).toEqual(["Bird Air"]);
  });

  it("empties the text with Clear, so every airline shows again", () => {
    const { type, typed, press, click, offered, shown } = openAirlines({ "Bird Air": null, Finch: null });
    type("finch");
    press("Enter");
    type("bird");
    click("Clear");
    expect(typed()).toBe("");
    expect(offered()).toEqual([]);
    expect(shown()).toEqual(["Bird Air", "Finch"]);
  });

  it("puts the name typed first, then names and words that start with the text, then the rest", () => {
    const { type, press, offered, shown } = openAirlines({
      "Air Anadolu": null,
      "Air Astana": null,
      "Ana Wings": null,
      ANA: null,
      Ánatolia: null,
      Loganair: null,
    });
    const order = ["ANA", "Ana Wings", "Ánatolia", "Air Anadolu", "Air Astana", "Loganair"];
    type("ana ");
    expect(offered()).toEqual(order);
    expect(shown()).toEqual(order);
    press("Enter");
    expect(shown()).toEqual(["ANA"]);
  });

  it("has a screen reader hear the airline chosen, and no suggestion that Escape took away", () => {
    const { type, press, click, offered, heard } = openAirlines({ "Bird Air": null, Birdsong: null, Finch: null });
    type("bird");
    expect(heard()).toBe("2 of 2 airlines, Bird Air, Birdsong");
    press("Escape");
    expect(offered()).toEqual([]);
    expect(heard()).toBe("2 of 2 airlines");
    type("birds");
    press("Enter");
    expect(heard()).toBe("Birdsong, 1 of 1 airlines");
    type("fin");
    expect(heard()).toBe("1 of 1 airlines, Finch");
    click("Finch");
    expect(heard()).toBe("Finch, 2 of 2 airlines");
    click("Remove Finch");
    expect(heard()).toBe("1 of 1 airlines");
  });
});

it("packs the rules download smaller and unpacks it to exactly what the pipeline wrote", () => {
  const rules: Omit<Parameters<typeof airlines>[1], "help" | "bag"> = {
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
  };
  const bags: Record<string, Parameters<typeof packBag>[0]> = {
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
  };
  const text = JSON.stringify(pack(rules));
  expect(text.length).toBeLessThan(JSON.stringify(rules).length);
  for (const [name, versions] of Object.entries(bags)) {
    const packed = JSON.stringify(packBag(versions));
    expect(packed.length).toBeLessThanOrEqual(JSON.stringify(versions).length);
    const { bag, ...rest } = unpack({ help: "", ...JSON.parse(text) }, JSON.parse(packed));
    expect(rest).toEqual({ help: "", ...rules });
    // A date left out is the size's own, so nothing the pipeline wrote is lost.
    expect(
      bag.map((v) => v && [v[0], v[1], v[2], v[3] ?? v[2]]),
      name,
    ).toEqual(versions);
  }
  expect(JSON.parse(JSON.stringify(packBag(bags.mixed ?? []))).filter((v: unknown) => v === null)).toHaveLength(2);
  const [row] = rules.rows;
  if (!row) throw new Error("missing row");
  const misprinted = [...row.slice(0, 4), [...row[4].slice(0, 4), ["55 × 35 cm", "22 × 14 in"], row[4][5]], row[5]];
  expect(() => pack({ ...rules, rows: [misprinted as typeof row] })).toThrow("A: printed size does not follow");
});

it("leaves the rules file as it was when a bag is added, and changes only the one file that holds the bag", () => {
  const base = mkdtempSync(join(tmpdir(), "cj-fit-added-"));
  try {
    const none: Piece = [5, "", 0, 0, 0, 0];
    const rows: Row[] = [["A", "https://example.org", "2026-12-19", ["Europe"], none, none]];
    const built = (name: string, slugs: string[]) => {
      const exportPath = join(base, `${name}.catalogue.json`);
      mkdirSync(`${exportPath}.fit`);
      const written = {
        rules: {
          rows,
          bags: Object.fromEntries(
            slugs.map((slug) => [slug, [[[5000, 4000, 2500], 1500, "2026-12-19", "2026-12-19"]]]),
          ),
        },
        summary: Object.fromEntries(slugs.map((slug) => [slug, [[[1, 0, 0, 0]]]])),
      };
      for (const [kind, data] of Object.entries(written)) {
        const raw = JSON.stringify(data);
        writeFileSync(join(`${exportPath}.fit`, `${kind}-${createHash("sha256").update(raw).digest("hex")}.json`), raw);
      }
      const { files, summary, own } = fitAssets(exportPath, { summary: "", rules: "" });
      return { files, own, ...JSON.parse(files.get(summary.url.slice(1)) as string) };
    };
    const slugs = Array.from({ length: 20 }, (_, i) => `bag-${"x".repeat(i)}`);
    const before = built("before", slugs);
    const after = built("after", [...slugs, "one-more-bag"]);
    expect(after.rules).toEqual(before.rules);
    const text = after.files.get(after.rules.url.slice(1)) as string;
    expect(new Set(Object.keys(JSON.parse(text)))).toEqual(new Set(["css", "help", "rows"]));
    expect(after.own).toEqual({ ...before.own, "one-more-bag": before.own["bag-"] });
    const changed = (after.sizes as { url: string }[]).flatMap(({ url }, i) =>
      url === before.sizes[i].url ? [] : [i],
    );
    expect(changed).toEqual([sizesFile("one-more-bag", SIZES_FILES)]);
    const held = (after.sizes as { url: string }[]).flatMap(({ url }) =>
      Object.keys(JSON.parse(after.files.get(url.slice(1)))),
    );
    expect(held).toHaveLength(slugs.length + 1);
    expect(new Set(held)).toEqual(new Set([...slugs, "one-more-bag"]));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

it("gives each bag its own counts and sizes, version by version, for its page", () => {
  const base = mkdtempSync(join(tmpdir(), "cj-fit-own-"));
  try {
    const exportPath = join(base, "site.catalogue.json");
    mkdirSync(`${exportPath}.fit`);
    const sizes = [
      [[5000, 4000, 2500], 1500, "2026-12-19", "2026-12-19"],
      [[5000, 4000, 2500], 1500, "2026-12-19", "2026-12-19"],
      [[6000, 4000, 2500], 1700, "2026-12-19", "2026-12-20"],
    ];
    const counts = [[[1, 0, 0, 0]], [[1, 0, 0, 0]], [[0, 0, 1, 0]]];
    for (const [kind, data] of Object.entries({
      rules: { rows: [], bags: { sample: sizes, other: sizes.slice(2) } },
      summary: { other: counts.slice(2), sample: counts },
    })) {
      const raw = JSON.stringify(data);
      writeFileSync(join(`${exportPath}.fit`, `${kind}-${createHash("sha256").update(raw).digest("hex")}.json`), raw);
    }
    const { own } = fitAssets(exportPath, { summary: "", rules: "" });
    const read = (slug: string) => {
      const [ownCounts, bag] = JSON.parse(own[slug] as string);
      const { bag: unpacked } = unpack({ rows: [], help: "" }, bag);
      return [ownCounts, unpacked.map((v) => v && [v[0], v[1], v[2], v[3] ?? v[2]])];
    };
    expect(Object.keys(own)).toHaveLength(2);
    expect(read("sample")).toEqual([counts, sizes]);
    expect(read("other")).toEqual([counts.slice(2), sizes.slice(2)]);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

it("spreads bags evenly over the files of sizes, whatever the length of their names", () => {
  // Names of nearly one length, as numbered bags are, then names that differ in their words alone.
  const numbered = Array.from({ length: 600 }, (_, i) => `bag-${i + 1}`);
  const makers = ["alpaka", "bellroy", "thule", "ula", "aer", "evergoods"];
  const kinds = [
    "pack",
    "sling",
    "tote",
    "duffel",
    "pouch",
    "daypack",
    "tech-pack",
    "travel-pack",
    "tote-pack",
    "hip-bag",
  ];
  const named = makers.flatMap((maker) =>
    kinds.flatMap((kind) => [...Array(10)].map((_, i) => `${maker}-${kind}-${5 * i + 5}l`)),
  );
  for (const slugs of [numbered, named]) {
    const parts = sizesFiles(Object.fromEntries(slugs.map((slug) => [slug, []])));
    const counts = parts.map((part) => Object.keys(part).length);
    expect(slugs).toHaveLength(600);
    const even = slugs.length / SIZES_FILES;
    expect(Math.max(...counts), counts.join("/")).toBeLessThanOrEqual(even * 1.25);
    expect(Math.min(...counts), counts.join("/")).toBeGreaterThanOrEqual(even * 0.75);
  }
});

it("counts either check as old at 180 days, whether or not the two share a date", () => {
  vi.useFakeTimers({ now: new Date("2026-12-27") });
  try {
    const none: Piece = [5, "", 0, 0, 0, 0];
    const status = (...dates: [string, string?]) => {
      const panel = document.createElement("div");
      const rows: Row[] = [["A", "https://example.org", null, ["Europe"], none, none]];
      const bag: Parameters<typeof airlines>[1]["bag"] = [[[5000, 4000, 2500], 1500, ...dates]];
      airlines(
        panel,
        { help: "", bag, rows },
        () => 0,
        add,
        () => {},
        checkedDate,
        speaker,
        matching,
      );
      return panel.querySelector("output")?.textContent;
    };
    expect(status("2026-12-01")).toBe("1 of 1 airlines");
    expect(status("2026-12-01", "2026-12-02")).toBe("1 of 1 airlines");
    const old = "Old bag check · 1 of 1 airlines";
    expect(status("2026-01-01")).toBe(old);
    expect(status("2026-01-01", "2026-12-01")).toBe(old);
    expect(status("2026-12-01", "2026-01-01")).toBe(old);
  } finally {
    vi.useRealTimers();
  }
});
