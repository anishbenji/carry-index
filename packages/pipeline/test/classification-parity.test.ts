import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FABRICS } from "../../schema/src/bag.ts";
import { BAG_TYPES, CARRY_MODES, NO_CARRY_TYPES } from "../../schema/src/bag-types.ts";
import { CATEGORY_REASON_PATTERN, modelFields } from "../src/catalogue.ts";

const REPO = fileURLToPath(new URL("../../../", import.meta.url));
const repoFile = (path: string) => readFileSync(join(REPO, path), "utf8");

describe("the classification vocabulary is the same everywhere it is written", () => {
  interface Condition {
    if: { required: string[]; properties: { category: { const?: string; enum?: string[] } } };
    then: {
      not?: { required: string[] };
      properties?: { sub_styles?: { items: { enum: string[] } }; carry_modes?: { minItems: number } };
    };
  }
  interface JsonModel {
    additionalProperties: boolean;
    properties: {
      category: { enum: string[] };
      sub_styles: { items: { enum: string[] } };
      carry_modes: { items: { enum: string[] } };
      category_reason: { pattern: string };
    };
    allOf: Condition[];
  }
  const json = JSON.parse(repoFile("schema/carry-journal.schema.json")) as {
    $defs: {
      bagFile: { properties: { model: JsonModel } };
      variant: { properties: { fabric: { properties: { listed_as: { items: { enum: string[] } } } } } };
    };
  };
  const model = json.$defs.bagFile.properties.model;
  const guide = repoFile("docs/bag-types.md");
  const types = Object.keys(BAG_TYPES);
  const ticked = (text: string) => [...text.matchAll(/`([^`]+)`/g)].map((match) => match[1]);

  it("keeps schema/carry-journal.schema.json equal to packages/schema", () => {
    const { category, sub_styles, carry_modes, category_reason } = model.properties;
    expect(category.enum).toEqual(types);
    expect(sub_styles.items.enum).toEqual(Object.values(BAG_TYPES).flat());
    expect(carry_modes.items.enum).toEqual([...CARRY_MODES]);
    expect(category_reason.pattern).toBe(CATEGORY_REASON_PATTERN.source);
    for (const condition of model.allOf) expect(condition.if.required).toEqual(["category"]);

    const styles: Record<string, string[]> = {};
    for (const { if: when, then } of model.allOf) {
      const { const: one = "", enum: none = [] } = when.properties.category;
      if (then.properties?.sub_styles) styles[one] = then.properties.sub_styles.items.enum;
      if (then.not?.required.includes("sub_styles")) for (const type of none) styles[type] = [];
    }
    expect(styles).toEqual(BAG_TYPES);
    const needModes = model.allOf.flatMap(({ if: when, then }) =>
      then.properties?.carry_modes?.minItems === 1 ? (when.properties.category.enum ?? []) : [],
    );
    expect(needModes).toEqual(types.filter((type) => !(NO_CARRY_TYPES as readonly string[]).includes(type)));
  });

  it("names every listed fabric in the JSON schema", () => {
    expect(json.$defs.variant.properties.fabric.properties.listed_as.items.enum).toEqual([...FABRICS]);
  });

  it("keeps the model's keys in the JSON schema and the export's reader equal", () => {
    expect(model.additionalProperties).toBe(false);
    expect(new Set(Object.keys(modelFields.shape))).toEqual(new Set(Object.keys(model.properties)));
  });

  it("keeps docs/bag-types.md equal to packages/schema", () => {
    const listed = guide.slice(guide.indexOf("\n## Primary bag types"), guide.indexOf("\n## Boundary"));
    const sections = listed.split(/^#### /m).slice(1);
    const fromGuide = Object.fromEntries(
      sections.map((section) => {
        const [, inline = "", nested = ""] = /^- \*\*Sub-styles:\*\*(.*)\n((?: {2}- .*\n)*)/m.exec(section) ?? [];
        const bullets = nested.split("\n").flatMap((line) => /^ {2}- `([^`]+)`/.exec(line)?.[1] ?? []);
        return [ticked(section)[0], [...ticked(inline), ...bullets]];
      }),
    );
    expect(Object.keys(fromGuide)).toEqual(types);
    expect(fromGuide).toEqual(BAG_TYPES);

    const modes = /Record \*\*`carry_modes`\*\* \(([^)]*)\)/.exec(guide)?.[1] ?? "";
    expect(ticked(modes)).toEqual([...CARRY_MODES]);
    const empty = /^- `carry_modes` may be empty for (.*) only\.$/m.exec(guide)?.[1] ?? "";
    expect(ticked(empty)).toEqual([...NO_CARRY_TYPES]);
  });
});
