import { describe, expect, it } from "vitest";
import { catalogueFrom, exportFrom, photosFrom } from "../src/catalogue.ts";
import { photoPath } from "../src/photos.ts";

const AVIF = "a1b2c3d4".repeat(8);
const WEBP = "0f9e8d7c".repeat(8);
const brands = (example: string, partner = "granted") => `
example-maker:
  name: Example Maker
  image_permission: {status: ${example}}
partner-maker:
  name: Partner Maker
  image_permission: {status: ${partner}}
other-maker:
  name: Other Maker
  image_permission: {status: granted}
quiet-maker:
  name: Quiet Maker
noted-maker:
  name: Noted Maker
  image_permission: {note: "Synthetic"}
`;
const row = (changes: Record<string, unknown> = {}) => ({
  file: "example-maker/pack-front",
  alt: "The pack from the front",
  credit_text: "Example Maker",
  source_page: "https://example.com/pack",
  caption: "A synthetic pack",
  versions: ["pack-a"],
  widths: [640, 1000],
  trim: { left: 0, right: 0 },
  sha256: { avif: AVIF, webp: WEBP, avif_large: AVIF, webp_large: WEBP },
  ...changes,
});
const input = (photos: unknown, brandsText = brands("granted"), model: Record<string, unknown> = {}) => ({
  brands: brandsText,
  materials: "cloth: {fibre: UHMWPE, in_uhmwpe_section: {decision: in}}",
  models: [
    {
      path: "data/bags/example-maker/pack.yaml",
      text: JSON.stringify({
        model: {
          id: "pack",
          brand: "example-maker",
          collab: "partner-maker",
          label: "Pack",
          category: "backpack",
          carry_modes: ["hand"],
          photos,
          ...model,
        },
        variants: [{ id: "pack-a", name: "Pack A", fabric: { shell: ["cloth"] }, volume_l: 30, weight_g: 800 }],
      }),
    },
  ],
});

describe("bag photos", () => {
  it("lists the four files of a photo whose maker granted permission, named by their own hashes", () => {
    expect(photosFrom(input([row()]))).toEqual([
      {
        bag: "pack",
        path: "/photos/example-maker/pack-front-a1b2c3d4-640.avif",
        type: "image/avif",
        sha256: AVIF,
        maxBytes: 56_000,
      },
      {
        bag: "pack",
        path: "/photos/example-maker/pack-front-0f9e8d7c-640.webp",
        type: "image/webp",
        sha256: WEBP,
        maxBytes: 103_500,
      },
      {
        bag: "pack",
        path: "/photos/example-maker/pack-front-a1b2c3d4-1000.avif",
        type: "image/avif",
        sha256: AVIF,
        maxBytes: 120_000,
      },
      {
        bag: "pack",
        path: "/photos/example-maker/pack-front-0f9e8d7c-1000.webp",
        type: "image/webp",
        sha256: WEBP,
        maxBytes: 180_000,
      },
    ]);
  });

  it("takes a photo from the collaborator's folder on the collaborator's permission", () => {
    const photo = row({ file: "partner-maker/pack-front" });
    expect(photosFrom(input([photo], brands("asked")))).toHaveLength(4);
    expect(() => photosFrom(input([photo], brands("granted", "refused")))).toThrow("not granted");
  });

  it.each(["not_asked", "asked", "refused"])("stops the build on a photo of a maker that is %s", (status) => {
    const made = input([row()], brands(status));
    const why =
      "data/bags/example-maker/pack.yaml: model.photos.0: its maker's image_permission is not granted in data/brands.yaml";
    expect(() => photosFrom(made)).toThrow(why);
    expect(() => catalogueFrom(made)).toThrow(why);
    const section = "rule: {category: backpack, shell_material: in_uhmwpe_section.decision == in}";
    expect(() => exportFrom({ ...made, section })).toThrow(why);
  });

  it.each(["quiet-maker", "noted-maker"])("stops the build on a photo of %s, with no status on record", (brand) => {
    expect(photosFrom(input(undefined, undefined, { brand }))).toEqual([]);
    expect(() => photosFrom(input([row({ file: `${brand}/pack-front` })], undefined, { brand }))).toThrow(
      "not granted",
    );
  });

  it("stops the build on a photo in another maker's folder, though that maker granted permission", () => {
    expect(() => photosFrom(input([row({ file: "other-maker/pack-front" })]))).toThrow(
      "not in the folder of the model's brand or collab",
    );
  });

  it.each([
    ["no alt text", { alt: undefined }],
    ["empty alt text", { alt: "" }],
    ["no credit", { credit_text: undefined }],
    ["no source", { source_page: undefined }],
    ["null source", { source_page: null }],
    ["null credit link", { credit_url: null }],
    ["a source that is not https", { source_page: "http://example.com/pack" }],
    ["no hashes", { sha256: undefined }],
    ["one hash", { sha256: { avif: AVIF } }],
    ["a hash in upper case", { sha256: { avif: AVIF.toUpperCase(), webp: WEBP } }],
    ["a short hash", { sha256: { avif: AVIF.slice(1), webp: WEBP } }],
    ["an extra format", { sha256: { avif: AVIF, webp: WEBP, jpeg: WEBP } }],
    ["an unknown key", { unexpected: "Pack" }],
    ["a path out of the folder", { file: "example-maker/../pack" }],
    ["a file type in its name", { file: "example-maker/pack.avif" }],
    ["no folder", { file: "pack-front" }],
    ["the old page's folder", { file: "img/pack-front" }],
    ["the old page's folder and no hashes", { file: "img/pack-front", sha256: undefined }],
  ])("stops the build on a photo with %s, naming the row", (_what, changes) => {
    expect(() => photosFrom(input([row(changes)]))).toThrow(/^data\/bags\/example-maker\/pack\.yaml: model\.photos\.0/);
  });

  it("stops the build on a row that is not a photo, and on more than 100 rows", () => {
    expect(() => photosFrom(input(["pack"]))).toThrow("model.photos.0");
    expect(() => photosFrom(input([null]))).toThrow("model.photos.0");
    expect(() => photosFrom(input(Array.from({ length: 101 }, () => row())))).toThrow("model.photos");
  });

  it("publishes none of the old page's photos, and needs no permission for them", () => {
    const old = { file: "img/pack.jpg", role: "card main", permission: "none" };
    expect(photosFrom(input([old], brands("not_asked")))).toEqual([]);
    expect(photosFrom(input(undefined, brands("not_asked")))).toEqual([]);
  });

  it("leaves the exported catalogue as it is without photos", () => {
    expect(catalogueFrom(input([row()]))).toEqual(catalogueFrom(input(undefined)));
  });
});

