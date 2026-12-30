import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { bagSchema } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { catalogueFrom, exportFrom, fabricOf, readCatalogue } from "../src/catalogue.ts";

const BRANDS = `
example-maker:
  name: Example Maker
  site: https://maker.example
second-maker:
  name: Second Maker
`;

const MATERIALS = `
test-uhmwpe-a:
  name: Test UHMWPE A
  family: TEST A
  fibre: UHMWPE
test-uhmwpe-b:
  name: Test UHMWPE B
  fibre: UHMWPE
test-nylon:
  name: Test nylon
  family: nylon
test-grid:
  name: Test grid
  family: Grid
  fibre: recycled nylon with a grid
`;

const MODEL = `
migration:
  source: synthetic
model:
  id: example-pack-30l
  brand: example-maker
  label: Example Pack 30L
  category: backpack
  carry_modes: [backpack_straps, hand]
  photos:
  - file: img/example.jpg
variants:
- id: example-pack-30l-light
  name: Example Pack 30L Light
  fabric:
    shell: [test-uhmwpe-a, test-uhmwpe-b]
  volume_l: 30
  weight_g: 812
  price:
    amount: 100
  notes: a working note that must not travel
- id: example-pack-30l-heavy
  name: Example Pack 30L Heavy
  fabric:
    shell: [test-uhmwpe-a]
  volume_l: 30
  weight_g: 1234
- id: example-pack-30l-nylon
  name: Example Pack 30L Nylon
  record: comparison
  fabric:
    shell: [test-nylon]
  volume_l: 30
  weight_g: 1500
`;

const SECOND = `
model:
  id: another-bag-20l
  brand: second-maker
  label: Another Bag 20L
  category: backpack
  carry_modes: [backpack_straps, hand]
variants:
- id: another-bag-20l
  name: Another Bag 20L
  fabric:
    shell: [test-uhmwpe-b]
  volume_l: 20.5
  weight_g: 640
`;

const files = (...texts: string[]) => texts.map((text, i) => ({ path: `data/bags/x/model-${i}.yaml`, text }));

describe("fabricOf", () => {
  it("reads a UHMWPE fibre as uhmwpe whatever the family", () => {
    expect(fabricOf("a", { fibre: "UHMWPE", family: "ULTRA X" })).toBe("uhmwpe");
  });

  it("reads the listed families by name, ignoring case", () => {
    expect(fabricOf("a", { family: "nylon" })).toBe("nylon");
    expect(fabricOf("a", { family: "X-Pac" })).toBe("x-pac");
    expect(fabricOf("a", { family: "ECOPAK", fibre: "recycled polyester" })).toBe("ecopak");
    expect(fabricOf("a", { family: "polyester" })).toBe("polyester");
    expect(fabricOf("a", { family: "canvas" })).toBe("canvas");
  });

  it("throws naming the material by its key's length when it maps to no listed fabric (35 r14, P1)", () => {
    const run = () => fabricOf("test-grid", { family: "Grid", fibre: "recycled nylon with a grid" });
    expect(run).toThrow("material (a key of 9 characters) maps to no listed fabric");
    expect(run).not.toThrow(/test-grid/);
  });
});

