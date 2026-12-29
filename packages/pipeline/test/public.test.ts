import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { PublicBuild } from "@cj/schema";
import { publicCatalogueSchema } from "@cj/schema";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { RepoInputError } from "../../deploy/src/repo-read.ts";
import { PUBLIC_URL_PATTERN } from "../../schema/src/public-url.ts";
import { byCodeUnit } from "../src/catalogue.ts";
import type { PublicInput, Withheld } from "../src/public.ts";
import {
  approvedUnscaledFiles,
  checkEstimate,
  EDITORIAL_SENTENCES,
  gramsPerLitre,
  hasEmail,
  publicExportFrom,
  readPublicExport,
  withheldSentences,
  withoutOwnership,
} from "../src/public.ts";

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
example-campaign:
  url: https://maker.example.com/campaign
  kind: maker-page
  publisher: Example Maker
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
  carry_modes: [backpack_straps, hand]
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
  short_name: Light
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
  short_name: Heavy
  made_in: Testland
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
  - date: '2026-11-17'
    source: maker-about
    basis: page
    fields: [made_in]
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
  short_name: nylon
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
  carry_modes: [backpack_straps, hand]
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
it("exports a half-litre travel pouch with no carry modes and an owned drawing", () => {
  const pouch = SECOND.replace("category: backpack", "category: pouch\n  sub_styles: [travel-pouch]")
    .replace("carry_modes: [backpack_straps, hand]", "carry_modes: []")
    .replace("volume_l: 20", "volume_l: 0.5")
    .replace("weight_g: 1234", "weight_g: 200")
    .replace(
      "drawings: []",
      `drawings:
  - file: drawings/example/sketch/example-sketch-front.svg
    view: front
    permission: own`,
    );
  expect(exported(one(pouch)).models[0]).toMatchObject({
    category: "pouch",
    subStyles: ["travel-pouch"],
    carryModes: [],
    builds: [{ capacityLitres: 0.5, weightGrams: 200, gramsPerLitre: 400 }],
    drawings: [{ view: "front" }],
  });
});

it("exports a fifth packed drawing only with ownership and a matching file", () => {
  const file = "drawings/example/sketch/example-sketch-packed.svg";
  const model = MODEL.replace("    permission: none", "    permission: own").replace(
    "  photos:",
    `  - file: ${file}
    view: packed
    permission: own
  photos:`,
  );
  const drawings = new Set([...DRAWINGS, "drawings/example/sketch/example-sketch-side.svg", file]);
  const views = (text: string, files = drawings) => exported(input({ drawings: files }, [text])).models[0]?.drawings;
  expect(views(model)).toHaveLength(5);
  expect(views(model)?.at(-1)).toEqual({ view: "packed", file });
  expect(views(model.replace("view: packed\n    permission: own", "view: packed\n    permission: none"))).toHaveLength(
    4,
  );
  drawings.delete(file);
  expect(() => views(model)).toThrow(`example-pack-30l: missing packed drawing ${file}`);
});

it("stops on a missing approved back when the record has no side of its own", () => {
  const back = "drawings/example/sketch/example-sketch-back.svg";
  const approved = MODEL.replace("    permission: none", "    permission: own");
  const sideless = approved.replace("view: side\n    permission: own", "view: side\n    permission: none");
  const files = new Set([...DRAWINGS, "drawings/example/sketch/example-sketch-side.svg"]);
  const views = (text: string) =>
    exported(input({ drawings: files }, [text])).models[0]?.drawings.map(({ view }) => view);
  expect(views(sideless)).toEqual(["front", "three-quarter", "back"]);
  files.delete(back);
  expect(() => views(sideless)).toThrow(`example-pack-30l: missing back drawing ${back}`);
  expect(views(approved)).toEqual(["front", "three-quarter", "side"]);
});

it("publishes owned, labelled open drawings in record order", () => {
  const file = "drawings/example/sketch/example-sketch-open.svg";
  const row = `  - file: ${file}
    kind: drawing
    view: open
    permission: own
`;
  const views = (extra: string, files = new Set([...DRAWINGS, file])) =>
    exported(input({ drawings: files }, [MODEL.replace("  photos:", `${extra}  photos:`)])).models[0]?.drawings;
  const valid = `${row}    label: Tech compartment\n`;
  expect(views(valid)?.at(-1)).toEqual({ file, view: "open", label: "Tech compartment" });
  expect(() => views(valid, DRAWINGS)).toThrow(/missing open/);
  const another = (n: number) => valid.replace("open.svg", `open-${n}.svg`).replace("Tech compartment", `Pocket ${n}`);
  const files = new Set([...DRAWINGS, file, ...[2, 3, 4].map((n) => file.replace("open.svg", `open-${n}.svg`))]);
  expect(
    views(another(2) + valid + another(3), files)
      ?.slice(-3)
      .map((d) => d.label),
  ).toEqual(["Pocket 2", "Tech compartment", "Pocket 3"]);
  const full = MODEL.replace("    permission: none", "    permission: own").replace(
    "  photos:",
    `${valid}${another(2)}${another(3)}  photos:`,
  );
  expect(
    exported(input({ drawings: new Set([...files, "drawings/example/sketch/example-sketch-side.svg"]) }, [full]))
      .models[0]?.drawings,
  ).toHaveLength(7);
  expect(() => views(valid + another(2).replace("Pocket 2", "Tech compartment"), files)).toThrow(/duplicate.*label/);
  expect(() => views(valid + valid.replace("Tech compartment", "Pocket"), files)).toThrow(/duplicate.*file/);
  expect(() => views(valid + another(3), files)).toThrow(/open-2/);
  expect(() => views(valid + another(2) + another(3) + another(4), files)).toThrow(/three/);
  expect(() => views(valid + another(2))).toThrow(/missing open/);
  for (const bad of [
    row,
    valid.replace("own", "none"),
    valid.replace("kind: drawing", "kind: photo"),
    valid.replace("    kind: drawing\n", ""),
    valid.replace("Tech compartment", "<bad>"),
    valid.replace("Tech compartment", "x".repeat(25)),
    valid.replace("view: open", "view: packed"),
    valid + row.replace("view: open", "view: packed"),
  ])
    expect(() => views(bad)).toThrow();
});

/** What both sizes of an expanding bag must have. */
const EVERY_VIEW = ["front", "side", "back", "three-quarter", "open"];
/** A second drawing set, every row with `mark` on it. */
const drawingSet = (code: string, mark: string, views = ["front", "side", "three-quarter"]) =>
  views
    .map((view) => {
      const file = `drawings/${code}/sketch/${code}-sketch-${view === "three-quarter" ? "iso" : view}.svg`;
      const label = view === "open" ? "    kind: drawing\n    label: Inside\n" : "";
      return `  - file: ${file}\n    view: ${view}\n    permission: own\n${label}    ${mark}\n`;
    })
    .join("");
const SET_FILES = new Set([
  ...DRAWINGS,
  ...["example", "heavy", "large"].flatMap((code) =>
    ["front", "side", "back", "iso", "open"].map((view) => `drawings/${code}/sketch/${code}-sketch-${view}.svg`),
  ),
]);

it("exports drawings that are true of some versions only", () => {
  // The example's refused back view, approved: with a second set, every drawing of the bag must be.
  const approved = MODEL.replace("    permission: none", "    permission: own");
  const drawings = (rows: string, model = approved) =>
    exported(input({ drawings: SET_FILES }, [model.replace("  photos:", `${rows}  photos:`)])).models[0]?.drawings;
  const heavy = "version: example-pack-30l-heavy";
  const shown = drawings(drawingSet("heavy", heavy));
  expect(shown?.map(({ version }) => version)).toEqual([
    ...Array.from({ length: 4 }, () => undefined),
    ...Array.from({ length: 3 }, () => "example-pack-30l-heavy"),
  ]);
  for (const [rows, reason] of [
    [drawingSet("heavy", "version: example-pack-30l-nylon"), /unknown build/],
    [drawingSet("heavy", heavy) + drawingSet("large", "version: example-pack-30l-light"), /at least one version/],
    [drawingSet("heavy", `${heavy}\n    expanded: true`), /not both/],
    [drawingSet("large", "expanded: true"), /given together/],
    [drawingSet("missing", heavy), /owned and on file/],
    [drawingSet("heavy", heavy).replace("permission: own", "permission: none"), /owned and on file/],
  ] as const)
    expect(() => drawings(rows)).toThrow(reason);
  expect(() => drawings(drawingSet("heavy", heavy), MODEL)).toThrow(/sketch-back\.svg must be owned and on file/);
});

