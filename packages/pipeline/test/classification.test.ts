import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { publicExportFrom } from "../src/public.ts";

/*
 * A bag's classification (ADR-0055, ADR-0057): `category`, `sub_styles`, `carry_modes` and `category_reason`. Every input in
 * `fixtures/classification/cases.json` runs here through the export and in `tools/test_validate_classification.py`
 * through `tools/validate.py`, from the same synthetic record, so the two checkers are held to the same answers.
 */
interface Case {
  id: string;
  row: string;
  /** The name its maker sells the bag under, where the case depends on it; otherwise one that names no type. */
  maker?: string;
  /** The raw YAML lines under `model`. */
  yaml: string[];
  /** What the export's message says after the file name; null when the record passes. */
  pipeline: string | null;
  /** Every error line of `tools/validate.py` for the record; none when it passes. */
  python: string[];
}
const FIXTURES = fileURLToPath(new URL("./fixtures/classification/", import.meta.url));
const fixture = (name: string) => readFileSync(join(FIXTURES, name), "utf8");
const CASES = JSON.parse(fixture("cases.json")) as Case[];
const BAG = fixture("bag.yaml");

const bag = (id: string, yaml: readonly string[], maker = `Example ${id}`) => ({
  path: `data/bags/example/${id}.yaml`,
  text: BAG.replaceAll("Example example-bag", maker)
    .replaceAll("example-bag", id)
    .replace("  classification: here", yaml.map((line) => `  ${line}`).join("\n")),
});
const exported = (...models: { path: string; text: string }[]) =>
  publicExportFrom({
    brands: fixture("brands.yaml"),
    materials: fixture("materials.yaml"),
    sources: fixture("sources.yaml"),
    section: fixture("section.yaml"),
    models,
    drawings: new Set(),
  });
const messageOf = (run: () => unknown): string | null => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return null;
};

describe("a bag's classification, through the export", () => {
  it.each(CASES)("$row: $id", ({ id, yaml, maker, pipeline }) => {
    const file = bag(id, yaml, maker);
    const message = messageOf(() => exported(file));
    // A YAML error also gives its line and column.
    expect(message?.replace(/ at line \d+, column \d+$/, "") ?? null).toBe(
      pipeline === null ? null : `${file.path}: ${pipeline}`,
    );
  });

  it("checks a model the section does not list", () => {
    const listed = bag("listed", ["category: backpack", "carry_modes: [hand]"]);
    const sling = bag("unlisted", ["category: sling", "sub_styles: [daypack]", "carry_modes: [shoulder]"]);
    expect(messageOf(() => exported(listed, sling))).toBe(
      `${sling.path}: model.sub_styles: not a sub-style of the category`,
    );
  });

  it("exports the type, sub-styles in order and modes on both model lists, and never the reason", () => {
    const reason = "CJ-CANARY reason that stays in the data.";
    const catalogue = exported(
      bag("styled", [
        "category: backpack",
        "sub_styles: [travel-pack, daypack]",
        "carry_modes: [backpack_straps, hand]",
        `category_reason: ${reason}`,
      ]),
      bag("unstyled", ["category: backpack", "carry_modes: [hand]", `category_reason: ${reason}`]),
    );
    for (const list of [catalogue.models, catalogue.listing]) {
      const [styled, unstyled] = list;
      expect(list).toHaveLength(2);
      expect(styled).toMatchObject({
        category: "backpack",
        subStyles: ["travel-pack", "daypack"],
        carryModes: ["backpack_straps", "hand"],
      });
      expect(unstyled).toMatchObject({ category: "backpack", carryModes: ["hand"] });
      expect(unstyled).not.toHaveProperty("subStyles");
      expect(JSON.stringify(list)).not.toMatch(/CJ-CANARY|reason/i);
    }
  });
});
