import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { publicCatalogueSchema } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { RepoInputError } from "../../deploy/src/repo-read.ts";
import type { PublicInput, Withheld } from "../src/public.ts";
import {
  EDITORIAL_SENTENCES,
  gramsPerLitre,
  hasEmail,
  publicExportFrom,
  rankBuilds,
  readPublicExport,
  withheldSentences,
  withoutOwnership,
} from "../src/public.ts";

// Synthetic catalogue: made-up makers, bags, fabrics and sources in the shape of `data/`. `CJ-CANARY-` marks every
// value that must never leave the pipeline.
const BRANDS = `
example-maker:
  name: Example Maker
  site: https://maker.example
  country: Testland
  image_permission:
    contact: CJ-CANARY-brand-contact
second-maker:
  name: Second Maker
  site: https://second.example
third-maker:
  name: Third Maker
  site: https://third.example
`;

const MATERIALS = `
test-400a:
  name: TEST 400A
  family: TEST A
  fibre: UHMWPE
  in_uhmwpe_section:
    decision: in
    draft:
      why_here: CJ-CANARY-material-draft
test-200b:
  name: TEST 200B
  family: TEST B
  fibre: UHMWPE
  in_uhmwpe_section:
    decision: in
test-nylon:
  name: Test nylon 500D
  family: nylon
`;

const SOURCES = `
maker-pack-30l-light:
  url: https://maker.example/products/pack-30l-light
  kind: maker-page
  publisher: Example Maker
  last_ok: '2026-11-13'
maker-pack-30l-heavy:
  url: https://maker.example/products/pack-30l-heavy
  kind: maker-page
  publisher: Example Maker
maker-uk-pack-30l-light:
  url: https://maker.example/uk/products/pack-30l-light
  kind: maker-page
  publisher: Example Maker UK
maker-about:
  url: https://maker.example/about
  kind: maker-other
  publisher: Example Maker
  title: About us
example-review:
  url: https://reviews.example/pack-30
  kind: review
  publisher: Example Reviews
  title: Example Pack 30L review
  opened_by: CJ-CANARY-opened-by
example-video:
  url: https://video.example/watch-1
  kind: video
  publisher: Example Channel
  title: Example Pack 30L, two weeks in
example-launch:
  url: https://news.example/pack-30-launch
  kind: launch-coverage
  publisher: Example News
  title: Example Pack 30L launches
unused-review:
  url: https://reviews.example/not-cited
  kind: review
  publisher: Uncited Reviews
own-bag:
  kind: own
  publisher: CJ-CANARY-owner
  title: CJ-CANARY-own-bag
second-page:
  url: https://second.example/bag-20l
  kind: maker-page
  publisher: Second Maker
`;

const SECTION = `
id: example-section
title: Example section
category: backpack
rule:
  category: backpack
  shell_material: in_uhmwpe_section.decision == in
  tests:
  - The fibre does real work.
  - The maker sells it as a test fabric.
  disqualifier: A grid alone does not count.
scope_note: 'Example packs with a test shell. I own two of these packs (they''re marked). Three things I look at:'
approach_note: Checked specs next to what reviewers agree on. As I get to review bags myself, I'll add my own reviews or link to them.
exclusions:
- name: Example Absent Pack
  reason: No test-fabric build has been released.
  decided: CJ-CANARY-decided
revision:
  letter: AN
  date: '2026-11-18'
changelog:
- rev: AN
  date: '2026-11-18'
  note: CJ-CANARY-changelog
`;

const EMPTY_CARD_YAML = `  card:
    opens: null
    laptop_access: null
    laptop_fits: null
    zips: []
    max_load: null
    hip_belt: null
    load_lifters: null
    frame_sheet: null
    bottle_pockets: null
    hidden_pocket: null
    luggage_pass_through: null`;

const EMPTY_CARD = {
  opens: null,
  laptopAccess: null,
  laptopFits: null,
  zips: [],
  maxLoad: null,
  hipBelt: null,
  loadLifters: null,
  frameSheet: null,
  bottlePockets: null,
  hiddenPocket: null,
  luggagePassThrough: null,
};

const MODEL = `
migration:
  source: CJ-CANARY-migration
model:
  id: example-pack-30l
  brand: example-maker
  label: Example Pack 30L
  category: backpack
  build_class: ultralight
  drawings:
  - file: drawings/example/sketch/example-sketch-front.svg
    view: front
    permission: own
  - file: drawings/example/sketch/example-sketch-iso.svg
    view: three-quarter
    permission: own
  - file: drawings/example/sketch/example-sketch-back.svg
    view: back
    permission: none
  - file: drawings/example/sketch/example-sketch-side.svg
    view: side
    permission: own
  photos:
  - file: img/CJ-CANARY-photo.jpg
    permission: none
  reviews:
  - source: example-review
    covers: 'CJ-CANARY-covers. Discloses: a sample from the maker.'
  sourcing: Based on Example Reviews' review, plus my own bag for how it opens. Also the maker's own pages.
variants:
- id: example-pack-30l-light
  name: Example Pack 30L Light
  link:
    url: https://maker.example/products/pack-30l-light
    kind: product-page
    affiliate_url: CJ-CANARY-affiliate
  fabric:
    shell: [test-400a]
    shell_as_written: TEST 400A shell by Example Mill
    lining: CJ-CANARY-lining
  volume_l: 30
  weight_g: 812
  dims_cm:
    h: 45.7
    w: 27.9
    d: 12.7
  laptop:
    max_in: 15.5
    shown: CJ-CANARY-laptop-shown
  made_in: Testland
  opening: Front-loading
  price:
    amount: 249.99
    currency: USD
    seller: CJ-CANARY-seller
  colourways:
  - name: CJ-CANARY-colourway
  media:
  - file: img/CJ-CANARY-media.jpg
    permission: none
  notes:
    price: CJ-CANARY-variant-note
  checks:
  - date: '2026-11-13'
    source: maker-pack-30l-light
    basis: page
    method: CJ-CANARY-check-method
    fields: [name, price, volume_l, weight_g, dims_cm, opening, laptop]
  - date: '2026-11-14'
    source: own-bag
    basis: own
    fields: [made_in, opening]
  - date: '2026-11-17'
    source: maker-about
    basis: page
    fields: [made_in]
    note: CJ-CANARY-check-note
  units:
    weight:
      metric:
        g: 812
        from: maker
      imperial:
        lb: 1.79
        shown: 28.6 oz
        from: maker
    dims:
      metric:
        cm: [45.7, 27.9, 12.7]
        from: converted
      imperial:
        in: [18, 11, 5]
        from: maker
${EMPTY_CARD_YAML}
- id: example-pack-30l-heavy
  name: Example Pack 30L Heavy
  link:
    url: https://maker.example/products/pack-30l-heavy
    kind: product-page
  fabric:
    shell: [test-200b, test-400a]
    shell_as_written: TEST 200B with TEST 400A
  volume_l: 30
  weight_g: 1234
  checks:
  - date: '2026-11-15'
    source: maker-pack-30l-heavy
    basis: page
    fields: [weight_g]
  units:
    weight:
      metric:
        g: 1234
        from: converted
      imperial:
        lb: 2.72
        from: maker
${EMPTY_CARD_YAML}
- id: example-pack-30l-nylon
  name: Example Pack 30L Nylon
  record: comparison
  fabric:
    shell: [test-nylon]
    shell_as_written: Test nylon 500D
  volume_l: 30
  weight_g: 1500
  price:
    amount: 199
    currency: USD
features:
- id: example-feat-1
  text: Stands up on its own.
  sources: [maker-pack-30l-light, example-launch]
  applies_to: [example-pack-30l-light, example-pack-30l-heavy, example-pack-30l-nylon]
  status: approved
- id: example-feat-2
  text: CJ-CANARY-feature-draft
  sources: [maker-pack-30l-light]
  applies_to: [example-pack-30l-light]
  status: draft
claims:
- id: example-pro-1
  kind: pro
  text: Light for its size.
  support: two reviews
  sources: [example-review, example-video]
  status: approved
  from_build:
    label: Also from a review of the nylon build
    found: CJ-CANARY-from-build-found
  source_notes:
  - source: example-review
    about: CJ-CANARY-source-note
  - source: example-video
    about: CJ-CANARY-source-note-nylon
    version: nylon version
  evidence:
    note: CJ-CANARY-evidence
  wording_note: CJ-CANARY-wording-note
  my_note: CJ-CANARY-my-note
- id: example-con-1
  kind: con
  text: The front pocket is shallow.
  support: one review
  sources: [example-review]
  status: approved
  from_build:
    label: From a video review of the first version; same on my own Example Pack
  source_notes:
  - source: example-review
    version: null
- id: example-note-1
  kind: note
  text: A 16-inch laptop fits.
  support: one owner review
  sources: [maker-pack-30l-light]
  status: approved
- id: example-pro-2
  kind: pro
  text: CJ-CANARY-held-claim
  support: one review
  sources: [unused-review]
  status: held
- id: example-pro-3
  kind: pro
  text: CJ-CANARY-draft-claim
  support: one review
  sources: [unused-review]
  status: draft
computed:
- rule: CJ-CANARY-computed
legacy:
  verdict: CJ-CANARY-legacy-verdict
  claims:
  - id: example-pro-0
    text: CJ-CANARY-legacy-claim
`;

const SECOND = `
model:
  id: another-bag-20l
  brand: second-maker
  label: Another Bag 20L
  category: backpack
  build_class: structured
  drawings: []
  sourcing: Based on the maker's own pages.
variants:
- id: another-bag-20l
  name: Another Bag 20L
  link:
    url: https://second.example/bag-20l
    kind: product-page
  fabric:
    shell: [test-200b]
    shell_as_written: TEST 200B
  volume_l: 20
  weight_g: 1234
  price:
    amount: 425
    currency: USD
  checks:
  - date: '2026-11-13'
    source: second-page
    basis: page
    fields: [weight_g]
${EMPTY_CARD_YAML}
`;

const DRAWINGS = new Set([
  "drawings/example/sketch/example-sketch-front.svg",
  "drawings/example/sketch/example-sketch-iso.svg",
  "drawings/example/sketch/example-sketch-back.svg",
]);

const input = (patch: Partial<PublicInput> = {}, models: string[] = [MODEL, SECOND]): PublicInput => ({
  brands: BRANDS,
  materials: MATERIALS,
  sources: SOURCES,
  section: SECTION,
  models: models.map((text, i) => ({ path: `data/bags/x/model-${i}.yaml`, text })),
  drawings: DRAWINGS,
  ...patch,
});
const one = (text: string) => input({}, [text]);
const exported = (value: PublicInput = input()) => publicExportFrom(value);
const errorOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
};

describe("publicExportFrom: a model and its builds", () => {
  it("exports a valid model in the expected shape", () => {
    const [model] = exported().models;
    expect(model).toEqual({
      slug: "example-pack-30l",
      name: "Example Pack 30L",
      brand: "Example Maker",
      buildClass: "ultralight",
      drawings: [
        { view: "front", file: "drawings/example/sketch/example-sketch-front.svg" },
        { view: "three-quarter", file: "drawings/example/sketch/example-sketch-iso.svg" },
      ],
      claims: {
        for: [
          {
            text: "Light for its size.",
            buildNote: "Also from a review of the nylon build",
            sources: [
              {
                name: "Example Reviews",
                title: "Example Pack 30L review",
                url: "https://reviews.example/pack-30",
                version: null,
              },
              {
                name: "Example Channel",
                title: "Example Pack 30L, two weeks in",
                url: "https://video.example/watch-1",
                version: "nylon version",
              },
            ],
          },
        ],
        against: [
          {
            text: "The front pocket is shallow.",
            buildNote: null,
            sources: [
              {
                name: "Example Reviews",
                title: "Example Pack 30L review",
                url: "https://reviews.example/pack-30",
                version: null,
              },
            ],
          },
        ],
        notes: [
          {
            text: "A 16-inch laptop fits.",
            buildNote: null,
            sources: [
              {
                name: "Example Maker",
                title: null,
                url: "https://maker.example/products/pack-30l-light",
                version: null,
              },
            ],
          },
        ],
      },
      makerSays: [
        {
          text: "Stands up on its own.",
          sources: [
            { name: "Example Maker", title: null, url: "https://maker.example/products/pack-30l-light" },
            { name: "Example News", title: "Example Pack 30L launches", url: "https://news.example/pack-30-launch" },
          ],
        },
      ],
      builds: [
        {
          slug: "example-pack-30l-light",
          name: "Example Pack 30L Light",
          brand: "Example Maker",
          weightGrams: 812,
          capacityLitres: 30,
          fabric: "uhmwpe",
          productUrl: "https://maker.example/products/pack-30l-light",
          listPrice: { amount: 249.99, currency: "USD" },
          dimensionsMm: { height: 457, width: 279, depth: 127 },
          fabricAsNamed: "TEST 400A shell by Example Mill",
          shellFabrics: [{ style: "TEST 400A", family: "TEST A" }],
          opening: "Front-loading",
          laptopInches: 15.5,
          madeIn: {
            country: "Testland",
            source: { name: "Example Maker", title: "About us", url: "https://maker.example/about" },
            checked: "2026-11-17",
          },
          weightSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-light",
            checked: "2026-11-13",
          },
          priceSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-light",
            checked: "2026-11-13",
          },
          dimensionsSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-light",
            checked: "2026-11-13",
          },
          openingSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-light",
            checked: "2026-11-13",
          },
          laptopSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-light",
            checked: "2026-11-13",
          },
          card: EMPTY_CARD,
          converted: { weight: false, dimensions: true },
          imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
          dimensionsInches: { height: 18, width: 11, depth: 5, converted: false },
          gramsPerLitre: 27.1,
          rank: {
            weight: { position: 1, of: 3, line: "Lightest version listed" },
            gramsPerLitre: { position: 1, of: 3, line: "Lowest weight per litre of the versions listed" },
          },
          otherBuilds: [
            {
              slug: "example-pack-30l-heavy",
              name: "Example Pack 30L Heavy",
              weightGrams: 1234,
              differenceGrams: -422,
              converted: true,
              imperialWeight: { pounds: 2.72, asPrinted: null, converted: false },
              comparisonOnly: false,
            },
            {
              slug: "example-pack-30l-nylon",
              name: "Example Pack 30L Nylon",
              weightGrams: 1500,
              differenceGrams: -688,
              converted: false,
              imperialWeight: { pounds: 3.31, asPrinted: null, converted: true },
              comparisonOnly: true,
            },
          ],
        },
        {
          slug: "example-pack-30l-heavy",
          name: "Example Pack 30L Heavy",
          brand: "Example Maker",
          weightGrams: 1234,
          capacityLitres: 30,
          fabric: "uhmwpe",
          productUrl: "https://maker.example/products/pack-30l-heavy",
          listPrice: null,
          dimensionsMm: null,
          fabricAsNamed: "TEST 200B with TEST 400A",
          shellFabrics: [
            { style: "TEST 200B", family: "TEST B" },
            { style: "TEST 400A", family: "TEST A" },
          ],
          opening: null,
          laptopInches: null,
          madeIn: null,
          weightSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-heavy",
            checked: "2026-11-15",
          },
          priceSource: null,
          dimensionsSource: null,
          openingSource: null,
          laptopSource: null,
          card: EMPTY_CARD,
          converted: { weight: true, dimensions: false },
          imperialWeight: { pounds: 2.72, asPrinted: null, converted: false },
          dimensionsInches: null,
          gramsPerLitre: 41.1,
          rank: {
            weight: { position: 2, of: 3, line: "Joint heaviest version listed" },
            gramsPerLitre: { position: 2, of: 3, line: "2nd lowest weight per litre of the versions listed" },
          },
          otherBuilds: [
            {
              slug: "example-pack-30l-light",
              name: "Example Pack 30L Light",
              weightGrams: 812,
              differenceGrams: 422,
              converted: false,
              imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
              comparisonOnly: false,
            },
            {
              slug: "example-pack-30l-nylon",
              name: "Example Pack 30L Nylon",
              weightGrams: 1500,
              differenceGrams: -266,
              converted: false,
              imperialWeight: { pounds: 3.31, asPrinted: null, converted: true },
              comparisonOnly: true,
            },
          ],
        },
      ],
    });
  });

  it("names a source's version from the line's note on that source, on that source only", () => {
    const [model] = exported().models;
    expect(model?.claims.for[0]?.sources.map((s) => [s.name, s.version])).toEqual([
      ["Example Reviews", null],
      ["Example Channel", "nylon version"],
    ]);
    expect(model?.claims.for[0]?.buildNote).toBe("Also from a review of the nylon build");
  });

  it("shows a source plain when its note says on purpose that the version is unknown (version: null)", () => {
    const [model] = exported(one(MODEL.replace("    version: nylon version\n", "    version: null\n"))).models;
    expect(model?.claims.for[0]?.sources.map((s) => [s.name, s.version])).toEqual([
      ["Example Reviews", null],
      ["Example Channel", null],
    ]);
    expect(model?.claims.for[0]?.buildNote).toBe("Also from a review of the nylon build");
  });

  it("passes the strict public schema", () => {
    const catalogue = exported();
    expect(publicCatalogueSchema.parse(catalogue)).toEqual(catalogue);
  });

  it("keeps the comparison build off the model's builds and the listing", () => {
    const { models, listing } = exported();
    const slugs = (list: typeof models) => list.flatMap((m) => m.builds.map((b) => b.slug));
    expect(slugs(models)).not.toContain("example-pack-30l-nylon");
    expect(slugs(listing)).not.toContain("example-pack-30l-nylon");
  });

  it("reads a whole-millimetre dimension from centimetres to one decimal", () => {
    // The units block names the same size (units.dims must agree with dims_cm).
    const taller = MODEL.replace("h: 45.7", "h: 47.5")
      .replace("cm: [45.7, 27.9, 12.7]", "cm: [47.5, 27.9, 12.7]")
      .replace("in: [18, 11, 5]", "in: [18.7, 11, 5]");
    const [model] = exported(one(taller)).models;
    expect(model?.builds[0]?.dimensionsMm).toEqual({ height: 475, width: 279, depth: 127 });
  });

  it("never takes made-in or the spec source from the owner's own bag", () => {
    // The about-page check becomes a reading of the owner's bag; basis and kind agree, as they must (35 r15, P2).
    const withoutAbout = MODEL.replace(
      "    source: maker-about\n    basis: page\n",
      "    source: own-bag\n    basis: own\n",
    );
    const [model] = exported(one(withoutAbout)).models;
    expect(model?.builds[0]?.madeIn).toBeNull();
  });
});

