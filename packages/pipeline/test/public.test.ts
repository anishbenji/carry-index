import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { publicCatalogueSchema } from "@cj/schema";
import { describe, expect, it } from "vitest";
import type { PublicInput, Withheld } from "../src/public.ts";
import { gramsPerLitre, publicExportFrom, rankBuilds, readPublicExport, withoutOwnership } from "../src/public.ts";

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
scope_note: 'Example packs with a test shell. I own three of these bags (they''re marked). Three things I look at:'
approach_note: Checked specs next to what reviewers agree on. As I get to review bags myself, I'll add my own reviews.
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
    fields: [name, price, volume_l, weight_g, dims_cm]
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
    dims:
      metric:
        cm: [45.7, 27.9, 12.7]
        from: converted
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
  status: approved
- id: example-feat-2
  text: CJ-CANARY-feature-draft
  sources: [maker-pack-30l-light]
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
      sourcing: "Also the maker's own pages.",
      claims: {
        for: [
          {
            text: "Light for its size.",
            support: "two reviews",
            buildNote: "Also from a review of the nylon build",
            sources: [
              { name: "Example Reviews", title: "Example Pack 30L review", url: "https://reviews.example/pack-30" },
              {
                name: "Example Channel",
                title: "Example Pack 30L, two weeks in",
                url: "https://video.example/watch-1",
              },
            ],
          },
        ],
        against: [
          {
            text: "The front pocket is shallow.",
            support: "one review",
            buildNote: "From a video review of the first version",
            sources: [
              { name: "Example Reviews", title: "Example Pack 30L review", url: "https://reviews.example/pack-30" },
            ],
          },
        ],
        notes: [
          {
            text: "A 16-inch laptop fits.",
            support: "one owner review",
            buildNote: null,
            sources: [{ name: "Example Maker", title: null, url: "https://maker.example/products/pack-30l-light" }],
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
          },
          specSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-light",
            checked: "2026-11-13",
          },
          converted: { weight: false, dimensions: true },
          gramsPerLitre: 27.1,
          rank: {
            weight: { position: 1, of: 3, line: "Lightest of the 3 builds listed" },
            gramsPerLitre: { position: 1, of: 3, line: "Lowest weight per litre of the 3 builds listed" },
          },
          otherBuilds: [
            {
              slug: "example-pack-30l-heavy",
              name: "Example Pack 30L Heavy",
              weightGrams: 1234,
              differenceGrams: -422,
              comparisonOnly: false,
            },
            {
              slug: "example-pack-30l-nylon",
              name: "Example Pack 30L Nylon",
              weightGrams: 1500,
              differenceGrams: -688,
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
          specSource: {
            name: "Example Maker",
            url: "https://maker.example/products/pack-30l-heavy",
            checked: "2026-11-15",
          },
          converted: { weight: true, dimensions: false },
          gramsPerLitre: 41.1,
          rank: {
            weight: { position: 2, of: 3, line: "Joint heaviest of the 3 builds listed" },
            gramsPerLitre: { position: 2, of: 3, line: "2nd lowest weight per litre of the 3 builds listed" },
          },
          otherBuilds: [
            {
              slug: "example-pack-30l-light",
              name: "Example Pack 30L Light",
              weightGrams: 812,
              differenceGrams: 422,
              comparisonOnly: false,
            },
            {
              slug: "example-pack-30l-nylon",
              name: "Example Pack 30L Nylon",
              weightGrams: 1500,
              differenceGrams: -266,
              comparisonOnly: true,
            },
          ],
        },
      ],
    });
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
    const [model] = exported(one(MODEL.replace("h: 45.7", "h: 47.5"))).models;
    expect(model?.builds[0]?.dimensionsMm).toEqual({ height: 475, width: 279, depth: 127 });
  });

  it("never takes made-in or the spec source from the owner's own bag", () => {
    const withoutAbout = MODEL.replace("    source: maker-about\n", "    source: own-bag\n");
    const [model] = exported(one(withoutAbout)).models;
    expect(model?.builds[0]?.madeIn).toBeNull();
  });
});

