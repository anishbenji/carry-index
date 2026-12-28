import { expect, it } from "vitest";
import { allowListRow } from "../src/allow-list.ts";

it("admits only the closed summary and rules at full digest paths", () => {
  const hash = "a".repeat(64);
  const rules = { css: "", rows: [], bags: {}, help: "" };
  const summary = {
    models: {},
    words: Array.from({ length: 15 }, (_, i) => String(i)),
    css: "",
    rules: { url: `/assets/rules-${hash}.json`, integrity: `sha256-${"a".repeat(43)}=` },
  };
  const acceptsSummary = allowListRow(`assets/summary-${hash}.json`)?.accepts;
  for (const length of [6, 14, 16]) {
    expect(acceptsSummary?.(Buffer.from(JSON.stringify({ ...summary, words: Array(length).fill("x") })))).toBe(false);
  }
  for (const [kind, data] of Object.entries({ rules, summary })) {
    const path = `assets/${kind}-${hash}.json`;
    const accepts = allowListRow(path)?.accepts;
    expect(accepts?.(Buffer.from(JSON.stringify(data)))).toBe(true);
    expect(accepts?.(Buffer.from(JSON.stringify({ ...data, extra: "x" })))).toBe(false);
    expect(allowListRow(path.replace(hash, "abcd"))).toBeUndefined();
  }
});

it("admits a bag version that repeats an earlier written-out one and refuses an index to anything else", () => {
  const written = [[2100, 1150, 200], 180, "2026-12-21"];
  const files: Record<string, (bags: object) => object> = {
    rules: (bags) => ({ css: "", help: "", rows: [], bags }),
    sizes: (bags) => bags,
  };
  for (const [kind, holding] of Object.entries(files)) {
    const accepts = allowListRow(`assets/${kind}-${"a".repeat(64)}.json`)?.accepts;
    const admits = (versions: unknown[]) =>
      accepts?.(Buffer.from(JSON.stringify(holding({ pouch: versions })))) ?? false;
    expect(admits([written, [...written, "2026-12-20"], null, 0, 1]), kind).toBe(true);
    for (const versions of [[0], [written, 2, null], [written, 0, 1], [null, 0], [written, null, 1]])
      expect(admits(versions), kind).toBe(false);
  }
});

it("admits rules without bags beside a summary that names the bag size files by their full digests", () => {
  const hash = "a".repeat(64);
  const sri = `sha256-${"a".repeat(43)}=`;
  const accepts = (kind: string, data: unknown) =>
    allowListRow(`assets/${kind}-${hash}.json`)?.accepts(Buffer.from(JSON.stringify(data)));
  expect(accepts("rules", { css: "", help: "", rows: [] })).toBe(true);
  const summary = (sizes: unknown) => ({
    models: {},
    words: Array(15).fill("x"),
    css: "",
    rules: { url: `/assets/rules-${hash}.json`, integrity: sri },
    sizes,
  });
  const named = { url: `/assets/sizes-${hash}.json`, integrity: sri };
  expect(accepts("summary", summary([named, named]))).toBe(true);
  for (const sizes of [
    [],
    [{ ...named, url: `/assets/rules-${hash}.json` }],
    [{ ...named, url: "/assets/sizes-abcd.json" }],
    [{ ...named, url: `https://example.com/assets/sizes-${hash}.json` }],
    [{ ...named, integrity: "sha256-abcd" }],
    [{ ...named, extra: "x" }],
  ])
    expect(accepts("summary", summary(sizes))).toBe(false);
  expect(allowListRow("assets/sizes-abcd.json")).toBeUndefined();
  for (const data of [{ pouch: "x" }, { "Not a slug": [] }, { pouch: [[[2100, 1150], 180, "2026-12-21"]] }])
    expect(accepts("sizes", data)).toBe(false);
});