describe("publicExportFrom: malformed input stops the build, naming the file and field", () => {
  it.each([
    [
      "a line from another build whose sources neither name a version nor mark it unknown",
      MODEL.replace("    version: nylon version\n", ""),
      /^data\/bags\/x\/model-0\.yaml: claim example-pro-1: from_build is set but no source note names a version or marks it unknown \(version: null\)$/,
    ],
    [
      "a line from another build whose version label is only whitespace (security-sol + gate P2)",
      MODEL.replace("    version: nylon version\n", '    version: "   "\n'),
      /^data\/bags\/x\/model-0\.yaml: claim example-pro-1: from_build is set but no source note names a version or marks it unknown \(version: null\)$/,
    ],
    [
      "a line from another build whose version label is removed by the ownership filter (security-sol + gate P2)",
      MODEL.replace("    version: nylon version\n", "    version: my own nylon version\n"),
      /^data\/bags\/x\/model-0\.yaml: claim example-pro-1: from_build is set but no source note names a version or marks it unknown \(version: null\)$/,
    ],
    [
      "a line whose from_build label is removed by the ownership filter and has no stated source version (gate P2)",
      MODEL.replace("  source_notes:\n  - source: example-review\n    version: null\n", ""),
      /^data\/bags\/x\/model-0\.yaml: claim example-con-1: from_build is set but no source note names a version or marks it unknown \(version: null\)$/,
    ],
    [
      "a version on a note for a source the line does not cite",
      MODEL.replace(
        "  - source: example-video\n    about: CJ-CANARY-source-note-nylon",
        "  - source: unused-review\n    about: x",
      ),
      /model-0\.yaml.*example-pro-1.*source_notes\[1\].*not one of the line's sources/,
    ],
    [
      "an unknown version marked on a note for a source the line does not cite",
      MODEL.replace(
        "  - source: example-video\n    about: CJ-CANARY-source-note-nylon\n    version: nylon version",
        "  - source: unused-review\n    about: x\n    version: null",
      ),
      /model-0\.yaml.*example-pro-1.*source_notes\[1\].*not one of the line's sources/,
    ],
    [
      "an empty version label",
      MODEL.replace("    version: nylon version\n", '    version: ""\n'),
      /^data\/bags\/x\/model-0\.yaml: claims\.0\.source_notes\.1\.version: too_small$/,
    ],
    [
      "a dimension in part millimetres",
      MODEL.replace("h: 45.7", "h: 45.75"),
      /model-0\.yaml.*example-pack-30l-light.*dims_cm\.h/,
    ],
    [
      "a price with no currency",
      MODEL.replace("    currency: USD\n    seller", "    seller"),
      /model-0\.yaml.*variants\.0\.price\.currency/,
    ],
    [
      "a price in part cents",
      MODEL.replace("amount: 249.99", "amount: 249.999"),
      /model-0\.yaml.*example-pack-30l-light.*price\.amount/,
    ],
    [
      "a product URL over http",
      MODEL.replace(
        "url: https://maker.example/products/pack-30l-light\n    kind",
        "url: http://maker.example/products/pack-30l-light\n    kind",
      ),
      /model-0\.yaml.*example-pack-30l-light.*productUrl/,
    ],
    [
      "a check date that is not ISO",
      MODEL.replace("date: '2026-11-13'", "date: 13 Nov 2026"),
      /model-0\.yaml.*variants\.0\.checks\.0\.date/,
    ],
    [
      "a build class outside the list",
      MODEL.replace("build_class: ultralight", "build_class: rolling"),
      /model-0\.yaml.*model\.build_class/,
    ],
    ["no build class", MODEL.replace("  build_class: ultralight\n", ""), /model-0\.yaml.*model\.build_class/],
    ["a claim with no support", MODEL.replace("  support: two reviews\n", ""), /model-0\.yaml.*claims\.0\.support/],
    [
      "an exported claim citing the owner's own bag",
      MODEL.replace("sources: [example-review]\n  status: approved", "sources: [own-bag]\n  status: approved"),
      /model-0\.yaml.*example-con-1: source \(a key of 7 characters\) is the owner's own bag/,
    ],
    // 35 r18, P2: only `comparison` keeps a build off the site; any other word would publish it unseen.
    [
      "a build record misspelt",
      MODEL.replace("record: comparison", "record: comparsion"),
      /model-0\.yaml.*variants\.2\.record/,
    ],
    [
      "a build record of another kind",
      MODEL.replace("record: comparison", "record: draft"),
      /model-0\.yaml.*variants\.2\.record/,
    ],
    [
      "a maker statement with no applies_to",
      MODEL.replace("  applies_to: [example-pack-30l-light, example-pack-30l-heavy, example-pack-30l-nylon]\n", ""),
      /model-0\.yaml.*features\.0\.applies_to/,
    ],
    [
      "a maker statement that does not cover every exported build",
      MODEL.replace(
        "applies_to: [example-pack-30l-light, example-pack-30l-heavy, example-pack-30l-nylon]",
        "applies_to: [example-pack-30l-light, example-pack-30l-nylon]",
      ),
      /model-0\.yaml.*maker statement example-feat-1.*example-pack-30l-heavy/,
    ],
  ])("stops on %s", (_name, text, pattern) => {
    expect(errorOf(() => exported(one(text)))).toMatch(pattern);
  });

  // A missing source's key is shown by its length only, as a key of a keyed file is (35 r18, P3).
  it.each([
    [
      "a claim source missing from data/sources.yaml",
      MODEL.replace("sources: [example-review, example-video]", "sources: [example-review, nowhere-review]"),
      /model-0\.yaml.*claim example-pro-1: source \(a key of 14 characters\) is not in data\/sources\.yaml/,
      "nowhere-review",
    ],
    [
      "a maker statement source missing from data/sources.yaml",
      MODEL.replace("sources: [maker-pack-30l-light, example-launch]", "sources: [nowhere-page]"),
      /model-0\.yaml.*example-feat-1.*: source \(a key of 12 characters\) is not in data\/sources\.yaml/,
      "nowhere-page",
    ],
    [
      "a check source missing from data/sources.yaml",
      MODEL.replace("source: maker-pack-30l-heavy", "source: nowhere-page"),
      /model-0\.yaml.*example-pack-30l-heavy.*: check source \(a key of 12 characters\) is not in data\/sources\.yaml/,
      "nowhere-page",
    ],
    // `constructor` is a valid id that every object inherits: it is not on file either.
    [
      "a claim source named `constructor`",
      MODEL.replace("sources: [example-review, example-video]", "sources: [example-review, constructor]"),
      /model-0\.yaml.*claim example-pro-1: source \(a key of 11 characters\) is not in data\/sources\.yaml/,
      "constructor",
    ],
    [
      "a maker statement source named `constructor`",
      MODEL.replace("sources: [maker-pack-30l-light, example-launch]", "sources: [constructor]"),
      /model-0\.yaml.*example-feat-1.*: source \(a key of 11 characters\) is not in data\/sources\.yaml/,
      "constructor",
    ],
    [
      "a check source named `constructor`",
      MODEL.replace("source: maker-pack-30l-heavy", "source: constructor"),
      /model-0\.yaml.*example-pack-30l-heavy.*: check source \(a key of 11 characters\) is not in data\/sources\.yaml/,
      "constructor",
    ],
  ])("stops on %s, naming the source by its length only", (_name, text, pattern, key) => {
    const message = errorOf(() => exported(one(text)));
    expect(message).toMatch(pattern);
    expect(message).not.toContain(key);
  });

  it.each([
    [
      "a maker site over http",
      { brands: BRANDS.replace("https://maker.example", "http://maker.example") },
      /^data\/brands\.yaml: \(a key of 13 characters\)\.site: /,
    ],
    [
      "a source URL over http",
      { sources: SOURCES.replace("https://reviews.example/pack-30", "http://reviews.example/pack-30") },
      /^data\/sources\.yaml: \(a key of 14 characters\)\.url: /,
    ],
    [
      "a cited source of a kind outside the list",
      { sources: SOURCES.replace("  kind: video\n", "  kind: podcast\n") },
      /^data\/sources\.yaml: \(a key of 13 characters\)\.kind: /,
    ],
    [
      "a section with no revision",
      { section: SECTION.replace(/revision:\n {2}letter: AN\n {2}date: '2026-11-18'\n/, "") },
      /data\/sections\/uhmwpe-backpacks\.yaml.*revision/,
    ],
    [
      "a section revision date that is not ISO",
      { section: SECTION.replace("  date: '2026-11-18'\nchangelog", "  date: 18 Nov 2026\nchangelog") },
      /data\/sections\/uhmwpe-backpacks\.yaml.*revision\.date/,
    ],
  ])("stops on %s", (_name, patch, pattern) => {
    const message = errorOf(() => exported(input(patch)));
    expect(message).toMatch(pattern);
    // A key of a keyed file is shown by its length only (35 r14, P1).
    expect(message).not.toMatch(/example-maker|example-review|example-video/);
  });
});

/** The light build's size: measured in centimetres, the maker's inches on file. */
const CONVERTED_DIMS_FROM =
  "        cm: [45.7, 27.9, 12.7]\n        from: converted\n      imperial:\n        in: [18, 11, 5]\n        from: maker";
/** The heavy build's weight: grams converted from the maker's pounds. */
const CONVERTED_WEIGHT_FROM =
  "        g: 1234\n        from: converted\n      imperial:\n        lb: 2.72\n        from: maker";
/** The same weight printed in grams, with `pounds` converted from them. */
const CONVERTED_WEIGHT_TO = (pounds: string) =>
  `        g: 1234\n        from: maker\n      imperial:\n        lb: ${pounds}\n        from: converted`;
/** The same size measured in centimetres, with `inches` converted from them. */
const CONVERTED_DIMS_TO = (inches: string) =>
  `        cm: [45.7, 27.9, 12.7]\n        from: maker\n      imperial:\n        in: ${inches}\n        from: converted`;

describe("publicExportFrom: imperial figures (docs/units.md, rules 1 and 2)", () => {
  const light = (value: PublicInput = input()) =>
    exported(value).models[0]?.builds.find((b) => b.slug === "example-pack-30l-light");

  it("accepts converted inches to one decimal, as the rounding table gives ours", () => {
    expect(MODEL).toContain(CONVERTED_DIMS_FROM);
    // Codex r1 F2: converted inches must be the centimetres converted, so a 13 cm depth (5.12 in) for 5.1 in.
    const model = MODEL.replace(CONVERTED_DIMS_FROM, CONVERTED_DIMS_TO("[18, 11, 5.1]"))
      .replace("    d: 12.7\n", "    d: 13.0\n")
      .replace("cm: [45.7, 27.9, 12.7]", "cm: [45.7, 27.9, 13]");
    expect(light(input({}, [model, SECOND]))?.dimensionsInches).toEqual({
      height: 18,
      width: 11,
      depth: 5.1,
      converted: true,
    });
  });

  // Codex r1 F2: the 3% allowance is for two figures the maker printed; a converted figure is the conversion.
  it("accepts converted pounds that are the grams to two decimals", () => {
    const heavy = (value: PublicInput) =>
      exported(value).models[0]?.builds.find((b) => b.slug === "example-pack-30l-heavy");
    expect(MODEL).toContain(CONVERTED_WEIGHT_FROM);
    // 1234 g is 2.7205 lb.
    expect(heavy(input({}, [MODEL.replace(CONVERTED_WEIGHT_FROM, CONVERTED_WEIGHT_TO("2.72")), SECOND]))).toMatchObject(
      { imperialWeight: { pounds: 2.72, asPrinted: null, converted: true } },
    );
  });

  // Codex r2 F1: grams converted from a maker's ounces come from the ounces, not from the pounds rounded off them.
  describe("grams converted from the maker's figure", () => {
    const heavyAt = (grams: number, imperial: string) =>
      MODEL.replace("  weight_g: 1234\n", `  weight_g: ${grams}\n`).replace(
        CONVERTED_WEIGHT_FROM,
        `        g: ${grams}\n        from: converted\n      imperial:\n${imperial}        from: maker`,
      );
    const heavy = (model: string) =>
      exported(input({}, [model, SECOND])).models[0]?.builds.find((b) => b.slug === "example-pack-30l-heavy");
    const OUNCES = "        lb: 1.71\n        shown: 27.4 oz\n";
    const POUNDS = "        lb: 1.71\n";

    it("takes them from the ounces when the maker prints ounces: 27.4 oz is 776.78 g, so 777 g", () => {
      expect(MODEL).toContain("  weight_g: 1234\n");
      expect(heavy(heavyAt(777, OUNCES))?.imperialWeight).toEqual({
        pounds: 1.71,
        asPrinted: "27.4 oz",
        converted: false,
      });
      // 1.71 lb is 775.64 g: rounding the ounces to pounds first would give 776 g.
      expect(errorOf(() => heavy(heavyAt(776, OUNCES)))).toMatch(
        /example-pack-30l-heavy.*units\.weight\.metric\.g is not the maker's ounces converted to the whole gram/,
      );
    });

    it("takes them from the pounds when the maker prints pounds: 1.71 lb is 775.64 g, so 776 g", () => {
      expect(heavy(heavyAt(776, POUNDS))?.imperialWeight).toEqual({ pounds: 1.71, asPrinted: null, converted: false });
      expect(errorOf(() => heavy(heavyAt(777, POUNDS)))).toMatch(
        /example-pack-30l-heavy.*units\.weight\.metric\.g is not the maker's pounds converted to the whole gram/,
      );
    });

    it("reads pounds and ounces as printed: 1 lb 11.4 oz is 27.4 oz", () => {
      const POUNDS_AND_OUNCES = "        lb: 1.71\n        shown: 1 lb 11.4 oz\n";
      expect(heavy(heavyAt(777, POUNDS_AND_OUNCES))?.imperialWeight).toMatchObject({
        pounds: 1.71,
        asPrinted: "1 lb 11.4 oz",
      });
      expect(errorOf(() => heavy(heavyAt(776, POUNDS_AND_OUNCES)))).toMatch(
        /units\.weight\.metric\.g is not the maker's ounces/,
      );
    });
  });

  // Sol gate r3 F1: the rounding table limits our converted inches; a maker's own inches are kept as printed.
  describe("a maker's inches with more than two decimals", () => {
    const taller = (metricFrom: "maker" | "converted") =>
      MODEL.replace("h: 45.7", "h: 45.4").replace(
        CONVERTED_DIMS_FROM,
        `        cm: [45.4, 27.9, 12.7]\n        from: ${metricFrom}\n      imperial:\n        in: [17.875, 11, 5]\n        from: maker`,
      );

    it("carries 17.875 in as printed when the centimetres are converted from it (45.4 cm)", () => {
      expect(MODEL).toContain(CONVERTED_DIMS_FROM);
      expect(light(input({}, [taller("converted"), SECOND]))?.dimensionsInches).toEqual({
        height: 17.875,
        width: 11,
        depth: 5,
        converted: false,
      });
    });

    it("carries 17.875 in as printed beside the maker's own centimetres", () => {
      expect(light(input({}, [taller("maker"), SECOND]))?.dimensionsInches).toMatchObject({
        height: 17.875,
        converted: false,
      });
    });

    it("still stops on converted inches with three decimals", () => {
      const model = MODEL.replace("h: 45.7", "h: 45.4").replace(
        CONVERTED_DIMS_FROM,
        CONVERTED_DIMS_TO("[17.874, 11, 5]").replace("cm: [45.7, 27.9, 12.7]", "cm: [45.4, 27.9, 12.7]"),
      );
      expect(errorOf(() => light(input({}, [model, SECOND])))).toMatch(
        /example-pack-30l-light.*units\.dims\.imperial\.in has more than one decimal/,
      );
    });
  });

  // Sol gate r3 F4: 754 g is 3.03% under 27.4 oz (776.78 g) but only 2.89% under its rounded 1.71 lb (775.64 g).
  it("checks a maker's grams against its printed ounces, not the pounds rounded off them", () => {
    const at = (grams: number) =>
      MODEL.replace("  weight_g: 812\n", `  weight_g: ${grams}\n`).replace(
        "        g: 812\n        from: maker\n      imperial:\n        lb: 1.79\n        shown: 28.6 oz\n",
        `        g: ${grams}\n        from: maker\n      imperial:\n        lb: 1.71\n        shown: 27.4 oz\n`,
      );
    expect(MODEL).toContain("  weight_g: 812\n");
    expect(light(input({}, [at(755), SECOND]))?.imperialWeight).toEqual({
      pounds: 1.71,
      asPrinted: "27.4 oz",
      converted: false,
    });
    expect(errorOf(() => light(input({}, [at(754), SECOND])))).toMatch(
      /example-pack-30l-light.*units\.weight\.imperial\.shown is far from weight_g/,
    );
  });

  it("carries the maker's own pounds, ounces and inches as printed (rule 1)", () => {
    expect(light()).toMatchObject({
      imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
      dimensionsInches: { height: 18, width: 11, depth: 5, converted: false },
    });
  });

  it("works out what is missing from the metric figures and marks it converted (rule 2)", () => {
    const another = exported().models.find((m) => m.slug === "another-bag-20l")?.builds[0];
    // 1234 g is 2.7205 lb: pounds to two decimals.
    expect(another?.imperialWeight).toEqual({ pounds: 2.72, asPrinted: null, converted: true });
    const noInches = MODEL.replace(
      "    dims:\n      metric:\n        cm: [45.7, 27.9, 12.7]\n        from: converted\n      imperial:\n        in: [18, 11, 5]\n        from: maker\n",
      "",
    );
    // 457, 279 and 127 mm are 17.99, 10.98 and 5.0 in: inches to one decimal.
    expect(light(input({}, [noInches, SECOND]))?.dimensionsInches).toEqual({
      height: 18,
      width: 11,
      depth: 5,
      converted: true,
    });
  });

  it.each<[string, [string, string], RegExp]>([
    ["a metric weight in units that is not weight_g", ["g: 812", "g: 813"], /example-pack-30l-light.*units\.weight/],
    ["a maker's pounds far from the grams", ["lb: 1.79", "lb: 17.9"], /example-pack-30l-light.*units\.weight/],
    ["pounds with more than two decimals", ["lb: 1.79", "lb: 1.789"], /example-pack-30l-light.*units\.weight/],
    ["a maker's ounces that are not its pounds", ["shown: 28.6 oz", "shown: 26.8 oz"], /units\.weight/],
    ["ounces worded another way", ["shown: 28.6 oz", "shown: 28.6 ounces"], /example-pack-30l-light.*units\.weight/],
    [
      "a metric size in units that is not dims_cm",
      ["cm: [45.7, 27.9, 12.7]", "cm: [45.7, 27.9, 12.8]"],
      /example-pack-30l-light.*units\.dims/,
    ],
    [
      "a maker's inches far from the size",
      ["in: [18, 11, 5]", "in: [18, 11, 50]"],
      /example-pack-30l-light.*units\.dims/,
    ],
    [
      // Sol gate r3 F1: no longer for its decimals (a maker's inches stay as printed) but as 5.125 in is not 12.7 cm.
      "a maker's inches with three decimals that the centimetres are not converted from",
      ["in: [18, 11, 5]", "in: [18, 11, 5.125]"],
      /example-pack-30l-light.*units\.dims/,
    ],
    [
      "both systems marked converted",
      ["        lb: 2.72\n        from: maker", "        lb: 2.72\n        from: converted"],
      /example-pack-30l-heavy.*units\.weight/,
    ],
    [
      "a metric weight converted from pounds that are not on file",
      ["      imperial:\n        lb: 2.72\n        from: maker\n", ""],
      /example-pack-30l-heavy.*units\.weight/,
    ],
    // settle-r1 F7: the maker's wording on pounds that are ours, and ours given to the maker's precision.
    [
      "a maker's ounces on pounds converted from the grams",
      ["        shown: 28.6 oz\n        from: maker", "        shown: 28.6 oz\n        from: converted"],
      /example-pack-30l-light.*units\.weight\.imperial\.shown is on a converted weight/,
    ],
    [
      "converted inches with two decimals",
      [CONVERTED_DIMS_FROM, CONVERTED_DIMS_TO("[18, 11, 5.04]")],
      /example-pack-30l-light.*units\.dims\.imperial\.in has more than one decimal/,
    ],
    // Codex r1 F2: a stale converted figure within 3% of the other system's figure.
    [
      "converted pounds that are not the grams to two decimals",
      [CONVERTED_WEIGHT_FROM, CONVERTED_WEIGHT_TO("2.75")],
      /example-pack-30l-heavy.*units\.weight\.imperial\.lb is not weight_g converted to two decimals/,
    ],
    [
      "converted grams that are not the maker's pounds to the whole gram",
      ["        lb: 2.72\n        from: maker", "        lb: 2.73\n        from: maker"],
      /example-pack-30l-heavy.*units\.weight\.metric\.g is not the maker's pounds converted to the whole gram/,
    ],
    [
      "converted inches that are not the centimetres to one decimal",
      [CONVERTED_DIMS_FROM, CONVERTED_DIMS_TO("[18, 11, 5.1]")],
      /example-pack-30l-light.*units\.dims\.imperial\.in is not dims_cm converted to one decimal/,
    ],
    [
      "converted centimetres that are not the maker's inches to one decimal",
      ["in: [18, 11, 5]", "in: [18, 11, 5.1]"],
      /example-pack-30l-light.*units\.dims\.metric\.cm is not the maker's inches converted to one decimal/,
    ],
    // Codex r1 F5: a size in units with no dims_cm is never dropped silently.
    [
      "a size in units on a build with no dims_cm",
      ["  dims_cm:\n    h: 45.7\n    w: 27.9\n    d: 12.7\n", ""],
      /example-pack-30l-light.*units\.dims is on a build with no dims_cm/,
    ],
  ])("stops on %s, naming the build and the field, never the value", (_name, [from, to], pattern) => {
    expect(MODEL).toContain(from);
    const message = errorOf(() => exported(input({}, [MODEL.replace(from, to), SECOND])));
    expect(message).toMatch(/model-0\.yaml/);
    expect(message).toMatch(pattern);
    expect(message).not.toMatch(/\d\.\d|oz|ounces/);
  });
});