it("refuses unknown or duplicate version slugs and bad widths", () => {
  for (const changes of [
    { versions: ["missing"] },
    { versions: ["pack-a", "pack-a"] },
    { widths: [640, 640] },
    { widths: [640, 1601] },
    { caption: "x".repeat(241) },
  ]) {
    expect(() => photosFrom(input([row(changes)]))).toThrow();
  }
});
it("merges repeated pictures in first-occurrence order and refuses conflicting attribution", () => {
  expect(photosFrom(input([row(), row()]))).toHaveLength(4);
  for (const changes of [
    { credit_text: "Different" },
    { source_page: "https://example.com/other" },
    { sha256: { avif: AVIF, webp: WEBP, avif_large: "c".repeat(64), webp_large: WEBP } },
  ])
    expect(() => photosFrom(input([row(), row(changes)]))).toThrow("conflict");
});
it("uses the shared abc name vector", () => {
  const hash = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";
  expect(photoPath("ula-equipment/sample", hash, 640, "webp")).toBe("/photos/ula-equipment/sample-ba7816bf-640.webp");
  expect(
    photosFrom(
      input([
        row({ file: "example-maker/sample", sha256: { avif: hash, webp: hash, avif_large: hash, webp_large: hash } }),
      ]),
    )[1]?.path,
  ).toBe("/photos/example-maker/sample-ba7816bf-640.webp");
});

it("requires Carryology's backlink for its photo rows", () => {
  const makers = `${brands("granted")}\ncarryology:\n  name: Carryology\n  image_permission: {status: granted}\n`;
  for (const credit_url of [undefined, "https://example.com/credit"]) {
    expect(() =>
      photosFrom(input([row({ file: "carryology/sample", credit_url })], makers, { brand: "carryology" })),
    ).toThrow("backlink required");
  }
});

it("refuses invalid photo trims including the combined boundary", () => {
  for (const trim of [
    undefined,
    { left: -1, right: 0 },
    { left: 451, right: 0 },
    { left: 1.5, right: 0 },
    { left: 350, right: 350 },
    { left: 450, right: 250 },
    { left: 0, right: 0, extra: 1 },
  ])
    expect(() => photosFrom(input([row({ trim })]))).toThrow();
  expect(photosFrom(input([row({ trim: { left: 450, right: 249 } })]))).toHaveLength(4);
});

it("refuses comparison-only photo versions in the catalogue", () => {
  const made = input([row({ versions: ["comparison-only"] })]);
  const model = made.models[0];
  if (!model) throw new Error("synthetic model missing");
  const data = JSON.parse(model.text);
  data.variants.push({ id: "comparison-only", name: "Synthetic comparison", record: "comparison" });
  model.text = JSON.stringify(data);
  expect(() => photosFrom(made)).toThrow("versions");
});

describe("the reserved photo folder", () => {
  const own = row({ file: "carry-journal/sample", source_page: undefined, credit_text: "Carry Journal" });
  const files = (patch: Record<string, unknown>) => photosFrom(input([{ ...own, ...patch }], brands("refused")));

  it("accepts either matching credit without a maker grant", () => {
    expect(files({})).toHaveLength(4);
    expect(files({ edits: "Cropped", credit_text: "Carry Journal, edited" })).toHaveLength(4);
  });

  it("refuses links, mismatched credits and unknown versions", () => {
    for (const patch of [
      ...[null, "", "https://example.org/photo"].flatMap((url) => [{ source_page: url }, { credit_url: url }]),
      { credit_text: "Example Maker" },
      { credit_text: "Carry Journal, edited" },
      { edits: "Cropped" },
      { versions: ["other"] },
    ])
      expect(() => files(patch)).toThrow(/model.photos.0/);
  });

  it("refuses even an unused maker with the reserved id", () => {
    expect(() => catalogueFrom(input([], `${brands("granted")}carry-journal: {name: Sample}`))).toThrow(/brands.yaml/);
  });
});