describe("catalogueFrom", () => {
  it("returns each model with its listed builds as schema-checked bags, maker names resolved", () => {
    const [model] = catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(MODEL) });
    expect(model).toEqual({
      slug: "example-pack-30l",
      name: "Example Pack 30L",
      brand: "Example Maker",
      builds: [
        {
          slug: "example-pack-30l-light",
          name: "Example Pack 30L Light",
          brand: "Example Maker",
          weightGrams: 812,
          capacityLitres: 30,
          fabric: "uhmwpe",
        },
        {
          slug: "example-pack-30l-heavy",
          name: "Example Pack 30L Heavy",
          brand: "Example Maker",
          weightGrams: 1234,
          capacityLitres: 30,
          fabric: "uhmwpe",
        },
      ],
    });
    for (const build of model?.builds ?? []) expect(bagSchema.parse(build)).toEqual(build);
  });

  it("carries no field outside the public bag shape", () => {
    const text = JSON.stringify(catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(MODEL) }));
    for (const word of ["price", "notes", "working note", "photos", "migration", "comparison", "maker.example"]) {
      expect(text).not.toContain(word);
    }
  });

  it("sorts models by maker, then name", () => {
    const models = catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(SECOND, MODEL) });
    expect(models.map((m) => m.slug)).toEqual(["example-pack-30l", "another-bag-20l"]);
  });

  it("throws naming the file when a build breaks the bag schema", () => {
    const broken = MODEL.replace("weight_g: 812", "weight_g: 812.5");
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(broken) })).toThrow(
      /data\/bags\/x\/model-0\.yaml.*example-pack-30l-light/,
    );
  });

  it("throws when a build has no published weight or capacity", () => {
    const noWeight = SECOND.replace("  weight_g: 640\n", "");
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(noWeight) })).toThrow(
      /another-bag-20l/,
    );
  });

  it("takes a missing volume only from the words that state it, never from a field left out, empty or zero", () => {
    const read = (line: string) =>
      catalogueFrom({
        brands: BRANDS,
        materials: MATERIALS,
        models: files(SECOND.replace("  volume_l: 20.5\n", line)),
      })[0]?.builds[0];
    expect(read("  volume_l: not_stated\n")).toHaveProperty("capacityLitres", null);
    for (const line of ["", "  volume_l:\n", "  volume_l: 0\n", "  volume_l: ''\n", "  volume_l: unknown\n"])
      expect(() => read(line), line).toThrow(/data\/bags\/x\/model-0\.yaml/);
  });

  it("throws when a build's shell fabrics map to different fabrics", () => {
    const mixed = SECOND.replace("[test-uhmwpe-b]", "[test-uhmwpe-b, test-nylon]");
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(mixed) })).toThrow(
      /another-bag-20l: fabric\.shell: its materials map to more than one fabric/,
    );
  });

  describe("a build that states the fabrics it is listed under", () => {
    const listedAs = (names: string, shell = "test-uhmwpe-b, test-nylon") =>
      SECOND.replace("    shell: [test-uhmwpe-b]\n", `    shell: [${shell}]\n    listed_as: [${names}]\n`);
    const read = (text: string) => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(text) });

    it("is listed under each, in the order stated", () => {
      const fabrics = (text: string) => read(text)[0]?.builds.map((b) => [b.fabric, b.alsoFabrics]);
      expect(fabrics(listedAs("uhmwpe, nylon"))).toEqual([["uhmwpe", ["nylon"]]]);
      expect(fabrics(listedAs("nylon, uhmwpe"))).toEqual([["nylon", ["uhmwpe"]]]);
    });

    it.each([
      ["a fabric none of its materials is", "uhmwpe, canvas", undefined],
      ["fewer fabrics than its materials are", "uhmwpe, nylon", "test-uhmwpe-b"],
      ["one fabric twice", "uhmwpe, nylon, nylon", undefined],
    ])("throws on %s", (_, names, shell) => {
      expect(() => read(listedAs(names, shell))).toThrow(
        /another-bag-20l: fabric\.listed_as: does not name each fabric of its shell once/,
      );
    });

    it("throws on a single fabric or one the catalogue does not list", () => {
      expect(() => read(listedAs("uhmwpe"))).toThrow(/variants\.0\.fabric\.listed_as/);
      expect(() => read(listedAs("uhmwpe, wool"))).toThrow(/variants\.0\.fabric\.listed_as/);
    });
  });

  it("takes the fabric class from the shell alone, whatever a second listed fabric maps to", () => {
    const withSecond = SECOND.replace(
      "    shell: [test-uhmwpe-b]\n",
      "    shell: [test-uhmwpe-b]\n    secondary: [test-nylon]\n",
    );
    const [model] = catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(withSecond) });
    expect(model?.builds.map((b) => b.fabric)).toEqual(["uhmwpe"]);
  });

  it("takes the fabric class from the shell alone, whatever its base fabric maps to", () => {
    const withBase = SECOND.replace(
      "    shell: [test-uhmwpe-b]\n",
      "    shell: [test-uhmwpe-b]\n    base_material: test-nylon\n",
    );
    const [model] = catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(withBase) });
    expect(model?.builds.map((b) => b.fabric)).toEqual(["uhmwpe"]);
  });

  it("throws on a maker or fabric the catalogue does not list", () => {
    const badBrand = SECOND.replace("brand: second-maker", "brand: nobody");
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(badBrand) })).toThrow(
      /model\.brand: not in data\/brands\.yaml/,
    );
    const badFabric = SECOND.replace("[test-uhmwpe-b]", "[test-unknown]");
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(badFabric) })).toThrow(
      /fabric\.shell: not in data\/materials\.yaml/,
    );
  });

  it("throws on a model slug that is not lowercase kebab-case, or used twice", () => {
    const badSlug = SECOND.replace("id: another-bag-20l\n  brand", "id: ../another\n  brand");
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(badSlug) })).toThrow(
      /model\.id: invalid_format/,
    );
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(SECOND, SECOND) })).toThrow(
      /another-bag-20l.*twice/,
    );
  });

  it("throws on two builds in one file with the same id, a comparison row included, naming only the file (35 r15, P2)", () => {
    const twin = MODEL.replace("- id: example-pack-30l-nylon\n", "- id: example-pack-30l-light\n");
    const listedTwin = MODEL.replace("- id: example-pack-30l-heavy\n", "- id: example-pack-30l-light\n");
    for (const text of [twin, listedTwin]) {
      let caught: unknown;
      try {
        catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(text) });
      } catch (error) {
        caught = error;
      }
      expect((caught as Error | undefined)?.name).toBe("InputError");
      expect((caught as Error).message).toBe("data/bags/x/model-0.yaml: duplicate build id");
    }
  });

  it.each(["comparsion", "draft"])(
    "throws on a build record of %s rather than list it, naming the file and field (35 r18, P2)",
    (record) => {
      const text = MODEL.replace("record: comparison", `record: ${record}`);
      expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(text) })).toThrow(
        /data\/bags\/x\/model-0\.yaml.*variants\.2\.record/,
      );
    },
  );

  it("throws on a model with no listed build", () => {
    const onlyComparison = SECOND.replace(
      "  name: Another Bag 20L\n",
      "  name: Another Bag 20L\n  record: comparison\n",
    );
    expect(() => catalogueFrom({ brands: BRANDS, materials: MATERIALS, models: files(onlyComparison) })).toThrow(
      /no listed build/,
    );
  });
});

