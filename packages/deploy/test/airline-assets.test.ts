import { expect, it } from "vitest";
import { allowListRow } from "../src/allow-list.ts";

it("admits only the closed summary and rules at full digest paths", () => {
  const hash = "a".repeat(64);
  const rules = { rows: [], bags: {}, help: "" };
  const summary = {
    models: {},
    words: ["a", "b", "c", "d", "e"],
    css: "",
    rules: { url: `/assets/rules-${hash}.json`, integrity: `sha256-${"a".repeat(43)}=` },
  };
  for (const [kind, data] of Object.entries({ rules, summary })) {
    const path = `assets/${kind}-${hash}.json`;
    const accepts = allowListRow(path)?.accepts;
    expect(accepts?.(Buffer.from(JSON.stringify(data)))).toBe(true);
    expect(accepts?.(Buffer.from(JSON.stringify({ ...data, extra: "x" })))).toBe(false);
    expect(allowListRow(path.replace(hash, "abcd"))).toBeUndefined();
  }
});
