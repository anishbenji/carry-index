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
  const accepts = allowListRow(`assets/rules-${"a".repeat(64)}.json`)?.accepts;
  const written = [[2100, 1150, 200], 180, "2026-12-21"];
  const admits = (versions: unknown[]) =>
    accepts?.(Buffer.from(JSON.stringify({ css: "", help: "", rows: [], bags: { pouch: versions } }))) ?? false;
  expect(admits([written, [...written, "2026-12-20"], null, 0, 1])).toBe(true);
  for (const versions of [[0], [written, 2, null], [written, 0, 1], [null, 0], [written, null, 1]])
    expect(admits(versions)).toBe(false);
});