describe("readCatalogue", () => {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));

  it("reads every model file under data/bags of the repository", () => {
    const count = readdirSync(join(repo, "data/bags"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .flatMap((dir) => readdirSync(join(repo, "data/bags", dir.name)).filter((name) => name.endsWith(".yaml"))).length;
    const models = readCatalogue(repo);
    expect(count).toBeGreaterThan(0);
    expect(models).toHaveLength(count);
    for (const model of models) {
      expect(model.builds.length).toBeGreaterThan(0);
      for (const build of model.builds) expect(bagSchema.parse(build)).toEqual(build);
    }
  });
});

describe("readCatalogue on a file that is not valid YAML (N13)", () => {
  const cases: [string, Record<string, string>][] = [
    ["data/bags/x/broken.yaml", { "data/bags/x/broken.yaml": 'model:\n  id: "unclosed\n  label: x\n' }],
    ["data/brands.yaml", { "data/brands.yaml": "example-maker:\n  name: [unclosed\n" }],
  ];

  it.each(cases)("names %s", (path, broken) => {
    const root = mkdtempSync(join(tmpdir(), "cj-catalogue-"));
    try {
      const files = {
        "data/brands.yaml": BRANDS,
        "data/materials.yaml": MATERIALS,
        "data/bags/x/ok.yaml": SECOND,
        ...broken,
      };
      for (const [file, text] of Object.entries(files)) {
        mkdirSync(join(root, file, ".."), { recursive: true });
        writeFileSync(join(root, file), text);
      }
      let message = "";
      try {
        readCatalogue(root);
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message.startsWith(`${path}: `), message).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("exportFrom: the section listing (G2)", () => {
  const SECTION = `
id: uhmwpe-backpacks
title: Synthetic section
rule:
  category: backpack
  shell_material: any fibre == UHMWPE
`;
  const LIGHT_IN_NYLON = MODEL.replace("[test-uhmwpe-a, test-uhmwpe-b]", "[test-nylon]");
  const NYLON = SECOND.replace("[test-uhmwpe-b]", "[test-nylon]");
  const input = {
    brands: BRANDS,
    materials: MATERIALS,
    section: SECTION,
    models: files(LIGHT_IN_NYLON, NYLON),
  };

  it("lists only builds with a UHMWPE shell fabric, and keeps every build for the bag pages", () => {
    const { models, listing } = exportFrom(input);
    expect(models.map((m) => [m.slug, m.builds.map((b) => b.slug)])).toEqual([
      ["example-pack-30l", ["example-pack-30l-light", "example-pack-30l-heavy"]],
      ["another-bag-20l", ["another-bag-20l"]],
    ]);
    expect(listing.map((m) => [m.slug, m.builds.map((b) => b.slug)])).toEqual([
      ["example-pack-30l", ["example-pack-30l-heavy"]],
    ]);
  });

  it("lists a build whose shell is UHMWPE and another fabric", () => {
    const mixed = SECOND.replace(
      "    shell: [test-uhmwpe-b]\n",
      "    shell: [test-nylon, test-uhmwpe-b]\n    listed_as: [nylon, uhmwpe]\n",
    );
    const { listing } = exportFrom({ ...input, models: files(mixed) });
    expect(listing.map((m) => m.slug)).toEqual(["another-bag-20l"]);
  });

  it("lists a build by its shell materials alone, whatever its second listed fabric is", () => {
    const second = (text: string, shell: string, secondary: string) =>
      text.replace(`    shell: [${shell}]\n`, `    shell: [${shell}]\n    secondary: [${secondary}]\n`);
    const { listing } = exportFrom({
      ...input,
      models: files(
        second(LIGHT_IN_NYLON, "test-uhmwpe-a", "test-nylon"),
        second(NYLON, "test-nylon", "test-uhmwpe-a"),
      ),
    });
    expect(listing.map((m) => [m.slug, m.builds.map((b) => b.slug)])).toEqual([
      ["example-pack-30l", ["example-pack-30l-heavy"]],
    ]);
  });

  it("lists a build by its shell materials alone, whatever its base fabric is", () => {
    const base = (text: string, shell: string, material: string) =>
      text.replace(`    shell: [${shell}]\n`, `    shell: [${shell}]\n    base_material: ${material}\n`);
    const { listing } = exportFrom({
      ...input,
      models: files(base(LIGHT_IN_NYLON, "test-uhmwpe-a", "test-nylon"), base(NYLON, "test-nylon", "test-uhmwpe-a")),
    });
    expect(listing.map((m) => [m.slug, m.builds.map((b) => b.slug)])).toEqual([
      ["example-pack-30l", ["example-pack-30l-heavy"]],
    ]);
  });

  it("lists nothing from a model outside the section's category", () => {
    const { listing } = exportFrom({
      ...input,
      models: files(MODEL.replace("  category: backpack\n", "  category: sling\n")),
    });
    expect(listing).toEqual([]);
  });

  it("throws naming the section file when its rule is not the one this build applies", () => {
    const other = SECTION.replace("any fibre", "every fibre");
    expect(() => exportFrom({ ...input, section: other })).toThrow(/data\/sections\/uhmwpe-backpacks\.yaml/);
  });
});