describe("publicExportFrom: malformed input stops the build, naming the file and field", () => {
  it.each([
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
      "a claim source missing from data/sources.yaml",
      MODEL.replace("sources: [example-review, example-video]", "sources: [example-review, nowhere-review]"),
      /model-0\.yaml.*claim example-pro-1.*nowhere-review.*data\/sources\.yaml/,
    ],
    [
      "a maker statement source missing from data/sources.yaml",
      MODEL.replace("sources: [maker-pack-30l-light, example-launch]", "sources: [nowhere-page]"),
      /model-0\.yaml.*example-feat-1.*nowhere-page.*data\/sources\.yaml/,
    ],
    [
      "a check source missing from data/sources.yaml",
      MODEL.replace("source: maker-pack-30l-heavy", "source: nowhere-page"),
      /model-0\.yaml.*example-pack-30l-heavy.*nowhere-page.*data\/sources\.yaml/,
    ],
    [
      "an exported claim citing the owner's own bag",
      MODEL.replace("sources: [example-review]\n  status: approved", "sources: [own-bag]\n  status: approved"),
      /model-0\.yaml.*example-con-1.*own-bag/,
    ],
  ])("stops on %s", (_name, text, pattern) => {
    expect(errorOf(() => exported(one(text)))).toMatch(pattern);
  });

  it.each([
    [
      "a maker site over http",
      { brands: BRANDS.replace("https://maker.example", "http://maker.example") },
      /data\/brands\.yaml.*example-maker/,
    ],
    [
      "a source URL over http",
      { sources: SOURCES.replace("https://reviews.example/pack-30", "http://reviews.example/pack-30") },
      /data\/sources\.yaml.*example-review/,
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
    expect(errorOf(() => exported(input(patch)))).toMatch(pattern);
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
    expect(catalogue.section.intro.scope).toBe("Example packs with a test shell. Three things I look at:");
    expect(catalogue.section.intro.approach).toBe(
      "Checked specs next to what reviewers agree on. As I get to review bags myself, I'll add my own reviews.",
    );
    expect(withheld).toEqual([
      { file: "data/sections/uhmwpe-backpacks.yaml", field: "scope_note" },
      { file: "data/bags/x/model-0.yaml", field: "model.sourcing" },
      { file: "data/bags/x/model-0.yaml", field: "claims[example-con-1].from_build.label" },
    ]);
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
  it("exports the section's date, revision, intro, left-out note and price range", () => {
    expect(exported().section).toEqual({
      id: "example-section",
      title: "Example section",
      updated: "2026-11-18",
      revision: "AN",
      intro: {
        scope: "Example packs with a test shell. Three things I look at:",
        tests: ["The fibre does real work.", "The maker sells it as a test fabric."],
        disqualifier: "A grid alone does not count.",
        approach:
          "Checked specs next to what reviewers agree on. As I get to review bags myself, I'll add my own reviews.",
      },
      leftOut: [{ name: "Example Absent Pack", reason: "No test-fabric build has been released." }],
      priceRanges: [{ currency: "USD", min: 249.99, max: 425 }],
    });
  });

  it("lists every maker, and only the review and launch sources an exported line cites, each once", () => {
    expect(exported().references).toEqual({
      makers: [
        { name: "Example Maker", url: "https://maker.example" },
        { name: "Second Maker", url: "https://second.example" },
      ],
      reviews: [
        { name: "Example Channel", title: "Example Pack 30L, two weeks in", url: "https://video.example/watch-1" },
        { name: "Example Maker", title: null, url: "https://maker.example/products/pack-30l-light" },
        { name: "Example Reviews", title: "Example Pack 30L review", url: "https://reviews.example/pack-30" },
      ],
      launchCoverage: [
        { name: "Example News", title: "Example Pack 30L launches", url: "https://news.example/pack-30-launch" },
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
      ["a", "Lightest of the 5 builds listed", "2nd lowest weight per litre of the 5 builds listed"],
      ["b", "Joint 2nd lightest of the 5 builds listed", "3rd lowest weight per litre of the 5 builds listed"],
      ["c", "Joint 2nd lightest of the 5 builds listed", "Lowest weight per litre of the 5 builds listed"],
      ["d", "4th lightest of the 5 builds listed", "Joint highest weight per litre of the 5 builds listed"],
      ["e", "Heaviest of the 5 builds listed", "Joint highest weight per litre of the 5 builds listed"],
    ]);
    expect(ranks.get("b")?.weight).toMatchObject({ position: 2, of: 5 });
  });

  it("names the only build listed as such", () => {
    const ranks = rankBuilds([{ slug: "a", weightGrams: 500, gramsPerLitre: 25 }]);
    expect(ranks.get("a")?.weight.line).toBe("The only build listed");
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
    expect(rankBuilds(builds).get(`b${place - 1}`)?.weight.line).toBe(`${word} lightest of the 30 builds listed`);
  });

  it.each([
    ["Based on a review. Plus my own bag for how it opens.", "Based on a review."],
    ["From a review; same on my own bag", "From a review"],
    ["I own three of these bags (they're marked). Three things I look at:", "Three things I look at:"],
    ["I'll add my own reviews.", "I'll add my own reviews."],
    ["Based on owner reviews, my own use, and the maker's own pages.", null],
  ])("withoutOwnership(%j) is %j", (text, expected) => {
    expect(withoutOwnership(text)).toBe(expected);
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
      ...(b.specSource ? [] : [`${b.slug}: checked date`]),
    ]);
    expect(missing).toEqual([]);
  });

  it("carries no ownership sentence, no internal name and nothing from the owner's private files", () => {
    const text = JSON.stringify(catalogue);
    expect(text).not.toMatch(/\bI own\b|\bmy own (?!reviews?\b)|carry\s*index/i);
    const ignored = readFileSync(join(repo, ".gitignore"), "utf8");
    expect(ignored).toMatch(/^\/data\/my-bags\.yaml$/m);
    expect(ignored).toMatch(/^\/data\/my-notes\.yaml$/m);
  });
});