describe("publicExportFrom: what never leaves the pipeline", () => {
  it("carries no canary value, no legacy or migration key, and no private key", () => {
    const text = JSON.stringify(exported());
    expect(text).not.toContain("CJ-CANARY-");
    for (const key of [
      "legacy",
      "migration",
      "photos",
      "media",
      "wording_note",
      "covers",
      "my_note",
      "seller",
      "affiliate",
    ]) {
      expect(text).not.toContain(`"${key}`);
    }
  });

  it("exports only approved claims and maker statements", () => {
    const [model] = exported().models;
    expect([
      ...(model?.claims.for ?? []),
      ...(model?.claims.against ?? []),
      ...(model?.claims.notes ?? []),
    ]).toHaveLength(3);
    expect(model?.makerSays).toHaveLength(1);
  });

  it("leaves out each ownership sentence and reports where it was", () => {
    const withheld: Withheld[] = [];
    const catalogue = publicExportFrom(input(), (w) => withheld.push(w));
    const text = JSON.stringify(catalogue);
    expect(text).not.toMatch(/I own|my own bag|my own Example|they're marked/);
    expect(catalogue.section.intro.scope).toBe("Example packs with a test shell.");
    // The approach note and the sourcing line are not exported at all, so they are never read for the export.
    expect(withheld).toEqual([
      { file: "data/sections/uhmwpe-backpacks.yaml", field: "scope_note", reason: "ownership" },
      { file: "data/bags/x/model-0.yaml", field: "claims[example-con-1].from_build.label", reason: "ownership" },
      { file: "data/bags/x/model-1.yaml", field: "variants[another-bag-20l].price", reason: "no-source" },
    ]);
  });

  it("never exports a line's support count, which stays in data/ (site audit 0.16)", () => {
    const catalogue = exported();
    const claims = catalogue.models.flatMap((m) => [...m.claims.for, ...m.claims.against, ...m.claims.notes]);
    expect(claims.length).toBeGreaterThan(0);
    for (const claim of claims) {
      expect(new Set(Object.keys(claim))).toEqual(new Set(["text", "buildNote", "sources"]));
      for (const source of claim.sources) {
        expect(new Set(Object.keys(source))).toEqual(new Set(["name", "title", "url", "version"]));
      }
    }
    expect(JSON.stringify(catalogue)).not.toMatch(/two reviews|one owner review/);
  });

  it("still drops a line whose support is about the owner's bags, though the support is not exported", () => {
    const owned = MODEL.replace("  support: two reviews\n", "  support: two reviews and my own bag\n");
    const [model] = exported(one(owned)).models;
    expect(model?.claims.for).toEqual([]);
  });

  it("drops a line whose own text is about the owner's bags", () => {
    const owned = MODEL.replace(
      "text: The front pocket is shallow.",
      "text: I own one and the front pocket is shallow.",
    );
    const [model] = exported(one(owned)).models;
    expect(model?.claims.against).toEqual([]);
  });

  it.each([
    ["the internal name", "Light for its size, says the Carry Index."],
    ["an email address", ["Write to someone", "example.com"].join("@")],
  ])("stops the export when an exported text holds %s", (_name, line) => {
    const text = MODEL.replace("text: Light for its size.", `text: '${line}'`);
    expect(errorOf(() => exported(one(text)))).toMatch(/model-0\.yaml|catalogue export/);
  });
});

describe("publicExportFrom: the section and the reference lists", () => {
  it("exports the section's date, revision, scope and price range, never the rule, approach or left-out bags", () => {
    expect(exported().section).toEqual({
      id: "example-section",
      title: "Example section",
      updated: "2026-11-18",
      revision: "AN",
      intro: { scope: "Example packs with a test shell." },
      // The second model's $425 has no price check, so it is withheld and left out of the range (35 r8, P1).
      priceRanges: [{ currency: "USD", min: 249.99, max: 249.99 }],
    });
  });

  it("lists every maker, and only the review and launch sources an exported line cites, each once", () => {
    expect(exported().references).toEqual({
      makers: [
        { name: "Example Maker", url: "https://maker.example" },
        { name: "Second Maker", url: "https://second.example" },
      ],
      reviews: [
        {
          name: "Example Channel",
          title: "Example Pack 30L, two weeks in",
          url: "https://video.example/watch-1",
          kind: "video",
        },
        {
          name: "Example Maker",
          title: null,
          url: "https://maker.example/products/pack-30l-light",
          kind: "maker-page",
        },
        {
          name: "Example Reviews",
          title: "Example Pack 30L review",
          url: "https://reviews.example/pack-30",
          kind: "review",
        },
      ],
      launchCoverage: [
        {
          name: "Example News",
          title: "Example Pack 30L launches",
          url: "https://news.example/pack-30-launch",
          kind: "launch-coverage",
        },
      ],
    });
  });
});

describe("derived values", () => {
  it("works out grams per litre to one decimal", () => {
    expect(gramsPerLitre(812, 30)).toBe(27.1);
    expect(gramsPerLitre(1000, 34)).toBe(29.4);
    expect(gramsPerLitre(520, 22)).toBe(23.6);
  });

  it("ranks builds by weight and by grams per litre, ties sharing a place", () => {
    const ranks = rankBuilds([
      { slug: "a", weightGrams: 500, gramsPerLitre: 25 },
      { slug: "b", weightGrams: 800, gramsPerLitre: 30 },
      { slug: "c", weightGrams: 800, gramsPerLitre: 20 },
      { slug: "d", weightGrams: 900, gramsPerLitre: 40 },
      { slug: "e", weightGrams: 1200, gramsPerLitre: 40 },
    ]);
    expect([...ranks].map(([slug, r]) => [slug, r.weight.line, r.gramsPerLitre.line])).toEqual([
      ["a", "Lightest version listed", "2nd lowest weight per litre of the versions listed"],
      ["b", "Joint 2nd lightest version listed", "3rd lowest weight per litre of the versions listed"],
      ["c", "Joint 2nd lightest version listed", "Lowest weight per litre of the versions listed"],
      ["d", "4th lightest version listed", "Joint highest weight per litre of the versions listed"],
      ["e", "Heaviest version listed", "Joint highest weight per litre of the versions listed"],
    ]);
    expect(ranks.get("b")?.weight).toMatchObject({ position: 2, of: 5 });
  });

  it("gives no count in any rank line, so the line holds no number of versions (owner, 4 Dec 2026)", () => {
    for (const n of [2, 3, 18, 333]) {
      const builds = Array.from({ length: n }, (_, i) => ({
        slug: `b${i}`,
        weightGrams: 400 + i,
        gramsPerLitre: 10 + i,
      }));
      for (const [, rank] of rankBuilds(builds)) {
        expect(rank.weight.line).toMatch(/^\w[\w ]* version listed$/);
        // "weight per litre version listed" does not read as English, so this line keeps "of the versions listed".
        expect(rank.gramsPerLitre.line).toMatch(/^\w[\w ]* weight per litre of the versions listed$/);
        for (const line of [rank.weight.line, rank.gramsPerLitre.line]) {
          expect(line.replace(/\b\d+(st|nd|rd|th)\b/, "")).not.toMatch(/\d/);
        }
      }
    }
  });

  it("names the only version listed as such", () => {
    const ranks = rankBuilds([{ slug: "a", weightGrams: 500, gramsPerLitre: 25 }]);
    expect(ranks.get("a")?.weight.line).toBe("The only version listed");
  });

  it.each([
    [21, "21st"],
    [12, "12th"],
    [3, "3rd"],
  ])("writes place %i as %s", (place, word) => {
    const builds = Array.from({ length: 30 }, (_, i) => ({
      slug: `b${i}`,
      weightGrams: 100 + i,
      gramsPerLitre: 1 + i,
    }));
    expect(rankBuilds(builds).get(`b${place - 1}`)?.weight.line).toBe(`${word} lightest version listed`);
  });

  // The ranking as first written, one pass over every build per build: the reference the faster one must match.
  const ordinalOf = (n: number) => {
    const teen = n % 100 >= 11 && n % 100 <= 13;
    return `${n}${teen ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
  };
  const naiveRank = (values: number[], value: number) => ({
    position: 1 + values.filter((v) => v < value).length,
    tie: values.filter((v) => v === value).length > 1,
    highest: !values.some((v) => v > value),
  });

  it("ranks as the one-pass-per-build reference does, ties, the lightest and the heaviest included (35 r14, P3)", () => {
    for (const n of [1, 2, 3, 7, 50, 333]) {
      const builds = Array.from({ length: n }, (_, i) => ({
        slug: `b${i}`,
        weightGrams: 400 + ((i * 7919) % Math.max(1, Math.floor(n / 3))),
        gramsPerLitre: 10 + ((i * 104729) % 11) / 10,
      }));
      const ranks = rankBuilds(builds);
      const weights = builds.map((b) => b.weightGrams);
      for (const b of builds) {
        const rank = ranks.get(b.slug)?.weight;
        const expected = naiveRank(weights, b.weightGrams);
        expect(rank).toMatchObject({ position: expected.position, of: n });
        if (n === 1) expect(rank?.line).toBe("The only version listed");
        else {
          const phrase =
            expected.position === 1
              ? "lightest"
              : expected.highest
                ? "heaviest"
                : `${ordinalOf(expected.position)} lightest`;
          const said = expected.tie ? `joint ${phrase}` : phrase;
          expect(rank?.line).toBe(`${said.charAt(0).toUpperCase()}${said.slice(1)} version listed`);
        }
      }
    }
  });

  // Measured against rankBuilds itself on ten times fewer builds: one ranking of 20,000 builds against ten rankings of
  // 2,000, so the two samples take about as long. Each is timed in the CPU time of this test's own thread, so the time
  // other processes take on a loaded machine is not counted (wall-clock time put the ratio anywhere from 0.2x to 6.9x
  // with twice as many busy processes as cores; this thread's CPU time, 0.6x to 2.3x). The two alternate over several
  // rounds after a warm-up, and the fastest of each counts. One sort per figure (O(n log n)) makes the 20,000-build
  // ranking about 1.2x the ten small ones, and any O(n^2) ranker, however tight its loop, about 10x; 3.5x (35x per
  // ranking) sits between them with room for noise. The test takes about a tenth of a second.
  it("ranks 20,000 builds in well under 35 times what 2,000 take (35 r15 Claude, P2)", () => {
    const many = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        slug: `b${i}`,
        weightGrams: 100 + ((i * 7919) % n),
        gramsPerLitre: 1 + (i % 97),
      }));
    const small = many(2_000);
    const large = many(20_000);
    const time = (builds: ReturnType<typeof many>, times: number) => {
      const started = process.threadCpuUsage();
      for (let i = 0; i < times; i++) expect(rankBuilds(builds).size).toBe(builds.length);
      const used = process.threadCpuUsage(started);
      return used.user + used.system;
    };
    time(small, 10);
    time(large, 1);
    let tenSmall = Number.POSITIVE_INFINITY;
    let oneLarge = Number.POSITIVE_INFINITY;
    for (let round = 0; round < 5; round++) {
      tenSmall = Math.min(tenSmall, time(small, 10));
      oneLarge = Math.min(oneLarge, time(large, 1));
    }
    expect(oneLarge / tenSmall).toBeLessThan(3.5);
  });

  it("stops on a figure that is not a finite number rather than rank it wrongly (35 r14, P3)", () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
      const builds = [
        { slug: "a", weightGrams: 2, gramsPerLitre: 1 },
        { slug: "b", weightGrams: bad, gramsPerLitre: 1 },
        { slug: "c", weightGrams: 1, gramsPerLitre: bad },
      ];
      expect(() => rankBuilds(builds)).toThrow(
        "catalogue export: a build's weight or grams per litre is not a finite number",
      );
    }
  });

  it("ranks 2,000 builds with heavy ties faster than the one-pass reference", () => {
    const builds = Array.from({ length: 2000 }, (_, i) => ({
      slug: `b${i}`,
      weightGrams: 100 + (i % 500),
      gramsPerLitre: 5,
    }));
    const weights = builds.map((b) => b.weightGrams);
    const perLitre = builds.map((b) => b.gramsPerLitre);
    // Each run is timed in the CPU time of this test's own thread, so the time other processes take on a loaded
    // machine is not counted, and the two sides alternate. The reference is quadratic (about a third of a second of CPU
    // a run), so it runs twice, not four times as when wall-clock time needed a warm-up and a best of three: under load
    // four runs outlasted the 5 s test timeout. A cold first run of the reference is only slower, and the second is warm.
    const cpu = (run: () => unknown) => {
      const started = process.threadCpuUsage();
      run();
      const used = process.threadCpuUsage(started);
      return used.user + used.system;
    };
    let ranks = new Map();
    const rank = () => {
      ranks = rankBuilds(builds);
    };
    const naive = () => builds.map((b) => [naiveRank(weights, b.weightGrams), naiveRank(perLitre, b.gramsPerLitre)]);
    // One warm-up of the ranker first, so its fastest run is not a cold start.
    rank();
    let sorted = Number.POSITIVE_INFINITY;
    let reference = Number.POSITIVE_INFINITY;
    for (let round = 0; round < 2; round++) {
      sorted = Math.min(sorted, cpu(rank));
      reference = Math.min(reference, cpu(naive));
    }
    expect(sorted).toBeLessThan(reference);
    expect(ranks.size).toBe(2000);
  });

  it.each([
    ["Based on a review. Plus my own bag for how it opens.", "Based on a review."],
    ["From a review; same on my own bag", null],
    ["Hard to close (approx. 30 L build I own); the lid isn't flat.", null],
    ["I own two of these packs (they're marked). Three things I look at:", null],
    ["I'll add my own reviews.", null],
    ["Based on owner reviews, my own use, and the maker's own pages.", null],
  ])("withoutOwnership(%j) is %j", (text, expected) => {
    expect(withoutOwnership(text)).toBe(expected);
  });

  it.each([
    ["Based on a review. Plus my own bag for how it opens.", ["Plus my own bag for how it opens."]],
    ["Light bag. I own one. Owned since 2024. Black.", ["I own one.", "Owned since 2024."]],
    ["Light bag.", []],
  ])("withheldSentences(%j) is %j", (text, expected) => {
    expect(withheldSentences(text)).toEqual(expected);
  });
});

const FIRST_CHECK = "    fields: [name, price, volume_l, weight_g, dims_cm, opening, laptop]\n";
const withChecks = (extra: string) => MODEL.replace(FIRST_CHECK, `${FIRST_CHECK}${extra}`);
const lightOf = (text: string) => exported(one(text)).models[0]?.builds[0];

describe("publicExportFrom: which check a source comes from (round 2, I1)", () => {
  it("takes the spec source from the latest-dated check covering weight_g, not the first in the file", () => {
    const text = withChecks(
      [
        "  - date: '2026-11-16'\n    source: maker-uk-pack-30l-light\n    basis: page\n    fields: [weight_g]\n",
        "  - date: '2026-11-10'\n    source: maker-pack-30l-light\n    basis: page\n    fields: [weight_g]\n",
      ].join(""),
    );
    expect(lightOf(text)?.weightSource).toEqual({
      name: "Example Maker UK",
      url: "https://maker.example/uk/products/pack-30l-light",
      checked: "2026-11-16",
    });
  });

  it("gives a tie on the date to the later entry", () => {
    const text = withChecks(
      "  - date: '2026-11-13'\n    source: maker-uk-pack-30l-light\n    basis: page\n    fields: [weight_g]\n",
    );
    expect(lightOf(text)?.weightSource?.url).toBe("https://maker.example/uk/products/pack-30l-light");
  });

  it("takes made-in from the latest covering check, skipping the owner's own bag even when it is later", () => {
    const text = withChecks(
      "  - date: '2026-11-12'\n    source: example-review\n    basis: page\n    fields: [made_in]\n",
    ).replace("  - date: '2026-11-14'\n    source: own-bag", "  - date: '2026-11-20'\n    source: own-bag");
    expect(lightOf(text)?.madeIn?.source.url).toBe("https://maker.example/about");
  });

  it("reports a country of manufacture that no check covers instead of dropping it silently (I5)", () => {
    const noCheck = MODEL.replace(
      "    fields: [made_in]\n    note: CJ-CANARY-check-note",
      "    fields: [colourways]\n    note: CJ-CANARY-check-note",
    );
    const withheld: Withheld[] = [];
    const catalogue = publicExportFrom(one(noCheck), (w) => withheld.push(w));
    expect(catalogue.models[0]?.builds[0]?.madeIn).toBeNull();
    expect(withheld).toContainEqual({
      file: "data/bags/x/model-0.yaml",
      field: "variants[example-pack-30l-light].made_in",
      reason: "no-source",
    });
  });
});

describe("publicExportFrom: a check's basis and its source's kind agree (35 r15, P2)", () => {
  const DISAGREE = "data/bags/x/model-0.yaml: build example-pack-30l-light: check basis and source kind disagree";
  const thrown = (text: string) => {
    try {
      publicExportFrom(input({}, [text, SECOND]));
    } catch (error) {
      return error;
    }
    return undefined;
  };

  it("stops on an own-bag reading that keeps a maker page's source, so it is never credited to the maker", () => {
    const text = MODEL.replace(
      "    source: maker-about\n    basis: page\n",
      "    source: maker-about\n    basis: own\n",
    );
    const error = thrown(text);
    expect((error as Error | undefined)?.name).toBe("InputError");
    expect((error as Error).message).toBe(DISAGREE);
  });

  it("stops on a check of the owner's own bag whose basis is not own", () => {
    const text = MODEL.replace("    source: own-bag\n    basis: own\n", "    source: own-bag\n    basis: page\n");
    const error = thrown(text);
    expect((error as Error | undefined)?.name).toBe("InputError");
    expect((error as Error).message).toBe(DISAGREE);
  });

  it("stops on a check of the owner's own bag that has no basis, before any check is read (r19)", () => {
    const text = MODEL.replace("    source: own-bag\n    basis: own\n", "    source: own-bag\n");
    const error = thrown(text);
    expect((error as Error | undefined)?.name).toBe("InputError");
    expect((error as Error).message).toBe("data/bags/x/model-0.yaml: variants.0.checks.1.basis: invalid_value");
  });
});

describe("publicExportFrom: a check's basis is page, sibling or own (r19, P2)", () => {
  const MAKER_CHECK = "    source: maker-pack-30l-light\n    basis: page\n";
  const thrown = (text: string) => {
    try {
      publicExportFrom(input({}, [text, SECOND]));
    } catch (error) {
      return error;
    }
    return undefined;
  };

  it.each([
    ["no basis", "", "invalid_value"],
    ["a mistyped basis", "    basis: pager\n", "invalid_value"],
    ["an empty basis", "    basis: ''\n", "invalid_value"],
  ])("stops on a maker check with %s instead of crediting its fields", (_name, basis, code) => {
    expect(MODEL).toContain(MAKER_CHECK);
    const error = thrown(MODEL.replace(MAKER_CHECK, `    source: maker-pack-30l-light\n${basis}`));
    expect((error as Error | undefined)?.name).toBe("InputError");
    // The path and the problem only: never the value on file.
    expect((error as Error).message).toBe(`data/bags/x/model-0.yaml: variants.0.checks.0.basis: ${code}`);
    expect((error as Error).message).not.toContain("pager");
  });

  it("accepts each of page, sibling and own", () => {
    const sibling = MODEL.replace(MAKER_CHECK, "    source: maker-pack-30l-light\n    basis: sibling\n");
    expect(thrown(sibling)).toBeUndefined();
    expect(thrown(MODEL)).toBeUndefined();
  });
});

describe("publicExportFrom: a build id appears once per file, comparison rows included (35 r15, P2)", () => {
  it("stops instead of publishing a comparison row's price and link under a listed build's id", () => {
    const twin = MODEL.replace("- id: example-pack-30l-nylon\n", "- id: example-pack-30l-light\n");
    let caught: unknown;
    try {
      publicExportFrom(input({}, [twin, SECOND]));
    } catch (error) {
      caught = error;
    }
    expect((caught as Error | undefined)?.name).toBe("InputError");
    expect((caught as Error).message).toBe("data/bags/x/model-0.yaml: duplicate build id");
  });
});

describe("publicExportFrom: the ownership filter fails closed (round 3, P1)", () => {
  // Every phrasing the round 2 reviews found, and a few more: each must be withheld whole.
  it.each([
    "I own two of these.",
    "I also own the nylon build.",
    "I still own one.",
    "I do own one.",
    "I've had this bag for two years.",
    "I\u2019ve bought two.",
    "I have one of these.",
    "I paid full price.",
    "I ordered the black one.",
    "I got the black one.",
    "I'm carrying it daily.",
    "I\u2019m using the 30L.",
    "I've been carrying it daily for a year.",
    "I carry it daily.",
    "I wear it on the bike.",
    "The maker sent one to me.",
    "We bought two for a trip.",
    "Our bag arrived dented.",
    "Our Example Pack has held up.",
    "Ours has held up.",
    "Mine has held up for a year.",
    "Same on my Example Pack.",
    "Plus my own bag for how it opens.",
    "Once my own review unit of the Example Pack arrives, it goes here.",
    "Owned since 2024.",
    "Picked one up last spring.",
    "Got it for $250 on sale.",
    "Bought separately, the strap costs extra.",
    "Hard to close (approx. 30 L build I own); the lid isn't flat.",
  ])("withholds %j whole", (sentence) => {
    expect(withoutOwnership(`Light bag. ${sentence}`)).toBe("Light bag.");
    expect(withoutOwnership(sentence)).toBeNull();
  });

  it("allows exactly the editorial sentences on file, each as a whole sentence", () => {
    expect(EDITORIAL_SENTENCES).toEqual([]);
    for (const sentence of EDITORIAL_SENTENCES)
      expect(withoutOwnership(`Light bag. ${sentence}`)).toBe(`Light bag. ${sentence}`);
    expect(
      withoutOwnership("I found no sign that Able Carry has released a Challenge ULTRA version, and I own one."),
    ).toBeNull();
  });

  // Reader copy states what is, never how it was chosen or researched (site audit 0.16): the sentences that once
  // published the selection and the research are withheld like any other first-person sentence.
  it.each([
    "Which fabrics count is my call, fabric by fabric.",
    "Three things I look at:",
    "As I get to review bags myself, I'll add my own reviews or link to them.",
    "I found no sign that Able Carry has released a Challenge ULTRA build",
  ])("withholds the former editorial sentence %j", (sentence) => {
    expect(withoutOwnership(`Light bag. ${sentence}`)).toBe("Light bag.");
    expect(withoutOwnership(sentence)).toBeNull();
  });

  it.each([
    "Owners say it stands up.",
    "The maker\u2019s page says so.",
    "Hard to determine from the photos.",
    "Used by three builds in the index.",
    "Reviewers wear it on the bike.",
    "Owner reviews agree the strap is short.",
  ])("leaves %j, which has no first-person word, alone", (sentence) => {
    expect(withoutOwnership(sentence)).toBe(sentence);
  });

  it("reports every sentence it leaves out, in an exported line's text", () => {
    const text = MODEL.replace("text: Light for its size.", "text: 'Light for its size. I\u2019ve had it a year.'");
    const withheld: Withheld[] = [];
    const [model] = publicExportFrom(one(text), (w) => withheld.push(w)).models;
    expect(model?.claims.for[0]?.text).toBe("Light for its size.");
    expect(withheld).toContainEqual({
      file: "data/bags/x/model-0.yaml",
      field: "claims[example-pro-1].text",
      reason: "ownership",
    });
  });

  it.each([
    ["a dollar amount", "Light for its size at $250."],
    ["a pound amount", "Light, and a bargain at \u00a3199."],
    ["a currency code amount", "Light, and a bargain at USD 199."],
  ])("stops the export on %s in free text (round 3, P2)", (_name, line) => {
    const text = MODEL.replace("text: Light for its size.", `text: '${line}'`);
    expect(errorOf(() => exported(one(text)))).toMatch(/model-0\.yaml.*claims\.for\.0\.text.*currency amount/);
  });
});

describe("publicExportFrom: opening and laptop need a source (round 3, P2)", () => {
  it.each([
    ["opening", "opening", "variants[example-pack-30l-light].opening"],
    ["laptop", "laptopInches", "variants[example-pack-30l-light].laptop"],
  ])("exports no %s that only the owner's bag or nothing covers, and reports it", (field, key, reported) => {
    const text = MODEL.replace(
      "    fields: [name, price, volume_l, weight_g, dims_cm, opening, laptop]\n",
      `    fields: [${["name", "price", "volume_l", "weight_g", "dims_cm", "opening", "laptop"].filter((f) => f !== field).join(", ")}]\n`,
    );
    const withheld: Withheld[] = [];
    const build = publicExportFrom(one(text), (w) => withheld.push(w)).models[0]?.builds[0];
    expect(build?.[key as "opening" | "laptopInches"]).toBeNull();
    expect(build?.[`${field}Source` as "openingSource" | "laptopSource"]).toBeNull();
    expect(withheld).toContainEqual({ file: "data/bags/x/model-0.yaml", field: reported, reason: "no-source" });
  });

  it("withholds an opening whose only check is of basis own, and reports exactly that", () => {
    const text = MODEL.replace(
      "    fields: [name, price, volume_l, weight_g, dims_cm, opening, laptop]\n",
      "    fields: [name, price, volume_l, weight_g, dims_cm, laptop]\n",
    );
    const withheld: Withheld[] = [];
    const build = publicExportFrom(one(text), (w) => withheld.push(w)).models[0]?.builds[0];
    expect(build?.opening).toBeNull();
    expect(withheld.filter((w) => w.reason === "no-source")).toEqual([
      { file: "data/bags/x/model-0.yaml", field: "variants[example-pack-30l-light].opening", reason: "no-source" },
    ]);
  });
});

describe("publicExportFrom: weight, price and dimensions sources (round 3, P2)", () => {
  it("takes each from the latest check covering that field", () => {
    const text = withChecks(
      "  - date: '2026-11-16'\n    source: maker-uk-pack-30l-light\n    basis: page\n    fields: [weight_g]\n",
    );
    const build = lightOf(text);
    expect(build?.weightSource?.checked).toBe("2026-11-16");
    expect(build?.priceSource).toEqual({
      name: "Example Maker",
      url: "https://maker.example/products/pack-30l-light",
      checked: "2026-11-13",
    });
    expect(build?.dimensionsSource?.checked).toBe("2026-11-13");
  });

  it("takes the opening and laptop sources from the latest check covering each (r19)", () => {
    const text = withChecks(
      "  - date: '2026-11-16'\n    source: maker-uk-pack-30l-light\n    basis: page\n    fields: [laptop]\n",
    );
    const build = lightOf(text);
    expect(build?.openingSource).toEqual({
      name: "Example Maker",
      url: "https://maker.example/products/pack-30l-light",
      checked: "2026-11-13",
    });
    expect(build?.laptopSource?.checked).toBe("2026-11-16");
    expect(build?.laptopSource?.url).not.toBe(build?.openingSource?.url);
  });

  it.each([
    ["price", "priceSource", "variants[example-pack-30l-light].price"],
    ["dims_cm", "dimensionsSource", "variants[example-pack-30l-light].dims_cm"],
    ["weight_g", "weightSource", "variants[example-pack-30l-light].weight_g"],
  ])("leaves the %s source null and reports it when no check covers it", (field, key, reported) => {
    const text = MODEL.replace(
      "    fields: [name, price, volume_l, weight_g, dims_cm, opening, laptop]\n",
      `    fields: [${["name", "price", "volume_l", "weight_g", "dims_cm", "opening", "laptop"].filter((f) => f !== field).join(", ")}]\n`,
    );
    const withheld: Withheld[] = [];
    const build = publicExportFrom(one(text), (w) => withheld.push(w)).models[0]?.builds[0];
    expect(build?.[key as "priceSource" | "dimensionsSource" | "weightSource"]).toBeNull();
    expect(withheld).toContainEqual({ file: "data/bags/x/model-0.yaml", field: reported, reason: "no-source" });
  });
});

describe("publicExportFrom: a list price only from the newest price check, a maker or retailer page (35 r8, P1)", () => {
  const LIGHT_PRICE = "variants[example-pack-30l-light].price";
  const RETAILER = `${SOURCES}retail-pack-30l-light:
  url: https://shop.example/pack-30l-light
  kind: retailer
  publisher: Example Shop
`;
  const run = (text: string, sources = SOURCES) => {
    const withheld: Withheld[] = [];
    const catalogue = publicExportFrom(input({ sources }, [text]), (w) => withheld.push(w));
    return { build: catalogue.models[0]?.builds[0], catalogue, withheld };
  };
  const priceCheck = (date: string, source: string, basis = "page") =>
    `  - date: '${date}'\n    source: ${source}\n    basis: ${basis}\n    fields: [price]\n`;
  const expectWithheld = ({ build, catalogue, withheld }: ReturnType<typeof run>) => {
    expect(build?.listPrice).toBeNull();
    expect(build?.priceSource).toBeNull();
    expect(catalogue.section.priceRanges).toEqual([]);
    expect(JSON.stringify(catalogue)).not.toContain("249.99");
    expect(withheld).toContainEqual({ file: "data/bags/x/model-0.yaml", field: LIGHT_PRICE, reason: "no-source" });
  };

  it("withholds the price when the newest price check is the owner's own bag, even with an older maker check", () => {
    expectWithheld(run(withChecks(priceCheck("2026-11-20", "own-bag", "own"))));
  });

  it("withholds the price when the owner's own bag is the only check covering it", () => {
    const ownOnly = withChecks(priceCheck("2026-11-14", "own-bag", "own")).replace(
      FIRST_CHECK,
      "    fields: [name, volume_l, weight_g, dims_cm, opening, laptop]\n",
    );
    expectWithheld(run(ownOnly));
  });

  it("withholds the price when the newest price check is a review, a maker's other page or taken from a sibling", () => {
    expectWithheld(run(withChecks(priceCheck("2026-11-20", "example-review"))));
    expectWithheld(run(withChecks(priceCheck("2026-11-20", "maker-about"))));
    expectWithheld(run(withChecks(priceCheck("2026-11-20", "maker-uk-pack-30l-light", "sibling"))));
  });

  it("withholds a price no check covers instead of showing it without a source", () => {
    const withheld: Withheld[] = [];
    const second = publicExportFrom(input({}, [SECOND]), (w) => withheld.push(w)).models[0]?.builds[0];
    expect(second?.listPrice).toBeNull();
    expect(second?.priceSource).toBeNull();
    expect(withheld).toContainEqual({
      file: "data/bags/x/model-0.yaml",
      field: "variants[another-bag-20l].price",
      reason: "no-source",
    });
  });

  it("publishes the price with its source when the newest price check is the maker's page", () => {
    const { build, catalogue } = run(withChecks(priceCheck("2026-11-20", "maker-uk-pack-30l-light")));
    expect(build?.listPrice).toEqual({ amount: 249.99, currency: "USD" });
    expect(build?.priceSource).toEqual({
      name: "Example Maker UK",
      url: "https://maker.example/uk/products/pack-30l-light",
      checked: "2026-11-20",
    });
    expect(catalogue.section.priceRanges).toEqual([{ currency: "USD", min: 249.99, max: 249.99 }]);
  });

  it("publishes the price with its source when the newest price check is a retailer's page", () => {
    const { build } = run(withChecks(priceCheck("2026-11-20", "retail-pack-30l-light")), RETAILER);
    expect(build?.listPrice).toEqual({ amount: 249.99, currency: "USD" });
    expect(build?.priceSource).toEqual({
      name: "Example Shop",
      url: "https://shop.example/pack-30l-light",
      checked: "2026-11-20",
    });
  });

  it("on one date, takes the later entry in the file as the newer price check", () => {
    const sameDay = withChecks(priceCheck("2026-11-13", "own-bag", "own"));
    expectWithheld(run(sameDay));
  });
});

describe("publicExportFrom: makers (round 3, P3)", () => {
  it("lists only the makers of exported models", () => {
    const makers = exported().references.makers.map((m) => m.name);
    expect(makers).toEqual(["Example Maker", "Second Maker"]);
    expect(exported(one(MODEL)).references.makers.map((m) => m.name)).toEqual(["Example Maker"]);
  });
});

describe("publicExportFrom: the final guard reads each string (round 2, security 3)", () => {
  it.each([
    ["a newline", "Example Carry\\nIndex Light"],
    ["a tab", "Example Carry\\tIndex Light"],
  ])("stops on the internal name split by %s in a field the filter does not touch", (_name, name) => {
    const text = MODEL.replace("  name: Example Pack 30L Light\n", `  name: "${name}"\n`);
    expect(errorOf(() => exported(one(text)))).toMatch(/model-0\.yaml.*builds\.0\.name.*internal project name/);
  });

  it("stops on the internal name in a cited source's title", () => {
    const sources = SOURCES.replace("  title: Example Pack 30L review\n", '  title: "A Carry\\nIndex review"\n');
    expect(errorOf(() => exported(input({ sources })))).toMatch(/model-0\.yaml.*title.*internal project name/);
  });

  it.each([
    ["a tab", "Example Pack I\\town"],
    ["the typographic apostrophe", "Example Pack I’ve bought"],
  ])("stops on an ownership phrase split by %s in a field the filter does not touch", (_name, label) => {
    const text = MODEL.replace("  label: Example Pack 30L\n", `  label: "${label}"\n`);
    expect(errorOf(() => exported(one(text)))).toMatch(/model-0\.yaml.*name.*owner owns/);
  });

  it("leaves a third party's own words in a source title alone (near miss)", () => {
    const sources = SOURCES.replace(
      "  title: Example Pack 30L, two weeks in\n",
      "  title: Why I stopped carrying my old bag\n",
    );
    const video = exported(input({ sources })).references.reviews.find((r) => r.kind === "video");
    expect(video?.title).toBe("Why I stopped carrying my old bag");
  });
});

describe("readPublicExport reads data/ and drawings/ only through the guarded reader (35 r9, P1)", () => {
  /** A synthetic repository with the fixture's files, and a drawing set. */
  function synthetic(): { root: string; done: () => void } {
    const root = mkdtempSync(join(tmpdir(), "cj-public-repo-"));
    const files: Record<string, string> = {
      "data/brands.yaml": BRANDS,
      "data/materials.yaml": MATERIALS,
      "data/sources.yaml": SOURCES,
      "data/sections/uhmwpe-backpacks.yaml": SECTION,
      "data/bags/example/example-pack-30l.yaml": MODEL,
      "drawings/example/sketch/example-sketch-front.svg": "<svg/>",
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return { root, done: () => rmSync(root, { recursive: true, force: true }) };
  }
  const errorOf2 = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return "";
  };

  it("exports from a synthetic repository (positive control)", () => {
    const { root, done } = synthetic();
    try {
      expect(readPublicExport(root).models.map((m) => m.slug)).toEqual(["example-pack-30l"]);
    } finally {
      done();
    }
  });

  it("refuses a sources registry that is a link, even to a file of the right shape", () => {
    const { root, done } = synthetic();
    const elsewhere = mkdtempSync(join(tmpdir(), "cj-private-registry-"));
    try {
      writeFileSync(join(elsewhere, "registry.yaml"), SOURCES);
      rmSync(join(root, "data/sources.yaml"));
      symlinkSync(join(elsewhere, "registry.yaml"), join(root, "data/sources.yaml"));
      expect(errorOf2(() => readPublicExport(root))).toBe("data/sources.yaml: it is a link");
    } finally {
      done();
      rmSync(elsewhere, { recursive: true, force: true });
    }
  });

  it("refuses a linked bags folder and a linked model file", () => {
    const { root, done } = synthetic();
    try {
      symlinkSync(join(root, "data/bags/example"), join(root, "data/bags/linked"));
      expect(errorOf2(() => readPublicExport(root))).toBe("data/bags/linked: it is a link");
      rmSync(join(root, "data/bags/linked"));
      symlinkSync(join(root, "data/bags/example/example-pack-30l.yaml"), join(root, "data/bags/example/copy.yaml"));
      expect(errorOf2(() => readPublicExport(root))).toBe("data/bags/example/copy.yaml: it is a link");
    } finally {
      done();
    }
  });

  it("refuses a model file or folder whose name is not plain, without printing the name (35 r10)", () => {
    const { root, done } = synthetic();
    try {
      writeFileSync(join(root, "data/bags/example/CJ-CANARY Private.yaml"), MODEL);
      const message = errorOf2(() => readPublicExport(root));
      expect(message).toBe("data/bags/example/(a name of 22 characters): not a plain file name");
      rmSync(join(root, "data/bags/example/CJ-CANARY Private.yaml"));
      mkdirSync(join(root, "data/bags/CJ-CANARY folder"));
      expect(errorOf2(() => readPublicExport(root))).toBe("data/bags/(a name of 16 characters): not a plain file name");
    } finally {
      done();
    }
  });

  it("ignores a hidden entry, a file that is not .yaml and an editor backup, in data/bags and a maker's folder (35 r11)", () => {
    const { root, done } = synthetic();
    try {
      for (const folder of ["data/bags", "data/bags/example"]) {
        for (const name of [".DS_Store", "README.md", "x.yaml~", ".x.yaml.swp"]) {
          writeFileSync(join(root, folder, name), "synthetic\n");
        }
        mkdirSync(join(root, folder, ".cache"));
        writeFileSync(join(root, folder, ".cache", "model.yaml"), "synthetic\n");
      }
      expect(readPublicExport(root).models.map((m) => m.slug)).toEqual(["example-pack-30l"]);
    } finally {
      done();
    }
  });

  it("still refuses a maker folder or a .yaml file whose name is not plain, printing only its length (35 r11)", () => {
    const { root, done } = synthetic();
    try {
      writeFileSync(join(root, "data/bags/example/MyBag.yaml"), MODEL);
      const file = errorOf2(() => readPublicExport(root));
      expect(file).toBe("data/bags/example/(a name of 10 characters): not a plain file name");
      expect(file).not.toContain("MyBag");
      rmSync(join(root, "data/bags/example/MyBag.yaml"));
      mkdirSync(join(root, "data/bags/Bad Maker"));
      const folder = errorOf2(() => readPublicExport(root));
      expect(folder).toBe("data/bags/(a name of 9 characters): not a plain file name");
      expect(folder).not.toContain("Bad Maker");
    } finally {
      done();
    }
  });

  it("refuses a linked drawing set folder", () => {
    const { root, done } = synthetic();
    try {
      symlinkSync(join(root, "drawings/example"), join(root, "drawings/other"));
      expect(errorOf2(() => readPublicExport(root))).toBe("drawings/other: it is a link");
    } finally {
      done();
    }
  });

  it("skips a hidden or non-kebab-case folder under drawings/, a local reference folder, link and all (35 r12, P3)", () => {
    const { root, done } = synthetic();
    try {
      for (const folder of [
        "drawings/raw source images",
        "drawings/gemini-inputs",
        "drawings/Old_Set",
        "drawings/.cache",
      ]) {
        mkdirSync(join(root, folder), { recursive: true });
        symlinkSync(join(root, "drawings/example"), join(root, folder, "linked"));
      }
      expect(readPublicExport(root).models.map((m) => m.slug)).toEqual(["example-pack-30l"]);
    } finally {
      done();
    }
  });

  it("still refuses a link inside a kebab-case drawing set folder (35 r12, P3)", () => {
    const { root, done } = synthetic();
    try {
      mkdirSync(join(root, "drawings/pack-a"));
      symlinkSync(join(root, "drawings/example/sketch"), join(root, "drawings/pack-a/sketch"));
      let caught: unknown;
      try {
        readPublicExport(root);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(RepoInputError);
      expect(caught).toMatchObject({ code: "link", message: "drawings/pack-a/sketch: it is a link" });
    } finally {
      done();
    }
  });
});

describe("the export CLI lists the data files it read, for the build graph (35 r9, P1)", () => {
  it("writes every data file it read, as absolute paths inside data/, beside the export", async () => {
    const { spawnSync } = await import("node:child_process");
    const out = mkdtempSync(join(tmpdir(), "cj-export-inputs-"));
    try {
      const cli = fileURLToPath(new URL("../src/cli/export.ts", import.meta.url));
      const run = spawnSync("bun", [cli, join(out, "export.json"), join(out, "inputs.json")], { encoding: "utf8" });
      expect(run.status, run.stderr).toBe(0);
      const inputs = JSON.parse(readFileSync(join(out, "inputs.json"), "utf8")) as string[];
      const data = `${fileURLToPath(new URL("../../../", import.meta.url)).replace(/\/$/, "")}/data/`;
      expect(inputs.every((path) => path.startsWith(data))).toBe(true);
      for (const file of ["sources.yaml", "brands.yaml", "materials.yaml", "sections/uhmwpe-backpacks.yaml"]) {
        expect(inputs).toContain(`${data}${file}`);
      }
      expect(inputs.filter((path) => path.startsWith(`${data}bags/`)).length).toBe(12);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  }, 30_000);
});

describe("errors from repository input name the file, a kind and a place, nothing else (35 r9, P1)", () => {
  function repoWith(patch: Record<string, string>): { root: string; done: () => void } {
    const root = mkdtempSync(join(tmpdir(), "cj-public-errors-"));
    const files: Record<string, string> = {
      "data/brands.yaml": BRANDS,
      "data/materials.yaml": MATERIALS,
      "data/sources.yaml": SOURCES,
      "data/sections/uhmwpe-backpacks.yaml": SECTION,
      "data/bags/example/example-pack-30l.yaml": MODEL,
      "drawings/example/sketch/example-sketch-front.svg": "<svg/>",
      ...patch,
    };
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, path, ".."), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return { root, done: () => rmSync(root, { recursive: true, force: true }) };
  }
  const failure = (run: () => unknown): Error => {
    try {
      run();
    } catch (error) {
      return error as Error;
    }
    throw new Error("expected a failure");
  };
  const PRIVATE = "https://private.example/CJ-CANARY-signed?token=CJ-CANARY-grant";

  it("reports a YAML syntax error by its code, line and column, never the parser's message or the text", () => {
    const broken = `${SOURCES}private-entry:\n  url: ${PRIVATE}\n  kind: review\n  publisher: [unclosed\n`;
    const { root, done } = repoWith({ "data/sources.yaml": broken });
    try {
      const error = failure(() => readPublicExport(root));
      expect(error.message).toMatch(/^data\/sources\.yaml: YAML [A-Z_]+ at line \d+, column \d+$/);
      expect(error.message).not.toContain("CJ-CANARY");
      expect(error.cause).toBeUndefined();
    } finally {
      done();
    }
  });

  it("reports a schema failure by field and issue code, never Zod's message or the value", () => {
    const { root, done } = repoWith({
      "data/sources.yaml": `${SOURCES}bad-entry:\n  url: 42\n  kind: [CJ-CANARY-kind]\n  publisher: x\n`,
    });
    try {
      const error = failure(() => readPublicExport(root));
      expect(error.message).toBe(
        "data/sources.yaml: (a key of 9 characters).url: invalid_type; (a key of 9 characters).kind: invalid_type",
      );
      expect(error.message).not.toContain("bad-entry");
      expect(error.cause).toBeUndefined();
    } finally {
      done();
    }
  });

  it("never prints a price amount in its own messages", () => {
    const text = MODEL.replace("    amount: 249.99\n", "    amount: 249.995\n");
    const { root, done } = repoWith({ "data/bags/example/example-pack-30l.yaml": text });
    try {
      const error = failure(() => readPublicExport(root));
      expect(error.message).toContain("price.amount has more than two decimals");
      expect(error.message).not.toContain("249");
    } finally {
      done();
    }
  });

  it("the export command prints only that line: no stack, no cause, no excerpt", async () => {
    const { runExport } = await import("../src/cli/run-export.ts");
    const broken = `${SOURCES}private-entry:\n  url: ${PRIVATE}\n  publisher: [unclosed\n`;
    const { root, done } = repoWith({ "data/sources.yaml": broken });
    const out = mkdtempSync(join(tmpdir(), "cj-export-out-"));
    try {
      const lines: string[] = [];
      const code = runExport(root, [join(out, "export.json")], {
        log: (l) => lines.push(l),
        error: (l) => lines.push(l),
      });
      expect(code).toBe(1);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatch(/^catalogue export: data\/sources\.yaml: YAML [A-Z_]+ at line \d+, column \d+$/);
    } finally {
      done();
      rmSync(out, { recursive: true, force: true });
    }
  });

  it("the export command names only the kind of an unexpected error", async () => {
    const { runExport } = await import("../src/cli/run-export.ts");
    const lines: string[] = [];
    const code = runExport("/nonexistent-cj-root", ["/nonexistent-cj-out/x.json"], {
      log: (l) => lines.push(l),
      error: (l) => lines.push(l),
    });
    expect(code).toBe(1);
    expect(lines).toEqual(["catalogue export: failed (Error); run it locally for details"]);
  });
});

describe("every published URL follows the public URL rule (35 r9, P1)", () => {
  const withSourceUrl = (url: string) => SOURCES.replace("  url: https://reviews.example/pack-30\n", `  url: ${url}\n`);
  const review = (catalogue: ReturnType<typeof publicExportFrom>) =>
    catalogue.references.reviews.find((r) => r.name === "Example Reviews")?.url;

  // 35 r10: a parameter the rule would drop now stops the export (dropping it could land the link on another
  // page); a fragment is still dropped silently.
  const DROP = "a published URL may keep only its host's listed query parameter";

  it("stops the export, naming the source by its key's length, on a signed query; drops a fragment silently", () => {
    const signed = "https://reviews.example/pack-30?X-Amz-Signature=CJ-CANARY-grant&X-Amz-Credential=k#top";
    const message = errorOf(() => publicExportFrom(input({ sources: withSourceUrl(signed) })));
    expect(message).toBe(`data/sources.yaml: (a key of 14 characters).url: ${DROP}`);
    const catalogue = publicExportFrom(input({ sources: withSourceUrl("https://reviews.example/pack-30#top") }));
    expect(review(catalogue)).toBe("https://reviews.example/pack-30");
  });

  it("stops the export, naming the source by its key's length, when a URL carries credentials", () => {
    const text = withSourceUrl("https://editor:CJ-CANARY-secret@reviews.example.com/pack-30");
    const message = errorOf(() => publicExportFrom(input({ sources: text })));
    expect(message).toBe("data/sources.yaml: (a key of 14 characters).url: a published URL may not carry credentials");
  });

  it("stops the export, naming the field, on a parameter in a product page or a maker's site", () => {
    const model = MODEL.replace(
      "    url: https://maker.example/products/pack-30l-light\n",
      "    url: https://maker.example/products/pack-30l-light?ref=CJ-CANARY-affiliate#reviews\n",
    );
    expect(errorOf(() => publicExportFrom(input({}, [model, SECOND])))).toBe(
      `data/bags/x/model-0.yaml: build example-pack-30l-light: link.url: ${DROP}`,
    );
    const brands = BRANDS.replace("https://maker.example", "https://maker.example?utm_source=CJ-CANARY-campaign");
    expect(errorOf(() => publicExportFrom(input({ brands })))).toBe(
      `data/brands.yaml: (a key of 13 characters).site: ${DROP}`,
    );
  });

  it("stops the export on a Shopify visitor-preview host, whose name holds the preview token (35 r15, P1)", () => {
    for (const url of [
      "https://shopifypreview.com/x",
      "https://abc123.shopifypreview.com/products/pack",
      "https://ABC123.SHOPIFYPREVIEW.COM/products/pack",
    ]) {
      expect(
        errorOf(() => publicExportFrom(input({ sources: withSourceUrl(url) }))),
        url,
      ).toBe("data/sources.yaml: (a key of 14 characters).url: a published URL may not point at a preview host");
      const model = MODEL.replace("    url: https://maker.example/products/pack-30l-light\n", `    url: ${url}\n`);
      expect(
        errorOf(() => publicExportFrom(input({}, [model, SECOND]))),
        url,
      ).toBe(
        "data/bags/x/model-0.yaml: build example-pack-30l-light: link.url: a published URL may not point at a preview host",
      );
    }
  });

  it("keeps a YouTube link on its bare or mobile host, or in capitals, with its video id", () => {
    for (const url of ["https://youtube.com/watch?v=Y4BG-XaDKCo", "https://M.YouTube.com/watch?v=Y4BG-XaDKCo"]) {
      expect(review(publicExportFrom(input({ sources: withSourceUrl(url) })))).toBe(url);
    }
  });
});

describe("a currency amount in prose, the code or sign before or after (35 r9, P2)", () => {
  // Probed in an exported claim line, quoted so YAML reads a "#" as text, not as the start of a comment.
  const withSourcing = (sentence: string) => MODEL.replace("text: Light for its size.", `text: '${sentence}'`);

  it.each([
    "The partner paid 215 USD for it.",
    "The partner paid 215USD for it.",
    "The partner paid USD 215 for it.",
    "The partner paid USD215 for it.",
    "The partner paid $215 for it.",
    "The partner paid 215 $ for it.",
    "The partner paid 215$ for it.",
    "The partner paid 1,215.50 EUR for it.",
    "The partner paid 99 GBP for it.",
    "The partner paid 15000 JPY for it.",
    "The partner paid ¥15000 for it.",
    "The partner paid 15000¥ for it.",
    "The partner paid ₩30000 for it.",
    "The partner paid 3000 ₽ for it.",
    "The partner paid ₺500 for it.",
  ])("stops the export on %j", (sentence) => {
    expect(errorOf(() => exported(one(withSourcing(sentence))))).toMatch(/exported text holds a currency amount/);
  });

  it.each([
    "Based on two reviews of the 400X build.",
    "The ULTRA 200X and 400TX builds weigh about the same.",
    "It takes a 16 inch laptop and two USB cables.",
    "Waterproof shell with #10 and #8 YKK coated zippers.",
  ])("lets ordinary text through: %j", (sentence) => {
    expect(errorOf(() => exported(one(withSourcing(sentence))))).toBe("");
  });

  // Every ISO 4217 code counts after a number, not only the common ones (r19, P2).
  it.each([
    "The partner paid 1200 RON for it.",
    "The partner paid 500 PLN for it.",
    "The partner paid 300 CZK for it.",
    "The partner paid 450 BGN for it.",
    "The partner paid 30000 ISK for it.",
    "The partner paid 250000 CLP for it.",
    "The partner paid 900 PEN for it.",
    "The partner paid 9000 UAH for it.",
    "The partner paid 12000EGP for it.",
    "The partner paid 30000 KES for it.",
    "The partner paid 400 GEL for it.",
    "The partner paid 600 TOP for it.",
    "The partner paid 2000 MOP for it.",
    "The partner paid 3 XAU for it.",
  ])("stops the export on %j", (sentence) => {
    expect(errorOf(() => exported(one(withSourcing(sentence))))).toMatch(/exported text holds a currency amount/);
  });

  it.each([
    "The 500D and 1000D nylon builds and the 210D liner.",
    "A 200X face, a 400TX base and an X-Pac VX21 panel.",
    "It takes a 16 inch laptop; 2 L of bottle room.",
    "Two Top pockets and 2 Pen loops, all YKK #10 zips.",
    "Rated to 20 kg, with 4 mm foam.",
  ])("still lets ordinary spec text through: %j", (sentence) => {
    expect(errorOf(() => exported(one(withSourcing(sentence))))).toBe("");
  });
});

describe("a build's names are bounded before any text check runs (35 r9, P2)", () => {
  it("stops a 400,000-character variant name at its length, before the email check scans it", () => {
    // A single-build model, as in the finding: no other build's comparison entry bounds the name first.
    const long = "a1".repeat(200_000);
    const text = SECOND.replace("  name: Another Bag 20L\n", `  name: ${long}\n`);
    const message = errorOf(() => exported(one(text)));
    expect(message).toMatch(/name: too_big/);
    expect(message).not.toContain(long.slice(0, 50));
  });

  it('scans a long run of text with an "@" but no address in linear time (35 r10)', () => {
    // The old unbounded pattern restarted a scan to the "@" from every position: 200,000 characters took minutes.
    const run = `${"a1".repeat(100_000)}@`;
    // Timed in this thread's CPU time, so other processes on a loaded machine are not counted.
    const started = process.threadCpuUsage();
    expect(hasEmail(run)).toBe(false);
    expect(hasEmail(`${run}example.org`)).toBe(true);
    const used = process.threadCpuUsage(started);
    expect((used.user + used.system) / 1000).toBeLessThan(2_000);
  });

  it("still finds an email address at the end of a long word", () => {
    const address = `${"x".repeat(5_000)}@example.org`;
    const text = MODEL.replace("text: Light for its size.", `text: 'Write to ${address.slice(-80)} about it.'`);
    expect(errorOf(() => exported(one(text)))).toMatch(/exported text holds an email address/);
  });
});

describe("the final catalogue check reports like every other (35 r9, P1)", () => {
  it("names the field and the issue code, not Zod's message, for a catalogue over its size", () => {
    const many = Array.from({ length: 501 }, (_, i) => SECOND.replaceAll("another-bag-20l", `synthetic-bag-${i}`));
    let error: unknown;
    try {
      publicExportFrom(input({}, many));
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).name).toBe("InputError");
    expect((error as Error).message).toBe("catalogue export: models: too_big; listing: too_big");
  }, 60_000);
});

describe("the export's list caps are checked before any build is ranked (35 r14, P3)", () => {
  // Builds of one synthetic model, the first priced in part cents: a later check that would fail if the caps did not
  // stop the export first.
  const modelWith = (id: string, count: number) =>
    [
      `model:\n  id: ${id}\n  brand: second-maker\n  label: Bag ${id}\n  category: backpack\n  build_class: structured\nvariants:\n`,
      ...Array.from(
        { length: count },
        (_, i) =>
          `- id: ${id}-b${i}\n  name: Build ${i}\n  fabric:\n    shell: [test-200b]\n  volume_l: 20\n  weight_g: ${1000 + i}\n` +
          `${EMPTY_CARD_YAML}\n` +
          (i === 0 ? "  price:\n    amount: 1.005\n    currency: USD\n" : ""),
      ),
    ].join("");

  it("stops a model with more builds than a model may have, naming the list, before the builds are read", () => {
    const message = errorOf(() => publicExportFrom(input({}, [modelWith("big-bag", 21)])));
    expect(message).toBe("catalogue export: models.0.builds: too_big; listing.0.builds: too_big");
  });

  it("stops a listing with more builds than a rank can count, before ranking them", () => {
    const models = Array.from({ length: 51 }, (_, i) => modelWith(`bag-${i}`, 20));
    const error = (() => {
      try {
        publicExportFrom(input({}, models));
      } catch (caught) {
        return caught as Error;
      }
      throw new Error("expected a failure");
    })();
    expect(error.name).toBe("InputError");
    expect(error.message).toBe("catalogue export: listing: more builds listed than a rank can count");
  }, 60_000);
});

describe("no InputError message carries an input value (35 r10, P3)", () => {
  const swap = (text: string, from: string, to: string) => {
    if (!text.includes(from)) throw new Error(`fixture: ${from} not found`);
    return text.replace(from, to);
  };
  const run = (patch: Partial<PublicInput>, models: string[] = [MODEL, SECOND]) =>
    errorOf(() => publicExportFrom(input(patch, models)));

  it.each([
    ["a model id", {}, [swap(MODEL, "  id: example-pack-30l\n", "  id: CJ-CANARY-model\n"), SECOND]],
    ["a model's maker", {}, [swap(MODEL, "  brand: example-maker\n", "  brand: CJ-CANARY-brand\n"), SECOND]],
    ["a build id", {}, [swap(MODEL, "- id: example-pack-30l-light\n", "- id: CJ-CANARY-variant\n"), SECOND]],
    ["a shell material", {}, [swap(MODEL, "    shell: [test-400a]\n", "    shell: [CJ-CANARY-shell]\n"), SECOND]],
    [
      "a check's source",
      {},
      [
        swap(
          MODEL,
          "    source: maker-pack-30l-light\n    basis: page\n    method",
          "    source: CJ-CANARY-check\n    basis: page\n    method",
        ),
        SECOND,
      ],
    ],
    ["a claim id", {}, [swap(MODEL, "- id: example-pro-1\n", "- id: CJ-CANARY-claim\n"), SECOND]],
    [
      "a claim's source",
      {},
      [swap(MODEL, "  sources: [example-review, example-video]\n", "  sources: [CJ-CANARY-src]\n"), SECOND],
    ],
    [
      "a statement's build",
      {},
      [swap(MODEL, "  applies_to: [example-pack-30l-light]\n", "  applies_to: [CJ-CANARY-build]\n"), SECOND],
    ],
    ["a source's key", { sources: `${SOURCES}CJ-CANARY-key:\n  kind: review\n  publisher: x\n` }, [MODEL, SECOND]],
    [
      "a maker's key",
      { brands: `${BRANDS}CJ-CANARY-brandkey:\n  name: X\n  site: https://x.example.com\n` },
      [MODEL, SECOND],
    ],
    ["a material's key", { materials: `${MATERIALS}CJ-CANARY-mat:\n  name: X\n` }, [MODEL, SECOND]],
    ["a part millimetre", {}, [swap(MODEL, "    h: 45.7\n", "    h: 45.75\n"), SECOND]],
  ] as Array<[string, Partial<PublicInput>, string[]]>)(
    "%s: the export stops, and its message holds no input value",
    (_case, patch, models) => {
      const message = run(patch, models);
      expect(message).not.toBe("");
      expect(message).not.toMatch(/CJ-CANARY|45\.75/i);
    },
  );

  it.each([
    ["sources", { sources: `${SOURCES}partner_clinic_visit:\n  kind: review\n  publisher: x\n` }, "sources"],
    ["brands", { brands: `${BRANDS}partner_clinic_visit:\n  name: X\n  site: https://x.example.com\n` }, "brands"],
    ["materials", { materials: `${MATERIALS}partner_clinic_visit:\n  name: X\n` }, "materials"],
  ] as Array<[string, Partial<PublicInput>, string]>)(
    "shows a refused %s key that looks like a field name by its length only (35 r11)",
    (_file, patch, file) => {
      const message = run(patch);
      expect(message).toBe(`data/${file}.yaml: (a key of 20 characters): invalid_key`);
      expect(message).not.toContain("partner_clinic_visit");
    },
  );

  it("names only the field for a maker or material not on file, and a measure in part millimetres", () => {
    expect(run({}, [swap(MODEL, "  brand: example-maker\n", "  brand: unknown-maker\n"), SECOND])).toBe(
      "data/bags/x/model-0.yaml: model.brand: not in data/brands.yaml",
    );
    expect(run({}, [swap(MODEL, "    shell: [test-400a]\n", "    shell: [unknown-mat]\n"), SECOND])).toBe(
      "data/bags/x/model-0.yaml: build example-pack-30l-light: fabric.shell: not in data/materials.yaml",
    );
    // `constructor` is a valid id that every object inherits: it is not on file either.
    expect(run({}, [swap(MODEL, "  brand: example-maker\n", "  brand: constructor\n"), SECOND])).toBe(
      "data/bags/x/model-0.yaml: model.brand: not in data/brands.yaml",
    );
    expect(run({}, [swap(MODEL, "    shell: [test-400a]\n", "    shell: [constructor]\n"), SECOND])).toBe(
      "data/bags/x/model-0.yaml: build example-pack-30l-light: fabric.shell: not in data/materials.yaml",
    );
    expect(run({}, [swap(MODEL, "    h: 45.7\n", "    h: 45.75\n"), SECOND])).toBe(
      "data/bags/x/model-0.yaml: build example-pack-30l-light: dims_cm.h is not a whole number of millimetres",
    );
  });
});

describe("a key of a keyed file is shown by its length in every message, whatever the failure (35 r14, P1)", () => {
  // `order-ref-99123` passes the id check, so only the place it sits in (a record key) says it must not be printed.
  const KEY = "order-ref-99123";
  const run = (patch: Partial<PublicInput>, models: string[] = [MODEL, SECOND]) =>
    errorOf(() => publicExportFrom(input(patch, models)));

  it.each([
    ["sources", { sources: `${SOURCES}${KEY}:\n  kind: 42\n  publisher: x\n` }, "kind: invalid_type"],
    ["sources", { sources: `${SOURCES}${KEY}:\n  kind: review\n  publisher: ''\n` }, "publisher: too_small"],
    ["brands", { brands: `${BRANDS}${KEY}:\n  name: 42\n  site: https://x.example.com\n` }, "name: invalid_type"],
    ["brands", { brands: `${BRANDS}${KEY}:\n  name: X\n` }, "site: invalid_type"],
    ["materials", { materials: `${MATERIALS}${KEY}:\n  name: X\n  family: 42\n` }, "family: invalid_type"],
    ["materials", { materials: `${MATERIALS}${KEY}:\n  name: [X]\n` }, "name: invalid_type"],
  ] as Array<[string, Partial<PublicInput>, string]>)(
    "data/%s.yaml: a nested field's failure under a valid key prints the key by its length (%#)",
    (file, patch, tail) => {
      const message = run(patch);
      expect(message).toBe(`data/${file}.yaml: (a key of 15 characters).${tail}`);
      expect(message).not.toContain(KEY);
    },
  );

  it("shows a cited source's key by its length when its URL or kind fails the reference checks", () => {
    const cited = (source: string) => ({
      sources: `${SOURCES}${KEY}:\n${source}`,
    });
    const model = MODEL.replace("sources: [example-review, example-video]", `sources: [example-review, ${KEY}]`);
    const badUrl = run(cited("  url: http://reviews.example/x\n  kind: review\n  publisher: x\n"), [model, SECOND]);
    expect(badUrl).toMatch(/^data\/sources\.yaml: \(a key of 15 characters\)\.url: /);
    const badKind = run(cited("  url: https://reviews.example/x\n  kind: podcast\n  publisher: x\n"), [model, SECOND]);
    expect(badKind).toMatch(/^data\/sources\.yaml: \(a key of 15 characters\)\.kind: /);
    for (const message of [badUrl, badKind]) expect(message).not.toContain(KEY);
  });

  it("shows a material's key by its length when it maps to no fabric or has no family", () => {
    const model = MODEL.replace("    shell: [test-400a]\n", `    shell: [${KEY}]\n`);
    const noFabric = run({ materials: `${MATERIALS}${KEY}:\n  name: X\n  family: unclassified\n` }, [model, SECOND]);
    expect(noFabric).toBe("material (a key of 15 characters) maps to no listed fabric");
    const noFamily = `${MATERIALS}${KEY}:\n  name: X\n  fibre: UHMWPE\n  in_uhmwpe_section:\n    decision: in\n`;
    expect(run({ materials: noFamily }, [model, SECOND])).toBe(
      "data/bags/x/model-0.yaml: build example-pack-30l-light: material (a key of 15 characters) has no family in data/materials.yaml",
    );
  });

  it("shows the owner's own source by its key's length when a claim cites it", () => {
    const sources = `${SOURCES}${KEY}:\n  kind: own\n  publisher: x\n`;
    const model = MODEL.replace(
      "sources: [example-review]\n  status: approved",
      `sources: [${KEY}]\n  status: approved`,
    );
    const message = run({ sources }, [model, SECOND]);
    expect(message).toBe(
      "data/bags/x/model-0.yaml: claim example-con-1: source (a key of 15 characters) is the owner's own bag, never cited publicly",
    );
  });

  it("still prints fixed field names and list indices in full", () => {
    const model = MODEL.replace("    amount: 249.99\n", "    amount: cheap\n");
    expect(run({}, [model, SECOND])).toBe("data/bags/x/model-0.yaml: variants.0.price.amount: invalid_type");
  });
});

describe("publicExportFrom: a collaborator named on a model is a maker (F-8)", () => {
  // The second model, made with the third maker: before F-8 only a model's own brand was a maker.
  const COLLAB = SECOND.replace("  brand: second-maker\n", "  brand: second-maker\n  collab: third-maker\n");

  it("lists the collaborator among the makers, by name with the rest, with its site", () => {
    const brands = BRANDS.replace(/https:\/\/(\w+)\.\w+/g, "https://$1.example.com");
    expect(exported(input({ brands }, [MODEL, COLLAB])).references.makers).toEqual([
      { name: "Example Maker", url: "https://maker.example.com" },
      { name: "Second Maker", url: "https://second.example.com" },
      { name: "Third Maker", url: "https://third.example.com" },
    ]);
  });

  it("lists only the credited entries, by id, when an unused entry shares a credited maker's name", () => {
    // Two more entries on file, credited on no model: one named as the collaborator, one as a model's own brand.
    const brands = `${BRANDS.replace(/https:\/\/(\w+)\.\w+/g, "https://$1.example.com")}unused-third:
  name: Third Maker
  site: https://unused-third.example.com
unused-second:
  name: Second Maker
  site: https://unused-second.example.com
`;
    expect(exported(input({ brands }, [MODEL, COLLAB])).references.makers).toEqual([
      { name: "Example Maker", url: "https://maker.example.com" },
      { name: "Second Maker", url: "https://second.example.com" },
      { name: "Third Maker", url: "https://third.example.com" },
    ]);
  });

  it("exports the collaborator's name with the model, on its bag page and in the listing", () => {
    const catalogue = exported(input({}, [MODEL, COLLAB]));
    const of = (models: typeof catalogue.models) => models.find((m) => m.slug === "another-bag-20l");
    expect(of(catalogue.models)?.collab).toBe("Third Maker");
    expect(of(catalogue.listing)?.collab).toBe("Third Maker");
    // The model's own brand stays its maker and its sort key.
    expect(of(catalogue.models)?.brand).toBe("Second Maker");
    expect(catalogue.models.find((m) => m.slug === "example-pack-30l")).not.toHaveProperty("collab");
  });

  it("keeps a brand with no exported model out, collaborator or not", () => {
    expect(exported().references.makers.map((m) => m.name)).not.toContain("Third Maker");
    expect(exported(one(MODEL)).references.makers.map((m) => m.name)).toEqual(["Example Maker"]);
  });

  it("stops the export, naming the field, when the collaborator is not in data/brands.yaml", () => {
    const unknown = SECOND.replace("  brand: second-maker\n", "  brand: second-maker\n  collab: no-such-maker\n");
    expect(errorOf(() => exported(input({}, [MODEL, unknown])))).toBe(
      "data/bags/x/model-1.yaml: model.collab: not in data/brands.yaml",
    );
  });

  it("stops the export when the collaborator names a property every object inherits, not a maker on file", () => {
    // `constructor` is the one `Object.prototype` key that is also a valid id.
    const inherited = SECOND.replace("  brand: second-maker\n", "  brand: second-maker\n  collab: constructor\n");
    expect(errorOf(() => exported(input({}, [MODEL, inherited])))).toBe(
      "data/bags/x/model-1.yaml: model.collab: not in data/brands.yaml",
    );
  });

  it("stops the export when a model names its own brand as its collaborator", () => {
    const self = SECOND.replace("  brand: second-maker\n", "  brand: second-maker\n  collab: second-maker\n");
    expect(errorOf(() => exported(input({}, [MODEL, self])))).toBe(
      "data/bags/x/model-1.yaml: model.collab: names the model's own brand",
    );
  });
});

describe("publicExportFrom: an archived copy of a source (F-8)", () => {
  const PAGE = "https://www.example.com/products/pack-30l-light";
  const COPY = `https://web.archive.org/web/20261201093000/${PAGE}`;
  /** The light build's maker page moved to an example.com address, with `archived` set to `copy` when given. */
  const sourcesWith = (copy?: string, page = PAGE) =>
    SOURCES.replace(
      /maker-pack-30l-light:\n {2}url: \S+\n/,
      `maker-pack-30l-light:\n  url: ${page}\n${copy === undefined ? "" : `  archived: ${copy}\n`}`,
    );

  it("carries the copy with the source everywhere the export cites it", () => {
    const catalogue = exported(input({ sources: sourcesWith(COPY) }));
    const model = catalogue.models.find((m) => m.slug === "example-pack-30l");
    const light = model?.builds.find((b) => b.slug === "example-pack-30l-light");
    for (const checked of [light?.weightSource, light?.priceSource, light?.dimensionsSource, light?.openingSource]) {
      expect(checked).toEqual({ name: "Example Maker", url: PAGE, checked: "2026-11-13", archived: COPY });
    }
    expect(model?.claims.notes[0]?.sources).toEqual([
      { name: "Example Maker", title: null, url: PAGE, archived: COPY, version: null },
    ]);
    expect(model?.makerSays[0]?.sources[0]).toEqual({ name: "Example Maker", title: null, url: PAGE, archived: COPY });
    expect(catalogue.references.reviews.find((r) => r.url === PAGE)).toEqual({
      name: "Example Maker",
      title: null,
      url: PAGE,
      kind: "maker-page",
      archived: COPY,
    });
  });

  it("leaves the copy out when the source has none, or null", () => {
    for (const sources of [sourcesWith(), sourcesWith("null")]) {
      const catalogue = exported(input({ sources }));
      const light = catalogue.models[0]?.builds.find((b) => b.slug === "example-pack-30l-light");
      expect(light?.weightSource).not.toHaveProperty("archived");
      expect(catalogue.references.reviews.find((r) => r.url === PAGE)).not.toHaveProperty("archived");
    }
  });

  it.each([
    ["another archive", "https://archive.ph/abcde"],
    ["a Save Page Now address", `https://web.archive.org/save/${PAGE}`],
    ["the Wayback Machine over http", `http://web.archive.org/web/20261201093000/${PAGE}`],
    ["a timestamp that is not fourteen digits", `https://web.archive.org/web/2026/${PAGE}`],
  ])("stops the export, naming the source by its key's length, on %s", (_name, copy) => {
    // The field and Zod's issue codes only, never the value (35 r9).
    expect(errorOf(() => exported(input({ sources: sourcesWith(copy) })))).toMatch(
      /^data\/sources\.yaml: \(a key of 20 characters\)\.archived: \(top\): invalid_format(?:; \(top\): invalid_format)*$/,
    );
  });

  it("carries a copy of a page whose host keeps a listed query parameter", () => {
    const page = "https://www.youtube.com/watch?v=abcdefghijk";
    const copy = `https://web.archive.org/web/20261201093000/${page}`;
    const catalogue = exported(input({ sources: sourcesWith(copy, page) }));
    expect(catalogue.references.reviews.find((r) => r.url === page)?.archived).toBe(copy);
  });

  it("drops the fragment of the archived page's address, as it does the source's own", () => {
    const catalogue = exported(input({ sources: sourcesWith(`${COPY}#reviews`) }));
    expect(catalogue.references.reviews.find((r) => r.url === PAGE)?.archived).toBe(COPY);
    // The exported address itself may never carry a fragment: only data/sources.yaml may (its JSON schema below).
    const archived = publicCatalogueSchema.shape.references.shape.reviews.element.shape.archived;
    expect(archived.safeParse(COPY).success).toBe(true);
    expect(archived.safeParse(`${COPY}#reviews`).success).toBe(false);
  });

  it.each([
    ["a fragment", "#section"],
    ["an empty fragment", "#"],
  ])("carries a copy pasted with %s, which data/sources.yaml's rule allows, without it", (_name, fragment) => {
    const catalogue = exported(input({ sources: sourcesWith(`${COPY}${fragment}`) }));
    expect(catalogue.references.reviews.find((r) => r.url === PAGE)?.archived).toBe(COPY);
  });

  it("stops the export on a copy whose fragment data/sources.yaml's rule refuses, though the export would drop it", () => {
    // The fragment is checked before it is dropped, so the export never passes input the data validator rejects.
    const message = errorOf(() => exported(input({ sources: sourcesWith(`${COPY}#two words`) })));
    expect(message).toBe("data/sources.yaml: (a key of 20 characters).archived: (top): invalid_format");
  });

  it("carries a copy whose page differs from the source's own only in the URL parser's form", () => {
    // The bare site and the site with its "/" are one page; the copy is written as the snapshot address on file.
    const site = "https://www.example.com";
    const copy = `https://web.archive.org/web/20261201093000/${site}/`;
    const catalogue = exported(input({ sources: sourcesWith(copy, site) }));
    expect(catalogue.references.reviews.find((r) => r.url === site)?.archived).toBe(copy);
  });

  it.each([
    ["a preview host", "https://tok123.shopifypreview.com/p", "may not point at a preview host"],
    ["credentials", "https://user:pw@www.example.com/p", "may not carry credentials"],
    ["a private host", "https://localhost/p", "may not point at a private or local host"],
    ["an unlisted query", `${PAGE}?token=abc`, "may keep only its host's listed query parameter"],
  ])("stops the export when the copy's page has %s", (_name, page, reason) => {
    const sources = sourcesWith(`https://web.archive.org/web/20261201093000/${page}`);
    const message = errorOf(() => exported(input({ sources })));
    expect(message).toContain("data/sources.yaml: (a key of 20 characters).archived: ");
    expect(message).toContain(reason);
    expect(message).not.toContain(page);
  });

  it("keeps the JSON schema of data/sources.yaml to the same pattern", () => {
    const file = new URL("../../../schema/carry-journal.schema.json", import.meta.url);
    const found: string[] = [];
    JSON.parse(readFileSync(file, "utf8"), (key, value) => {
      if (key === "archived" && typeof value?.pattern === "string") found.push(value.pattern);
      return value;
    });
    const shape = publicCatalogueSchema.shape.references.shape.reviews.element.shape.archived.unwrap();
    const patterns = (shape.def.checks ?? []).flatMap((check) => {
      const def = check._zod.def as { pattern?: RegExp };
      return def.pattern === undefined ? [] : [def.pattern.source];
    });
    expect(found).toHaveLength(1);
    expect(patterns).toHaveLength(1);
    // The file's pattern is the exported one plus an optional fragment at the end, which the export drops: a snapshot
    // address pasted with its "#reviews" passes the validator, while the exported address never carries one.
    const outputRule = patterns[0] ?? "";
    expect(outputRule.endsWith("$")).toBe(true);
    expect(found[0]).toBe(`${outputRule.slice(0, -1)}(?:#[^\\s]*)?$`);
    const fileRule = new RegExp(found[0] ?? "");
    expect(fileRule.test(`${COPY}#reviews`)).toBe(true);
    expect(fileRule.test(`${COPY}#a b`)).toBe(false);
    expect(new RegExp(outputRule).test(`${COPY}#reviews`)).toBe(false);
  });

  it("stops the export on a copy whose page has a dot segment, even when the source's own address has it too", () => {
    // The copy is of the page cited, so only the archived address's pattern can refuse it: a browser would remove the
    // dot segments from the whole snapshot address and open another page of the archive.
    const page = "https://www.example.com/products/../../../save/https://www.example.com/p";
    const copy = `https://web.archive.org/web/20261201093000/${page}`;
    expect(errorOf(() => exported(input({ sources: sourcesWith(copy, page) })))).toMatch(
      /^data\/sources\.yaml: \(a key of 20 characters\)\.archived: \(top\): invalid_format(?:; \(top\): invalid_format)*$/,
    );
  });

  it("carries a copy of a page whose address has a locale path such as /en-us/", () => {
    // An address is not prose: "us" in a path is not a first-person sentence, for the copy as for the source's own.
    const page = "https://www.example.com/en-us/products/pack";
    const copy = `https://web.archive.org/web/20261201093000/${page}`;
    const catalogue = exported(input({ sources: sourcesWith(copy, page) }));
    expect(catalogue.references.reviews.find((r) => r.url === page)?.archived).toBe(copy);
    const light = catalogue.models[0]?.builds.find((b) => b.slug === "example-pack-30l-light");
    expect(light?.weightSource?.archived).toBe(copy);
  });

  it.each([
    [
      "the internal name",
      "https://www.example.com/carry-index/products/pack",
      /exported text names the internal project name/,
    ],
    [
      "an email address",
      "https://www.example.com/products/someone@example.org",
      /exported text holds an email address/,
    ],
  ])("still stops the export on %s in a copy's address", (_name, page, reason) => {
    const copy = `https://web.archive.org/web/20261201093000/${page}`;
    expect(errorOf(() => exported(input({ sources: sourcesWith(copy, page) })))).toMatch(reason);
  });

  it.each([
    ["a null", "\\0"],
    ["a start of heading", "\\x01"],
    ["a unit separator", "\\x1f"],
    ["a delete", "\\x7f"],
    ["a tab", "\\t"],
    ["a line feed", "\\n"],
  ])(
    "stops the export on a copy that ends in a parent segment and %s, before the URL parser drops it",
    (_name, esc) => {
      // The URL parser drops a control character at the end, so the copy's own page reads as the site's home page,
      // while a browser drops it from the whole snapshot address and climbs out of the page (75 security r1, P2).
      const copy = `"https://web.archive.org/web/20261201093000/https://www.example.com/a/..${esc}"`;
      expect(errorOf(() => exported(input({ sources: sourcesWith(copy, "https://www.example.com") })))).toBe(
        "data/sources.yaml: (a key of 20 characters).archived: a published URL may not hold a control character",
      );
    },
  );

  it("stops the export on a source address with a control character, before the URL parser reads it", () => {
    const message = errorOf(() =>
      exported(input({ sources: sourcesWith(undefined, `"https://www.example.com/products/a/..\\x01"`) })),
    );
    expect(message).toBe(
      "data/sources.yaml: (a key of 20 characters).url: a published URL may not hold a control character",
    );
  });

  it("stops the export when the copy is of another page", () => {
    const other = "https://web.archive.org/web/20261201093000/https://www.example.com/products/another-pack";
    expect(errorOf(() => exported(input({ sources: sourcesWith(other) })))).toBe(
      "data/sources.yaml: (a key of 20 characters).archived: is not a copy of the source's own page",
    );
  });
});

describe("readPublicExport on the repository's data", () => {
  const repo = fileURLToPath(new URL("../../../", import.meta.url));
  const catalogue = readPublicExport(repo);
  const builds = catalogue.models.flatMap((m) => m.builds);

  it("exports 12 models and 18 builds, all listed, through the strict schema", () => {
    expect(catalogue.models).toHaveLength(12);
    expect(builds).toHaveLength(18);
    expect(catalogue.listing.flatMap((m) => m.builds)).toHaveLength(18);
    expect(publicCatalogueSchema.parse(catalogue)).toEqual(catalogue);
  });

  it("gives every build a list price, a product URL and a checked date", () => {
    const missing = builds.flatMap((b) => [
      ...(b.listPrice ? [] : [`${b.slug}: price`]),
      ...(b.productUrl ? [] : [`${b.slug}: product URL`]),
      ...(b.weightSource ? [] : [`${b.slug}: checked date`]),
    ]);
    expect(missing).toEqual([]);
  });

  // What the filter withholds from data/ is the section's selection and research narration, kept there as an internal
  // record (site audit 0.16).
  it("leaves out only the section's selection and research sentences", () => {
    const withheld: Withheld[] = [];
    readPublicExport(repo, (w) => w.reason === "ownership" && withheld.push(w));
    expect(withheld).toEqual([
      { file: "data/sections/uhmwpe-backpacks.yaml", field: "scope_note", reason: "ownership" },
    ]);
    // Compared exactly, but asserted as booleans with fixed messages: a failure diff would print the section's text, or
    // the exclusions if `leftOut` came back, to a public log (security review r5).
    const intro = { scope: "EDC and travel backpacks with a UHMWPE fabric shell." };
    expect(isDeepStrictEqual(catalogue.section.intro, intro), "the section's exported intro changed").toBe(true);
    expect("leftOut" in catalogue.section, "the section exports leftOut again").toBe(false);
  });

  // Withheld is reported once per field, so the sentences are pinned too: an ownership sentence added to either field
  // later fails here, though the export (which no longer reads the exclusions) would not change.
  it("withholds exactly the known selection and research sentences in the section file", () => {
    const section = parseYaml(readFileSync(join(repo, "data/sections/uhmwpe-backpacks.yaml"), "utf8")) as {
      scope_note: string;
      exclusions: { reason: string }[];
    };
    // Compared exactly, but asserted as a boolean with a fixed message naming the field: a failure diff would print a
    // newly withheld sentence, which may be private, to a public log (security review r4).
    const scopeNote = withheldSentences(section.scope_note);
    const scopeNoteKnown = ["Which fabrics count is my call, fabric by fabric.", "Three things I look at:"];
    expect(isDeepStrictEqual(scopeNote, scopeNoteKnown), "scope_note's withheld sentences changed").toBe(true);
    const exclusions = section.exclusions.map((e) => withheldSentences(e.reason));
    const exclusionsKnown = [["I found no sign that Able Carry has released a Challenge ULTRA build"]];
    expect(isDeepStrictEqual(exclusions, exclusionsKnown), "exclusions[].reason's withheld sentences changed").toBe(
      true,
    );
  });

  it("exports no opening for the EDX, whose record holds none, and withholds no value for want of a source", () => {
    const withheld: Withheld[] = [];
    const real = readPublicExport(repo, (w) => withheld.push(w));
    const edx = real.models.find((m) => m.slug === "matador-edx")?.builds[0];
    expect(edx?.opening).toBeNull();
    expect(withheld.filter((w) => w.reason === "no-source")).toEqual([]);
  });

  it("lists the eight makers of exported models, Carryology (the EDX's collaborator) among them (F-8)", () => {
    expect(catalogue.references.makers.map((m) => m.name)).toEqual([
      "Aer",
      "Carryology",
      "Ctactical",
      "Db Journey",
      "Evergoods",
      "Matador",
      "Tortuga",
      "ULA Equipment",
    ]);
  });

  it("flags the two Aer comparison weights as converted", () => {
    const other = (slug: string) => builds.find((b) => b.slug === slug)?.otherBuilds[0];
    expect(other("city-pack-pro-2-ultra-24l")).toMatchObject({ weightGrams: 1297, converted: true });
    expect(other("travel-pack-4-ultra-28l")).toMatchObject({ weightGrams: 1597, converted: true });
  });

  it("carries each maker's own imperial figures: pounds, ounces and inches as printed (units rule 1)", () => {
    const build = (slug: string) => builds.find((b) => b.slug === slug);
    expect(build("city-pack-pro-2-ultra-24l")).toMatchObject({
      imperialWeight: { pounds: 2.57, asPrinted: null, converted: false },
      dimensionsInches: { height: 18, width: 12, depth: 7, converted: false },
    });
    expect(build("30l-patchless-ultra-dragonfly")).toMatchObject({
      imperialWeight: { pounds: 1.71, asPrinted: "27.4 oz", converted: false },
      dimensionsInches: { height: 18.5, width: 11, depth: 7, converted: false },
    });
    // Codex r2 F3: the two 777 g Dragonfly builds compare at the same weight, each carrying ULA's 27.4 oz for the card.
    expect(build("30l-patchless-ultra-dragonfly")?.otherBuilds).toContainEqual(
      expect.objectContaining({
        slug: "30l-ultra-dragonfly",
        differenceGrams: 0,
        imperialWeight: { pounds: 1.71, asPrinted: "27.4 oz", converted: false },
      }),
    );
    expect(build("civic-travel-bag-26l-ultra")?.imperialWeight).toEqual({
      pounds: 3.22,
      asPrinted: "3 lb 3.5 oz",
      converted: false,
    });
    // Db prints the standard Hugger in metric only: its pounds are ours.
    expect(build("weigh-lighter-hugger-backpack-30l-weigh-darker")?.otherBuilds[0]?.imperialWeight).toEqual({
      pounds: 2.71,
      asPrinted: null,
      converted: true,
    });
    // Every listed build's maker prints imperial figures, so none of the listed builds' are ours.
    expect(
      builds.filter((b) => b.imperialWeight.converted || b.dimensionsInches?.converted).map((b) => b.slug),
    ).toEqual([]);
  });

  it("cites the page and date each Aer Ultra weight came from (I1)", () => {
    const spec = (slug: string) => builds.find((b) => b.slug === slug)?.weightSource;
    expect(spec("city-pack-pro-2-ultra-24l")).toEqual({
      name: "Aer",
      url: "https://aersf.co.uk/products/city-pack-pro-2-ultra-24l",
      checked: "2026-11-15",
    });
    expect(spec("travel-pack-4-ultra-28l")).toEqual({
      name: "Aer",
      url: "https://aersf.co.uk/products/travel-pack-4-ultra-28l",
      checked: "2026-11-15",
    });
  });

  it("lists Carryology among the makers as the EDX's collaborator, and the EDX as made with it (F-8)", () => {
    const makers = catalogue.references.makers;
    expect(makers.find((m) => m.name === "Carryology")).toEqual({
      name: "Carryology",
      url: "https://www.carryology.com",
    });
    const edx = catalogue.models.find((m) => m.slug === "matador-edx");
    expect(edx).toMatchObject({ brand: "Matador", collab: "Carryology" });
  });

  it("gives the EDX's Matador page an archived copy of that page (F-8)", () => {
    const page = "https://www.matadorequipment.com/products/matador-x-carryology-edx-ultra-backpack";
    const weight = catalogue.models.find((m) => m.slug === "matador-edx")?.builds[0]?.weightSource;
    expect(weight?.url).toBe(page);
    expect(weight?.archived).toMatch(/^https:\/\/web\.archive\.org\/web\/\d{14}\//);
    expect(weight?.archived?.replace(/^https:\/\/web\.archive\.org\/web\/\d{14}\//, "")).toBe(page);
  });

  it("carries no ownership sentence, no internal name and nothing from the owner's private files", () => {
    const text = JSON.stringify(catalogue);
    expect(text).not.toMatch(/\bI own\b|\bmy own (?!reviews?\b)|carry\s*index/i);
    const ignored = readFileSync(join(repo, ".gitignore"), "utf8");
    expect(ignored).toMatch(/^\/data\/my-bags\.yaml$/m);
    expect(ignored).toMatch(/^\/data\/my-notes\.yaml$/m);
  });

  it("exports all 18 listed cards, all 12 approved pitch lines, and the verified Route B counts (task 111)", () => {
    const approvedPitches: Record<string, string> = {
      "aer-city-pack-pro-2-24l":
        "Aer's all-around city backpack, with room for a day's gear and a harness meant for all-day wear.",
      "aer-travel-pack-4-28l": "Aer's carry-on backpack for trips that run from city streets to airport gates.",
      "ctactical-ct15-lite":
        "The simpler, lighter CT15, for people who pack in pouches. Redesigned for 2026 with a new back panel.",
      "ctactical-ct15-plus":
        "The CT15 with a separate Plus section of fixed slots for small accessories. Redesigned for 2026 with a new back panel.",
      "ctactical-ct21-lite":
        "The lighter, simpler CT21, for people who pack in pouches. Redesigned for 2026 to carry more comfortably.",
      "ctactical-ct21-plus":
        "The CT21 with a separate Plus section of fixed slots for small accessories. Ctactical calls it the completion of the CT21 line.",
      "db-weigh-lighter-hugger-30l":
        "The Hugger shape in ALUULA Graflyte, for commutes and weekend trips. Db gives 520 g and calls it 54% lighter than the Hugger.",
      "evergoods-civic-travel-bag-26l":
        "Evergoods calls it the most advanced version of its travel backpack. The CTB26 layout in a lighter, waterproof ULTRA 200X shell with a white lining, as a limited edition.",
      "matador-edx":
        "A packable backpack with the structure and organisation of an everyday bag, made to ride inside a bigger bag on trips. The third EDX run, now in ULTRA 200TX.",
      "tortuga-superlite-backpack":
        "Tortuga bills it as the lightest, strongest travel backpack. At 1.0 kg, Tortuga puts it 44% lighter than the average travel backpack.",
      "ula-cicada-22l":
        "ULA's trail-pack toughness in an everyday bag that fits under an airplane seat, for commutes, flights and coffee-shop days.",
      "ula-dragonfly-30l":
        "A travel and day pack for weekend trips, built in Ultra to take rough handling and to go from the plane to the trail.",
    };
    const actualPitches = Object.fromEntries(catalogue.models.map((m) => [m.slug, m.pitch?.text ?? null]));
    expect(isDeepStrictEqual(actualPitches, approvedPitches), "exported pitch lines differ from approved texts").toBe(
      true,
    );
    expect(catalogue.models.every((m) => m.pitch?.source.url.startsWith("https://"))).toBe(true);
    expect(builds.every((b) => b.card !== undefined)).toBe(true);

    const rows = [
      "opens",
      "laptopAccess",
      "laptopFits",
      "zips",
      "maxLoad",
      "hipBelt",
      "loadLifters",
      "frameSheet",
      "bottlePockets",
      "hiddenPocket",
      "luggagePassThrough",
    ] as const;
    const counts = Object.fromEntries(rows.map((r) => [r, { page: 0, ours: 0, empty: 0 }]));
    for (const b of builds) {
      const card = b.card;
      if (!card) continue;
      for (const r of rows) {
        const entry = counts[r];
        if (!entry) continue;
        if (r === "zips") {
          if (card.zips.length === 0) entry.empty++;
          else entry.page++;
        } else {
          const val = card[r];
          if (val === null) entry.empty++;
          else if (val.source !== null) entry.page++;
          else entry.ours++;
        }
      }
    }
    expect(counts).toEqual({
      opens: { page: 9, ours: 6, empty: 3 },
      laptopAccess: { page: 7, ours: 1, empty: 10 },
      laptopFits: { page: 0, ours: 3, empty: 15 },
      zips: { page: 17, ours: 0, empty: 1 },
      maxLoad: { page: 6, ours: 0, empty: 12 },
      hipBelt: { page: 13, ours: 2, empty: 3 },
      loadLifters: { page: 2, ours: 0, empty: 16 },
      frameSheet: { page: 8, ours: 3, empty: 7 },
      bottlePockets: { page: 0, ours: 17, empty: 1 },
      hiddenPocket: { page: 13, ours: 0, empty: 5 },
      luggagePassThrough: { page: 15, ours: 0, empty: 3 },
    });

    const cicada = builds.find((b) => b.slug === "ultra-cicada")?.card;
    expect(cicada?.laptopFits).toEqual({ value: { inches: 16, device: "MacBook Pro" }, source: null });
    expect(cicada?.maxLoad?.value).toEqual({
      grams: 11000,
      pounds: 25,
      metricAsPrinted: "11 kg",
      imperialAsPrinted: "25 lb",
      converted: null,
    });
    expect(builds.find((b) => b.slug === "weigh-lighter-hugger-backpack-30l-weigh-darker")?.card?.zips).toEqual([]);
    expect(builds.find((b) => b.slug === "matador-x-carryology-edx-ultra-backpack")?.card?.opens).toBeNull();
  });
});

describe("publicExportFrom: card facts and pitch (task 111)", () => {
  const CARD_BRANDS = `
alpha-maker:
  name: Alpha Maker
  site: https://alpha.example.com
beta-maker:
  name: Beta Maker
  site: https://beta.example.org
gamma-maker:
  name: Gamma Maker
  site: https://gamma.example.net
`;
  const CARD_SOURCES = `
alpha-pack-v1:
  url: https://alpha.example.com/products/pack-v1
  kind: maker-page
  publisher: Alpha Maker
  archived: https://web.archive.org/web/20261201093000/https://alpha.example.com/products/pack-v1
alpha-pack-v2:
  url: https://alpha.example.com/products/pack-v2
  kind: maker-page
  publisher: Alpha Maker
beta-release:
  url: https://beta.example.org/projects/alpha-x-beta
  kind: maker-other
  publisher: Beta Maker
  title: Alpha x Beta Release
gamma-pack:
  url: https://gamma.example.net/products/other-pack
  kind: maker-page
  publisher: Gamma Maker
alpha-review:
  url: https://reviews.example.com/alpha-pack-v1
  kind: review
  publisher: Example Reviews
  title: Alpha Pack Review
own-source:
  kind: own
  publisher: CJ-CANARY-owner
`;

  function baseModelObj(): Record<string, unknown> {
    return {
      model: {
        id: "alpha-pack",
        brand: "alpha-maker",
        label: "Alpha Pack",
        category: "backpack",
        build_class: "ultralight",
        drawings: [],
        pitch: {
          text: "A light pack built for fast trips.",
          basis: "ours",
          decided: "2026-12-03",
          source: "alpha-pack-v1",
        },
      },
      variants: [
        {
          id: "alpha-pack-v1",
          name: "Alpha Pack V1",
          page: "alpha-pack-v1",
          link: { url: "https://alpha.example.com/products/pack-v1", kind: "product-page" },
          fabric: { shell: ["test-400a"] },
          volume_l: 25,
          weight_g: 800,
          checks: [{ date: "2026-12-03", source: "alpha-pack-v1", basis: "page", fields: ["weight_g"] }],
          card: {
            opens: {
              value: "clamshell_flat",
              words: "opens flat",
              basis: "page",
              source: "alpha-pack-v1",
              read: "2026-12-07",
              quote: "Full clamshell opening opens flat for packing.",
            },
            laptop_access: {
              value: "side_zip",
              basis: "page",
              source: "alpha-pack-v1",
              read: "2026-12-07",
              quote: "Zippered laptop sleeve accessible from the left side.",
            },
            laptop_fits: {
              value: { inches: 16, device: "MacBook Pro" },
              basis: "ours",
              decided: "2026-12-03",
              looked_at: ["alpha-pack-v1", "alpha-review"],
            },
            zips: [
              {
                words: "YKK AquaGuard",
                basis: "page",
                source: "alpha-pack-v1",
                read: "2026-12-07",
                quote: "Built with YKK AquaGuard zippers.",
              },
            ],
            max_load: {
              value: { metric: "11 kg", imperial: "25 lb" },
              basis: "page",
              source: "alpha-pack-v1",
              read: "2026-12-07",
              quote: "MAX LOAD: 25 LBS | 11 KG",
            },
            hip_belt: {
              value: "attachment_points",
              words: "sold separately",
              basis: "page",
              source: "alpha-pack-v1",
              read: "2026-12-07",
              quote: "Hip belt loops (sold separately).",
            },
            load_lifters: {
              value: true,
              basis: "page",
              source: "alpha-pack-v1",
              read: "2026-12-07",
              quote: "Shoulder straps with load lifters.",
            },
            frame_sheet: {
              value: true,
              words: "HDPE",
              basis: "page",
              source: "alpha-pack-v1",
              read: "2026-12-07",
              quote: "Frame Sheet: HDPE",
            },
            bottle_pockets: {
              value: { count: 2, kind: "stretch" },
              words: "stretch mesh",
              basis: "ours",
              decided: "2026-12-03",
              looked_at: ["alpha-pack-v1"],
            },
            hidden_pocket: {
              value: true,
              words: "passport",
              basis: "page",
              source: "alpha-pack-v1",
              read: "2026-12-07",
              quote: "Hidden passport pocket on back panel.",
            },
            luggage_pass_through: {
              value: false,
              basis: "page",
              source: "alpha-review",
              read: "2026-12-07",
              quote: "No luggage pass-through.",
            },
          },
        },
        {
          id: "alpha-pack-v2",
          name: "Alpha Pack V2",
          record: "comparison",
          page: "alpha-pack-v2",
          fabric: { shell: ["test-nylon"] },
          volume_l: 25,
          weight_g: 900,
          checks: [{ date: "2026-12-03", source: "alpha-pack-v2", basis: "page", fields: ["weight_g"] }],
        },
      ],
      claims: [],
    };
  }

  function runCard(mutate: (doc: Record<string, unknown>) => void = () => {}) {
    const doc = baseModelObj();
    mutate(doc);
    return publicExportFrom(input({ brands: CARD_BRANDS, sources: CARD_SOURCES }, [JSON.stringify(doc)]));
  }

  const cardOf = (doc: Record<string, unknown>) =>
    ((doc.variants as Record<string, unknown>[])[0] as Record<string, unknown>).card as Record<string, unknown>;

  it("exports page facts with source and date, ours facts with null source, and strips quote, looked_at and decided", () => {
    const catalogue = runCard();
    const model = catalogue.models[0];
    const card = model?.builds[0]?.card;
    expect(model?.pitch).toEqual({
      text: "A light pack built for fast trips.",
      source: {
        name: "Alpha Maker",
        title: null,
        url: "https://alpha.example.com/products/pack-v1",
        archived: "https://web.archive.org/web/20261201093000/https://alpha.example.com/products/pack-v1",
      },
    });
    expect(card?.opens).toEqual({
      value: "clamshell_flat",
      words: "opens flat",
      source: {
        name: "Alpha Maker",
        url: "https://alpha.example.com/products/pack-v1",
        checked: "2026-12-07",
        archived: "https://web.archive.org/web/20261201093000/https://alpha.example.com/products/pack-v1",
      },
    });
    expect(card?.laptopFits).toEqual({ value: { inches: 16, device: "MacBook Pro" }, source: null });
    expect(card?.bottlePockets).toEqual({
      value: { count: 2, kind: "stretch" },
      words: "stretch mesh",
      source: null,
    });
    expect(card?.luggagePassThrough).toEqual({
      value: false,
      source: { name: "Example Reviews", url: "https://reviews.example.com/alpha-pack-v1", checked: "2026-12-07" },
    });
    const serialized = JSON.stringify(catalogue);
    expect(serialized).not.toContain("quote");
    expect(serialized).not.toContain("looked_at");
    expect(serialized).not.toContain("decided");
  });

  it("requires card on every listed version and still validates card when present on a comparison version", () => {
    const missing = errorOf(() =>
      runCard((doc) => {
        delete ((doc.variants as Record<string, unknown>[])[0] as Record<string, unknown>).card;
      }),
    );
    expect(missing).toContain("card");

    const badComparison = errorOf(() =>
      runCard((doc) => {
        const cmp = (doc.variants as Record<string, unknown>[])[1] as Record<string, unknown>;
        cmp.card = {
          opens: null,
          laptop_access: null,
          laptop_fits: null,
          zips: [],
          max_load: null,
          hip_belt: null,
          load_lifters: null,
          frame_sheet: null,
          bottle_pockets: { value: { count: 0, kind: "stretch" }, basis: "ours", decided: "2026-12-03" },
          hidden_pocket: null,
          luggage_pass_through: null,
        };
      }),
    );
    expect(badComparison).toContain("card.bottle_pockets");
  });

  it("keeps failed checks on record without exporting a value, and still checks their sources", () => {
    const ok = runCard((doc) => {
      cardOf(doc).opens = { failed: "2026-12-08", source: "alpha-pack-v1" };
      cardOf(doc).zips = [{ failed: "2026-12-08", source: "alpha-pack-v1" }];
      (doc.model as Record<string, unknown>).pitch = { failed: "2026-12-08", source: "alpha-pack-v1" };
    });
    expect(ok.models[0]?.builds[0]?.card?.opens).toBeNull();
    expect(ok.models[0]?.builds[0]?.card?.zips).toEqual([]);
    expect(ok.models[0]?.pitch).toBeUndefined();

    for (const [label, mutate] of [
      [
        "failed card fact with own source",
        (doc: Record<string, unknown>) => {
          cardOf(doc).opens = { failed: "2026-12-08", source: "own-source" };
        },
      ],
      [
        "failed card fact with unknown source",
        (doc: Record<string, unknown>) => {
          cardOf(doc).opens = { failed: "2026-12-08", source: "no-such-source" };
        },
      ],
      [
        "failed zip entry with own source",
        (doc: Record<string, unknown>) => {
          cardOf(doc).zips = [{ failed: "2026-12-08", source: "own-source" }];
        },
      ],
      [
        "failed pitch with own source",
        (doc: Record<string, unknown>) => {
          (doc.model as Record<string, unknown>).pitch = { failed: "2026-12-08", source: "own-source" };
        },
      ],
      [
        "failed pitch with another maker's source",
        (doc: Record<string, unknown>) => {
          (doc.model as Record<string, unknown>).pitch = { failed: "2026-12-08", source: "gamma-pack" };
        },
      ],
    ] as const) {
      expect(
        errorOf(() => runCard(mutate)),
        label,
      ).not.toBe("");
    }
  });

  it("rejects a page fact that cites another model's page", () => {
    const run = (source?: string) => {
      const first = baseModelObj();
      const second = structuredClone(first) as Record<string, unknown>;
      const [v1] = first.variants as [Record<string, unknown>];
      first.variants = [v1];
      // The second model's only build is listed, and everything on it cites its own page.
      const v2 = JSON.parse(JSON.stringify(v1).replaceAll("alpha-pack-v1", "alpha-pack-v2"));
      second.model = { ...(second.model as Record<string, unknown>), id: "beta-pack", label: "Beta Pack" };
      second.variants = [v2];
      if (source !== undefined) (cardOf(first).load_lifters as Record<string, unknown>).source = source;
      return errorOf(() =>
        publicExportFrom(
          input({ brands: CARD_BRANDS, sources: CARD_SOURCES }, [JSON.stringify(first), JSON.stringify(second)]),
        ),
      );
    };
    expect(run()).toBe("");
    expect(run("alpha-pack-v2")).toContain("card.load_lifters: source is another version's page");
  });

  it("names the file and field when a pitch's maker has a malformed site", () => {
    const brands = CARD_BRANDS.replaceAll("https://", "");
    expect(brands).not.toBe(CARD_BRANDS);
    expect(
      errorOf(() => publicExportFrom(input({ brands, sources: CARD_SOURCES }, [JSON.stringify(baseModelObj())]))),
    ).toMatch(/^data\/brands\.yaml: \(a key of \d+ characters\)\.site: /);
  });

  it("rejects cross-version pages on basis: page, own or unknown sources, and extra or missing keys", () => {
    const cases: [string, (doc: Record<string, unknown>) => void][] = [
      [
        "basis: page pointing at a sibling variant's page",
        (doc) => {
          (cardOf(doc).load_lifters as Record<string, unknown>).source = "alpha-pack-v2";
        },
      ],
      [
        "basis: page pointing at an own source",
        (doc) => {
          (cardOf(doc).load_lifters as Record<string, unknown>).source = "own-source";
        },
      ],
      [
        "basis: ours with own source in looked_at",
        (doc) => {
          (cardOf(doc).bottle_pockets as Record<string, unknown>).looked_at = ["own-source"];
        },
      ],
      [
        "basis: ours with unknown source in looked_at",
        (doc) => {
          (cardOf(doc).bottle_pockets as Record<string, unknown>).looked_at = ["missing-source"];
        },
      ],
      [
        "covers key no longer allowed",
        (doc) => {
          (cardOf(doc).load_lifters as Record<string, unknown>).covers = "other version";
        },
      ],
      [
        "failed beside value",
        (doc) => {
          (cardOf(doc).load_lifters as Record<string, unknown>).failed = "2026-12-08";
        },
      ],
      [
        "missing card row",
        (doc) => {
          delete cardOf(doc).hidden_pocket;
        },
      ],
      [
        "also row rejected",
        (doc) => {
          cardOf(doc).also = [];
        },
      ],
      [
        "opens without words",
        (doc) => {
          delete (cardOf(doc).opens as Record<string, unknown>).words;
        },
      ],
      [
        "words not in quote on basis: page",
        (doc) => {
          (cardOf(doc).frame_sheet as Record<string, unknown>).words = "carbon";
        },
      ],
      [
        "zips words not in quote",
        (doc) => {
          ((cardOf(doc).zips as Record<string, unknown>[])[0] as Record<string, unknown>).words = "plastic";
        },
      ],
      [
        "clamshell_flat without flat in quote",
        (doc) => {
          (cardOf(doc).opens as Record<string, unknown>).quote = "Full clamshell opening opens wide.";
          (cardOf(doc).opens as Record<string, unknown>).words = "Full clamshell";
        },
      ],
      [
        "clamshell_flat without clamshell in quote on basis: page",
        (doc) => {
          (cardOf(doc).opens as Record<string, unknown>).quote = "Lay-flat main compartment for easy packing.";
          (cardOf(doc).opens as Record<string, unknown>).words = "Lay-flat main compartment";
        },
      ],
      [
        "bottle count 0 with non-none kind",
        (doc) => {
          cardOf(doc).bottle_pockets = {
            value: { count: 0, kind: "stretch" },
            basis: "ours",
            decided: "2026-12-03",
          };
        },
      ],
      [
        "bottle count 0 with words",
        (doc) => {
          cardOf(doc).bottle_pockets = {
            value: { count: 0, kind: "none" },
            words: "none",
            basis: "ours",
            decided: "2026-12-03",
          };
        },
      ],
      [
        "bottle kind none with form",
        (doc) => {
          cardOf(doc).bottle_pockets = {
            value: { count: 0, kind: "none", form: "fold_away" },
            basis: "ours",
            decided: "2026-12-03",
          };
        },
      ],
      [
        "hip_belt none with words",
        (doc) => {
          cardOf(doc).hip_belt = {
            value: "none",
            words: "none",
            basis: "ours",
            decided: "2026-12-03",
          };
        },
      ],
      [
        "frame_sheet false with words",
        (doc) => {
          cardOf(doc).frame_sheet = {
            value: false,
            words: "none",
            basis: "ours",
            decided: "2026-12-03",
          };
        },
      ],
      [
        "laptop_fits on basis: page with inches missing from quote",
        (doc) => {
          cardOf(doc).laptop_fits = {
            value: { inches: 17, device: "MacBook Pro" },
            basis: "page",
            source: "alpha-pack-v1",
            read: "2026-12-07",
            quote: "Fits a 16-inch MacBook Pro.",
          };
        },
      ],
      [
        "laptop_fits on basis: page with device missing from quote",
        (doc) => {
          cardOf(doc).laptop_fits = {
            value: { inches: 16, device: "MacBook Pro" },
            basis: "page",
            source: "alpha-pack-v1",
            read: "2026-12-07",
            quote: "Fits a 16-inch laptop.",
          };
        },
      ],
    ];
    for (const [label, mutate] of cases) {
      expect(
        errorOf(() => runCard(mutate)),
        label,
      ).not.toBe("");
    }
  });

  it("checks max_load printed precision and converts only a missing unit", () => {
    // Missing metric -> converted grams
    const imperialOnly = runCard((doc) => {
      cardOf(doc).max_load = {
        value: { imperial: "25 lb" },
        basis: "page",
        source: "alpha-pack-v1",
        read: "2026-12-07",
        quote: "Max load: 25 lb",
      };
    });
    expect(imperialOnly.models[0]?.builds[0]?.card?.maxLoad?.value).toEqual({
      grams: 11340,
      pounds: 25,
      metricAsPrinted: null,
      imperialAsPrinted: "25 lb",
      converted: "grams",
    });

    // Missing imperial -> converted pounds to 2 decimals
    const metricOnly = runCard((doc) => {
      cardOf(doc).max_load = {
        value: { metric: "11.5 kg" },
        basis: "page",
        source: "alpha-pack-v1",
        read: "2026-12-07",
        quote: "Max load: 11.5 kg",
      };
    });
    expect(metricOnly.models[0]?.builds[0]?.card?.maxLoad?.value).toEqual({
      grams: 11500,
      pounds: 25.35,
      metricAsPrinted: "11.5 kg",
      imperialAsPrinted: null,
      converted: "pounds",
    });

    // Sol P2 & precision refusals
    const badLoads: [string, Record<string, unknown>, string][] = [
      ["25 lb and 11.000 kg", { metric: "11.000 kg", imperial: "25 lb" }, "25 lb / 11.000 kg"],
      ["25 lb and 11.0 kg", { metric: "11.0 kg", imperial: "25 lb" }, "25 lb / 11.0 kg"],
      ["25 lb and 12 kg", { metric: "12 kg", imperial: "25 lb" }, "25 lb / 12 kg"],
      ["1 g and 1 lb", { metric: "1 g", imperial: "1 lb" }, "1 g / 1 lb"],
      ["empty load object", {}, "MAX LOAD: 25 LBS"],
      ["printed figure missing from quote", { metric: "11.3 kg", imperial: "25 lb" }, "MAX LOAD: 25 LBS | 11 KG"],
      ["the pounds figure as kilograms", { metric: "25 kg" }, "MAX LOAD: 25 LBS | 11 KG"],
      ["the kilograms figure as pounds", { imperial: "11 lb" }, "MAX LOAD: 25 LBS | 11 KG"],
      ["the end of a longer figure", { metric: "1 kg" }, "MAX LOAD: 11 KG"],
    ];
    for (const [label, value, quote] of badLoads) {
      const err = errorOf(() =>
        runCard((doc) => {
          cardOf(doc).max_load = {
            value,
            basis: "page",
            source: "alpha-pack-v1",
            read: "2026-12-07",
            quote,
          };
        }),
      );
      expect(err, label).not.toBe("");
    }
  });

  it("checks pitch attribution against the model's maker or collaborator and scopes the CTB26 price exception", () => {
    // Collaborator source allowed when collab is declared
    const withCollab = runCard((doc) => {
      (doc.model as Record<string, unknown>).collab = "beta-maker";
      ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).source = "beta-release";
    });
    expect(withCollab.models[0]?.pitch?.source.url).toBe("https://beta.example.org/projects/alpha-x-beta");

    // Unrelated maker source refused (Sol #2)
    expect(
      errorOf(() =>
        runCard((doc) => {
          ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).source = "gamma-pack";
        }),
      ),
    ).toContain("model.pitch");

    // Review source refused
    expect(
      errorOf(() =>
        runCard((doc) => {
          ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).source = "alpha-review";
        }),
      ),
    ).toContain("model.pitch");

    // Exact approved Evergoods pitch passes the price check
    const exactEvergoods =
      "Evergoods calls it the most advanced version of its travel backpack. The CTB26 layout in a lighter, waterproof ULTRA 200X shell with a white lining, as a limited edition.";
    expect(
      runCard((doc) => {
        ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).text = exactEvergoods;
      }).models[0]?.pitch?.text,
    ).toBe(exactEvergoods);

    // CTB26.50, CTB26 USD, CTB26 $215, and CTB26 outside that exact approved line all fail (Sol #4)
    for (const bad of [
      "The CTB26.50 layout in ULTRA 200X.",
      "The CTB26 USD layout in ULTRA 200X.",
      `${exactEvergoods.replace("CTB26", "CTB26 $215")}`,
      "Another pack called CTB26.",
    ]) {
      expect(
        errorOf(() =>
          runCard((doc) => {
            ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).text = bad;
          }),
        ),
        bad,
      ).toMatch(/currency amount/);
    }
  });

  it("keeps schema/carry-journal.schema.json card enums and load patterns equal to Zod's", () => {
    const file = new URL("../../../schema/carry-journal.schema.json", import.meta.url);
    const json = JSON.parse(readFileSync(file, "utf8")) as { $defs: Record<string, unknown> };
    const cardSchema = publicCatalogueSchema.shape.models.element.shape.builds.element.shape.card.unwrap().shape;
    expect((json.$defs.cardOpensValue as { enum: string[] }).enum).toEqual(
      cardSchema.opens.unwrap().shape.value.options,
    );
    expect((json.$defs.cardLaptopAccessValue as { enum: string[] }).enum).toEqual(
      cardSchema.laptopAccess.unwrap().shape.value.options,
    );
    expect((json.$defs.cardHipBeltValue as { enum: string[] }).enum).toEqual(
      cardSchema.hipBelt.unwrap().shape.value.options,
    );
    const jsonBottle = (
      json.$defs.cardBottlePocketsValue as { properties: Record<"kind" | "form", { enum: string[] }> }
    ).properties;
    const zodBottle = cardSchema.bottlePockets.unwrap().shape.value.shape;
    expect(jsonBottle.kind.enum).toEqual(zodBottle.kind.options);
    expect(jsonBottle.form.enum).toEqual(zodBottle.form.unwrap().options);
  });

  it("never echoes rejected card or pitch strings in InputError messages", () => {
    const canary = "CANARY-secret-card-value";
    for (const [label, mutate] of [
      [
        "markup in quote",
        (doc: Record<string, unknown>) => {
          (cardOf(doc).opens as Record<string, unknown>).quote = `<b>${canary}</b>`;
        },
      ],
      [
        "email in pitch text",
        (doc: Record<string, unknown>) => {
          ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).text = `Ask ${canary}@example.com.`;
        },
      ],
      [
        "first-person sentence in ours words",
        (doc: Record<string, unknown>) => {
          (cardOf(doc).bottle_pockets as Record<string, unknown>).words = `I own ${canary}`;
        },
      ],
    ] as const) {
      const err = errorOf(() => runCard(mutate));
      expect(err, label).not.toBe("");
      expect(err, label).not.toContain(canary);
    }
  });
});
