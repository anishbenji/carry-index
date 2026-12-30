import { readFileSync } from "node:fs";
import { join } from "node:path";
import { publicCatalogueSchema } from "@cj/schema";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { NEVER_PUBLIC } from "../src/never-public.ts";
import { neverPublicFields, openShapes, publicSurface, rewriteProblems, strictnessProblems } from "../src/surface.ts";
import { REPO_ROOT } from "./helpers.ts";

const SNAPSHOT = JSON.parse(
  readFileSync(join(REPO_ROOT, "packages", "deploy", "public-surface.json"), "utf8"),
) as string[];
const module = { publicCatalogueSchema };

const archived = "https://web.archive.org/web/20261201093000/https://reviews.example.com/a";
const source = { name: "Example Reviews", title: "Example review", url: "https://reviews.example.com/a", archived };
const claim = {
  text: "Light for its size.",
  buildNote: "Also from the nylon build",
  sources: [{ ...source, version: "nylon version" }],
};
const campaign = {
  name: "Example Maker",
  url: "https://maker.example.com/campaign",
  checked: "2026-12-15",
  archived: "https://web.archive.org/web/20261215113000/https://maker.example.com/campaign",
};
const build = {
  slug: "example-pack-30l",
  name: "Example Pack 30L",
  shortName: "Standard",
  brand: "Example Maker",
  weightGrams: 812,
  capacityLitres: 30,
  fabric: "uhmwpe",
  alsoFabrics: ["nylon"],
  productUrl: "https://maker.example.com/p",
  listPrice: {
    amount: 249.99,
    currency: "EUR",
    rate: { perUsd: 0.9, date: "2026-11-01" },
  },
  dimensionsMm: { height: 457, width: 279, depth: 127 },
  packedSize: {
    mm: { height: 165, width: 225, depth: 65 },
    inches: { height: 6.5, width: 8.9, depth: 2.6 },
    source: campaign,
  },
  expandsTo: {
    litres: 45,
    source: campaign,
    size: {
      mm: { height: 620, width: 310, depth: 210 },
      inches: { height: 24.4, width: 12.2, depth: 8.3, converted: true },
      source: campaign,
    },
  },
  compressesTo: { litres: 25, source: campaign },
  packedWeight: { grams: 470, pounds: 1.04, converted: true, source: campaign },
  shoulderStrap: { minMm: 740, maxMm: 1400, minInches: 29.1, maxInches: 55.1, source: campaign },
  waistFit: { minMm: 680, maxMm: 1050, minInches: 27, maxInches: 41.5, source: campaign },
  fabricAsNamed: "TEST 400A",
  shellFabrics: [{ style: "TEST 400A", family: "TEST A", maker: "Example Maker" }],
  secondaryFabrics: [{ style: "TEST 70N", family: "TEST N" }],
  baseFabric: { style: "TEST 840E", family: "TEST E" },
  opening: "Front-loading",
  laptopInches: 15.5,
  madeIn: { country: "Testland", source, checked: "2026-11-17" },
  capacityEstimated: true,
  capacitySource: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-11-13", archived },
  weightSource: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-11-13", archived },
  priceSource: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-11-13", archived },
  dimensionsSource: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-11-13", archived },
  openingSource: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-11-13", archived },
  laptopSource: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-11-13", archived },
  card: {
    opens: {
      value: "front_panel",
      words: "Front-loading",
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    laptopAccess: {
      value: "own_compartment",
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    laptopFits: {
      value: { inches: 16, device: "MacBook Pro" },
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    zips: [
      {
        words: "YKK AquaGuard",
        source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
      },
    ],
    maxLoad: {
      value: { grams: 11000, pounds: 25, metricAsPrinted: "11 kg", imperialAsPrinted: "25 lb", converted: null },
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    hipBelt: {
      value: "attachment_points",
      words: "sold separately",
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    loadLifters: {
      value: true,
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    frameSheet: {
      value: true,
      words: "HDPE",
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    bottlePockets: {
      value: { count: 2, kind: "external", form: "zip_expandable" },
      words: "stretch woven",
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    hiddenPocket: {
      value: true,
      words: "passport",
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
    luggagePassThrough: {
      value: true,
      source: { name: "Example Maker", url: "https://maker.example.com/p", checked: "2026-12-07", archived },
    },
  },
  converted: { weight: false, dimensions: true },
  imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
  weightFrom: "other-source",
  makerPrintsWeight: {
    figure: "30 oz",
    usPage: true,
    source: { name: "Example Maker", url: "https://maker.example.com/us/p", checked: "2026-12-07", archived },
  },
  dimensionsInches: { height: 18, width: 11, depth: 5, converted: false },
  makerPrintsSize: {
    figure: "20 × 11 × 5 in",
    usPage: true,
    source: { name: "Example Maker", url: "https://maker.example.com/us/p", checked: "2026-12-07", archived },
  },
  gramsPerLitre: 27.1,
  rank: {
    weight: { position: 1, of: 1, line: "The only version listed" },
    gramsPerLitre: { position: 1, of: 1, line: "The only version listed" },
  },
  otherBuilds: [
    {
      slug: "example-pack-30l-nylon",
      name: "Nylon",
      shortName: "nylon",
      weightGrams: 900,
      differenceGrams: -88,
      converted: true,
      imperialWeight: { pounds: 1.98, asPrinted: "31.7 oz", converted: false },
      weightFrom: "other-source",
      comparisonOnly: true,
    },
  ],
};
const scopedClaim = { ...claim, appliesTo: [build.slug] };
const model = {
  slug: "example-pack-30l",
  name: "Example Pack 30L",
  brand: "Example Maker",
  collab: "Partner Maker",
  pitch: { text: "A light travel pack.", source },
  category: "backpack",
  subStyles: ["daypack"],
  carryModes: ["backpack_straps", "hand"],
  buildClass: "ultralight",
  photos: [
    {
      paths: {
        avif: "/photos/maker/sample-aaaaaaaa-640.avif",
        webp: "/photos/maker/sample-bbbbbbbb-640.webp",
        avif_large: "/photos/maker/sample-cccccccc-1000.avif",
        webp_large: "/photos/maker/sample-dddddddd-1000.webp",
      },
      widths: [640, 1000],
      trim: { left: 0, right: 0 },
      sha256: { avif: "a".repeat(64), webp: "b".repeat(64), avif_large: "c".repeat(64), webp_large: "d".repeat(64) },
      alt: "Synthetic pack",
      caption: "Synthetic pack",
      viewer_caption: "Synthetic pack",
      versions: [{ slug: "example-pack", name: "Example Pack" }],
      tile_label: "Example Pack",
      credit_text: "Maker",
      credit_url: "https://example.com/credit",
    },
  ],
  drawings: [
    { view: "front", file: "drawings/example/sketch/example-sketch-front.svg" },
    { view: "open", file: "drawings/example/sketch/example-sketch-open.svg", label: "Pocket" },
    { view: "front", file: "drawings/example-b/sketch/example-b-sketch-front.svg", version: "example-pack-30l" },
    { view: "front", file: "drawings/example-c/sketch/example-c-sketch-front.svg", expanded: true },
    { view: "front", file: "drawings/example-d/sketch/example-d-sketch-front.svg", state: "Backpack" },
  ],
  claims: { for: [scopedClaim], against: [scopedClaim], notes: [scopedClaim] },
  makerSays: [{ appliesTo: [build.slug], text: "Stands up on its own.", sources: [source], notMaker: true }],
  builds: [build, { ...build, slug: "example-pack-second" }],
};
const former = {
  ...model,
  slug: "former-pack",
  claims: { for: [claim], against: [claim], notes: [claim] },
  builds: [
    {
      ...build,
      slug: "former-pack",
      listPrice: null,
      priceSource: null,
      productUrl: null,
      limited: true,
      discontinued: { archived, lastSeen: "2026-12-01" },
    },
  ],
};
const SAMPLE = {
  section: {
    id: "example-section",
    title: "Example section",
    updated: "2026-11-18",
    revision: "AN",
    intro: { scope: "Example packs." },
    priceRanges: [{ currency: "USD", min: 215, max: 425 }],
  },
  models: [model, former],
  listing: [model, former],
  references: {
    makers: [{ name: "Example Maker", url: "https://maker.example.com" }],
    reviews: [{ ...source, kind: "maker-page" }],
    launchCoverage: [{ ...source, kind: "launch-coverage" }],
  },
};

function objectLocations(
  value: unknown,
  at: (string | number)[] = [],
  out: (string | number)[][] = [],
): (string | number)[][] {
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) objectLocations(item, [...at, i], out);
  } else if (typeof value === "object" && value !== null) {
    out.push(at);
    for (const [key, inner] of Object.entries(value)) objectLocations(inner, [...at, key], out);
  }
  return out;
}

function withExtraKey(root: unknown, location: (string | number)[], extra: Record<string, unknown>): unknown {
  const copy = structuredClone(root);
  let node = copy as Record<string | number, unknown>;
  for (const step of location) node = node[step] as Record<string | number, unknown>;
  Object.assign(node, extra);
  return copy;
}

function leafPaths(value: unknown, path: string, out: Set<string>): Set<string> {
  if (Array.isArray(value)) {
    // Photo widths are a tuple. Each declared position needs its own value in the sample.
    for (const [i, item] of value.entries())
      leafPaths(item, path.endsWith(".widths") ? `${path}[${i}]` : `${path}[]`, out);
  } else if (typeof value === "object" && value !== null)
    for (const [key, inner] of Object.entries(value)) leafPaths(inner, `${path}.${key}`, out);
  else out.add(path);
  return out;
}

describe("T8 check 1: the full public catalogue export", () => {
  test("T8 the synthetic sample is a valid export (positive control)", () => {
    expect(publicCatalogueSchema.parse(SAMPLE)).toEqual(SAMPLE);
  });

  test("T8 the sample fills every leaf the schema declares, so the walk below reaches every object", () => {
    const filled = leafPaths(SAMPLE, "publicCatalogueSchema", new Set());
    const declared = publicSurface(module)
      .filter((line) => !line.endsWith(": null"))
      .map((line) => line.slice(0, line.lastIndexOf(": ")));
    expect(declared.length).toBeGreaterThan(100);
    expect(declared.filter((path) => !filled.has(path))).toEqual([]);
  });

  test("T8 every object in the export, at every level, rejects a key the schema does not declare", () => {
    const locations = objectLocations(SAMPLE);
    expect(locations.length).toBeGreaterThan(40);
    const accepted = locations
      .filter((at) => publicCatalogueSchema.safeParse(withExtraKey(SAMPLE, at, { pricePaid: 1 })).success)
      .map((at) => at.join("."));
    expect(accepted).toEqual([]);
  });

  test("T8 each reference-list entry declares its kind as a closed list, and no other source does", () => {
    const kinds = publicSurface(module).filter((line) => line.endsWith(".kind: string"));
    expect(kinds).toEqual([
      "publicCatalogueSchema.listing[].builds[].card.bottlePockets.value.kind: string",
      "publicCatalogueSchema.models[].builds[].card.bottlePockets.value.kind: string",
      "publicCatalogueSchema.references.launchCoverage[].kind: string",
      "publicCatalogueSchema.references.reviews[].kind: string",
    ]);
    const owned = structuredClone(SAMPLE);
    owned.references.reviews[0] = { ...source, kind: "own" };
    expect(publicCatalogueSchema.safeParse(owned).success).toBe(false);
  });

  test("T8 round 3: the build's sources are per figure, the old specSource is gone, and every URL needs https://", () => {
    const lines = publicSurface(module);
    for (const key of ["weightSource", "priceSource", "dimensionsSource", "openingSource", "laptopSource"]) {
      expect(lines).toContain(`publicCatalogueSchema.models[].builds[].${key}.url: string`);
      expect(lines).toContain(`publicCatalogueSchema.models[].builds[].${key}.checked: string`);
      expect(lines).toContain(`publicCatalogueSchema.models[].builds[].${key}: null`);
    }
    expect(lines).toContain("publicCatalogueSchema.models[].builds[].otherBuilds[].converted: boolean");
    expect(lines.filter((line) => line.includes("specSource"))).toEqual([]);
    for (const url of ["https:maker.example.com/p", "https:/maker.example.com/p"]) {
      const bad = { ...SAMPLE, models: [{ ...model, builds: [{ ...build, productUrl: url }] }] };
      expect(publicCatalogueSchema.safeParse(bad).success, url).toBe(false);
    }
  });

  test("T8 its whole surface is in the committed snapshot", () => {
    const lines = publicSurface(module);
    expect(lines.filter((line) => !SNAPSHOT.includes(line))).toEqual([]);
    expect(SNAPSHOT.filter((line) => line.startsWith("publicCatalogueSchema."))).toEqual(lines);
  });

  test("T8 it declares no never-public name, open shape, unsafe default, open record or rewriting check", () => {
    expect(neverPublicFields(module)).toEqual([]);
    expect(openShapes(module)).toEqual([]);
    expect(strictnessProblems(module)).toEqual([]);
    expect(rewriteProblems(module)).toEqual([]);
  });

  test.each([
    ["pricePaid", "sample.pricePaid"],
    ["order_reference", "sample.order_reference"],
    ["purchases", "sample.purchases"],
    ["shippingAddress", "sample.shippingAddress"],
    ["companionNames", "sample.companionNames"],
  ])("T8 a field named %s added to the public catalogue is refused as never-public", (key, path) => {
    const widened = { sample: publicCatalogueSchema.extend({ [key]: z.string() }) };
    expect(neverPublicFields(widened)).toEqual([{ path, rule: "never-public-name" }]);
  });

  test.each([
    ["owned", "sample.owned"],
    ["ownedUnit", "sample.ownedUnit"],
    ["owned_units", "sample.owned_units"],
    ["observation", "sample.observation"],
    ["observations", "sample.observations"],
    ["myNote", "sample.myNote"],
    ["my_notes", "sample.my_notes"],
    ["personalNote", "sample.personalNote"],
  ])("T8 an ownership field named %s added to the public catalogue is refused as never-public", (key, path) => {
    const widened = { sample: publicCatalogueSchema.extend({ [key]: z.string() }) };
    expect(neverPublicFields(widened)).toEqual([{ path, rule: "never-public-name" }]);
  });

  test("T8 the public catalogue's own keys stay clear of the ownership names", () => {
    expect(neverPublicFields(module)).toEqual([]);
  });

  test("T8 the never-public list keeps every name it had", () => {
    for (const name of [
      "purchase",
      "pricePaid",
      "orderReference",
      "address",
      "medicine",
      "personName",
      "recipientName",
    ]) {
      expect(NEVER_PUBLIC).toContain(name);
    }
  });
});