it("exports the drawings of a bag's other states, each under its own caption, on a bag of one version", () => {
  const heavyFrom = MODEL.indexOf("- id: example-pack-30l-heavy");
  const nylonFrom = MODEL.indexOf("- id: example-pack-30l-nylon");
  const one = (MODEL.slice(0, heavyFrom) + MODEL.slice(nylonFrom))
    .replace(/^features:[\s\S]*/m, "")
    .replace("    permission: none", "    permission: own");
  const drawings = (rows: string, model = one) =>
    exported(input({ drawings: SET_FILES }, [model.replace("  photos:", `${rows}  photos:`)])).models[0]?.drawings;
  const large = drawingSet("large", "state: 46 L", ["three-quarter"]);
  const worn = drawingSet("heavy", "state: Backpack");
  expect(drawings(large + worn)?.flatMap(({ state, view }) => (state ? [[state, view]] : []))).toEqual([
    ["46 L", "three-quarter"],
    ["Backpack", "front"],
    ["Backpack", "side"],
    ["Backpack", "three-quarter"],
  ]);
  for (const [rows, reason] of [
    [drawingSet("large", "state: Backpack\n    expanded: true"), /not of a version or of the expanded bag too/],
    [drawingSet("large", "state: Backpack\n    version: example-pack-30l-light"), /not of a version/],
    [worn + drawingSet("large", "state: Backpack"), /has a view twice/],
    [drawingSet("missing", "state: Backpack"), /owned and on file/],
  ] as const)
    expect(() => drawings(rows), rows).toThrow(reason);
  const several = MODEL.replace("    permission: none", "    permission: own");
  expect(() => drawings(worn, several)).toThrow(/a bag with one version/);
  // Its page names the bag's usual set by its volume, and draws the states at the scale of its size.
  const unstated = one.replace("  volume_l: 30\n", "  volume_l: not_stated\n");
  const unsized = one
    .replace(/ {2}dims_cm:\n(?: {4}.*\n){3}/, "")
    .replace(/ {4}dims:\n(?: {6}.*\n)+/, "")
    .replace("weight_g, dims_cm", "weight_g");
  for (const model of [unstated, unsized]) {
    expect(model).not.toBe(one);
    expect(() => drawings("", model)).not.toThrow();
    expect(() => drawings(worn, model)).toThrow(/a drawing state needs the bag's volume and its size/);
  }
});

it.each([
  "Order EX-1042",
  "Example Person",
  "EX 1042 L",
  "46",
  "046 L",
  "0 L",
  "1042 L",
  "46 l",
  "46L",
  "BACKPACK",
  "backpack",
  "Backpack ",
  "",
])("refuses the drawing state %j, a volume or a listed word being the only ones, and does not repeat it", (caption) => {
  const build = () =>
    exported(
      input({ drawings: SET_FILES }, [
        MODEL.replace("  photos:", `${drawingSet("large", `state: ${JSON.stringify(caption)}`)}  photos:`),
      ]),
    );
  expect(build).toThrow(/drawings\.\d+\.state/);
  if (caption) expect(build).not.toThrow(caption);
});

it("exports the size a bag expands to only whole: its size, its check and its drawings, on a bag of one version", () => {
  const heavyFrom = MODEL.indexOf("- id: example-pack-30l-heavy");
  const nylonFrom = MODEL.indexOf("- id: example-pack-30l-nylon");
  const one = (MODEL.slice(0, heavyFrom) + MODEL.slice(nylonFrom)).replace(/^features:[\s\S]*/m, "");
  const own = (views = EVERY_VIEW) => drawingSet("example", "credit: own", views);
  const large = (views = EVERY_VIEW) => drawingSet("large", "expanded: true", views);
  const size = "  expands_to_l: 45\n  expands_to_dims_cm: {h: 60, w: 27.9, d: 20.5}\n";
  const check =
    "  - date: '2026-11-15'\n    source: maker-pack-30l-light\n    basis: page\n    fields: [expands_to_l, expands_to_dims_cm]\n";
  const model = (parts: { size?: string; check?: string; own?: string; rows?: string; text?: string }) => {
    const { text = one } = parts;
    const [head, tail] = [text.slice(0, text.indexOf("variants:")), text.slice(text.indexOf("variants:"))];
    return exported(
      input({ drawings: SET_FILES }, [
        head.replace(
          /^ {2}drawings:[\s\S]*(?=^ {2}photos:)/m,
          `  drawings:\n${parts.own ?? own()}${parts.rows ?? large()}`,
        ) +
          tail
            .replace("  volume_l: 30\n", `  volume_l: 30\n${parts.size ?? size}`)
            .replace("  checks:\n", `  checks:\n${parts.check ?? check}`),
      ]),
    ).models[0];
  };
  const source = expect.objectContaining({ checked: "2026-11-15" });
  expect(model({})?.builds[0]).toMatchObject({
    capacityLitres: 30,
    gramsPerLitre: 27.1,
    dimensionsMm: { height: 457, width: 279, depth: 127 },
    expandsTo: {
      litres: 45,
      source,
      size: {
        mm: { height: 600, width: 279, depth: 205 },
        inches: { height: 23.6, width: 11, depth: 8.1, converted: true },
        source,
      },
    },
  });
  expect(model({})?.drawings.filter(({ expanded }) => expanded)).toHaveLength(5);
  const printed = `${size}  expands_to_dims_in: {h: 23.5, w: 11, d: 8}\n`;
  expect(model({ size: printed })?.builds[0]?.expandsTo?.size?.inches).toEqual({
    height: 23.5,
    width: 11,
    depth: 8,
    converted: false,
  });
  for (const [parts, reason] of [
    [{ rows: "" }, /given together/],
    [{ size: "  expands_to_l: 45\n" }, /given together/],
    [{ check: "" }, /a check of its own/],
    [{ size: size.replace("  expands_to_l: 45\n", "") }, /needs dims_cm, expands_to_l/],
    [{ size: printed.replace("23.5", "33.5") }, /far from/],
    [{ rows: large(["front", "side"]) }, /same views/],
    [{ text: MODEL }, /one version/],
  ] as const)
    expect(() => model(parts)).toThrow(reason);
  for (const lost of EVERY_VIEW) {
    const rest = EVERY_VIEW.filter((view) => view !== lost);
    // The same view missing from both sizes, then from one of them.
    for (const parts of [{ own: own(rest), rows: large(rest) }, { own: own(rest) }, { rows: large(rest) }])
      expect(() => model(parts), lost).toThrow(
        /needs the same views|needs its (front|side|back|three-quarter|open) view/,
      );
  }
});

const errorOf = (run: () => unknown): string => {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
};

describe("version names and origin", () => {
  it.each([
    ["  short_name: Light\n", ""],
    ["  short_name: Light\n", '  short_name: "   "\n'],
    ["  short_name: Light\n", "  short_name: heavy\n"],
    ["  short_name: nylon\n", ""],
  ])("rejects missing, empty and repeated names", (from, to) => {
    expect(errorOf(() => exported(one(MODEL.replace(from, to))))).toMatch(/short_name/);
  });

  it("accepts an unnamed comparison version when it has no weight to compare", () => {
    const unweighed = MODEL.replace("  short_name: nylon\n", "").replace("  weight_g: 1500\n", "");
    const { models } = exported(one(unweighed));
    expect(models[0]?.builds.flatMap((build) => build.otherBuilds.map((other) => other.slug))).toEqual([
      "example-pack-30l-heavy",
      "example-pack-30l-light",
    ]);
  });

  it("rejects listed versions with different countries", () => {
    const different = MODEL.replace(
      "  short_name: Heavy\n  made_in: Testland\n",
      "  short_name: Heavy\n  made_in: Otherland\n",
    );
    expect(errorOf(() => exported(one(different)))).toMatch(/made_in/);
  });

  it.each(["", "  made_in: null\n"])("exports one unknown country beside a known one (%j)", (unknown) => {
    const mixed = MODEL.replace("  short_name: Heavy\n  made_in: Testland\n", `  short_name: Heavy\n${unknown}`);
    const countries = exported(one(mixed)).models[0]?.builds.map((build) => build.madeIn?.country ?? null);
    expect(countries).toEqual(["Testland", null]);
  });

  it("accepts missing and null countries together when all listed versions have unknown origin", () => {
    const unknown = MODEL.replace("  made_in: Testland\n", "").replace("  made_in: Testland\n", "  made_in: null\n");
    expect(exported(one(unknown)).models[0]?.builds.map((build) => build.madeIn)).toEqual([null, null]);
  });
});

describe("publicExportFrom: a model and its builds", () => {
  it("keeps a statement on just its named public version", () => {
    const data = exported(
      one(
        MODEL.replace(
          "example-pack-30l-light, example-pack-30l-heavy, example-pack-30l-nylon]",
          "example-pack-30l-light]",
        ),
      ),
    );
    for (const group of [data.models, data.listing]) {
      expect(group[0]?.makerSays.map((line) => line.appliesTo)).toEqual([["example-pack-30l-light"]]);
    }
  });

  it("omits statements from listings that exclude their only version", () => {
    const data = exported(
      one(
        MODEL.replace("shell: [test-200b, test-400a]", "shell: [test-nylon]").replace(
          "example-pack-30l-light, example-pack-30l-heavy, example-pack-30l-nylon]",
          "example-pack-30l-heavy]",
        ),
      ),
    );
    expect(data.models[0]?.makerSays[0]?.appliesTo).toEqual(["example-pack-30l-heavy"]);
    expect(data.listing[0]?.makerSays).toEqual([]);
  });

  it("exports a valid model in the expected shape", () => {
    const [model] = exported().models;
    expect(model).toEqual({
      slug: "example-pack-30l",
      name: "Example Pack 30L",
      brand: "Example Maker",
      category: "backpack",
      carryModes: ["backpack_straps", "hand"],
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
          appliesTo: ["example-pack-30l-light", "example-pack-30l-heavy"],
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
          shortName: "Light",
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
          rank: null,
          otherBuilds: [
            {
              slug: "example-pack-30l-heavy",
              name: "Example Pack 30L Heavy",
              shortName: "Heavy",
              weightGrams: 1234,
              differenceGrams: -422,
              converted: true,
              imperialWeight: { pounds: 2.72, asPrinted: null, converted: false },
              comparisonOnly: false,
            },
            {
              slug: "example-pack-30l-nylon",
              name: "Example Pack 30L Nylon",
              shortName: "nylon",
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
          shortName: "Heavy",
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
          madeIn: {
            country: "Testland",
            source: { name: "Example Maker", title: "About us", url: "https://maker.example/about" },
            checked: "2026-11-17",
          },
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
          rank: null,
          otherBuilds: [
            {
              slug: "example-pack-30l-light",
              name: "Example Pack 30L Light",
              shortName: "Light",
              weightGrams: 812,
              differenceGrams: 422,
              converted: false,
              imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
              comparisonOnly: false,
            },
            {
              slug: "example-pack-30l-nylon",
              name: "Example Pack 30L Nylon",
              shortName: "nylon",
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

  it("names the maker of a shell fabric only when it is the bag's own, never the record's words", () => {
    const shell = (maker: string, model = MODEL) => {
      const materials = MATERIALS.replace("  name: TEST 400A\n", `  name: TEST 400A\n  maker: ${maker}\n`);
      const catalogue = exported({ ...one(model), materials });
      expect(publicCatalogueSchema.parse(catalogue)).toEqual(catalogue);
      return catalogue.models[0]?.builds[0];
    };
    const own = { style: "TEST 400A", family: "TEST A", maker: "Example Maker" };
    for (const maker of ["Example Maker", "Example Maker; mill not stated", "Example Maker brand; mill not stated"]) {
      expect(shell(maker)?.shellFabrics, maker).toEqual([own]);
    }
    for (const maker of ["Mill not stated", "Example Mill", "Example Maker Mills", "Second Maker"]) {
      expect(shell(maker)?.shellFabrics, maker).toEqual([{ style: "TEST 400A", family: "TEST A" }]);
    }
    const collab = MODEL.replace("  brand: example-maker\n", "  brand: example-maker\n  collab: third-maker\n");
    expect(shell("Third Maker", collab)?.shellFabrics).toEqual([{ ...own, maker: "Third Maker" }]);
    const second = MODEL.replace("    shell: [test-400a]\n", "    shell: [test-200b]\n    secondary: [test-400a]\n");
    expect(shell("Example Maker", second)?.secondaryFabrics).toEqual([{ style: "TEST 400A", family: "TEST A" }]);
  });

  it("exports a second listed fabric in the shell's form, on its build only, leaving the fabric class to the shell", () => {
    const withSecond = MODEL.replace(
      "    shell: [test-400a]\n",
      "    shell: [test-400a]\n    secondary: [test-nylon]\n",
    );
    const catalogue = exported(one(withSecond));
    const [light, heavy] = catalogue.models[0]?.builds ?? [];
    expect(light?.secondaryFabrics).toEqual([{ style: "Test nylon 500D", family: "nylon" }]);
    expect(light?.fabric).toBe("uhmwpe");
    expect(heavy && "secondaryFabrics" in heavy).toBe(false);
    expect(publicCatalogueSchema.parse(catalogue)).toEqual(catalogue);
  });

  it("exports every fabric a build is listed under, and nothing more on a build in one", () => {
    const both = MODEL.replace(
      "    shell: [test-400a]\n",
      "    shell: [test-400a, test-nylon]\n    listed_as: [uhmwpe, nylon]\n",
    );
    const catalogue = exported(one(both));
    const [light, heavy] = catalogue.models[0]?.builds ?? [];
    expect([light?.fabric, light?.alsoFabrics]).toEqual(["uhmwpe", ["nylon"]]);
    expect(heavy && "alsoFabrics" in heavy).toBe(false);
    expect(publicCatalogueSchema.parse(catalogue)).toEqual(catalogue);
  });

  it("refuses a second listed fabric named twice", () => {
    const twice = MODEL.replace(
      "    shell: [test-400a]\n",
      "    shell: [test-400a]\n    secondary: [test-nylon, test-nylon]\n",
    );
    expect(() => exported(one(twice))).toThrow(/model-0\.yaml: variants\.0\.fabric\.secondary/);
  });

  it("exports a base fabric in the shell's form, on its build only, leaving the fabric class to the shell", () => {
    const withBase = MODEL.replace(
      "    shell: [test-400a]\n",
      "    shell: [test-400a]\n    base_material: test-nylon\n",
    );
    const catalogue = exported(one(withBase));
    const [light, heavy] = catalogue.models[0]?.builds ?? [];
    expect(light?.baseFabric).toEqual({ style: "Test nylon 500D", family: "nylon" });
    expect(light?.fabric).toBe("uhmwpe");
    expect(heavy && "baseFabric" in heavy).toBe(false);
    expect(publicCatalogueSchema.parse(catalogue)).toEqual(catalogue);
  });

  it("refuses a base fabric that materials.yaml does not list", () => {
    const missing = MODEL.replace(
      "    shell: [test-400a]\n",
      "    shell: [test-400a]\n    base_material: test-missing\n",
    );
    expect(() => exported(one(missing))).toThrow(
      /model-0\.yaml: build example-pack-30l-light: material \(a key of 12 characters\) has no family/,
    );
  });

  it("keeps the comparison build off the model's builds and the listing", () => {
    const { models, listing } = exported();
    const slugs = (list: typeof models) => list.flatMap((m) => m.builds.map((b) => b.slug));
    expect(slugs(models)).not.toContain("example-pack-30l-nylon");
    expect(slugs(listing)).not.toContain("example-pack-30l-nylon");
  });

  it("reads a whole-millimetre dimension from centimetres to one decimal", () => {
    const taller = MODEL.replace("h: 45.7", "h: 47.5")
      .replace("cm: [45.7, 27.9, 12.7]", "cm: [47.5, 27.9, 12.7]")
      .replace("in: [18, 11, 5]", "in: [18.7, 11, 5]");
    const [model] = exported(one(taller)).models;
    expect(model?.builds[0]?.dimensionsMm).toEqual({ height: 475, width: 279, depth: 127 });
  });

  it("never takes made-in or the spec source from the owner's own bag", () => {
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
      "a malformed currency before exchange-rate lookup",
      MODEL.replace("currency: USD", "currency: CJ-CANARY-currency"),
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
      "a maker statement covering only a comparison version",
      MODEL.replace(
        "example-pack-30l-light, example-pack-30l-heavy, example-pack-30l-nylon]",
        "example-pack-30l-nylon]",
      ),
      /model-0\.yaml.*maker statement example-feat-1.*no public build/,
    ],
    [
      "a maker statement naming an unknown build",
      MODEL.replace(
        "applies_to: [example-pack-30l-light, example-pack-30l-heavy, example-pack-30l-nylon]",
        "applies_to: [example-pack-30l-light, missing-build]",
      ),
      /model-0\.yaml.*maker statement example-feat-1.*missing-build/,
    ],
  ])("stops on %s", (_name, text, pattern) => {
    expect(errorOf(() => exported(one(text)))).toMatch(pattern);
  });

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
    expect(message).not.toMatch(/example-maker|example-review|example-video/);
  });
});

const CONVERTED_DIMS_FROM =
  "        cm: [45.7, 27.9, 12.7]\n        from: converted\n      imperial:\n        in: [18, 11, 5]\n        from: maker";
const CONVERTED_WEIGHT_FROM =
  "        g: 1234\n        from: converted\n      imperial:\n        lb: 2.72\n        from: maker";
const CONVERTED_WEIGHT_TO = (pounds: string) =>
  `        g: 1234\n        from: maker\n      imperial:\n        lb: ${pounds}\n        from: converted`;
const CONVERTED_DIMS_TO = (inches: string) =>
  `        cm: [45.7, 27.9, 12.7]\n        from: maker\n      imperial:\n        in: ${inches}\n        from: converted`;

describe("publicExportFrom: imperial figures (docs/units.md, rules 1 and 2)", () => {
  const light = (value: PublicInput = input()) =>
    exported(value).models[0]?.builds.find((b) => b.slug === "example-pack-30l-light");

  it("accepts converted inches to one decimal, as the rounding table gives ours", () => {
    expect(MODEL).toContain(CONVERTED_DIMS_FROM);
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

  it("accepts converted pounds that are the grams to two decimals", () => {
    const heavy = (value: PublicInput) =>
      exported(value).models[0]?.builds.find((b) => b.slug === "example-pack-30l-heavy");
    expect(MODEL).toContain(CONVERTED_WEIGHT_FROM);
    expect(heavy(input({}, [MODEL.replace(CONVERTED_WEIGHT_FROM, CONVERTED_WEIGHT_TO("2.72")), SECOND]))).toMatchObject(
      { imperialWeight: { pounds: 2.72, asPrinted: null, converted: true } },
    );
  });

  describe("a weight from another source", () => {
    const FROM = "        lb: 2.72\n        from: maker";
    const CHECK = "  - date: '2026-11-15'\n    source: maker-pack-30l-heavy\n    basis: page\n    fields: [weight_g]\n";
    const REVIEW = CHECK.replace("maker-pack-30l-heavy", "example-review").replace("11-15", "11-16");
    const other = (model: string, checks = REVIEW) =>
      model.replace(FROM, FROM.replace("maker", "other-source")).replace(CHECK, checks);

    it("says so on the build and beside its other versions, and leaves the maker's figures unmarked", () => {
      expect(MODEL).toContain(FROM);
      expect(MODEL).toContain(CHECK);
      const builds = exported(input({}, [other(MODEL), SECOND])).models[0]?.builds;
      const heavy = builds?.find((b) => b.slug === "example-pack-30l-heavy");
      const lighter = builds?.find((b) => b.slug === "example-pack-30l-light");
      expect(heavy).toMatchObject({ weightFrom: "other-source", converted: { weight: true } });
      expect(heavy?.weightSource?.name).toBe("Example Reviews");
      expect(lighter).not.toHaveProperty("weightFrom");
      expect(lighter?.otherBuilds.find((b) => b.slug === heavy?.slug)?.weightFrom).toBe("other-source");
    });

    it("credits a review newer than an older check of the maker's page", () => {
      const builds = exported(input({}, [other(MODEL, CHECK + REVIEW), SECOND])).models[0]?.builds;
      expect(builds?.find((b) => b.slug === "example-pack-30l-heavy")?.weightSource?.name).toBe("Example Reviews");
    });

    it.each([
      ["no public check", ""],
      ["the maker's page as its newest check", REVIEW.replace("11-16", "11-14") + CHECK],
    ])("stops on %s, naming the bag and version", (_name, checks) => {
      expect(() => exported(input({}, [other(MODEL, checks), SECOND]))).toThrow(
        /model-0\.yaml: build example-pack-30l-heavy: weight_g is from another source, but the check it is credited to is missing or the maker's/,
      );
    });

    it("stops on a comparison-only version, naming it", () => {
      const NYLON = "  weight_g: 1500\n";
      expect(MODEL.split(NYLON)).toHaveLength(2);
      const marked = `${NYLON}  units:\n    weight:\n      metric:\n        from: other-source\n      imperial:\n        lb: 3.31\n        from: converted\n`;
      expect(() => exported(input({}, [MODEL.replace(NYLON, marked), SECOND]))).toThrow(
        /model-0\.yaml: build example-pack-30l-nylon: a comparison-only version cannot take its weight from another source/,
      );
    });

    it.each([
      [
        "one weight from both the maker and another source",
        MODEL.replace(CHECK, REVIEW).replace(
          `converted\n      imperial:\n${FROM}`,
          `other-source\n      imperial:\n${FROM}`,
        ),
        /example-pack-30l-heavy.*units\.weight mixes the maker's figure with another source's/,
      ],
      [
        "a size from another source",
        MODEL.replace("in: [18, 11, 5]\n        from: maker", "in: [18, 11, 5]\n        from: other-source"),
        /units\.dims\.imperial\.from/,
      ],
    ])("stops on %s", (_name, model, pattern) => {
      expect(() => exported(input({}, [model, SECOND]))).toThrow(pattern);
    });
  });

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

  it("checks a maker's grams against its printed ounces, not the pounds rounded off them", () => {
    const at = (grams: number) =>
      MODEL.replace("  weight_g: 812\n", `  weight_g: ${grams}\n`).replace(
        "        g: 812\n        from: maker\n      imperial:\n        lb: 1.79\n        shown: 28.6 oz\n",
        `        g: ${grams}\n        from: maker\n      imperial:\n        lb: 1.71\n        shown: 27.4 oz\n`,
      );
    expect(MODEL).toContain("  weight_g: 812\n");
    expect(light(input({}, [at(747), SECOND]))?.imperialWeight).toEqual({
      pounds: 1.71,
      asPrinted: "27.4 oz",
      converted: false,
    });
    expect(errorOf(() => light(input({}, [at(746), SECOND])))).toMatch(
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
    expect(another?.imperialWeight).toEqual({ pounds: 2.72, asPrinted: null, converted: true });
    const noInches = MODEL.replace(
      "    dims:\n      metric:\n        cm: [45.7, 27.9, 12.7]\n        from: converted\n      imperial:\n        in: [18, 11, 5]\n        from: maker\n",
      "",
    );
    expect(light(input({}, [noInches, SECOND]))?.dimensionsInches).toEqual({
      height: 18,
      width: 11,
      depth: 5,
      converted: true,
    });
  });

  it.each<[string, [number, number, number], [number, number, number], boolean]>([
    ["whole centimetres under 1 cm away", [25, 14, 7], [10, 5.5, 2.5], true],
    ["whole centimetres 0.99 cm away", [25, 14, 7], [10, 5.5, 2.366], true],
    ["whole centimetres 1.01 cm away", [25, 14, 7], [10, 5.5, 2.358], false],
    ["centimetres with a decimal over 4% away", [25, 14, 6.9], [10, 5.5, 2.5], false],
    ["a depth in whole centimetres beside a side that is not", [25.4, 14, 7], [10, 5.5, 2.5], true],
    ["a height in whole centimetres beside a depth that is not", [12, 33, 7.5], [5, 13, 3], true],
    ["a side in half centimetres over 4% away beside whole ones", [25, 14, 7.5], [10, 5.5, 2.8], false],
    ["a long side over 1 cm away but within 4%", [50, 30, 15], [19.2, 11.8, 5.9], true],
  ])("holds two printed sizes to the limit: %s", (_, cm, inches, accepted) => {
    const [h, w, d] = cm;
    const model = MODEL.replace(
      "    h: 45.7\n    w: 27.9\n    d: 12.7\n",
      `    h: ${h}\n    w: ${w}\n    d: ${d}\n`,
    ).replace(
      "cm: [45.7, 27.9, 12.7]\n        from: converted\n      imperial:\n        in: [18, 11, 5]",
      `cm: [${cm.join(", ")}]\n        from: maker\n      imperial:\n        in: [${inches.join(", ")}]`,
    );
    const build = () => light(input({}, [model, SECOND]))?.dimensionsInches;
    if (accepted) expect(build()).toEqual({ height: inches[0], width: inches[1], depth: inches[2], converted: false });
    else expect(build).toThrow(/example-pack-30l-light.*units\.dims\.imperial\.in is far from dims_cm/);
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

  it("marks a maker statement none of whose sources is the maker's own page", () => {
    const cited = (sources: string) =>
      exported(one(MODEL.replace("sources: [maker-pack-30l-light, example-launch]", `sources: [${sources}]`))).models[0]
        ?.makerSays[0];
    expect(cited("example-review")?.notMaker).toBe(true);
    expect(cited("maker-pack-30l-light, example-review")).not.toHaveProperty("notMaker");
  });

  it("leaves out each ownership sentence and reports where it was", () => {
    const withheld: Withheld[] = [];
    const catalogue = publicExportFrom(input(), (w) => withheld.push(w));
    const text = JSON.stringify(catalogue);
    expect(text).not.toMatch(/I own|my own bag|my own Example|they're marked/);
    expect(catalogue.section.intro.scope).toBe("Example packs with a test shell.");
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
    expect(gramsPerLitre(812, 22)).toBe(36.9);
    expect(gramsPerLitre(1000, 20.5)).toBe(48.8);
    expect(gramsPerLitre(1000, 34)).toBe(29.4);
    expect(gramsPerLitre(520, 22)).toBe(23.6);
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

describe("packed figures", () => {
  const figures = `  packed:
    dims_cm: {h: 16.5, w: 22.5, d: 6.5}
    dims_in: {h: 6.5, w: 8.9, d: 2.6}
    weight_with_cord_g: 470
  shoulder_strap: {cm: [74, 140], in: [29.1, 55.1]}
  waist_fit: {cm: [68, 105], in: [27, 41.5]}
`;
  const fields = ["packed.dims_cm", "packed.weight_with_cord_g", "shoulder_strap", "waist_fit"];
  const record = (values: string, checked = fields) =>
    withChecks(`  - date: '2026-12-15'
    source: example-campaign
    basis: page
    fields: [${checked.join(", ")}]
`).replace("  weight_g: 812", `${values}  weight_g: 812`);

  it("keeps both printed sizes and lengths, converts only packed pounds and leaves the ordinary figures alone", () => {
    const build = lightOf(record(figures));
    const source = { name: "Example Maker", checked: "2026-12-15", url: "https://maker.example.com/campaign" };
    expect(build).toEqual({
      ...lightOf(MODEL),
      packedSize: {
        mm: { height: 165, width: 225, depth: 65 },
        inches: { height: 6.5, width: 8.9, depth: 2.6 },
        source,
      },
      packedWeight: { grams: 470, pounds: 1.04, converted: true, source },
      shoulderStrap: { minMm: 740, maxMm: 1400, minInches: 29.1, maxInches: 55.1, source },
      waistFit: { minMm: 680, maxMm: 1050, minInches: 27, maxInches: 41.5, source },
    });
  });

  it.each([
    ["{h: 15, w: 21, d: 6}", "{h: 5.9, w: 8.3, d: 2.4}"],
    ["{h: 15, w: 18, d: 6.5}", "{h: 5.9, w: 7.1, d: 2.6}"],
    ["{h: 22, w: 30, d: 10}", "{h: 8.75, w: 11.75, d: 4}"],
  ])("accepts the printed packed size %s without a weight", (cm, inches) => {
    const build = lightOf(record(`  packed: {dims_cm: ${cm}, dims_in: ${inches}}\n`, ["packed.dims_cm"]));
    expect(build?.packedSize).toBeDefined();
    expect(build?.packedWeight).toBeUndefined();
  });

  it("accepts a packed weight alone", () => {
    const build = lightOf(record("  packed: {weight_with_cord_g: 499}\n", ["packed.weight_with_cord_g"]));
    expect(build?.packedWeight?.pounds).toBe(1.1);
    expect(build?.packedSize).toBeUndefined();
  });

  it.each([
    ["packed.dims_cm", "packedSize"],
    ["packed.weight_with_cord_g", "packedWeight"],
    ["shoulder_strap", "shoulderStrap"],
    ["waist_fit", "waistFit"],
  ])("withholds and reports only %s when its only check is private", (field, key) => {
    const text = record(
      figures,
      fields.filter((f) => f !== field),
    ).replace("[made_in, opening]", `[made_in, opening, ${field}]`);
    const withheld: Withheld[] = [];
    const build = publicExportFrom(one(text), (w) => withheld.push(w)).models[0]?.builds[0];
    const expected = { ...lightOf(record(figures)) };
    Reflect.deleteProperty(expected, key);
    expect(build).toStrictEqual(expected);
    expect(withheld).toContainEqual({
      file: "data/bags/x/model-0.yaml",
      field: `variants[example-pack-30l-light].${field}`,
      reason: "no-source",
    });
  });

  it.each([
    ["    dims_in: {h: 6.5, w: 8.9, d: 2.6}\n", ""],
    ["d: 2.6", "d: 2.8"],
    ["h: 16.5", "h: 0"],
    ["h: 16.5", "h: 16.51"],
    ["74, 140", "0, 140"],
    ["470", "0"],
    ["470", "470.5"],
    [", in: [29.1, 55.1]", ""],
    ["55.1", "52.1"],
    ["cm: [74, 140], in: [29.1, 55.1]", "cm: [140, 74], in: [55.1, 29.1]"],
    [", in: [27, 41.5]", ""],
    ["41.5", "45.5"],
    ["cm: [68, 105], in: [27, 41.5]", "cm: [105, 68], in: [41.5, 27]"],
  ])("rejects bad packed figures even without a public check (%s)", (from, to) => {
    expect(() => lightOf(record(figures.replace(from, to), ["weight_g"]))).toThrow(/packed|shoulder_strap|waist_fit/);
  });
});

describe("a volume the maker does not state", () => {
  const unstated = (text = MODEL) =>
    text.replace("  volume_l: 30\n  weight_g: 812", "  volume_l: not_stated\n  weight_g: 812");

  it("is exported as no volume and no weight per litre, beside a version that has both", () => {
    const [light, heavy] = exported(one(unstated())).models[0]?.builds ?? [];
    expect(light).toMatchObject({ weightGrams: 812, capacityLitres: null, gramsPerLitre: null });
    expect(heavy).toMatchObject({ capacityLitres: 30, gramsPerLitre: 41.1 });
  });

  it.each([
    ["no check of it", (text: string) => text.replace("price, volume_l, weight_g", "price, weight_g")],
    [
      "a check of a page that is not the maker's",
      (text: string) =>
        text.replace(
          FIRST_CHECK,
          FIRST_CHECK.replace("volume_l, ", "") +
            "  - date: '2026-11-13'\n    source: unused-review\n    basis: page\n    fields: [volume_l]\n",
        ),
    ],
    [
      "a newer reading of the owner's bag",
      (text: string) =>
        text.replace(
          FIRST_CHECK,
          `${FIRST_CHECK}  - date: '2026-11-14'\n    source: own-bag\n    basis: own\n    fields: [volume_l]\n`,
        ),
    ],
  ])("stops the export with %s", (_, change) => {
    const text = change(unstated());
    expect(text).not.toBe(unstated());
    expect(() => exported(one(text))).toThrow(
      "build example-pack-30l-light: volume_l: not_stated needs a check of the maker's page as its newest",
    );
  });

  it("cannot expand", () => {
    const text = unstated().replace("  volume_l: not_stated\n", "  volume_l: not_stated\n  expands_to_l: 40\n");
    expect(() => exported(one(text))).toThrow("expands_to_l must be larger than volume_l");
  });
});

describe("a volume that is our estimate", () => {
  const FIGURE = /^ {2}volume_l: 30$/gm;
  // Every version reads the maker's page for its volume; the shared record checks only one of them for it.
  const estimated = (text = MODEL) =>
    text
      .replace(FIGURE, "  volume_l: {estimate: 1.7}")
      .replace("    fields: [weight_g]\n", "    fields: [volume_l, weight_g]\n");
  const builds = (text: string) => exported(one(text)).models[0]?.builds ?? [];

  it("is exported as an estimate, credited to nobody and with no weight per litre", () => {
    expect(builds(estimated()).length).toBeGreaterThan(1);
    for (const build of builds(estimated())) {
      expect(build).toMatchObject({ capacityLitres: 1.7, capacityEstimated: true, gramsPerLitre: null });
      expect(build).not.toHaveProperty("capacitySource");
    }
    for (const build of builds(MODEL)) expect(build).not.toHaveProperty("capacityEstimated");
  });

  it("stays an estimate, still uncredited, after a later check of the maker's page", () => {
    const extra = "  - date: '2026-12-20'\n    source: example-pack\n    basis: page\n    fields: [volume_l]\n";
    const source = /source: (\S+)/.exec(MODEL.slice(MODEL.indexOf("checks:")))?.[1] ?? "";
    const light = builds(estimated(withChecks(extra.replace("example-pack", source))))[0];
    expect(light).toMatchObject({ capacityEstimated: true });
    expect(light).not.toHaveProperty("capacitySource");
  });

  it.each([
    [
      "one version of two",
      (text: string) => text.replace(/^ {2}volume_l: 30$/m, "  volume_l: {estimate: 1.7}"),
      "estimate every version or none",
    ],
    [
      "two different estimates",
      (text: string) => estimated(text).replace("{estimate: 1.7}", "{estimate: 1.8}"),
      "volume_l: every version needs the same estimate",
    ],
    ["a bare word", (text: string) => text.replace(FIGURE, "  volume_l: estimate"), "volume_l"],
    ["no litres", (text: string) => text.replace(FIGURE, "  volume_l: {estimate: 0}"), "volume_l"],
    [
      "no litres on a comparison-only row",
      (text: string) => estimated(text).replace(/(record: comparison[\s\S]*?volume_l: \{estimate: )1\.7/, "$10"),
      "volume_l",
    ],
    ["another key", (text: string) => text.replace(FIGURE, "  volume_l: {estimate: 1.7, from: maker}"), "volume_l"],
    [
      "no check",
      (text: string) => estimated(text).replace("price, volume_l, weight_g", "price, weight_g"),
      "build example-pack-30l-light: volume_l: an estimate needs a check of the maker's page",
    ],
    [
      "a review as its check",
      (text: string) =>
        estimated(text).replace(
          FIRST_CHECK,
          `${FIRST_CHECK}  - date: '2026-12-15'\n    source: unused-review\n    basis: page\n    fields: [volume_l]\n`,
        ),
      "build example-pack-30l-light: volume_l: an estimate needs a check of the maker's page",
    ],
  ])("stops the export with %s", (_, change, message) => {
    const changed = change(MODEL);
    expect(changed).not.toBe(MODEL);
    expect(() => exported(one(changed))).toThrow(message);
  });

  const rank = { position: 1, of: 2, line: "Lightest" };
  it.each<[string, Partial<PublicBuild>]>([
    [
      "a volume credited to the maker",
      { capacitySource: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-11-13" } },
    ],
    ["a weight per litre", { gramsPerLitre: 105.9 }],
    ["a rank by weight per litre", { rank: { weight: rank, gramsPerLitre: rank } }],
    ["no volume", { capacityLitres: null }],
  ])("is refused in the public data with %s", (_, patch) => {
    const [build] = builds(estimated());
    if (!build) throw new Error("no build");
    expect(() => checkEstimate(build)).not.toThrow();
    const changed = { ...build, ...patch };
    expect(() => checkEstimate(changed)).toThrow(`build ${build.slug}: capacityEstimated`);
    const { capacityEstimated: _mark, ...published } = changed;
    expect(() => checkEstimate(published)).not.toThrow();
  });
});

describe("a volume from someone other than the maker", () => {
  const checkedAt = (source: string, date: string) =>
    lightOf(withChecks(`  - date: '${date}'\n    source: ${source}\n    basis: page\n    fields: [volume_l]\n`));

  it("names the review it was read in, as the weight does", () => {
    expect(checkedAt("unused-review", "2026-12-15")).toMatchObject({
      capacityLitres: 30,
      capacitySource: { name: "Uncited Reviews", url: "https://reviews.example/not-cited", checked: "2026-12-15" },
    });
  });

  it("names nobody when the newest check read the maker's own page", () => {
    expect(lightOf(MODEL)).not.toHaveProperty("capacitySource");
    expect(checkedAt("unused-review", "2026-01-01")).not.toHaveProperty("capacitySource");
  });
});

describe("compresses_to_l", () => {
  const record = (litres: string, field = "compresses_to_l") =>
    withChecks(
      `  - date: '2026-12-15'\n    source: example-campaign\n    basis: page\n    fields: [${field}]\n`,
    ).replace("  weight_g: 812", `  compresses_to_l: ${litres}\n  weight_g: 812`);

  it("exports the smaller size with its own source and changes no other figure", () => {
    expect(lightOf(record("24.5"))).toEqual({
      ...lightOf(MODEL),
      compressesTo: {
        litres: 24.5,
        source: { name: "Example Maker", checked: "2026-12-15", url: "https://maker.example.com/campaign" },
      },
    });
  });

  it("is withheld and reported when no public check covers it", () => {
    const withheld: Withheld[] = [];
    const build = publicExportFrom(one(record("24", "weight_g")), (w) => withheld.push(w)).models[0]?.builds[0];
    expect(build).not.toHaveProperty("compressesTo");
    expect(withheld).toContainEqual({
      file: "data/bags/x/model-0.yaml",
      field: "variants[example-pack-30l-light].compresses_to_l",
      reason: "no-source",
    });
  });

  it.each(["30", "40"])("is refused when it is not smaller than volume_l (%s), checked or not", (litres) => {
    for (const field of ["compresses_to_l", "weight_g"])
      expect(() => lightOf(record(litres, field))).toThrow(/compresses_to_l must be smaller than volume_l/);
  });

  it.each(["0", "-24", "'24'"])("is refused when it is not a positive number (%s)", (litres) => {
    expect(() => lightOf(record(litres))).toThrow(/compresses_to_l/);
  });

  it("is refused beside a volume the maker does not state", () => {
    const text = MODEL.replace("  volume_l: 30\n  weight_g: 1500\n", "  compresses_to_l: 24\n  weight_g: 1500\n");
    expect(text).not.toBe(MODEL);
    expect(() => lightOf(text)).toThrow("compresses_to_l must be smaller than volume_l");
  });
});

describe("expands_to_l", () => {
  const record = (litres: string, field = "expands_to_l") =>
    withChecks(
      `  - date: '2026-12-15'\n    source: example-campaign\n    basis: page\n    fields: [${field}]\n`,
    ).replace("  weight_g: 812", `  expands_to_l: ${litres}\n  weight_g: 812`);

  it("exports the larger size with its own source and changes no other figure", () => {
    expect(lightOf(record("40.5"))).toEqual({
      ...lightOf(MODEL),
      expandsTo: {
        litres: 40.5,
        source: { name: "Example Maker", checked: "2026-12-15", url: "https://maker.example.com/campaign" },
      },
    });
  });

  it("is withheld and reported when no public check covers it", () => {
    const withheld: Withheld[] = [];
    const build = publicExportFrom(one(record("40", "weight_g")), (w) => withheld.push(w)).models[0]?.builds[0];
    expect(build).not.toHaveProperty("expandsTo");
    expect(withheld).toContainEqual({
      file: "data/bags/x/model-0.yaml",
      field: "variants[example-pack-30l-light].expands_to_l",
      reason: "no-source",
    });
  });

  it.each(["30", "29.9"])("is refused when it is not larger than volume_l (%s), checked or not", (litres) => {
    for (const field of ["expands_to_l", "weight_g"])
      expect(() => lightOf(record(litres, field))).toThrow(/expands_to_l must be larger than volume_l/);
  });

  it.each(["0", "-40", "'40'"])("is refused when it is not a positive number (%s)", (litres) => {
    expect(() => lightOf(record(litres))).toThrow(/expands_to_l/);
  });

  it.each([
    ["equal to volume_l", "  volume_l: 30\n  expands_to_l: 30\n"],
    ["smaller than volume_l", "  volume_l: 30\n  expands_to_l: 29\n"],
    ["without volume_l", "  expands_to_l: 40\n"],
    ["with an empty volume_l", "  volume_l:\n  expands_to_l: 40\n"],
    ["with a negative volume_l", "  volume_l: -1\n  expands_to_l: 40\n"],
  ])("is refused on a comparison-only record when it is %s", (_, figures) => {
    const text = MODEL.replace("  volume_l: 30\n  weight_g: 1500\n", `${figures}  weight_g: 1500\n`);
    expect(text).not.toBe(MODEL);
    expect(() => lightOf(text)).toThrow(
      "data/bags/x/model-0.yaml: build example-pack-30l-nylon: expands_to_l must be larger than volume_l",
    );
  });

  it("is accepted on a comparison-only record when it is larger, and changes nothing public", () => {
    const text = MODEL.replace("  weight_g: 1500\n", "  expands_to_l: 40\n  weight_g: 1500\n");
    expect(text).not.toBe(MODEL);
    expect(publicExportFrom(one(text))).toEqual(publicExportFrom(one(MODEL)));
  });

  it("is refused on a listed build without volume_l", () => {
    const text = record("40").replace("  volume_l: 30\n", "");
    expect(() => lightOf(text)).toThrow("build example-pack-30l-light: expands_to_l must be larger than volume_l");
  });
});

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

  it("requires a dated rate for a published non-dollar price and keeps the maker amount", () => {
    const foreign = input({}, [MODEL.replace("currency: USD", "currency: INR")]);
    expect(() => exported(foreign)).toThrow("missing exchange rate for INR");
    expect(() => exported({ ...foreign, rates: "INR: {perUsd: 0}" })).toThrow("exchange-rates.yaml");
    const rate = { perUsd: 92.33, date: "2026-12-11" };
    expect(() => exported({ ...foreign, rates: JSON.stringify({ INR: rate }) })).toThrow("exchange-rates.yaml");
    const sourced = { ...rate, source: "https://example.com/rates" };
    expect(exported({ ...foreign, rates: JSON.stringify({ INR: sourced }) }).models[0]?.builds[0]?.listPrice).toEqual({
      amount: 249.99,
      currency: "INR",
      rate,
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

  it.each(["packed", "open"])("keeps a missing %s approval visible to redraw tools", (view) => {
    const { root, done } = synthetic();
    try {
      const path = join(root, "data/bags/example/example-pack-30l.yaml");
      const extra = MODEL.replace("sketch-side.svg", `sketch-${view}.svg`).replace(
        "view: side",
        view === "open" ? "kind: drawing\n    label: Pocket\n    view: open" : "view: packed",
      );
      writeFileSync(path, extra);
      expect([...approvedUnscaledFiles(root)]).toEqual([`drawings/example/sketch/example-sketch-${view}.svg`]);
      writeFileSync(path, extra.replace(`view: ${view}\n    permission: own`, `view: ${view}\n    permission: none`));
      expect(approvedUnscaledFiles(root).size).toBe(0);
    } finally {
      done();
    }
  });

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
        "drawings/svg-inputs",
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

const approved: Record<string, { versions: string[]; comparison?: string }> = {
  "able-carry/able-carry-core-sling-plus": {
    versions: [
      "able-carry-core-sling-plus-ripstop",
      "able-carry-core-sling-plus-ultra-200x",
      "able-carry-core-sling-plus-x-pac-vx21",
    ],
  },
  "able-carry/able-carry-daily-plus-21l": {
    versions: [
      "daily-plus-ballistic-1680d",
      "daily-plus-cordura-1000d",
      "daily-plus-recor-1000d",
      "daily-plus-x-pac-vx21",
      "daily-plus-x-pac-x42",
    ],
  },
  "able-carry/able-carry-daybreaker-2": {
    versions: ["able-carry-daybreaker-2-x-pac-vx21", "able-carry-daybreaker-2-x-pac-x42"],
  },
  "able-carry/able-carry-max-edc": { versions: ["able-carry-max-edc-ripstop-210d", "able-carry-max-edc-x-pac-vx21"] },
  "able-carry/able-carry-thirteen-daybag-13l": {
    versions: ["thirteen-daybag-recor-210d-ripstop", "thirteen-daybag-x-pac-vx21", "thirteen-daybag-x-pac-x42"],
  },
  "aer/aer-city-pack-2": { versions: ["city-pack-2", "city-pack-2-ultra", "city-pack-2-x-pac"] },
  "aer/aer-city-pack-pro-2-20l": {
    versions: ["city-pack-pro-2-20l", "city-pack-pro-2-ultra-20l", "city-pack-pro-2-x-pac-20l"],
  },
  "aer/aer-city-pack-pro-2-24l": {
    versions: [
      "city-pack-pro-2-24l",
      "city-pack-pro-2-ecopak-24l",
      "city-pack-pro-2-ultra-24l",
      "city-pack-pro-2-x-pac-24l",
    ],
  },
  "aer/aer-city-sling-3": {
    versions: ["aer-city-sling-3-cordura-1680d", "aer-city-sling-3-ultra-400x", "aer-city-sling-3-x-pac-vx42"],
  },
  "aer/aer-day-sling-4": {
    versions: ["aer-day-sling-4-cordura-1680d", "aer-day-sling-4-ultra-400x", "aer-day-sling-4-x-pac-vx42"],
  },
  "aer/aer-day-sling-4-max": {
    versions: ["aer-day-sling-4-max-cordura-1680d", "aer-day-sling-4-max-ultra-400x", "aer-day-sling-4-max-x-pac-vx42"],
  },
  "aer/aer-go-pack-2": { versions: ["aer-go-pack-2-crinkle-210d"] },
  "aer/aer-go-sling-2": { versions: ["aer-go-sling-2-crinkle-210d"] },
  "aer/aer-pro-sling": { versions: ["aer-pro-sling-recor-840d"] },
  "aer/aer-sling-bag-3": { versions: ["aer-sling-bag-3-1680d"] },
  "aer/aer-street-sling": {
    versions: ["aer-street-sling-cordura-1680d", "aer-street-sling-ultra-400x", "aer-street-sling-x-pac-vx42"],
  },
  "aer/aer-travel-pack-4-28l": {
    versions: ["travel-pack-4-28l", "travel-pack-4-ultra-28l", "travel-pack-4-x-pac-28l"],
  },
  "aer/aer-travel-pack-4-35l": {
    versions: ["travel-pack-4-35l", "travel-pack-4-ultra-35l", "travel-pack-4-x-pac-35l"],
  },
  "aer/aer-travel-sling-2": { versions: ["aer-travel-sling-2-cordura-1680d", "aer-travel-sling-2-x-pac-vx42"] },
  "alpaka/alpaka-flight-pouch": {
    versions: [
      "alpaka-flight-pouch-axoflux-210d",
      "alpaka-flight-pouch-epx200",
      "alpaka-flight-pouch-epx400",
      "alpaka-flight-pouch-ultradyne",
      "alpaka-flight-pouch-vx42",
      "alpaka-flight-pouch-x42",
    ],
  },
  "alpaka/alpaka-flight-pouch-pro": {
    versions: [
      "alpaka-flight-pouch-pro-axoflux-400d",
      "alpaka-flight-pouch-pro-ultradyne",
      "alpaka-flight-pouch-pro-x42",
    ],
  },
  "alpaka/alpaka-flight-satchel": {
    versions: ["alpaka-flight-satchel-axoflux-210d", "alpaka-flight-satchel-epx400", "alpaka-flight-satchel-ultradyne"],
  },
  "alpaka/alpaka-flight-sling-1l": {
    versions: [
      "alpaka-flight-sling-1l-axoflux-210d",
      "alpaka-flight-sling-1l-ultradyne",
      "alpaka-flight-sling-1l-vx21",
      "alpaka-flight-sling-1l-vx42",
      "alpaka-flight-sling-1l-x42",
    ],
  },
  "alpaka/alpaka-flight-sling-2l": {
    versions: [
      "alpaka-flight-sling-2l-axoflux-400d",
      "alpaka-flight-sling-2l-ultradyne",
      "alpaka-flight-sling-2l-vx07",
      "alpaka-flight-sling-2l-vx21",
    ],
  },
  "alpaka/alpaka-flight-sling-pro-2-5l": { versions: ["alpaka-flight-sling-pro-2-5l-axoflux-400d"] },
  "alpaka/alpaka-flight-tote-l": { versions: ["alpaka-flight-tote-l-axoflux-400d"] },
  "alpaka/alpaka-flight-tote-m": { versions: ["alpaka-flight-tote-m-axoflux-400d"] },
  "alpaka/alpaka-momentum-backpack": { versions: ["momentum-backpack"] },
  "alpaka/alpaka-momentum-duffel": { versions: ["momentum-duffel"] },
  "alpaka/alpaka-momentum-sling": { versions: ["momentum-sling"] },
  "alpaka/alpaka-pivot-backpack-18l": { versions: ["pivot-backpack-18l"] },
  "alpaka/alpaka-pivot-duffel-28l": { versions: ["pivot-duffel-28l"] },
  "alpaka/alpaka-pivot-tote-28l": { versions: ["pivot-tote-28l"] },
  "minaal/minaal-crossbody-2-0": { versions: ["minaal-crossbody-2-0-picton"] },
  "niid/niid-neo-n1l": { versions: ["niid-neo-n1l-neo-shield"] },
  "niid/niid-neo-n2": { versions: ["niid-neo-n2-neo-shield"] },
  "scarters/scarters-terminal-backpack-t2": { versions: ["scarters-terminal-backpack-t2-nylon"] },
  "scarters/scarters-terminal-backpack-v1": { versions: ["scarters-terminal-backpack-v1-nylon-1680d"] },
  "bellroy/bellroy-venture-sling-10l": { versions: ["bellroy-venture-sling-10l-baida-nylon"] },
  "bellroy/bellroy-venture-sling-9l": { versions: ["bellroy-venture-sling-9l-baida-nylon"] },
  "bellroy/bellroy-venture-sling-6l": { versions: ["bellroy-venture-sling-6l-baida-nylon"] },
  "bellroy/bellroy-venture-hip-pack-1-5l": { versions: ["bellroy-venture-hip-pack-1-5l-baida-nylon"] },
  "bellroy/bellroy-venture-ready-sling-4l": { versions: ["bellroy-venture-ready-sling-4l-baida-nylon"] },
  "bellroy/bellroy-venture-ready-sling-2-5l": { versions: ["bellroy-venture-ready-sling-2-5l-baida-nylon"] },
  "bellroy/bellroy-venture-travel-crossbody-3l": {
    versions: ["bellroy-venture-travel-crossbody-3l-element-coated-nylon"],
  },
  "bellroy/bellroy-venture-messenger-16l": { versions: ["bellroy-venture-messenger-16l-baida-nylon"] },
  "bellroy/bellroy-venture-messenger-22l": { versions: ["bellroy-venture-messenger-22l-baida-nylon"] },
  "bellroy/carryology-essentials-sling": { versions: ["carryology-essentials-sling-baida-nylon"] },
  "bellroy/bellroy-venture-ready-duffel-40l": { versions: ["bellroy-venture-ready-duffel-40l-baida-nylon"] },
  "bellroy/bellroy-venture-ready-duffel-55l": { versions: ["bellroy-venture-ready-duffel-55l-baida-nylon"] },
  "bellroy/bellroy-venture-grab-pack-27l": { versions: ["bellroy-venture-grab-pack-27l-coated-baida-ripstop"] },
  "bellroy/bellroy-venture-hauler-pack-57l": { versions: ["bellroy-venture-hauler-pack-57l-coated-baida-ripstop"] },
  "bellroy/bellroy-venture-travel-pack-26l": { versions: ["bellroy-venture-travel-pack-26l-element-coated-nylon"] },
  "bellroy/bellroy-lite-travel-pack-30l": { versions: ["bellroy-lite-travel-pack-30l-dura-lite-nylon"] },
  "bellroy/bellroy-lite-travel-pack-38l": { versions: ["bellroy-lite-travel-pack-38l-dura-lite-nylon"] },
  "bellroy/bellroy-venture-ready-pack-26l": { versions: ["bellroy-venture-ready-pack-26l-baida-nylon"] },
  "cotopaxi/cotopaxi-allpa-28l-travel-pack": {
    versions: ["allpa-28l-travel-pack-840d", "allpa-28l-travel-pack-del-dia"],
  },
  "cotopaxi/cotopaxi-allpa-35l-travel-pack": {
    versions: ["allpa-35l-travel-pack-840d", "allpa-35l-travel-pack-del-dia"],
  },
  "cotopaxi/cotopaxi-allpa-42l-travel-pack": {
    versions: ["allpa-42l-travel-pack-840d"],
  },
  "cotopaxi/cotopaxi-allpa-18l-daypack": { versions: ["allpa-18l-daypack-450d-840d", "allpa-18l-daypack-del-dia"] },
  "cotopaxi/cotopaxi-allpa-26l-daypack": { versions: ["allpa-26l-daypack-450d-840d", "allpa-26l-daypack-del-dia"] },
  "cotopaxi/cotopaxi-allpa-30l-gear-hauler-tote": {
    versions: ["allpa-30l-gear-hauler-tote-840d", "allpa-30l-gear-hauler-tote-del-dia"],
  },
  "cotopaxi/cotopaxi-allpa-60l-gear-hauler-tote": {
    versions: ["allpa-60l-gear-hauler-tote-840d", "allpa-60l-gear-hauler-tote-del-dia"],
  },
  "ctactical/ctactical-ct15-lite": {
    versions: [
      "ct15-lite-cordura-nylon-1000d",
      "ct15-lite-ecopak-eplx600-mcb",
      "ct15-lite-robic-nylon-420d-ripstop",
      "ct15-lite-ultra200x",
      "ct15-lite-waxed-canvas",
    ],
  },
  "ctactical/ctactical-ct15-plus": {
    versions: [
      "ct15-plus-cordura-nylon-1000d",
      "ct15-plus-ecopak-eplx600-mcb",
      "ct15-plus-robic-nylon-420d-ripstop",
      "ct15-plus-rough-tex-nylon-1000d",
      "ct15-plus-soft-stuff-nylon-1000d",
      "ct15-plus-ultra200x",
      "ct15-plus-waxed-canvas",
    ],
  },
  "ctactical/ctactical-ct21-lite": {
    versions: [
      "ct21-lite-cordura-nylon-1000d",
      "ct21-lite-ecopak-eplx600-mcb",
      "ct21-lite-robic-nylon-420d-ripstop",
      "ct21-lite-ultra200x",
      "ct21-lite-ultra400x",
      "ct21-lite-waxed-canvas",
    ],
  },
  "ctactical/ctactical-ct21-plus": {
    versions: [
      "ct21-plus-cordura-nylon-1000d",
      "ct21-plus-ecopak-eplx600-mcb",
      "ct21-plus-robic-nylon-420d-ripstop",
      "ct21-plus-rough-tex-nylon-1000d",
      "ct21-plus-soft-stuff-nylon-1000d",
      "ct21-plus-ultra200x",
      "ct21-plus-ultra400x",
      "ct21-plus-waxed-canvas",
    ],
  },
  "db-journey/db-weigh-lighter-backpack-25l": { versions: ["weigh-lighter-backpack-25l-graflyte"] },
  "db-journey/db-weigh-lighter-hugger-30l": {
    versions: ["weigh-lighter-hugger-backpack-30l-weigh-darker"],
    comparison: "hugger-backpack-30l-oatmilk",
  },
  "db-journey/db-weigh-lighter-sling-10l": { versions: ["weigh-lighter-sling-10l-graflyte"] },
  "db-journey/db-weigh-lighter-split-duffel-70l": { versions: ["weigh-lighter-split-duffel-70l-graflyte"] },
  "dsptch/dsptch-daypack": { versions: ["dsptch-daypack-x-pac-x10", "dsptch-daypack-x-pac-x50-tactical"] },
  "dsptch/dsptch-unit-shoulder-bag": {
    versions: [
      "dsptch-unit-shoulder-bag-cordura-500d",
      "dsptch-unit-shoulder-bag-epx200",
      "dsptch-unit-shoulder-bag-epx400",
      "dsptch-unit-shoulder-bag-ultra",
      "dsptch-unit-shoulder-bag-x50",
    ],
  },
  "dsptch/dsptch-unit-sling-bag": {
    versions: [
      "dsptch-unit-sling-bag-cordura-500d",
      "dsptch-unit-sling-bag-epx200",
      "dsptch-unit-sling-bag-epx400",
      "dsptch-unit-sling-bag-ultra",
      "dsptch-unit-sling-bag-x50",
    ],
  },
  "evergoods/evergoods-civic-access-pouch-0-5l": {
    versions: ["civic-access-pouch-0-5l", "civic-access-pouch-0-5l-waxed-canvas", "civic-access-pouch-0-5l-x-pac"],
  },
  "evergoods/evergoods-civic-access-pouch-1l": {
    versions: ["civic-access-pouch-1l", "civic-access-pouch-1l-waxed-canvas", "civic-access-pouch-1l-x-pac"],
  },
  "evergoods/evergoods-civic-access-pouch-2l": {
    versions: ["civic-access-pouch-2l", "civic-access-pouch-2l-waxed-canvas", "civic-access-pouch-2l-x-pac"],
  },
  "evergoods/evergoods-civic-travel-bag-26l": {
    versions: [
      "civic-travel-bag-26l",
      "civic-travel-bag-26l-ultra",
      "civic-travel-bag-26l-waxed-canvas",
      "civic-travel-bag-26l-x-pac",
    ],
  },
  "matador/matador-18l-personal-item-travel-pack": {
    versions: ["matador-18l-personal-item-travel-pack-nylon-420d-recycled"],
  },
  "matador/matador-edx": {
    versions: [
      "matador-x-carryology-edx-backpack",
      "matador-x-carryology-edx-lite-backpack",
      "matador-x-carryology-edx-ultra-backpack",
    ],
  },
  "mokobara/mokobara-briefcase": { versions: ["mokobara-briefcase-nylon"] },
  "evergoods/evergoods-civic-half-zip-22l": { versions: ["civic-half-zip-22l"] },
  "evergoods/evergoods-civic-half-zip-26l": { versions: ["civic-half-zip-26l"] },
  "evergoods/evergoods-civic-panel-loader-16l": {
    versions: ["civic-panel-loader-16l", "civic-panel-loader-16l-waxed-canvas", "civic-panel-loader-16l-x-pac"],
  },
  "evergoods/evergoods-civic-panel-loader-24l": {
    versions: ["civic-panel-loader-24l", "civic-panel-loader-24l-waxed-canvas", "civic-panel-loader-24l-x-pac"],
  },
  "evergoods/evergoods-civic-travel-bag-20l": {
    versions: ["civic-travel-bag-20l", "civic-travel-bag-20l-waxed-canvas", "civic-travel-bag-20l-x-pac"],
  },
  "evergoods/evergoods-civic-travel-bag-35l": { versions: ["civic-travel-bag-35l"] },
  "evergoods/evergoods-mountain-panel-loader-22l": {
    versions: ["mountain-panel-loader-22l", "mountain-panel-loader-22l-x-pac"],
  },
  "moment/moment-everything-sling-4l": { versions: ["moment-everything-sling-4l-urban-ripstop"] },
  "tomtoc/tomtoc-aviator-t33-1-5l": {
    versions: ["tomtoc-aviator-t33-1-5l-nylon", "tomtoc-aviator-t33-1-5l-recycled-polyester"],
  },
  "tomtoc/tomtoc-aviator-t33-2-5l": {
    versions: ["tomtoc-aviator-t33-2-5l-nylon", "tomtoc-aviator-t33-2-5l-recycled-polyester"],
  },
  "tomtoc/tomtoc-aviator-t33-3-5l": {
    versions: ["tomtoc-aviator-t33-3-5l-nylon", "tomtoc-aviator-t33-3-5l-recycled-polyester"],
  },
  "tomtoc/tomtoc-aviator-t35-1-5l": { versions: ["tomtoc-aviator-t35-1-5l-x-pac"] },
  "tomtoc/tomtoc-aviator-t35-2-5l": { versions: ["tomtoc-aviator-t35-2-5l-x-pac"] },
  "tomtoc/tomtoc-aviator-t35-3-5l": { versions: ["tomtoc-aviator-t35-3-5l-x-pac"] },
  "tomtoc/tomtoc-aviator-t37-1-3l": {
    versions: [
      "tomtoc-aviator-t37-1-3l-recycled-polyester",
      "tomtoc-aviator-t37-1-3l-trail-wanderer",
      "tomtoc-aviator-t37-1-3l-x-pac",
    ],
  },
  "tomtoc/tomtoc-explorer-t21-s": {
    versions: ["tomtoc-explorer-t21-s-recycled-polyester", "tomtoc-explorer-t21-s-x-pac"],
  },
  "fyro/fyro-levo-36l": { versions: ["fyro-levo-36l-carbonlite-330d-kodra"] },
  "fyro/fyro-citta-sling-1l": { versions: ["fyro-citta-sling-1l-carbonlite-330d"] },
  "fyro/fyro-citta-sling-3l": { versions: ["fyro-citta-sling-3l-carbonlite-330d"] },
  "goruck/goruck-bullet-ruck-classic-15l": { versions: ["bullet-ruck-classic-15l", "bullet-ruck-x-pac-15l"] },
  "goruck/goruck-bullet-ruck-double-compartment-18l": {
    versions: ["bullet-ruck-double-compartment-18l", "bullet-ruck-double-compartment-18l-waxed-canvas"],
  },
  "goruck/goruck-bullet-ruck-laptop-16l": {
    versions: ["bullet-ruck-laptop-16l", "bullet-ruck-laptop-16l-ripstop-robic"],
  },
  "goruck/goruck-gr0-x-pac-16l": { versions: ["gr0-x-pac-16l"] },
  "goruck/goruck-gr1-21l": { versions: ["gr1-21l"] },
  "goruck/goruck-gr1-26l": { versions: ["gr1-26l"] },
  "goruck/goruck-gr2-26l": { versions: ["gr2-26l", "gr2-26l-waxed-canvas"] },
  "goruck/goruck-gr2-34l": { versions: ["gr2-34l", "gr2-34l-waxed-canvas"] },
  "goruck/goruck-gr2-40l": { versions: ["gr2-40l"] },
  "goruck/goruck-gym-bag-38l": { versions: ["gym-bag-38l"] },
  "peak-design/peak-design-city-backpack-15l": { versions: ["city-backpack-15l-mono-shell-660d"] },
  "peak-design/peak-design-city-backpack-22l": { versions: ["city-backpack-22l-mono-shell-660d"] },
  "peak-design/peak-design-travel-backpack-2-in-1-40l": { versions: ["travel-backpack-2-in-1-40l-versa-shell-330d"] },
  "peak-design/peak-design-travel-backpack-20l": { versions: ["travel-backpack-20l-versa-shell-330d"] },
  "peak-design/peak-design-travel-backpack-30l": {
    versions: ["travel-backpack-30l-versa-shell-400d", "travel-backpack-30l-x-pac-vx21"],
  },
  "peak-design/peak-design-travel-backpack-45l": {
    versions: ["travel-backpack-45l-versa-shell-400d", "travel-backpack-45l-x-pac-vx21"],
  },
  "peak-design/peak-design-travel-duffel-35l": {
    versions: ["travel-duffel-35l-versa-shell-600d", "travel-duffel-35l-x-pac-vx21"],
  },
  "peak-design/peak-design-travel-duffel-50l": {
    versions: ["travel-duffel-50l-versa-shell-600d", "travel-duffel-50l-x-pac-vx21"],
  },
  "peak-design/peak-design-travel-duffel-65l": { versions: ["travel-duffel-65l-versa-shell-600d"] },
  "peak-design/peak-design-travel-duffel-80l": { versions: ["travel-duffel-80l-versa-shell-600d"] },
  "peak-design/peak-design-travel-duffelpack-65l": { versions: ["travel-duffelpack-65l-versa-shell-600d"] },
  "peak-design/peak-design-travel-weekender-25l": { versions: ["travel-weekender-25l-versa-shell-330d"] },
  "able-carry/able-carry-max-backpack-30l": {
    versions: ["able-carry-max-backpack-30l", "able-carry-max-backpack-30l-vx21"],
  },
  "able-carry/able-carry-max-backpack-32l": {
    versions: ["able-carry-max-backpack-32l", "able-carry-max-backpack-32l-ripstop"],
  },
  "peak-design/peak-design-city-sling-2l": { versions: ["peak-design-city-sling-2l"] },
  "peak-design/peak-design-everyday-backpack-20l": {
    versions: ["everyday-backpack-20l-versa-shell-400d", "everyday-backpack-20l-x-pac-vx21"],
  },
  "peak-design/peak-design-everyday-backpack-30l": {
    versions: ["everyday-backpack-30l-versa-shell-400d", "everyday-backpack-30l-x-pac-vx21"],
  },
  "peak-design/peak-design-everyday-backpack-zip-15l": { versions: ["everyday-backpack-zip-15l-versa-shell-400d"] },
  "peak-design/peak-design-everyday-backpack-zip-20l": { versions: ["everyday-backpack-zip-20l-versa-shell-400d"] },
  "peak-design/peak-design-everyday-messenger-13l": { versions: ["everyday-messenger-13l-versa-shell-400d"] },
  "peak-design/peak-design-everyday-sling-10l": { versions: ["everyday-sling-10l-versa-shell-400d"] },
  "peak-design/peak-design-everyday-sling-3l": {
    versions: ["everyday-sling-3l-versa-shell-400d", "everyday-sling-3l-x-pac-vx21"],
  },
  "peak-design/peak-design-everyday-sling-6l": {
    versions: ["everyday-sling-6l-versa-shell-400d", "everyday-sling-6l-x-pac-vx21"],
  },
  "peak-design/peak-design-everyday-tote-15l": { versions: ["everyday-tote-15l-versa-shell-400d"] },
  "peak-design/peak-design-everyday-totepack-20l": { versions: ["everyday-totepack-20l-versa-shell-400d"] },
  "alpaka/alpaka-traverse-backpack-30l": {
    versions: [
      "alpaka-traverse-backpack-30l-axoflux-400d",
      "alpaka-traverse-backpack-30l-x-pac-x42",
      "alpaka-traverse-backpack-30l-x-pac-x50-multicam-black",
    ],
  },
  "alpaka/alpaka-traverse-backpack-38l": { versions: ["alpaka-traverse-backpack-38l-axoflux-400d"] },
  "bellroy/bellroy-classic-messenger-13l": { versions: ["bellroy-classic-messenger-13l-canva-weave"] },
  "bellroy/bellroy-classic-messenger-6l": { versions: ["bellroy-classic-messenger-6l-canva-weave"] },
  "bellroy/bellroy-classic-messenger-gaming-edition-8l": {
    versions: ["bellroy-classic-messenger-gaming-edition-8l-canva-weave"],
  },
  "bellroy/bellroy-transit-sling-5l": { versions: ["bellroy-transit-sling-5l-recycled-dura-weave"] },
  "bellroy/bellroy-transit-travel-pack-pro": { versions: ["bellroy-transit-travel-pack-pro-recycled-dura-weave"] },
  "bellroy/bellroy-transit-workpack-20l": {
    versions: ["bellroy-transit-workpack-20l-baida-nylon", "bellroy-transit-workpack-20l-recycled-dura-weave"],
  },
  "bellroy/bellroy-transit-workpack-26l": {
    versions: ["bellroy-transit-workpack-26l-baida-nylon", "bellroy-transit-workpack-26l-recycled-dura-weave"],
  },
  "bellroy/bellroy-transit-workpack-pro-22l": { versions: ["bellroy-transit-workpack-pro-22l-recycled-dura-weave"] },
  "bellroy/bellroy-transit-workpack-pro-28l": { versions: ["bellroy-transit-workpack-pro-28l-recycled-dura-weave"] },
  "thule/thule-subterra-2-backpack-21l": { versions: ["thule-subterra-2-backpack-21l-800d-nylon-polyester"] },
  "thule/thule-subterra-2-backpack-27l": { versions: ["thule-subterra-2-backpack-27l-800d-nylon-polyester"] },
  "thule/thule-subterra-2-convertible-carry-on-40l": {
    versions: ["thule-subterra-2-convertible-carry-on-40l-800d-nylon-polyester"],
  },
  "thule/thule-subterra-2-travel-backpack-26l": {
    versions: ["thule-subterra-2-travel-backpack-26l-800d-nylon-polyester"],
  },
  "osprey/osprey-daylite-13l": { versions: ["osprey-daylite-13l-polyester-300d-recycled-ripstop"] },
  "osprey/osprey-daylite-sling": {
    versions: ["osprey-daylite-sling-driftshade", "osprey-daylite-sling-polyester-300d-recycled"],
  },
  "osprey/osprey-daylite-plus-20l": {
    versions: ["osprey-daylite-plus-20l-driftshade", "osprey-daylite-plus-20l-polyester-300d-recycled-ripstop"],
  },
  "osprey/osprey-daylite-expandable-travel-pack-26-6": {
    versions: ["osprey-daylite-expandable-travel-pack-26-6-polyester-300d-recycled-ripstop"],
  },
  "osprey/osprey-daylite-carry-on-travel-pack-35l": {
    versions: ["osprey-daylite-carry-on-travel-pack-35l-polyester-300d-recycled-ripstop"],
  },
  "osprey/osprey-daylite-carry-on-travel-pack-44l": {
    versions: ["osprey-daylite-carry-on-travel-pack-44l-polyester-300d-recycled-ripstop"],
  },
  "osprey/osprey-daylite-duffel-30l": { versions: ["osprey-daylite-duffel-30l-polyester-300d-recycled-ripstop"] },
  "osprey/osprey-daylite-duffel-45l": { versions: ["osprey-daylite-duffel-45l-polyester-300d-recycled-ripstop"] },
  "osprey/osprey-daylite-duffel-60l": { versions: ["osprey-daylite-duffel-60l-polyester-300d-recycled-ripstop"] },
  "osprey/osprey-farpoint-40": { versions: ["osprey-farpoint-40-nylon-210d-recycled-high-tenacity"] },
  "osprey/osprey-farpoint-55": { versions: ["osprey-farpoint-55-nylon-210d-recycled-high-tenacity"] },
  "osprey/osprey-farpoint-70": { versions: ["osprey-farpoint-70-nylon-210d-recycled-high-tenacity"] },
  "osprey/osprey-fairview-40": { versions: ["osprey-fairview-40-nylon-210d-recycled-high-tenacity"] },
  "osprey/osprey-fairview-70": { versions: ["osprey-fairview-70-nylon-210d-recycled-high-tenacity"] },
  "osprey/osprey-sojourn-porter-30l": { versions: ["osprey-sojourn-porter-30l-nylon-420d-recycled"] },
  "osprey/osprey-sojourn-porter-46l": { versions: ["osprey-sojourn-porter-46l-nylon-420d-recycled"] },
  "osprey/osprey-sojourn-porter-65l": { versions: ["osprey-sojourn-porter-65l-nylon-420d-recycled"] },
  "osprey/osprey-transporter-expandable-travel-pack-26-6": {
    versions: ["osprey-transporter-expandable-travel-pack-26-6-osprey-nanotough-630d-nylon"],
  },
  "osprey/osprey-transporter-travel-pack-36": {
    versions: ["osprey-transporter-travel-pack-36-osprey-nanotough-630d-nylon"],
  },
  "osprey/osprey-transporter-travel-pack-44": {
    versions: ["osprey-transporter-travel-pack-44-osprey-nanotough-630d-nylon"],
  },
  "piorama/piorama-adjustable-bag-a10": { versions: ["piorama-adjustable-bag-a10"] },
  "aer/aer-day-pack-3": { versions: ["aer-day-pack-3-cordura-1680d", "aer-day-pack-3-x-pac-vx42"] },
  "aer/aer-duffel-pack-3": {
    versions: ["aer-duffel-pack-3-cordura-1680d", "aer-duffel-pack-3-ultra-400x", "aer-duffel-pack-3-x-pac-vx42"],
  },
  "aer/aer-fit-pack-3": { versions: ["aer-fit-pack-3-cordura-1680d", "aer-fit-pack-3-x-pac-vx42"] },
  "aer/aer-flight-pack-3": { versions: ["aer-flight-pack-3-cordura-1680d", "aer-flight-pack-3-x-pac-vx42"] },
  "aer/aer-go-duffel-2": { versions: ["aer-go-duffel-2-cordura-crinkle-210d"] },
  "aer/aer-go-tote-2": { versions: ["aer-go-tote-2-cordura-crinkle-210d"] },
  "aer/aer-pro-pack-24l": { versions: ["aer-pro-pack-24l-recor-840d"] },
  "aer/aer-slim-pack-2": { versions: ["aer-slim-pack-2-cordura-1680d", "aer-slim-pack-2-x-pac-vx42"] },
  "aer/aer-tech-pack-3": { versions: ["aer-tech-pack-3-cordura-1680d", "aer-tech-pack-3-x-pac-vx42"] },
  "aer/aer-travel-weekender": { versions: ["aer-travel-weekender-cordura-1680d", "aer-travel-weekender-x-pac-vx42"] },
  "pioneer-carry/pioneer-carry-panda-pack": { versions: ["pioneer-carry-panda-pack-mandarin-840"] },
  "boundary-supply/boundary-supply-errant-pro-x-pac-30l": {
    versions: ["boundary-supply-errant-pro-x-pac-30l-x-pac-vx07-ripstop"],
  },
  "almond-oak/almond-oak-25l-v2": { versions: ["almond-oak-25l-v2-nylon-420d-recycled"] },
  "almond-oak/almond-oak-25l-v1": { versions: ["almond-oak-25l-v1-nylon-280d"] },
  "matador/matador-24l-adventure-pack": { versions: ["matador-24l-adventure-pack-nylon-420d-recycled"] },
  "rework-gear/rework-toshi-pack-25l-v2": {
    versions: ["rework-toshi-pack-25l-v2-nylon-840d", "rework-toshi-pack-25l-v2-x-pac-x21"],
  },
  "fyro/fyro-tenax-22l": { versions: ["fyro-tenax-22l-carbonlite-330d"] },
  "mission-workshop/mission-workshop-meridian-ls": { versions: ["meridian-ls-28l-vx21"] },
  "pioneer-carry/pioneer-carry-a4u-sling-2-0": { versions: ["pioneer-carry-a4u-sling-2-0-baby-ballistic-640d"] },
  "rework-gear/rework-toshi-sling-6l-v2": {
    versions: ["rework-toshi-sling-6l-v2-nylon-840d", "rework-toshi-sling-6l-v2-x-pac-x21"],
  },
  "matador/matador-x-pack-hacker-refraction-pro-packable-backpack": {
    versions: ["matador-x-pack-hacker-refraction-pro-packable-backpack-nylon-100d-recycled"],
  },
  "rework-gear/rework-toshi-pack-20l-v2": {
    versions: ["rework-toshi-pack-20l-v2-nylon-840d", "rework-toshi-pack-20l-v2-x-pac-x21"],
  },
  "tomtoc/tomtoc-urbanex-t77-22l": { versions: ["tomtoc-urbanex-t77-22l-cordura", "tomtoc-urbanex-t77-22l-polyester"] },
  "tomtoc/tomtoc-urbanex-t77-26l": {
    versions: ["tomtoc-urbanex-t77-26l-cordura", "tomtoc-urbanex-t77-26l-polyester", "tomtoc-urbanex-t77-26l-x-pac"],
  },
  "tortuga/tortuga-superlite-backpack": { versions: ["superlite-backpack"] },
  "tortuga/tortuga-superlite-daily": { versions: ["superlite-daily"] },
  "orbitkey/orbitkey-daily-tote-16l": { versions: ["orbitkey-daily-tote-16l"] },
  "orbitkey/orbitkey-daily-tote-21l": { versions: ["orbitkey-daily-tote-21l"] },
  "thule/thule-aion-sling-2l": { versions: ["thule-aion-sling-2l-waxed-p600-canvas"] },
  "thule/thule-aion-duffel-35l": { versions: ["thule-aion-duffel-35l-waxed-p600-canvas"] },
  "thule/thule-aion-travel-backpack-28l": { versions: ["thule-aion-travel-backpack-28l-waxed-p600-canvas"] },
  "thule/thule-aion-travel-backpack-40l": { versions: ["thule-aion-travel-backpack-40l-waxed-p600-canvas"] },
  "tortuga/tortuga-travel-backpack-34l": { versions: ["tortuga-travel-backpack-34l"] },
  "tortuga/tortuga-travel-backpack-40l": { versions: ["tortuga-travel-backpack-40l"] },
  "aer/aer-slim-pouch-2": { versions: ["aer-slim-pouch-2-1680d", "aer-slim-pouch-2-ultra", "aer-slim-pouch-2-x-pac"] },
  "aer/aer-travel-kit-3": { versions: ["aer-travel-kit-3-1680d", "aer-travel-kit-3-ultra", "aer-travel-kit-3-x-pac"] },
  "aer/aer-travel-kit-3-small": {
    versions: ["aer-travel-kit-3-small-1680d", "aer-travel-kit-3-small-ultra", "aer-travel-kit-3-small-x-pac"],
  },
  "alpaka/alpaka-elements-tech-case-max": { versions: ["alpaka-elements-tech-case-max"] },
  "alpaka/alpaka-elements-tech-case-mini": { versions: ["alpaka-elements-tech-case-mini"] },
  "pioneer-carry/pioneer-carry-panda-pack-xl": { versions: ["pioneer-carry-panda-pack-xl-mandarin-840"] },
  "pioneer-carry/pioneer-carry-threshold-pack": { versions: ["pioneer-carry-threshold-pack-mandarin-840"] },
  "pioneer-carry/pioneer-carry-duration-pack": { versions: ["pioneer-carry-duration-pack-mandarin-840"] },
  "pioneer-carry/pioneer-carry-savant-pack": { versions: ["pioneer-carry-savant-pack-mandarin-840"] },
  "pioneer-carry/pioneer-carry-safari-sling": { versions: ["pioneer-carry-safari-sling-mandarin-840"] },
  "pioneer-carry/pioneer-carry-commuter-zip-wallet": {
    versions: ["pioneer-carry-commuter-zip-wallet-10xd", "pioneer-carry-commuter-zip-wallet-3xd"],
  },
  "pioneer-carry/pioneer-carry-global-pouch": {
    versions: ["pioneer-carry-global-pouch-10xd", "pioneer-carry-global-pouch-raide"],
  },
  "bellroy/bellroy-tech-kit": { versions: ["bellroy-tech-kit"] },
  "bellroy/bellroy-tech-kit-compact": { versions: ["bellroy-tech-kit-compact"] },
  "bellroy/bellroy-lite-tech-kit": { versions: ["bellroy-lite-tech-kit"] },
  "troubadour/troubadour-apex-backpack-4-0-22l": { versions: ["apex-backpack-4-0-22l-fortiweave"] },
  "troubadour/troubadour-apex-slim-backpack-16l": { versions: ["apex-slim-backpack-16l-fortiweave"] },
  "troubadour/troubadour-apex-travel-backpack-33l": { versions: ["apex-travel-backpack-33l-fortiweave"] },
  "ula-equipment/ula-cicada-22l": {
    versions: ["ultra-cicada", "ultra-cicada-ewp", "ultra-muse-cicada-ewp", "x50-cicada"],
  },
  "ula-equipment/ula-dragonfly-30l": {
    versions: [
      "30l-dragonfly-pass-thru",
      "30l-patchless-robic-dragonfly",
      "30l-patchless-ultra-dragonfly",
      "30l-robic-dragonfly",
      "30l-ultra-dragonfly",
    ],
    comparison: "30l-patchless-x-pac-dragonfly",
  },
  "ula-equipment/ula-dragonfly-36l": {
    versions: [
      "36l-dragonfly-pass-thru",
      "36l-patchless-robic-dragonfly",
      "36l-patchless-ultra-dragonfly",
      "36l-robic-dragonfly",
      "36l-ultra-dragonfly",
      "36l-x-pac-dragonfly",
    ],
  },
  "patagonia/patagonia-black-hole-micro-mlc-22l": { versions: ["patagonia-black-hole-micro-mlc-22l-300d"] },
  "patagonia/patagonia-black-hole-mini-mlc-30l": { versions: ["patagonia-black-hole-mini-mlc-30l-300d"] },
  "patagonia/patagonia-black-hole-mlc-45l": { versions: ["patagonia-black-hole-mlc-45l-300d"] },
  "patagonia/patagonia-black-hole-pack-25l": { versions: ["patagonia-black-hole-pack-25l-300d"] },
  "patagonia/patagonia-black-hole-pack-32l": { versions: ["patagonia-black-hole-pack-32l-300d"] },
  "patagonia/patagonia-black-hole-duffel-40l": { versions: ["patagonia-black-hole-duffel-40l-900d"] },
  "patagonia/patagonia-black-hole-duffel-55l": { versions: ["patagonia-black-hole-duffel-55l-900d"] },
  "patagonia/patagonia-black-hole-duffel-70l": { versions: ["patagonia-black-hole-duffel-70l-900d"] },
  "patagonia/patagonia-black-hole-duffel-100l": { versions: ["patagonia-black-hole-duffel-100l-900d"] },
  "codeofbell/codeofbell-annex-liner-ii": { versions: ["codeofbell-annex-liner-ii"] },
  "cotopaxi/cotopaxi-allpa-50l-adventure-travel-pack": { versions: ["cotopaxi-allpa-50l-adventure-travel-pack"] },
  "db-journey/db-weigh-lighter-helmet-bag-32l": { versions: ["weigh-lighter-helmet-bag-32l-graflyte"] },
  "matador/matador-30l-packable-duffel": { versions: ["matador-30l-packable-duffel"] },
  "matador/matador-freefly-packable-duffle": { versions: ["matador-freefly-packable-duffle"] },
  "matador/matador-x-carryology-edx-ultra-messenger": { versions: ["matador-x-carryology-edx-ultra-messenger"] },
  "piorama/piorama-delta": { versions: ["piorama-delta"] },
  "bellroy/bellroy-classic-backpack-20l": { versions: ["bellroy-classic-backpack-20l-canva-weave"] },
  "bellroy/bellroy-classic-daypack-21l": { versions: ["bellroy-classic-daypack-21l-canva-weave"] },
  "bellroy/bellroy-classic-rolltop-26l": { versions: ["bellroy-classic-rolltop-26l-canva-weave"] },
  "bellroy/bellroy-classic-sling-3l": { versions: ["bellroy-classic-sling-3l-canva-weave"] },
  "bellroy/bellroy-classic-sling-5l": { versions: ["bellroy-classic-sling-5l-canva-weave"] },
  "bellroy/bellroy-classic-sling-7l": { versions: ["bellroy-classic-sling-7l-canva-weave"] },
  "bellroy/bellroy-classic-tote-16l": { versions: ["bellroy-classic-tote-16l-canva-weave"] },
  "bellroy/bellroy-tokyo-side-bag-1l": {
    versions: ["bellroy-tokyo-side-bag-1l-baida-nylon", "bellroy-tokyo-side-bag-1l-nova-nylon"],
  },
  "bellroy/bellroy-tokyo-tote-15l": {
    versions: ["bellroy-tokyo-tote-15l-baida-nylon", "bellroy-tokyo-tote-15l-nova-nylon"],
  },
  "bellroy/bellroy-tokyo-totepack-20l": {
    versions: ["bellroy-tokyo-totepack-20l-baida-nylon", "bellroy-tokyo-totepack-20l-nova-nylon"],
  },
  "bellroy/bellroy-tokyo-totepack-compact-14l": {
    versions: ["bellroy-tokyo-totepack-compact-14l-baida-nylon", "bellroy-tokyo-totepack-compact-14l-nova-nylon"],
  },
  "bellroy/bellroy-tokyo-work-bag-20l": {
    versions: ["bellroy-tokyo-work-bag-20l-baida-nylon", "bellroy-tokyo-work-bag-20l-nova-nylon"],
  },
  "able-carry/able-carry-daily-backpack-20l": { versions: ["able-carry-daily-backpack-20l-cordura-1000d"] },
  "black-ember/black-ember-citadel-h2-25l": { versions: ["black-ember-citadel-h2-embertex"] },
  "black-ember/black-ember-citadel-r3-20": { versions: ["black-ember-citadel-r3-20-embertex"] },
  "black-ember/black-ember-citadel-r3-25": { versions: ["black-ember-citadel-r3-25-embertex"] },
  "black-ember/black-ember-forge-30": { versions: ["black-ember-forge-30-embertex"] },
  "black-ember/black-ember-forge-40": { versions: ["black-ember-forge-40-embertex"] },
  "black-ember/black-ember-forge-sb": { versions: ["black-ember-forge-sb-embertex"] },
  "black-ember/black-ember-grip-sling-06": { versions: ["black-ember-grip-sling-06-embertex"] },
  "black-ember/black-ember-grip-sling-09": { versions: ["black-ember-grip-sling-09-embertex"] },
  "black-ember/black-ember-grip-sling-12": { versions: ["black-ember-grip-sling-12-embertex"] },
  "boundary-supply/boundary-supply-errant-mkii-x-pac-20l": {
    versions: ["boundary-supply-errant-mkii-x-pac-20l-x-pac"],
  },
  "codeofbell/codeofbell-annex-case-ii": { versions: ["codeofbell-annex-case-ii-ecopak"] },
  "codeofbell/codeofbell-x-pak-evo": { versions: ["codeofbell-x-pak-evo-ecopak", "codeofbell-x-pak-evo-x-pac"] },
  "codeofbell/codeofbell-x-pak-sport": { versions: ["codeofbell-x-pak-sport-x-pac"] },
  "codeofbell/codeofbell-x-pod-ii": { versions: ["codeofbell-x-pod-ii-ecopak", "codeofbell-x-pod-ii-x-pac"] },
  "dsptch/dsptch-cinch-tote-25l": {
    versions: [
      "dsptch-cinch-tote-25l-dyneema",
      "dsptch-cinch-tote-25l-epx200",
      "dsptch-cinch-tote-25l-epx400",
      "dsptch-cinch-tote-25l-x10",
      "dsptch-cinch-tote-25l-x11",
    ],
  },
  "dsptch/dsptch-corpsware-market-tote-20l": {
    versions: ["dsptch-corpsware-market-tote-20l-bulgarian-twill", "dsptch-corpsware-market-tote-20l-cotton-duck"],
  },
  "evergoods/evergoods-civic-access-sling-2l": {
    versions: ["evergoods-civic-access-sling-2l-ballistic-840d", "evergoods-civic-access-sling-2l-x-pac-x42"],
  },
  "evergoods/evergoods-mountain-hip-pack-3-5l": { versions: ["evergoods-mountain-hip-pack-3-5l-nylon-420d"] },
  "alpaka/alpaka-bravo-backpack-23l": { versions: ["alpaka-bravo-backpack-23l-axoflux-400d"] },
  "alpaka/alpaka-bravo-brief-14": { versions: ["alpaka-bravo-brief-14-axoflux-400d"] },
  "alpaka/alpaka-bravo-brief-16": { versions: ["alpaka-bravo-brief-16-axoflux-400d"] },
  "alpaka/alpaka-bravo-sling-max-v2": { versions: ["alpaka-bravo-sling-max-v2-x-pac-vx21"] },
  "alpaka/alpaka-bravo-tote-v2-12l": { versions: ["alpaka-bravo-tote-v2-12l-axoflux-400d"] },
  "alpaka/alpaka-bravo-tote-v2-14l": { versions: ["alpaka-bravo-tote-v2-14l-axoflux-400d"] },
  "alpaka/alpaka-bravo-totepack": { versions: ["alpaka-bravo-totepack-axoflux-300d"] },
  "alpaka/alpaka-flow-satchel-10l": { versions: ["alpaka-flow-satchel-10l-axoflux-210d"] },
  "alpaka/alpaka-flow-satchel-2l": {
    versions: [
      "alpaka-flow-satchel-2l-axoflux-210d",
      "alpaka-flow-satchel-2l-x-pac-vx21-coyote-brown",
      "alpaka-flow-satchel-2l-x-pac-x21-slate-gray",
      "alpaka-flow-satchel-2l-x-pac-x50-clogtwo",
    ],
  },
  "alpaka/alpaka-flow-satchel-4l": {
    versions: [
      "alpaka-flow-satchel-4l-axoflux-210d",
      "alpaka-flow-satchel-4l-x-pac-vx21-coyote-brown",
      "alpaka-flow-satchel-4l-x-pac-x21-slate-gray",
      "alpaka-flow-satchel-4l-x-pac-x42",
    ],
  },
  "alpaka/alpaka-flow-totepack": { versions: ["alpaka-flow-totepack-axoflux-400d-washed"] },
  "alpaka/alpaka-metro-backpack-12l": { versions: ["alpaka-metro-backpack-12l-axoflux-400d"] },
  "alpaka/alpaka-metro-backpack-pro-v2": { versions: ["alpaka-metro-backpack-pro-v2-axoflux-400d"] },
  "alpaka/alpaka-metro-crossbody": {
    versions: [
      "alpaka-metro-crossbody-left-axoflux-210d",
      "alpaka-metro-crossbody-left-ultradyne",
      "alpaka-metro-crossbody-left-x-pac-x50-multicam-black",
      "alpaka-metro-crossbody-right-axoflux-210d",
    ],
  },
  "alpaka/alpaka-metro-sling-max": {
    versions: ["alpaka-metro-sling-max-ultradyne", "alpaka-metro-sling-max-x-pac-x42"],
  },
  "alpaka/alpaka-metro-sling-v2": {
    versions: [
      "alpaka-metro-sling-v2-axoflux-300d",
      "alpaka-metro-sling-v2-ultradyne",
      "alpaka-metro-sling-v2-x-pac-x42",
    ],
  },
  "aer/aer-cable-kit-3": { versions: ["aer-cable-kit-3-cordura-1680d", "aer-cable-kit-3-x-pac-vx42"] },
  "aer/aer-gym-tote-2": { versions: ["aer-gym-tote-2-cordura-1680d", "aer-gym-tote-2-x-pac-vx42"] },
  "aer/aer-pro-brief": { versions: ["aer-pro-brief-cordura-recor-840d"] },
  "aer/aer-simple-pouch": { versions: ["aer-simple-pouch-ultra-400x"] },
  "aer/aer-simple-tote": { versions: ["aer-simple-tote-ultra-400x"] },
  "aer/aer-tech-brief": { versions: ["aer-tech-brief-cordura-1680d"] },
  "aer/aer-tech-sling-3": { versions: ["aer-tech-sling-3-cordura-1680d", "aer-tech-sling-3-x-pac-vx42"] },
  "gossamer-gear/gossamer-gear-aero-jet": { versions: ["gossamer-gear-aero-jet-robic"] },
  "gossamer-gear/gossamer-gear-piku-sling": { versions: ["gossamer-gear-piku-sling-robic"] },
  "heimplanet/heimplanet-carry-essentials-commuter-pack-18l": {
    versions: ["heimplanet-carry-essentials-commuter-pack-18l-nylon"],
  },
  "heimplanet/heimplanet-transit-line-travel-pack-28l": {
    versions: ["heimplanet-transit-line-travel-pack-28l-dyecoshell"],
  },
  "heimplanet/heimplanet-transit-line-daypack-24l": { versions: ["heimplanet-transit-line-daypack-24l-dyecoshell"] },
  "tomtoc/tomtoc-explorer-t21-10l": { versions: ["tomtoc-explorer-t21-10l-cordura-ballistic"] },
  "tomtoc/tomtoc-navigator-t24-7l": { versions: ["tomtoc-navigator-t24-7l-recycled-polyester"] },
  "tomtoc/tomtoc-techpack-t73-x-pac-28l": { versions: ["tomtoc-techpack-t73-x-pac-28l-x-pac"] },
  "tomtoc/tomtoc-urbanex-t30-10l": { versions: ["tomtoc-urbanex-t30-10l-recycled-polyester"] },
  "tomtoc/tomtoc-wander-t26-5-5l": {
    versions: ["tomtoc-wander-t26-5-5l-cordura-ballistic", "tomtoc-wander-t26-5-5l-x-pac"],
  },
  "waterfield/waterfield-shinjuku-laptop-backpack": {
    versions: [
      "waterfield-shinjuku-laptop-backpack-ballistic-nylon",
      "waterfield-shinjuku-laptop-backpack-waxed-canvas",
    ],
  },
  "waterfield/waterfield-shinjuku-sling": {
    versions: ["waterfield-shinjuku-sling-ballistic-nylon", "waterfield-shinjuku-sling-waxed-canvas"],
  },
  "waterfield/waterfield-tech-folio-backpack": {
    versions: ["waterfield-tech-folio-backpack-ballistic-nylon", "waterfield-tech-folio-backpack-waxed-canvas"],
  },
  "waterfield/waterfield-traverse-sling": {
    versions: ["waterfield-traverse-sling-ecopak", "waterfield-traverse-sling-waxed-canvas"],
  },
  "black-ember/black-ember-kompak": {
    versions: ["black-ember-kompak-cordura-velocity", "black-ember-kompak-embertex"],
  },
  "black-ember/black-ember-tkx": { versions: ["black-ember-tkx-cordura-velocity"] },
  "boundary-supply/boundary-supply-arris-hauler-35l": { versions: ["boundary-supply-arris-hauler-35l-nylon-400d-tpu"] },
  "boundary-supply/boundary-supply-rift-sling-4-5l": { versions: ["boundary-supply-rift-sling-4-5l-nylon-400d-tpu"] },
  "fyro/fyro-citta-backpack-18l": { versions: ["fyro-citta-backpack-18l-carbonlite-330d-kodra"] },
  "moment/moment-everything-backpack-17l": {
    versions: ["moment-everything-backpack-17l-urban-ripstop"],
  },
  "moment/moment-everything-travel-pack-28l": { versions: ["moment-everything-travel-pack-28l-urban-ripstop"] },
  "mystery-ranch/mystery-ranch-2-day-assault": { versions: ["mystery-ranch-2-day-assault-500d-cordura"] },
  "mystery-ranch/mystery-ranch-mission-rover-45": { versions: ["mystery-ranch-mission-rover-45-500d-cordura"] },
  "mystery-ranch/mystery-ranch-rip-ruck-15": { versions: ["mystery-ranch-rip-ruck-15-330d-robic"] },
  "mystery-ranch/mystery-ranch-rip-ruck-32": { versions: ["mystery-ranch-rip-ruck-32-330d-robic"] },
  "rework-gear/rework-outbound-travel-pack-30l": { versions: ["rework-outbound-travel-pack-30l-nylon-840d"] },
  "rework-gear/rework-toshi-sling-2-5l-v2": {
    versions: [
      "rework-toshi-sling-2-5l-v2-nylon-840d",
      "rework-toshi-sling-2-5l-v2-nylon-840d-longan",
      "rework-toshi-sling-2-5l-v2-x-pac-x21",
    ],
  },
  "rework-gear/rework-toshi-sling-5l-v2": {
    versions: ["rework-toshi-sling-5l-v2-nylon-840d", "rework-toshi-sling-5l-v2-x-pac-x21"],
  },
  "topo-designs/topo-designs-commuter-backpack-25l": { versions: ["topo-designs-commuter-backpack-25l-nylon"] },
  "topo-designs/topo-designs-daypack-classic-21-6l": { versions: ["topo-designs-daypack-classic-21-6l-nylon"] },
  "topo-designs/topo-designs-global-pro-backpack-24l": { versions: ["topo-designs-global-pro-backpack-24l-nylon"] },
  "topo-designs/topo-designs-klettersack-25l": {
    versions: ["topo-designs-klettersack-25l-duck-camo", "topo-designs-klettersack-25l-nylon"],
  },
  "topo-designs/topo-designs-rover-pack-classic-20l": { versions: ["topo-designs-rover-pack-classic-20l-nylon"] },
  "topo-designs/topo-designs-rover-pack-mini-10l": { versions: ["topo-designs-rover-pack-mini-10l-nylon"] },
  "topo-designs/topo-designs-rover-pack-tech-24-3l": { versions: ["topo-designs-rover-pack-tech-24-3l-nylon"] },
  "able-carry/able-carry-core-sling-mini": {
    versions: [
      "able-carry-core-sling-mini-ripstop",
      "able-carry-core-sling-mini-ultra-200x",
      "able-carry-core-sling-mini-x-pac-vx21",
    ],
  },
  "arcteryx/arcteryx-verro-20-backpack": { versions: ["arcteryx-verro-20-backpack-630d-cordura"] },
  "bagsmart/bagsmart-blast-38l": { versions: ["bagsmart-blast-38l-mesh"] },
  "bagsmart/bagsmart-blast-pro-40l": { versions: ["bagsmart-blast-pro-40l-ripstop-nylon"] },
  "ctactical/ctactical-ct5-neo-sling": {
    versions: [
      "ctactical-ct5-neo-sling-cordura-nylon-1000d",
      "ctactical-ct5-neo-sling-ecopak-eplx600-multicam",
      "ctactical-ct5-neo-sling-ecopak-eplx600-re-cor",
      "ctactical-ct5-neo-sling-ecopak-epx400",
      "ctactical-ct5-neo-sling-robic-ripstop-nylon-420d",
      "ctactical-ct5-neo-sling-ultra200x",
      "ctactical-ct5-neo-sling-ultra400x",
      "ctactical-ct5-neo-sling-ultragrid",
      "ctactical-ct5-neo-sling-waxed-canvas",
      "ctactical-ct5-neo-sling-xpac-vx42",
      "ctactical-ct5-neo-sling-xpac-x50",
    ],
  },
  "evergoods/evergoods-civic-access-sling-1l": {
    versions: [
      "evergoods-civic-access-sling-1l-840d-ballistic",
      "evergoods-civic-access-sling-1l-ultra-200x",
      "evergoods-civic-access-sling-1l-x-pac-x42",
    ],
  },
  "evergoods/evergoods-element-weathershed-22l": { versions: ["evergoods-element-weathershed-22l-420d-nylon-6"] },
  "mission-workshop/mission-workshop-rhake-ls": {
    versions: ["mission-workshop-rhake-ls-ultra-400x", "mission-workshop-rhake-ls-vx21"],
  },
  "mission-workshop/mission-workshop-spar-ultra-8l": { versions: ["mission-workshop-spar-ultra-8l-ultra-400x"] },
  "orbitkey/orbitkey-urban-sling-mini-2l": { versions: ["orbitkey-urban-sling-mini-2l-kodra-nylon"] },
  "osprey/osprey-transporter-roll-top-pack-30l": { versions: ["osprey-transporter-roll-top-pack-30l-nanotough-630d"] },
  "patagonia/patagonia-atom-sling-8l": { versions: ["patagonia-atom-sling-8l-400d-recycled-polyester"] },
  "tortuga/tortuga-expandable-backpack": { versions: ["tortuga-expandable-backpack-630d-recor"] },
  "tortuga/tortuga-travel-backpack-lite-40l": { versions: ["tortuga-travel-backpack-lite-40l-630d-recor"] },
  "dsptch/dsptch-gym-work-pack-ballistic-nylon": { versions: ["dsptch-gym-work-pack-ballistic-nylon-black"] },
  "dsptch/dsptch-mono-sling": {
    versions: ["dsptch-mono-sling-dyneema", "dsptch-mono-sling-ultra-800", "dsptch-mono-sling-x-pac-x50"],
  },
  "dsptch/dsptch-rollpack-rnd-edition": {
    versions: [
      "dsptch-rollpack-rnd-edition-dyneema",
      "dsptch-rollpack-rnd-edition-epx200",
      "dsptch-rollpack-rnd-edition-epx400",
      "dsptch-rollpack-rnd-edition-ultra",
      "dsptch-rollpack-rnd-edition-x-pac-x50",
    ],
  },
  "dsptch/dsptch-ruckpack": {
    versions: ["dsptch-ruckpack-ballistic", "dsptch-ruckpack-dot-grid", "dsptch-ruckpack-dyneema"],
  },
  "dsptch/dsptch-slingpack-small": {
    versions: [
      "dsptch-slingpack-small-ballistic",
      "dsptch-slingpack-small-dyneema",
      "dsptch-slingpack-small-epx400",
      "dsptch-slingpack-small-x-pac-x50",
    ],
  },
  "fjallraven/fjallraven-farden-carry-on-pack-42": { versions: ["fjallraven-farden-carry-on-pack-42-nylon-500d"] },
  "fjallraven/fjallraven-raven-20": { versions: ["fjallraven-raven-20-g-1000"] },
  "fjallraven/fjallraven-raven-28": { versions: ["fjallraven-raven-28-g-1000"] },
  "fjallraven/fjallraven-skule-28": { versions: ["fjallraven-skule-28-polyester-600d"] },
  "tom-bihn/tom-bihn-aeronaut-30": {
    versions: ["tom-bihn-aeronaut-30-ballistic-1050d", "tom-bihn-aeronaut-30-ballistic-630d"],
  },
  "tom-bihn/tom-bihn-pilot": { versions: ["tom-bihn-pilot-ballistic-630d", "tom-bihn-pilot-spectron"] },
  "tom-bihn/tom-bihn-side-effect": {
    versions: ["tom-bihn-side-effect-ballistic-630d", "tom-bihn-side-effect-spectron"],
  },
  "tom-bihn/tom-bihn-side-hustle": {
    versions: ["tom-bihn-side-hustle-ballistic-630d", "tom-bihn-side-hustle-spectron"],
  },
  "tom-bihn/tom-bihn-smart-alec-2": {
    versions: ["tom-bihn-smart-alec-2-ballistic-630d", "tom-bihn-smart-alec-2-spectron"],
  },
  "tom-bihn/tom-bihn-synapse-25": { versions: ["tom-bihn-synapse-25-ballistic-630d", "tom-bihn-synapse-25-spectron"] },
  "tom-bihn/tom-bihn-synik-22": { versions: ["tom-bihn-synik-22-ballistic-630d", "tom-bihn-synik-22-spectron"] },
  "tom-bihn/tom-bihn-synik-26": {
    versions: ["tom-bihn-synik-26-ballistic-630d", "tom-bihn-synik-26-spectron", "tom-bihn-synik-26-x-pac-rx30"],
  },
  "tom-bihn/tom-bihn-techonaut-45": {
    versions: [
      "tom-bihn-techonaut-45-ballistic-1050d",
      "tom-bihn-techonaut-45-ballistic-630d",
      "tom-bihn-techonaut-45-spectron",
    ],
  },
  "bellroy/bellroy-lite-sling-7l": {
    versions: ["bellroy-lite-sling-7l-dura-lite-nylon", "bellroy-lite-sling-7l-dura-lite-ripstop"],
  },
  "bellroy/bellroy-lite-sling-mini-4l": {
    versions: ["bellroy-lite-sling-mini-4l-dura-lite-nylon", "bellroy-lite-sling-mini-4l-dura-lite-ripstop"],
  },
  "evergoods/evergoods-transit-duffel-35l": { versions: ["transit-duffel-35l-nylon", "transit-duffel-35l-x-pac"] },
  "evergoods/evergoods-transit-duffel-25l": { versions: ["transit-duffel-25l-nylon", "transit-duffel-25l-x-pac"] },
  "tortuga/tortuga-daily-carry-pro": { versions: ["tortuga-daily-carry-pro"] },
  "tortuga/tortuga-daypack-pro": { versions: ["tortuga-daypack-pro"] },
  "matador/matador-35l-global-travel-pack": { versions: ["matador-35l-global-travel-pack-nylon-420d-recycled"] },
  "matador/matador-45l-global-travel-pack": { versions: ["matador-45l-global-travel-pack-nylon-420d-recycled"] },
  "able-carry/able-carry-core-sling": {
    versions: ["able-carry-core-sling-ripstop", "able-carry-core-sling-ultra-200x", "able-carry-core-sling-x-pac-vx21"],
  },
  "peak-design/peak-design-outdoor-backpack-18l": {
    versions: ["peak-design-outdoor-backpack-18l-terra-shell-210d"],
  },
  "peak-design/peak-design-outdoor-backpack-25l": {
    versions: ["peak-design-outdoor-backpack-25l-terra-shell-210d"],
  },
  "peak-design/peak-design-outdoor-backpack-45l": {
    versions: ["peak-design-outdoor-backpack-45l-terra-shell-210d"],
  },
  "bellroy/bellroy-lite-daypack-20l": {
    versions: ["bellroy-lite-daypack-20l-dura-lite-nylon"],
  },
  "bellroy/bellroy-lite-ready-pack-18l": {
    versions: ["bellroy-lite-ready-pack-18l-dura-lite-nylon"],
  },
  "nomatic/nomatic-system-travel-backpack-31l": {
    versions: ["nomatic-system-travel-backpack-31l-cordura-500d"],
  },
  "goruck/goruck-gr3-45l": { versions: ["goruck-gr3-45l-cordura-1000d"] },
  "alpaka/alpaka-elements-backpack-pro-24l": {
    versions: [
      "alpaka-elements-backpack-pro-24l-axoflux-400d",
      "alpaka-elements-backpack-pro-24l-axoflux-600d",
      "alpaka-elements-backpack-pro-24l-x-pac-vx42",
      "alpaka-elements-backpack-pro-24l-x-pac-x42",
    ],
  },
  "evergoods/evergoods-civic-daily-tote-24l": {
    versions: ["evergoods-civic-daily-tote-24l-840d-ballistic-nylon"],
  },
  "topo-designs/topo-designs-global-travel-bag-30l": {
    versions: ["topo-designs-global-travel-bag-30l"],
  },
  "peak-design/peak-design-outdoor-sling-7l": {
    versions: ["peak-design-outdoor-sling-7l"],
  },
  "peak-design/peak-design-outdoor-sling-4l": {
    versions: ["peak-design-outdoor-sling-4l"],
  },
  "peak-design/peak-design-outdoor-sling-2l": {
    versions: ["peak-design-outdoor-sling-2l"],
  },
  "alpaka/alpaka-essential-backpack-16l": {
    versions: ["alpaka-essential-backpack-16l-axoflux-210d", "alpaka-essential-backpack-16l-x-pac-vx21"],
  },
  "alpaka/alpaka-essential-backpack-pro-22l": {
    versions: ["alpaka-essential-backpack-pro-22l"],
  },
  "tom-bihn/tom-bihn-bixi": {
    versions: ["tom-bihn-bixi"],
  },
  "tom-bihn/tom-bihn-luminary-15": {
    versions: ["tom-bihn-luminary-15"],
  },
  "aer/aer-travel-pack-4-remix": {
    versions: ["aer-travel-pack-4-remix-cordura"],
  },
  "six-moon-designs/six-moon-designs-all-day-carry-v2-35l": {
    versions: [
      "six-moon-designs-all-day-carry-v2-35l-robic",
      "six-moon-designs-all-day-carry-v2-35l-ultra-200x",
      "six-moon-designs-all-day-carry-v2-35l-vx21",
    ],
  },
  "six-moon-designs/six-moon-designs-all-day-carry-v2-45l": {
    versions: [
      "six-moon-designs-all-day-carry-v2-45l-robic",
      "six-moon-designs-all-day-carry-v2-45l-ultra-200x",
      "six-moon-designs-all-day-carry-v2-45l-vx21",
    ],
  },
  "tomtoc/tomtoc-light-t12-accessory-pouch-1l": {
    versions: [
      "tomtoc-light-t12-accessory-pouch-1l-moss-green-ripstop",
      "tomtoc-light-t12-accessory-pouch-1l-pro-nylon",
      "tomtoc-light-t12-accessory-pouch-1l-rpet-600d",
    ],
  },
  "tomtoc/tomtoc-light-t12-accessory-pouch-1-8l": {
    versions: ["tomtoc-light-t12-accessory-pouch-1-8l-pro-nylon", "tomtoc-light-t12-accessory-pouch-1-8l-rpet-600d"],
  },
  "tomtoc/tomtoc-terra-a27-portable-pouch": {
    versions: ["tomtoc-terra-a27-portable-pouch-recycled-nylon"],
  },
  "tomtoc/tomtoc-navigator-t66-liteway-28l": {
    versions: ["tomtoc-navigator-t66-liteway-28l-ripstop", "tomtoc-navigator-t66-liteway-28l-trail-wanderer"],
  },
  "tomtoc/tomtoc-navigator-t66-liteway-40l": {
    versions: ["tomtoc-navigator-t66-liteway-40l-ripstop", "tomtoc-navigator-t66-liteway-40l-trail-wanderer"],
  },
  "tomtoc/tomtoc-navigator-t67-38l": {
    versions: ["tomtoc-navigator-t67-38l-rpet-1680d"],
  },
  "bagsmart/bagsmart-blast-4-5l-hanging-toiletry-bag": {
    versions: ["bagsmart-blast-4-5l-hanging-toiletry-bag-nylon"],
  },
  "bagsmart/bagsmart-faro-29l": {
    versions: ["bagsmart-faro-29l-300d-oxford"],
  },
  "bagsmart/bagsmart-blast-28l": {
    versions: ["bagsmart-blast-28l-taslon"],
  },
  "bagsmart/bagsmart-faro-light-backpack-0-5": {
    versions: ["bagsmart-faro-light-backpack-0-5-cordura"],
  },
  "nomatic/nomatic-system-travel-backpack-41l": {
    versions: ["nomatic-system-travel-backpack-41l-cordura-500d"],
  },
  "nomatic/nomatic-system-hybrid-sling-3l": {
    versions: ["nomatic-system-hybrid-sling-3l-cordura-500d"],
  },
  "nomatic/nomatic-travel-duffel-bag-40l": {
    versions: ["nomatic-travel-duffel-bag-40l-poly-nylon"],
  },
  "nomatic/nomatic-travel-pouch-0-4l": {
    versions: ["nomatic-travel-pouch-0-4l-1680d"],
  },
  "pioneer-carry/pioneer-carry-global-pouch-xl": {
    versions: ["pioneer-carry-global-pouch-xl-baby-ballistic"],
  },
};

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
      const files = globSync("bags/*/*.yaml", { cwd: data })
        .map((file) => data + file)
        .sort(byCodeUnit);
      expect(inputs.filter((path) => path.startsWith(`${data}bags/`)).sort(byCodeUnit)).toEqual(files);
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

  it("exports a product page that names its size and colour byte for byte, and stops on the size alone", () => {
    const at = (url: string) =>
      publicExportFrom(
        input({}, [
          MODEL.replace("    url: https://maker.example/products/pack-30l-light\n", `    url: ${url}\n`),
          SECOND,
        ]),
      );
    const size = "https://www.peakdesign.com/global/products/travel-backpack?Size=45L";
    const both = `${size}&Color=Coyote+X-Pac%E2%84%A2`;
    const builds = at(both).models.flatMap((model) => model.builds);
    expect(builds.find((build) => build.slug === "example-pack-30l-light")?.productUrl).toBe(both);
    expect(errorOf(() => at(size))).toBe(`data/bags/x/model-0.yaml: build example-pack-30l-light: link.url: ${DROP}`);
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
    const long = "a1".repeat(200_000);
    const text = SECOND.replace("  name: Another Bag 20L\n", `  name: ${long}\n`);
    const message = errorOf(() => exported(one(text)));
    expect(message).toMatch(/name: too_big/);
    expect(message).not.toContain(long.slice(0, 50));
  });

  it('scans a long run of text with an "@" but no address in linear time (35 r10)', () => {
    const run = `${"a1".repeat(100_000)}@`;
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

describe("the export's list caps are checked before any build is exported (35 r14, P3)", () => {
  const modelWith = (id: string, count: number) =>
    [
      `model:\n  id: ${id}\n  brand: second-maker\n  label: Bag ${id}\n  category: backpack\n  carry_modes: [hand]\n  build_class: structured\nvariants:\n`,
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

  it("stops a listing with more than 1000 builds before exporting them", () => {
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
    expect(error.message).toBe("catalogue export: listing: more than 1000 builds listed");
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
    const message = errorOf(() => exported(input({ sources: sourcesWith(`${COPY}#two words`) })));
    expect(message).toBe("data/sources.yaml: (a key of 20 characters).archived: (top): invalid_format");
  });

  it("carries a copy whose page differs from the source's own only in the URL parser's form", () => {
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
    const outputRule = patterns[0] ?? "";
    expect(outputRule.endsWith("$")).toBe(true);
    expect(found[0]).toBe(`${outputRule.slice(0, -1)}(?:#[^\\s]*)?$`);
    const fileRule = new RegExp(found[0] ?? "");
    expect(fileRule.test(`${COPY}#reviews`)).toBe(true);
    expect(fileRule.test(`${COPY}#a b`)).toBe(false);
    expect(new RegExp(outputRule).test(`${COPY}#reviews`)).toBe(false);
  });

  it("keeps the JSON schema's photo address to the public URL rule", () => {
    const file = new URL("../../../schema/carry-journal.schema.json", import.meta.url);
    const json = JSON.parse(readFileSync(file, "utf8")) as { $defs: { photoUrl: { pattern: string } } };
    expect(json.$defs.photoUrl.pattern).toBe(PUBLIC_URL_PATTERN.source);
  });

  it("stops the export on a copy whose page has a dot segment, even when the source's own address has it too", () => {
    const page = "https://www.example.com/products/../../../save/https://www.example.com/p";
    const copy = `https://web.archive.org/web/20261201093000/${page}`;
    expect(errorOf(() => exported(input({ sources: sourcesWith(copy, page) })))).toMatch(
      /^data\/sources\.yaml: \(a key of 20 characters\)\.archived: \(top\): invalid_format(?:; \(top\): invalid_format)*$/,
    );
  });

  it("carries a copy of a page whose address has a locale path such as /en-us/", () => {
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

  const paths = Object.keys(approved);
  it("has exactly the approved bag files and versions", () => {
    const dir = join(repo, "data/bags");
    const files = paths.map((path) => `${path}.yaml`).sort(byCodeUnit);
    expect(globSync("*/*.yaml", { cwd: dir }).sort(byCodeUnit)).toEqual(files);
    for (const [path, { versions, comparison }] of Object.entries(approved)) {
      const file = parseYaml(readFileSync(join(dir, `${path}.yaml`), "utf8")) as {
        model: { id: string };
        variants: { id: string }[];
      };
      expect(file.model.id).toBe(basename(path));
      const ids = comparison ? [...versions, comparison] : [...versions];
      expect(file.variants.map((v) => v.id).sort(byCodeUnit), path).toEqual(ids.sort(byCodeUnit));
    }
  });

  it("exports and lists exactly the approved bags and versions through the strict schema", () => {
    const slugs = paths.map((path) => basename(path)).sort(byCodeUnit);
    expect(catalogue.models.map((m) => m.slug).sort(byCodeUnit)).toEqual(slugs);
    for (const [path, { versions, comparison }] of Object.entries(approved)) {
      const builds = catalogue.models.find((m) => m.slug === basename(path))?.builds ?? [];
      expect(builds.map((b) => b.slug).sort(byCodeUnit), path).toEqual(versions);
      for (const build of builds) {
        const weights = build.otherBuilds.filter((b) => b.comparisonOnly).map((b) => b.slug);
        expect(weights, build.slug).toEqual(comparison ? [comparison] : []);
      }
    }
    const exported = new Set(catalogue.models.flatMap((m) => m.builds.map((b) => b.slug)));
    expect(catalogue.listing.flatMap((m) => m.builds.map((b) => b.slug)).filter((slug) => !exported.has(slug))).toEqual(
      [],
    );
    expect(publicCatalogueSchema.parse(catalogue)).toEqual(catalogue);
  });

  it("gives every build on sale a list price and a product URL, and every build a checked date", () => {
    const missing = builds.flatMap((b) => [
      ...(b.listPrice || b.discontinued ? [] : [`${b.slug}: price`]),
      ...(b.productUrl || b.discontinued ? [] : [`${b.slug}: product URL`]),
      ...(b.weightSource ? [] : [`${b.slug}: checked date`]),
    ]);
    expect(missing).toEqual([]);
  });

  it("gives every discontinued build an archived page and a last-seen date, with no price or product URL", () => {
    const wrong = builds.flatMap(({ slug, discontinued, listPrice, productUrl }) =>
      discontinued && (!discontinued.archived || !discontinued.lastSeen || listPrice || productUrl) ? [slug] : [],
    );
    expect(wrong).toEqual([]);
  });

  it("leaves out only the section's selection and research sentences", () => {
    const withheld: Withheld[] = [];
    readPublicExport(repo, (w) => w.reason === "ownership" && withheld.push(w));
    expect(withheld).toEqual([
      { file: "data/sections/uhmwpe-backpacks.yaml", field: "scope_note", reason: "ownership" },
    ]);
    expect("leftOut" in catalogue.section, "the section exports leftOut again").toBe(false);
  });

  it("withholds exactly the known selection and research sentences in the section file", () => {
    const section = parseYaml(readFileSync(join(repo, "data/sections/uhmwpe-backpacks.yaml"), "utf8")) as {
      scope_note: string;
      exclusions: { reason: string }[];
    };
    // Assert as boolean with fixed message so a failure diff never prints withheld text to public CI logs.
    const scopeNote = withheldSentences(section.scope_note);
    const scopeNoteKnown = ["Which fabrics count is my call, fabric by fabric.", "Three things I look at:"];
    expect(isDeepStrictEqual(scopeNote, scopeNoteKnown), "scope_note's withheld sentences changed").toBe(true);
    const exclusions = section.exclusions.map((e) => withheldSentences(e.reason));
    const exclusionsKnown = [["I found no sign that Able Carry has released a Challenge ULTRA build"]];
    expect(isDeepStrictEqual(exclusions, exclusionsKnown), "exclusions[].reason's withheld sentences changed").toBe(
      true,
    );
  });

  it("withholds no value for want of a source", () => {
    const withheld: Withheld[] = [];
    readPublicExport(repo, (w) => withheld.push(w));
    expect(withheld.filter((w) => w.reason === "no-source")).toEqual([]);
  });

  it("lists each maker and collaborator of the exported bags once, in order (F-8)", () => {
    const names = catalogue.models.flatMap((m) => (m.collab ? [m.brand, m.collab] : [m.brand]));
    expect(catalogue.references.makers.map((m) => m.name)).toEqual([...new Set(names)].sort(byCodeUnit));
  });

  it("carries no ownership sentence, no internal name and nothing from the owner's private files", () => {
    const text = JSON.stringify(catalogue);
    expect(text).not.toMatch(/\bI own\b|\bmy own (?!reviews?\b)|carry\s*index/i);
    const ignored = readFileSync(join(repo, ".gitignore"), "utf8");
    expect(ignored).toMatch(/^\/data\/my-bags\.yaml$/m);
    expect(ignored).toMatch(/^\/data\/my-notes\.yaml$/m);
  });

  it("exports every listed card and a sourced pitch for every bag", () => {
    expect(catalogue.models.every((m) => (m.pitch?.text.trim().length ?? 0) > 0)).toBe(true);
    expect(catalogue.models.every((m) => m.pitch?.source.url.startsWith("https://"))).toBe(true);
    expect(builds.every((b) => b.card !== undefined)).toBe(true);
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
alpha-spec-sheet:
  url: https://alpha.example.com/specs/pack-v1
  kind: maker-other
  publisher: Alpha Maker
alpha-faq:
  url: https://alpha.example.com/faq/pack-v1
  kind: maker-other
  publisher: Alpha Maker
alpha-guide:
  url: https://alpha.example.com/guide/pack-v1
  kind: maker-other
  publisher: Alpha Maker
alpha-load:
  url: https://alpha.example.com/load/pack-v1
  kind: maker-other
  publisher: Alpha Maker
alpha-belt:
  url: https://alpha.example.com/belt/pack-v1
  kind: maker-other
  publisher: Alpha Maker
alpha-lifters:
  url: https://alpha.example.com/lifters/pack-v1
  kind: maker-other
  publisher: Alpha Maker
alpha-frame:
  url: https://alpha.example.com/frame/pack-v1
  kind: maker-other
  publisher: Alpha Maker
alpha-hidden:
  url: https://alpha.example.com/hidden/pack-v1
  kind: maker-other
  publisher: Alpha Maker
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
        carry_modes: ["backpack_straps", "hand"],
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
          short_name: "nylon",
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
    const catalogue = runCard((doc) => {
      const card = cardOf(doc);
      (card.laptop_access as Record<string, unknown>).source = "alpha-spec-sheet";
      card.zips = [
        {
          words: "YKK AquaGuard",
          basis: "page",
          source: "alpha-faq",
          read: "2026-12-06",
          quote: "Built with YKK AquaGuard zippers.",
        },
        {
          words: "YKK #8RC",
          basis: "page",
          source: "alpha-guide",
          read: "2026-12-05",
          quote: "Secondary pockets use #8RC.",
        },
      ];
      (card.max_load as Record<string, unknown>).source = "alpha-load";
      (card.hip_belt as Record<string, unknown>).source = "alpha-belt";
      (card.load_lifters as Record<string, unknown>).source = "alpha-lifters";
      (card.frame_sheet as Record<string, unknown>).source = "alpha-frame";
      (card.hidden_pocket as Record<string, unknown>).source = "alpha-hidden";
    });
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
    expect(card).toEqual({
      opens: {
        value: "clamshell_flat",
        words: "opens flat",
        source: {
          name: "Alpha Maker",
          url: "https://alpha.example.com/products/pack-v1",
          checked: "2026-12-07",
          archived: "https://web.archive.org/web/20261201093000/https://alpha.example.com/products/pack-v1",
        },
      },
      laptopAccess: {
        value: "side_zip",
        source: { name: "Alpha Maker", url: "https://alpha.example.com/specs/pack-v1", checked: "2026-12-07" },
      },
      laptopFits: { value: { inches: 16, device: "MacBook Pro" }, source: null },
      zips: [
        {
          words: "YKK AquaGuard",
          source: { name: "Alpha Maker", url: "https://alpha.example.com/faq/pack-v1", checked: "2026-12-06" },
        },
        {
          words: "YKK #8RC",
          source: { name: "Alpha Maker", url: "https://alpha.example.com/guide/pack-v1", checked: "2026-12-05" },
        },
      ],
      maxLoad: {
        value: {
          grams: 11000,
          pounds: 25,
          metricAsPrinted: "11 kg",
          imperialAsPrinted: "25 lb",
          converted: null,
        },
        source: { name: "Alpha Maker", url: "https://alpha.example.com/load/pack-v1", checked: "2026-12-07" },
      },
      hipBelt: {
        value: "attachment_points",
        words: "sold separately",
        source: { name: "Alpha Maker", url: "https://alpha.example.com/belt/pack-v1", checked: "2026-12-07" },
      },
      loadLifters: {
        value: true,
        source: { name: "Alpha Maker", url: "https://alpha.example.com/lifters/pack-v1", checked: "2026-12-07" },
      },
      frameSheet: {
        value: true,
        words: "HDPE",
        source: { name: "Alpha Maker", url: "https://alpha.example.com/frame/pack-v1", checked: "2026-12-07" },
      },
      bottlePockets: {
        value: { count: 2, kind: "stretch" },
        words: "stretch mesh",
        source: null,
      },
      hiddenPocket: {
        value: true,
        words: "passport",
        source: { name: "Alpha Maker", url: "https://alpha.example.com/hidden/pack-v1", checked: "2026-12-07" },
      },
      luggagePassThrough: {
        value: false,
        source: { name: "Example Reviews", url: "https://reviews.example.com/alpha-pack-v1", checked: "2026-12-07" },
      },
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

  it("exports exactly one external and one internal bottle pocket without modifiers", () => {
    const value = { count: 2, kind: "external_and_internal" };
    const fact = { value, basis: "ours", decided: "2026-12-03" };
    const result = runCard((doc) => {
      cardOf(doc).bottle_pockets = fact;
    });
    expect(result.models[0]?.builds[0]?.card?.bottlePockets).toEqual({ value, words: null, source: null });
    for (const invalid of [
      { value: { ...value, count: 1 } },
      { value: { ...value, count: 3 } },
      { value: { ...value, form: "fold_away" } },
      { value: { ...value, form: "zip_expandable" } },
      { words: "stretch" },
    ]) {
      const message = errorOf(() =>
        runCard((doc) => {
          cardOf(doc).bottle_pockets = { ...fact, ...invalid };
        }),
      );
      expect(message).toContain("card.bottle_pockets");
    }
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

  it("names the file and field when a maker has a malformed site", () => {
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
        "impossible calendar date on card read",
        (doc) => {
          (cardOf(doc).opens as Record<string, unknown>).read = "2026-11-31";
        },
      ],
      [
        "impossible calendar date on pitch decided",
        (doc) => {
          ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).decided = "2026-11-31";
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
    ];
    for (const [label, mutate] of cases) {
      expect(
        errorOf(() => runCard(mutate)),
        label,
      ).not.toBe("");
    }
  });

  it("checks max_load printed precision and converts only a missing unit", () => {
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

    const badLoads: [string, Record<string, unknown>, string][] = [
      ["25 lb and 11.000 kg", { metric: "11.000 kg", imperial: "25 lb" }, "25 lb / 11.000 kg"],
      ["25 lb and 11.0 kg", { metric: "11.0 kg", imperial: "25 lb" }, "25 lb / 11.0 kg"],
      ["25 lb and 12 kg", { metric: "12 kg", imperial: "25 lb" }, "25 lb / 12 kg"],
      ["1 g and 1 lb", { metric: "1 g", imperial: "1 lb" }, "1 g / 1 lb"],
      ["empty load object", {}, "MAX LOAD: 25 LBS"],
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

  it("credits a pitch to the source it cites, whoever published it", () => {
    const { models } = runCard((doc) => {
      ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).source = "alpha-review";
    });
    expect(models[0]?.pitch?.source).toMatchObject({
      name: "Example Reviews",
      url: "https://reviews.example.com/alpha-pack-v1",
    });
  });

  it("matches only real currency codes before or after numbers in a pitch", () => {
    for (const ok of [
      "The CTB26 layout in ULTRA 200X.",
      "The CTB20 layout for daily carry.",
      "The CTB35 layout for longer trips.",
      "The CPL24 clamshell panel loader.",
      "The MPL22 mountain pack.",
      "The CHZ22 half-zip daypack.",
      "The CTB harness carries well.",
    ]) {
      expect(
        runCard((doc) => {
          ((doc.model as Record<string, unknown>).pitch as Record<string, unknown>).text = ok;
        }).models[0]?.pitch?.text,
        ok,
      ).toBe(ok);
    }

    const claimText = "Shares the CTB harness with the CTB20, CTB26, CTB35, CPL24, MPL22 and CHZ22.";
    expect(
      runCard((doc) => {
        doc.claims = [
          {
            id: "ctb-claim",
            kind: "pro",
            text: claimText,
            support: "one review",
            status: "approved",
            sources: ["alpha-review"],
          },
        ];
      }).models[0]?.claims.for[0]?.text,
    ).toBe(claimText);

    for (const bad of [
      "Costs USD 215 at launch.",
      "Costs USD215 at launch.",
      "Costs RON 1200 locally.",
      "Costs RMB 1200 locally.",
      "Costs NTD 3000 locally.",
      "Costs $215 at launch.",
      "Costs 215 USD at launch.",
      "The CTB26 USD layout in ULTRA 200X.",
      "The CTB26 $215 layout in ULTRA 200X.",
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
    expect(jsonBottle.kind.enum).toContain("external_and_internal");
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

it("exports permitted canonical photos with version labels, caption and credit only", () => {
  const data = parseYaml(MODEL);
  const hashes = { avif: "a".repeat(64), webp: "b".repeat(64), avif_large: "c".repeat(64), webp_large: "d".repeat(64) };
  const photo = {
    file: "example-maker/sample",
    trim: { left: 150, right: 250 },
    alt: "Synthetic pack",
    caption: "36L shown",
    credit_text: "Example Maker",
    credit_url: "https://example.com/credit",
    source_page: "https://example.com/source",
    widths: [640, 1000],
    sha256: hashes,
  };
  data.model.photos = [
    { ...photo, versions: ["example-pack-30l-light"] },
    { ...photo, versions: ["example-pack-30l-heavy"] },
  ];
  const made = publicExportFrom(
    input({ brands: BRANDS.replace("  image_permission:\n", "  image_permission:\n    status: granted\n") }, [
      JSON.stringify(data),
    ]),
  );
  const gallery = made.models[0]?.photos;
  expect(gallery).toHaveLength(1);
  expect(gallery?.[0]).toMatchObject({
    caption: "36L shown",
    tile_label: "Light / Heavy · 36L shown",
    viewer_caption: "Synthetic pack · 36L shown",
    trim: { left: 150, right: 250 },
    credit_url: "https://example.com/credit",
    sha256: hashes,
  });
  expect(gallery?.[0]?.versions.map((v) => v.slug)).toEqual(["example-pack-30l-light", "example-pack-30l-heavy"]);
  expect(JSON.stringify(gallery)).not.toContain("source_page");
  const run = () =>
    publicExportFrom(
      input({ brands: BRANDS.replace("  image_permission:\n", "  image_permission:\n    status: granted\n") }, [
        JSON.stringify(data),
      ]),
    );
  data.variants.find((v: { id: string }) => v.id === "example-pack-30l-nylon").weight_g = null;
  data.model.photos = [{ ...photo, versions: ["example-pack-30l-nylon"] }];
  expect(run).toThrow("versions");
  data.variants.find((v: { id: string }) => v.id === "example-pack-30l-heavy").record = "comparison";
  data.model.photos = [{ ...photo, caption: "Synthetic pack", versions: ["example-pack-30l-light"] }];
  expect(run().models[0]?.photos?.[0]?.tile_label).toBe("");
});

it.each(["", "  record: full\n"])(
  "uses the offer's UTC capture day and suppresses even leftover shop fields (%s)",
  (record) => {
    const archived = "https://web.archive.org/web/20230924230000/https://example.com/pack";
    const sources = SOURCES.replace("https://maker.example.com/campaign", archived);
    const text = MODEL.replaceAll(
      / {2}short_name: (Light|Heavy)/g,
      `${record}  discontinued: true\n  page: example-campaign\n  short_name: $1`,
    );
    const catalogue = publicExportFrom(input({ sources }, [text]));
    for (const models of [catalogue.models, catalogue.listing]) {
      expect(models[0]?.builds[0]).toMatchObject({
        discontinued: { lastSeen: "2023-09-24", archived },
        listPrice: null,
        productUrl: null,
        priceSource: null,
      });
    }
    expect(catalogue.section.priceRanges).toEqual([]);
  },
);

describe("a limited release", () => {
  // Light is a sourced limited release and Heavy a sourced regular one; `discontinued` is a separate fact.
  const LIMITED = MODEL.replace("  opening: Front-loading\n", "  opening: Front-loading\n  release: limited\n")
    .replace(FIRST_CHECK, FIRST_CHECK.replace("laptop]", "laptop, release]"))
    .replace("  weight_g: 1234\n", "  weight_g: 1234\n  release: regular\n")
    .replace("    fields: [weight_g]\n", "    fields: [weight_g, release]\n");
  const statuses = (catalogue: ReturnType<typeof publicExportFrom>) =>
    [catalogue.models, catalogue.listing].map((models) =>
      Object.fromEntries(
        (models[0]?.builds ?? []).map((b) => [b.slug, [b.limited ?? false, b.discontinued !== undefined]]),
      ),
    );
  const discontinue = (text: string) => ({
    sources: SOURCES.replace(
      "https://maker.example.com/campaign",
      "https://web.archive.org/web/20230924230000/https://example.com/pack",
    ),
    text: text.replaceAll(
      / {2}short_name: (Light|Heavy)/g,
      "  discontinued: true\n  page: example-campaign\n  short_name: $1",
    ),
  });

  it("is exported as `limited` only for a sourced `release: limited`, apart from `discontinued`", () => {
    const both = discontinue(LIMITED);
    const limitedOnly = statuses(publicExportFrom(input({}, [LIMITED])));
    const discontinued = statuses(publicExportFrom(input({ sources: both.sources }, [both.text])));
    expect(limitedOnly[1]).toEqual(limitedOnly[0]);
    expect(discontinued[1]).toEqual(discontinued[0]);
    expect(limitedOnly[0]).toEqual({
      "example-pack-30l-light": [true, false],
      "example-pack-30l-heavy": [false, false],
    });
    expect(discontinued[0]).toEqual({
      "example-pack-30l-light": [true, true],
      "example-pack-30l-heavy": [false, true],
    });
  });

  it("is withheld when no public check covers the release", () => {
    const unsourced = LIMITED.replace("laptop, release]", "laptop]");
    const catalogue = publicExportFrom(input({}, [unsourced]));
    expect(statuses(catalogue)[0]?.["example-pack-30l-light"]).toEqual([false, false]);
  });
});

it("refuses the reserved photo folder as a brand in the public export", () => {
  const brands = `${BRANDS}\ncarry-journal: {name: Sample, site: https://example.org}`;
  expect(() => publicExportFrom(input({ brands }))).toThrow(/brands.yaml/);
});

it("limits claims to selectable versions and projects them onto the listing", () => {
  const scoped = (ids: string) => MODEL.replace("  kind: con\n", `  kind: con\n  applies_to: [${ids}]\n`);
  const heavy = "example-pack-30l-heavy";
  const light = "example-pack-30l-light";
  for (const ids of ["", "missing", `${heavy}, ${heavy}`, `${heavy}, ${light}`, "example-pack-30l-nylon"]) {
    expect(() => exported(one(scoped(ids)))).toThrow(/applies_to/);
  }
  const data = exported(one(scoped(heavy).replace("shell: [test-200b, test-400a]", "shell: [test-nylon]")));
  expect(data.models[0]?.claims.against[0]?.appliesTo).toEqual([heavy]);
  expect(data.listing[0]?.claims.against).toEqual([]);
  expect(
    exported(one(scoped(light).replace("shell: [test-200b, test-400a]", "shell: [test-nylon]"))).listing[0]?.claims
      .against[0],
  ).not.toHaveProperty("appliesTo");
});

it("rejects a repeated version id in a claim on a bag with three selectable versions", () => {
  const heavy = "example-pack-30l-heavy";
  const third = MODEL.slice(MODEL.indexOf(`- id: ${heavy}`), MODEL.indexOf("- id: example-pack-30l-nylon"))
    .replaceAll(heavy, "example-pack-30l-third")
    .replaceAll("Heavy", "Third");
  const model = MODEL.replace("- id: example-pack-30l-nylon", `${third}- id: example-pack-30l-nylon`);
  const scoped = (id: string) => model.replace("  kind: con\n", `  kind: con\n  applies_to: [${heavy}, ${id}]\n`);
  expect(exported(one(scoped("example-pack-30l-light"))).models[0]?.builds).toHaveLength(3);
  expect(() => exported(one(scoped(heavy)))).toThrow(/applies_to/);
});
