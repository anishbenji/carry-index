import { describe, expect, expectTypeOf, it } from "vitest";
import LINK_SETTINGS from "../../../data/link-settings.json" with { type: "json" };
import { claimVersionsSchema } from "../src/claim-versions.ts";
import type { CatalogueExport, PublicBuild, PublicCatalogue, PublicModel } from "../src/index.ts";
import { publicCatalogueSchema } from "../src/index.ts";
import { PUBLIC_URL_PATTERN, publicUrl } from "../src/public-url.ts";
import LINK_ADDRESSES from "./fixtures/link-addresses.json" with { type: "json" };

declare const URL: new (input: string) => { readonly hostname: string; readonly href: string };

const source = { name: "Example Reviews", title: "Example Pack 30L review", url: "https://reviews.example/pack-30" };

const build: PublicBuild = {
  slug: "example-pack-30l-light",
  name: "Example Pack 30L Light",
  brand: "Example Maker",
  weightGrams: 812,
  capacityLitres: 30,
  fabric: "uhmwpe",
  productUrl: "https://maker.example/products/pack-30l-light",
  listPrice: { amount: 249.99, currency: "USD" },
  dimensionsMm: { height: 457, width: 279, depth: 127 },
  fabricAsNamed: "Test UHMWPE A shell",
  shellFabrics: [{ style: "TEST 400A", family: "TEST A" }],
  opening: "Front-loading",
  laptopInches: 15.5,
  madeIn: {
    country: "Testland",
    source: { name: "Example Maker", title: null, url: "https://maker.example/about" },
    checked: "2026-11-17",
  },
  weightSource: { name: "Example Maker", url: "https://maker.example/products/pack-30l-light", checked: "2026-11-13" },
  priceSource: { name: "Example Maker", url: "https://maker.example/products/pack-30l-light", checked: "2026-11-13" },
  dimensionsSource: {
    name: "Example Maker",
    url: "https://maker.example/products/pack-30l-light",
    checked: "2026-11-13",
  },
  openingSource: { name: "Example Maker", url: "https://maker.example/products/pack-30l-light", checked: "2026-11-13" },
  laptopSource: { name: "Example Maker", url: "https://maker.example/products/pack-30l-light", checked: "2026-11-13" },
  converted: { weight: false, dimensions: true },
  imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
  dimensionsInches: { height: 18, width: 11, depth: 5, converted: false },
  gramsPerLitre: 27.1,
  rank: {
    weight: { position: 1, of: 2, line: "Lightest version listed" },
    gramsPerLitre: { position: 1, of: 2, line: "Lowest weight per litre of the versions listed" },
  },
  otherBuilds: [
    {
      slug: "example-pack-30l-heavy",
      name: "Example Pack 30L Heavy",
      weightGrams: 1234,
      differenceGrams: -422,
      converted: false,
      imperialWeight: { pounds: 2.72, asPrinted: null, converted: true },
      comparisonOnly: false,
    },
  ],
};

const claimSource = { ...source, version: null };
const claim = { text: "Light for its size.", buildNote: null, sources: [claimSource] };

const model: PublicModel = {
  slug: "example-pack-30l",
  name: "Example Pack 30L",
  brand: "Example Maker",
  category: "backpack",
  subStyles: ["travel-pack", "daypack"],
  carryModes: ["backpack_straps", "hand"],
  buildClass: "ultralight",
  drawings: [{ view: "front", file: "drawings/example/sketch/example-sketch-front.svg" }],
  claims: { for: [claim], against: [], notes: [] },
  makerSays: [{ appliesTo: [build.slug], text: "Stands up on its own.", sources: [source] }],
  builds: [build],
};

const sample: PublicCatalogue = {
  section: {
    id: "example-section",
    title: "Example section",
    updated: "2026-11-18",
    revision: "AN",
    intro: { scope: "Example packs with a test shell." },
    priceRanges: [{ currency: "USD", min: 215, max: 425 }],
  },
  models: [model],
  listing: [model],
  references: {
    makers: [{ name: "Example Maker", url: "https://maker.example" }],
    reviews: [{ ...source, kind: "review" }],
    launchCoverage: [],
  },
};

const parse = (value: unknown) => publicCatalogueSchema.safeParse(value);
const withBuild = (patch: Record<string, unknown>) => ({
  ...sample,
  models: [{ ...model, builds: [{ ...build, ...patch }] }],
});
const withModel = (patch: Record<string, unknown>) => ({ ...sample, models: [{ ...model, ...patch }] });

describe("publicCatalogueSchema", () => {
  it("accepts a well-formed export and returns it unchanged", () => {
    expect(publicCatalogueSchema.parse(sample)).toEqual(sample);
  });

  it("accepts a price and a price range past a hundred thousand in the maker's currency", () => {
    const rate = { perUsd: 150, date: "2026-12-24" };
    expect(parse(withBuild({ listPrice: { amount: 1_250_000, currency: "JPY", rate } })).success).toBe(true);
    const priceRanges = [{ currency: "JPY", min: 16_500, max: 1_250_000 }];
    expect(parse({ ...sample, section: { ...sample.section, priceRanges } }).success).toBe(true);
  });

  it("has no place for what no page reads: left-out bags, the selection rule, the approach note or sourcing", () => {
    const section = sample.section;
    expect(parse({ ...sample, section: { ...section, leftOut: [] } }).success).toBe(false);
    for (const extra of [{ tests: [] }, { disqualifier: null }, { approach: null }]) {
      expect(parse({ ...sample, section: { ...section, intro: { ...section.intro, ...extra } } }).success).toBe(false);
    }
    expect(parse(withModel({ sourcing: null })).success).toBe(false);
  });

  it("is a structural superset of the CatalogueExport the current pages read", () => {
    expectTypeOf<PublicCatalogue>().toExtend<CatalogueExport>();
  });

  describe("builds", () => {
    it.each([
      ["a price with no currency", { listPrice: { amount: 249.99 } }],
      ["a currency that is not three capitals", { listPrice: { amount: 249.99, currency: "usd" } }],
      ["a negative price", { listPrice: { amount: -1, currency: "USD" } }],
      ["a price of nothing", { listPrice: { amount: 0, currency: "JPY" } }],
      ["an endless price", { listPrice: { amount: Number.POSITIVE_INFINITY, currency: "JPY" } }],
      ["a product URL over http", { productUrl: "http://maker.example/p" }],
      ["a product URL with no host", { productUrl: "https:///p" }],
      ["a product URL on another scheme", { productUrl: "javascript:alert(1)" }],
      ["a dimension in part millimetres", { dimensionsMm: { height: 457.5, width: 279, depth: 127 } }],
      ["a missing dimension", { dimensionsMm: { height: 457, width: 279 } }],
      ["a checked date that is not ISO", { weightSource: { ...build.weightSource, checked: "13/11/2026" } }],
      ["a price source over http", { priceSource: { ...build.priceSource, url: "http://maker.example/p" } }],
      [
        "a dimensions source with no date",
        { dimensionsSource: { name: "Example Maker", url: "https://maker.example/p" } },
      ],
      ["an opening source with no date", { openingSource: { name: "Example Maker", url: "https://maker.example/p" } }],
      ["a laptop source over http", { laptopSource: { ...build.laptopSource, url: "http://maker.example/p" } }],
      ["an opening source left out", { openingSource: undefined }],
      ["a laptop source left out", { laptopSource: undefined }],
      ["the old specSource key", { specSource: build.weightSource }],
      [
        "an other build with no converted flag",
        { otherBuilds: [{ slug: "x-y", name: "X", weightGrams: 1, differenceGrams: 0, comparisonOnly: true }] },
      ],
      ["a weight source over http", { weightSource: { ...build.weightSource, url: "http://maker.example/p" } }],
      ["a product URL with no slashes after the scheme", { productUrl: "https:maker.example/p" }],
      ["a product URL with one slash after the scheme", { productUrl: "https:/maker.example/p" }],
      ["a made-in with no source", { madeIn: { country: "Testland" } }],
      ["a conversion flag that is not boolean", { converted: { weight: "yes", dimensions: true } }],
      ["no imperial weight", { imperialWeight: undefined }],
      ["an imperial weight of no pounds", { imperialWeight: { ...build.imperialWeight, pounds: 0 } }],
      ["an imperial weight with no conversion flag", { imperialWeight: { pounds: 1.79, asPrinted: null } }],
      [
        "a maker's wording in pounds, not ounces",
        { imperialWeight: { ...build.imperialWeight, asPrinted: "1.79 lb" } },
      ],
      [
        "a maker's wording with more than a number",
        { imperialWeight: { ...build.imperialWeight, asPrinted: "about 28 oz" } },
      ],
      ["an imperial weight with an unknown key", { imperialWeight: { ...build.imperialWeight, kilograms: 0.8 } }],
      ["no inches entry", { dimensionsInches: undefined }],
      ["a size in inches with a dimension missing", { dimensionsInches: { height: 18, width: 11, converted: false } }],
      ["a size in inches of no depth", { dimensionsInches: { ...build.dimensionsInches, depth: 0 } }],
      [
        "an other build with no imperial weight",
        { otherBuilds: [{ ...build.otherBuilds[0], imperialWeight: undefined }] },
      ],
      ["a rank position of zero", { rank: { ...build.rank, weight: { position: 0, of: 2, line: "x" } } }],
      ["a blank version name", { shortName: " " }],
      ["a weight difference in part grams", { otherBuilds: [{ ...build.otherBuilds[0], differenceGrams: 1.5 }] }],
      ["an empty fabric name", { fabricAsNamed: "" }],
      ["an unknown key", { pricePaid: 1 }],
    ])("rejects %s", (_name, patch) => {
      expect(parse(withBuild(patch)).success).toBe(false);
    });

    it("accepts a build with none of the optional facts on file", () => {
      const bare = {
        listPrice: null,
        productUrl: null,
        dimensionsMm: null,
        fabricAsNamed: null,
        opening: null,
        laptopInches: null,
        madeIn: null,
        weightSource: null,
        priceSource: null,
        dimensionsSource: null,
        openingSource: null,
        laptopSource: null,
        rank: null,
        shellFabrics: [],
        otherBuilds: [],
        dimensionsInches: null,
      };
      expect(parse(withBuild(bare)).success).toBe(true);
    });
  });

  describe("models", () => {
    it.each([
      ["a build class outside the list", { buildClass: "rolling" }],
      ["no type", { category: undefined }],
      ["a type outside the list", { category: "other" }],
      ["a sub-style outside the list", { subStyles: ["commuter"] }],
      ["one sub-style that is not in a list", { subStyles: "daypack" }],
      ["an empty list of sub-styles", { subStyles: [] }],
      ["three sub-styles", { subStyles: ["travel-pack", "daypack", "rucksack"] }],
      ["the sub-style under its old name", { subStyle: "daypack" }],
      ["no carry modes", { carryModes: undefined }],
      ["a carry mode outside the list", { carryModes: ["chest"] }],
      ["more carry modes than there are", { carryModes: Array.from({ length: 6 }, () => "hand") }],
      ["the reason for a type, which stays in the data", { categoryReason: "Sold as a satchel." }],
      ["a drawing view outside the list", { drawings: [{ ...model.drawings[0], view: "top" }] }],
      ["a drawing outside the drawings folder", { drawings: [{ view: "front", file: "img/maker/photo.jpg" }] }],
      ["a drawing path that climbs out", { drawings: [{ view: "front", file: "drawings/../data/my-bags.svg" }] }],
      ["a claim with no source", { claims: { ...model.claims, for: [{ ...claim, sources: [] }] } }],
      [
        "a claim source over http",
        { claims: { ...model.claims, for: [{ ...claim, sources: [{ ...claimSource, url: "http://x.example" }] }] } },
      ],
      ["a claim source with no version key", { claims: { ...model.claims, for: [{ ...claim, sources: [source] }] } }],
      [
        "a claim source with an empty version",
        { claims: { ...model.claims, for: [{ ...claim, sources: [{ ...claimSource, version: "" }] }] } },
      ],
      [
        "a maker statement source with a version",
        { makerSays: [{ appliesTo: [build.slug], text: "x", sources: [{ ...source, version: "first version" }] }] },
      ],
      ["a claim with an unknown key", { claims: { ...model.claims, for: [{ ...claim, wordingNote: "x" }] } }],
      ["a claim group outside the three", { claims: { ...model.claims, held: [] } }],
      ["a maker statement with no source", { makerSays: [{ appliesTo: [build.slug], text: "x", sources: [] }] }],
      ["a statement with no versions", { makerSays: [{ text: "x", sources: [source], appliesTo: [] }] }],
      [
        "a statement with a malformed version",
        { makerSays: [{ text: "x", sources: [source], appliesTo: ["Other model"] }] },
      ],
      ["a model with no build", { builds: [] }],
      ["an unknown key", { unexpected: [] }],
    ])("rejects %s", (_name, patch) => {
      expect(parse(withModel(patch)).success).toBe(false);
    });

    it("accepts a claim from another build with the version named on the sources that cover it", () => {
      const other = { ...claimSource, name: "Example Channel", url: "https://video.example.com/watch-1" };
      const mixed = {
        ...claim,
        buildNote: "Also from a video review of the nylon build",
        sources: [claimSource, { ...other, version: "nylon version" }],
      };
      const value = withModel({ claims: { ...model.claims, for: [mixed] } });
      expect(parse(value).success).toBe(true);
      expect(publicCatalogueSchema.parse(value).models[0]?.claims.for[0]?.sources[1]?.version).toBe("nylon version");
    });
  });

  describe("section", () => {
    it.each([
      ["an updated date that is not ISO", { updated: "18 Nov 2026" }],
      ["a revision that is not capital letters", { revision: "an" }],
      ["a price range with a lowercase currency", { priceRanges: [{ currency: "usd", min: 1, max: 2 }] }],
      ["a price range from nothing", { priceRanges: [{ currency: "JPY", min: 0, max: 1_250_000 }] }],
      ["a left-out entry with no reason", { leftOut: [{ name: "x" }] }],
      ["an unknown key", { changelog: [] }],
    ])("rejects %s", (_name, patch) => {
      expect(parse({ ...sample, section: { ...sample.section, ...patch } }).success).toBe(false);
    });
  });

  describe("references", () => {
    it.each([
      ["a maker URL over http", { makers: [{ name: "Example Maker", url: "http://maker.example" }] }],
      ["a review with no URL", { reviews: [{ name: "Example Reviews", title: null }] }],
      ["an unknown list", { owned: [] }],
      ["a review with no kind", { reviews: [source] }],
      ["a review of a kind outside the list", { reviews: [{ ...source, kind: "own" }] }],
      ["launch coverage with no kind", { launchCoverage: [source] }],
    ])("rejects %s", (_name, patch) => {
      expect(parse({ ...sample, references: { ...sample.references, ...patch } }).success).toBe(false);
    });
  });

  it("accepts each listed reference kind", () => {
    for (const kind of [
      "review",
      "video",
      "forum",
      "retailer",
      "maker-page",
      "maker-other",
      "launch-coverage",
      "other",
    ]) {
      const references = { ...sample.references, reviews: [{ ...source, kind }] };
      expect(parse({ ...sample, references }).success, kind).toBe(true);
    }
  });

  describe("a model's collaborator, named as a maker (F-8)", () => {
    it("accepts a model with a collaborating maker, and one without", () => {
      const withCollab = withModel({ collab: "Partner Maker" });
      expect(parse(withCollab).success).toBe(true);
      expect(publicCatalogueSchema.parse(withCollab).models[0]?.collab).toBe("Partner Maker");
      expect(parse(sample).success).toBe(true);
    });

    it.each([
      ["an empty name", ""],
      ["a name that is not text", 7],
      ["a null in place of leaving it out", null],
    ])("rejects %s", (_name, collab) => {
      expect(parse(withModel({ collab })).success).toBe(false);
    });
  });

  describe("an archived copy of a source (F-8)", () => {
    const archived = "https://web.archive.org/web/20261201093000/https://www.example.com/products/pack-30l-light";
    const page = "https://www.example.com/products/pack-30l-light";
    const sourced = { ...source, url: page, archived };
    const checked = { name: "Example Maker", url: page, checked: "2026-11-13", archived };
    const everywhere = (copy: unknown) => {
      const claimed = { ...claim, sources: [{ ...sourced, archived: copy, version: null }] };
      const one = { ...checked, archived: copy };
      return {
        ...sample,
        models: [
          {
            ...model,
            claims: { for: [claimed], against: [], notes: [] },
            makerSays: [
              { appliesTo: [build.slug], text: "Stands up on its own.", sources: [{ ...sourced, archived: copy }] },
            ],
            builds: [
              {
                ...build,
                madeIn: { country: "Testland", source: { ...sourced, archived: copy }, checked: "2026-11-17" },
                weightSource: one,
                priceSource: one,
                dimensionsSource: one,
                openingSource: one,
                laptopSource: one,
              },
            ],
          },
        ],
        references: {
          ...sample.references,
          reviews: [{ ...sourced, archived: copy, kind: "maker-page" }],
          launchCoverage: [{ ...sourced, archived: copy, kind: "launch-coverage" }],
        },
      };
    };

    it("accepts a Wayback Machine copy on every kind of source, and a source without one", () => {
      const result = parse(everywhere(archived));
      expect(result.success).toBe(true);
      expect(result.data?.models[0]?.builds[0]?.weightSource?.archived).toBe(archived);
      expect(result.data?.references.reviews[0]?.archived).toBe(archived);
      expect(parse(sample).success).toBe(true);
    });

    it.each([
      ["a path segment that starts with a dot", "https://www.example.com/.well-known/x"],
      ["a path segment with two dots inside it", "https://www.example.com/a..b"],
      ["a path segment of three dots", "https://www.example.com/..."],
    ])("accepts a copy of a page with %s, an address a browser opens as written", (_name, target) => {
      const copy = `https://web.archive.org/web/20261201093000/${target}`;
      expect(parse(everywhere(copy)).success).toBe(true);
      expect(new URL(copy).href).toBe(copy);
    });

    it("accepts a copy of a page whose host keeps a listed query parameter, written as the Wayback Machine does", () => {
      const copy = "https://web.archive.org/web/20261201093000/https://www.youtube.com/watch?v=abcdefghijk";
      expect(parse(everywhere(copy)).success).toBe(true);
    });

    it.each([
      ["another archive", "https://archive.ph/abcde"],
      ["the Wayback Machine over http", `http://web.archive.org/web/20261201093000/${page}`],
      ["a Save Page Now address, not a snapshot", `https://web.archive.org/save/${page}`],
      ["a timestamp that is not fourteen digits", `https://web.archive.org/web/2026/${page}`],
      ["a snapshot with no page after it", "https://web.archive.org/web/20261201093000/"],
      ["a host that only starts like the archive's", `https://web.archive.org.example.com/web/20261201093000/${page}`],
      ["the archive's host in another case", `https://WEB.archive.org/web/20261201093000/${page}`],
      ["a snapshot of a page over another scheme", "https://web.archive.org/web/20261201093000/ftp://example.com/x"],
      [
        "a snapshot of a preview-token host",
        "https://web.archive.org/web/20261201093000/https://tok123.shopifypreview.com/products/x",
      ],
      [
        "a snapshot of a page with credentials over http",
        "https://web.archive.org/web/20261201093000/http://user:pw@example.com/p",
      ],
      [
        "a snapshot of a page with credentials",
        "https://web.archive.org/web/20261201093000/https://user:pw@example.com/p",
      ],
      ["a snapshot of a page over http", "https://web.archive.org/web/20261201093000/http://example.com/p"],
      ["a snapshot of localhost", "https://web.archive.org/web/20261201093000/https://localhost/p"],
      ["a snapshot of an IP address", "https://web.archive.org/web/20261201093000/https://10.0.0.1/p"],
      ["a snapshot of a page with a port", "https://web.archive.org/web/20261201093000/https://example.com:8080/p"],
      ["a snapshot of a page with a fragment", `https://web.archive.org/web/20261201093000/${page}#reviews`],
      ["a snapshot of a page with an unlisted query", `https://web.archive.org/web/20261201093000/${page}?token=abc`],
      [
        "a snapshot of a listed host with another parameter",
        "https://web.archive.org/web/20261201093000/https://www.youtube.com/watch?v=abcdefghijk&t=1",
      ],
      [
        "a snapshot of a page with a parent segment",
        "https://web.archive.org/web/20261201093000/https://www.example.com/a/../p",
      ],
      [
        "a snapshot of a page with a current segment",
        "https://web.archive.org/web/20261201093000/https://www.example.com/./p",
      ],
      [
        "a snapshot of a page ending in a parent segment",
        "https://web.archive.org/web/20261201093000/https://www.example.com/a/..",
      ],
      [
        "a snapshot of a page ending in a current segment",
        "https://web.archive.org/web/20261201093000/https://www.example.com/a/.",
      ],
      [
        "a snapshot of a page with a parent segment before its query",
        "https://web.archive.org/web/20261201093000/https://www.youtube.com/a/..?v=abcdefghijk",
      ],
      [
        "a snapshot of a page with an encoded parent segment",
        "https://web.archive.org/web/20261201093000/https://www.example.com/%2e%2e/p",
      ],
      [
        "a snapshot of a page with a half-encoded parent segment",
        "https://web.archive.org/web/20261201093000/https://www.example.com/.%2E/p",
      ],
      [
        "a snapshot of a page with an encoded current segment",
        "https://web.archive.org/web/20261201093000/https://www.example.com/%2E/p",
      ],
      [
        "a snapshot whose dot segments climb to a preview-token page",
        "https://web.archive.org/web/20261201093000/https://www.example.com/../../../https://tok.shopifypreview.com/x",
      ],
      [
        "a snapshot whose dot segments climb to a Save Page Now address",
        "https://web.archive.org/web/20261201093000/https://www.example.com/../../../../../save/https://www.example.com/p",
      ],
      ...[
        ["a tab", "\t"],
        ["a line feed", "\n"],
        ["a carriage return", "\r"],
        ["a null", "\x00"],
        ["a start of heading", "\x01"],
        ["a unit separator", "\x1f"],
        ["a delete", "\x7f"],
      ].flatMap(([name = "", char = ""]): [string, string][] => [
        [
          `a snapshot of a page ending in a parent segment and ${name}`,
          `https://web.archive.org/web/20261201093000/https://www.example.com/a/..${char}`,
        ],
        [
          `a snapshot of a page with ${name} in its path`,
          `https://web.archive.org/web/20261201093000/${page}${char}/p`,
        ],
      ]),
      ["an empty address", ""],
      ["a null in place of leaving it out", null],
    ])("rejects %s, wherever the source is", (_name, copy) => {
      const all = everywhere(copy);
      const places: unknown[] = [
        { ...sample, references: { ...sample.references, reviews: all.references.reviews } },
        { ...sample, references: { ...sample.references, launchCoverage: all.references.launchCoverage } },
        withModel({ claims: all.models[0]?.claims }),
        withModel({ makerSays: all.models[0]?.makerSays }),
        withBuild({ madeIn: all.models[0]?.builds[0]?.madeIn }),
        withBuild({ weightSource: all.models[0]?.builds[0]?.weightSource }),
        withBuild({ priceSource: all.models[0]?.builds[0]?.priceSource }),
      ];
      for (const [i, value] of places.entries()) expect(parse(value).success, `place ${i}`).toBe(false);
    });
  });

  it("infers the types from the schema", () => {
    expectTypeOf<PublicBuild["dimensionsMm"]>().toEqualTypeOf<{
      height: number;
      width: number;
      depth: number;
    } | null>();
    expectTypeOf<PublicBuild["imperialWeight"]>().toEqualTypeOf<{
      pounds: number;
      asPrinted: string | null;
      converted: boolean;
    }>();
    expectTypeOf<PublicModel["buildClass"]>().toEqualTypeOf<"structured" | "ultralight" | "packable">();
  });
});

describe("the public URL rule (35 r9, P1)", () => {
  const withUrl = (url: string) => withBuild({ productUrl: url });

  it.each([
    "https://maker.example/products/pack-30",
    "https://maker.example",
    "https://www.youtube.com/watch?v=Y4BG-XaDKCo",
    "https://brooksreview.net/?p=35024",
  ])("accepts %s", (url) => {
    expect(parse(withUrl(url)).success).toBe(true);
  });

  it.each([
    ["credentials", "https://user:secret@maker.example.com/p"],
    ["a user name", "https://user@maker.example.com/p"],
    ["a fragment", "https://maker.example/p#section"],
    ["an empty fragment", "https://maker.example/p#"],
    ["a signed query", "https://cdn.example/preview.pdf?X-Amz-Signature=abc123&X-Amz-Credential=key"],
    ["a token on an allow-listed host", "https://www.youtube.com/watch?v=Y4BG-XaDKCo&token=abc"],
    ["an allow-listed name with a bad value", "https://www.youtube.com/watch?v=not-eleven"],
    ["an empty query", "https://maker.example/p?"],
    ["a port", "https://maker.example:8443/p"],
  ])("rejects a URL with %s", (_name, url) => {
    expect(parse(withUrl(url)).success).toBe(false);
  });

  it.each([
    ["a tab", "\t"],
    ["a line feed", "\n"],
    ["a carriage return", "\r"],
    ["a null", "\x00"],
    ["a start of heading", "\x01"],
    ["a unit separator", "\x1f"],
    ["a delete", "\x7f"],
  ])("rejects a URL with %s, at its end or in its path, as written (75 security r1, P2)", (_name, char) => {
    for (const url of [`https://www.example.com/p${char}`, `https://www.example.com/a${char}b`]) {
      expect(PUBLIC_URL_PATTERN.test(url), JSON.stringify(url)).toBe(false);
      expect(parse(withUrl(url)).success, JSON.stringify(url)).toBe(false);
    }
  });

  it("compares only the host names without regard to case, never a parameter name or the scheme (35 r11)", () => {
    for (const url of [
      "https://WWW.YOUTUBE.COM/watch?v=Y4BG-XaDKCo",
      "https://YOUTUBE.COM/watch?v=Y4BG-XaDKCo",
      "https://BrooksReview.net/?p=35024",
    ]) {
      expect(PUBLIC_URL_PATTERN.test(url), url).toBe(true);
      expect(parse(withUrl(url)).success, url).toBe(true);
    }
    for (const url of ["https://www.youtube.com/watch?V=Y4BG-XaDKCo", "https://brooksreview.net/?P=35024"]) {
      expect(PUBLIC_URL_PATTERN.test(url), url).toBe(false);
      expect(parse(withUrl(url)).success, url).toBe(false);
    }
    expect(PUBLIC_URL_PATTERN.test("HTTPS://maker.example/p")).toBe(false);
  });

  describe("a Shopify visitor-preview host, whose name holds the preview token (35 r15, P1)", () => {
    const previews = [
      "https://shopifypreview.com/x",
      "https://abc123.shopifypreview.com/products/pack",
      "https://ABC123.SHOPIFYPREVIEW.COM/products/pack",
      "https://a.b.shopifypreview.com",
      "https://abc123.ShopifyPreview.com?p=1",
    ];

    it.each(previews)("the schema refuses %s", (url) => {
      expect(PUBLIC_URL_PATTERN.test(url)).toBe(false);
      expect(parse(withUrl(url)).success).toBe(false);
    });

    it.each(previews)("publicUrl stops on %s", (url) => {
      expect(() => publicUrl(url)).toThrow(/^a published URL may not point at a preview host$/);
    });

    const disguised = [
      "https://abc.shopifypreview\u3002com/p",
      "https://abc.shopify\u00ADpreview.com/p",
      "https://abc.shopifypreview\uFF0Ecom/p",
      "https://abc.\uFF33hopifypreview.com/p",
      "https://abc.shopifypreview%2Ecom/p",
    ];

    it.each(disguised)("the schema refuses %s, a preview host once a browser reads it (35 r15 Claude, P3)", (url) => {
      expect(new URL(url).hostname).toBe("abc.shopifypreview.com");
      expect(PUBLIC_URL_PATTERN.test(url)).toBe(false);
      expect(parse(withUrl(url)).success).toBe(false);
    });

    it.each(disguised)("publicUrl stops on %s (35 r15 Claude, P3)", (url) => {
      expect(() => publicUrl(url)).toThrow(/^a published URL may not point at a preview host$/);
    });

    it("refuses any host name that is not plain ASCII, and publicUrl stops on it (35 r15 Claude, P3)", () => {
      for (const url of [
        "https://m\u00E4ker.example/p",
        "https://maker\u200B.example/p",
        "https://maker.example\u3002/p",
      ]) {
        expect(PUBLIC_URL_PATTERN.test(url), url).toBe(false);
        expect(parse(withUrl(url)).success, url).toBe(false);
        expect(() => publicUrl(url), url).toThrow(/^a published URL may name its host in ASCII only$/);
      }
    });

    it("still accepts hosts that only resemble it", () => {
      for (const url of [
        "https://notshopifypreview.com/x",
        "https://shopifypreview.com.example/x",
        "https://maker.example/shopifypreview.com",
      ]) {
        expect(PUBLIC_URL_PATTERN.test(url), url).toBe(true);
        expect(publicUrl(url), url).toBe(url);
      }
    });
  });

  describe("a private or local host", () => {
    const privates = [
      "https://localhost/p",
      "https://LOCALHOST/p",
      "https://localhost./p",
      "https://app.localhost/p",
      "https://printer.local/p",
      "https://Printer.Local./p",
      "https://wiki.corp.internal/p",
      "https://nas.home.arpa/p",
      "https://maker.invalid",
      "https://x.localhost?p=1",
      "https://192.168.1.1/",
      "https://10.0.0.2/a",
      "https://127.0.0.1/x",
      "https://127.1/x",
      "https://2130706433/",
      "https://0x7f000001/",
      "https://intranet/",
      "https://[::1]/",
    ];

    it.each(privates)("the schema refuses %s", (url) => {
      expect(PUBLIC_URL_PATTERN.test(url)).toBe(false);
      expect(parse(withUrl(url)).success).toBe(false);
    });

    it.each(privates)("publicUrl stops on %s", (url) => {
      expect(() => publicUrl(url)).toThrow(/^a published URL may not point at a private or local host$/);
    });

    it("still accepts hosts that only resemble one", () => {
      for (const url of [
        "https://maker.example/p",
        "https://localhost.example/p",
        "https://local.example",
        "https://internal.example.com/p",
        "https://home.arpa.example/p",
        "https://maker.example/localhost",
      ]) {
        expect(PUBLIC_URL_PATTERN.test(url), url).toBe(true);
        expect(publicUrl(url), url).toBe(url);
      }
    });
  });

  it("publicUrl stops on an empty query pair instead of dropping it (35 r18, P3)", () => {
    for (const url of [
      "https://www.youtube.com/watch?&&&",
      "https://www.youtube.com/watch?&v=Y4BG-XaDKCo&",
      "https://www.youtube.com/watch?v=Y4BG-XaDKCo&",
      "https://maker.example/p?&",
    ]) {
      expect(() => publicUrl(url), url).toThrow(/^a published URL's query must follow the link settings rule$/);
      expect(PUBLIC_URL_PATTERN.test(url), url).toBe(false);
    }
  });

  it("matches every setting whole, so an alternation in one cannot escape its anchors (35 r18, P3)", () => {
    const { any_site, own_rule } = LINK_SETTINGS;
    const samples = [
      ...any_site.map((form) => ({ form, host: "maker.example.com" })),
      ...Object.values(own_rule).map(({ host, setting }) => ({ form: setting, host })),
    ].flatMap(({ form, host }) => {
      const found = LINK_ADDRESSES.accepted
        .filter((url) => url.toLowerCase().startsWith(`https://${host}/p?`))
        .map((url) => url.slice(url.indexOf("?") + 1))
        .filter((setting) => new RegExp(`^(?:${form})$`).test(setting));
      expect(found, `an address with ${form}`).not.toEqual([]);
      return found.map((setting) => ({ host, setting }));
    });
    for (const { host, setting } of samples) {
      const at = (query: string) => `https://${host}/p?${query}`;
      expect(publicUrl(at(setting))).toBe(at(setting));
      for (const url of [at(`!${setting}`), at(`${setting}!`), at(`&${setting}`), at(`${setting}&`)]) {
        expect(() => publicUrl(url), url).toThrow(/^a published URL's query must follow the link settings rule$/);
        expect(PUBLIC_URL_PATTERN.test(url), url).toBe(false);
      }
    }
    // The settings stay in one group after the "?", and so does Peak Design's own.
    for (const forms of [any_site.join("|"), ...Object.values(own_rule).map((rule) => rule.setting)]) {
      expect(PUBLIC_URL_PATTERN.source).toContain(`\\?(?:${forms})`);
    }
  });

  // The notes' reader (apps/web/test/markdown.test.ts) and the data schema (tools/test_validate_links.py) run the same file.
  it.each([
    ["accepts", LINK_ADDRESSES.accepted, true],
    ["refuses", LINK_ADDRESSES.refused, false],
  ])("%s the addresses every reader of a link does, as a link and inside a saved copy", (_verb, urls, accepted) => {
    const archived = publicCatalogueSchema.shape.references.shape.reviews.element.shape.archived.unwrap();
    const wrong = urls.filter(
      (url) =>
        parse(withUrl(url)).success !== accepted ||
        archived.safeParse(`https://web.archive.org/web/20261201093000/${url}`).success !== accepted,
    );
    expect(wrong).toEqual([]);
  });

  it("knows these settings and one shop's own, and no others", () => {
    expect(LINK_SETTINGS).toEqual({
      host: "(?=[^/?]{1,253}(?:[/?]|$))(?:(?![xX][nN]--)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)+[A-Za-z]{2,63}",
      any_site: [
        "v=(?:[A-Za-z0-9_-]{11}|[0-9]{10})",
        "p=[0-9]{1,12}",
        "variant=[0-9]{1,16}",
        "country=US",
        "type=nylon",
        "size=(?:[0-9]{1,2}(?:\\.[0-9])?(?:l|in)|standard|compact)",
      ],
      own_rule: {
        "peakdesign.com": {
          host: "www.peakdesign.com",
          setting: "Size=[0-9]{1,2}L&Color=(?:Black|Coyote\\+X-Pac%E2%84%A2)",
        },
      },
    });
  });

  describe("a known setting on any site", () => {
    it.each([
      // A post, a version, a size or a country on a site no list named.
      "https://maker.example/?p=1",
      "https://maker.example/products/pack?variant=55773160177956",
      "https://www.alpakagear.com/products/elements-backpack-pro?variant=46568146731326",
      "https://codeofbell.com/products/x-pod-sling-pack?variant=46568146731326",
      "https://www.bellroy.com/products/venture-ready-sling?size=4l",
      "https://maker.example.com/products/pack?size=4l",
      "https://bellroy.com.example.com/products/pack?size=4l",
      "https://www.heimplanet.com/products/pack?country=US",
      "https://maker.example.com/products/pack?country=US",
      "https://en.heimplanet.com.example.com/products/pack?country=US",
      // A setting its shop does not use.
      "https://en.heimplanet.com/products/taschen-transit-line-travel-pack-28-black?variant=1",
      // Pages that are not products.
      "https://bellroy.com?size=4l",
      "https://bellroy.com/our-materials?size=4l",
      "https://bellroy.com/products/?size=4l",
      "https://bellroy.com/products/venture-ready-sling/reviews?size=4l",
      "https://bellroy.com/products/../account?size=4l",
      "https://bellroy.com/x/products/venture-ready-sling?size=4l",
      "https://en.heimplanet.com/?country=US",
      "https://en.heimplanet.com/pages/materials?country=US",
      "https://en.heimplanet.com/products/?country=US",
      "https://en.heimplanet.com/products/taschen-transit-line-travel-pack-28-black/reviews?country=US",
      "https://en.heimplanet.com/products/../account?country=US",
      // Sizes no list named.
      "https://bellroy.com/products/venture-ready-sling?size=9l",
      "https://bellroy.com/products/venture-ready-pack?size=21l",
      "https://bellroy.com/products/venture-ready-pack?size=16l",
      "https://bellroy.com/products/venture-ready-sling?size=8l",
      "https://bellroy.com/products/venture-ready-sling?size=3.5l",
      "https://bellroy.com/products/venture-ready-sling?size=15l",
      "https://www.peakdesign.com/global/products/travel-backpack?Size=40L&Color=Black",
      "https://www.peakdesign.com/global/products/everyday-sling?Size=5L&Color=Black",
      "https://www.peakdesign.com/global/products/outdoor-sling?Size=8L&Color=Black",
      "https://www.peakdesign.com/global/products/everyday-sling?Size=13L&Color=Black",
      "https://www.peakdesign.com/global/products/city-backpack?Size=17L&Color=Black",
      "https://www.peakdesign.com/global/products/outdoor-backpack?Size=24L&Color=Black",
      // The notes' settings, on a bag's link.
      "https://cdn.shopify.com/s/files/1/a.pdf?v=1700000000",
      "https://www.hyosungtextile.com/en/product/view?type=nylon",
    ])("publishes %s as written", (url) => {
      expect(publicUrl(url)).toBe(url);
      expect(publicUrl(`${url}#reviews`)).toBe(url);
      expect(parse(withBuild({ productUrl: url })).success).toBe(true);
    });

    it.each([
      ["two known settings", "https://maker.example.com/p?variant=1&size=4l"],
      ["a tracking tag", "https://maker.example.com/p?utm_source=news"],
      ["a tracking tag after a known setting", "https://maker.example.com/p?variant=1&utm_source=news"],
      ["an unknown setting", "https://maker.example.com/p?color=black"],
      ["an access token", "https://maker.example.com/p?token=1"],
      ["a size with two decimals", "https://maker.example.com/p?size=2.55l"],
      ["a size of three digits", "https://maker.example.com/p?size=100l"],
      ["a size without its unit", "https://maker.example.com/p?size=20"],
      ["another type", "https://maker.example.com/p?type=polyester"],
      ["an encoded value", "https://maker.example.com/p?size=%34l"],
      ["a host with a trailing dot", "https://maker.example.com./p?size=4l"],
      ["a port", "https://maker.example.com:8443/p?size=4l"],
      ["a known setting on Peak Design's shop", "https://www.peakdesign.com/products/pack?variant=1"],
      ["a known setting on Peak Design's bare host", "https://peakdesign.com/products/pack?size=20l"],
      ["a known setting on Peak Design's support host", "https://Support.PeakDesign.com/hc?p=1"],
      ["a known setting on Peak Design's shop with a trailing dot", "https://www.peakdesign.com./p?variant=1"],
    ])("refuses %s", (_name, url) => {
      expect(() => publicUrl(url)).toThrow(/^a published URL's query must follow the link settings rule$/);
      expect(parse(withBuild({ productUrl: url })).success).toBe(false);
    });
  });

  describe("Peak Design's size and colour links", () => {
    const shop = "https://www.peakdesign.com/global/products";
    const coyote = "Coyote+X-Pac%E2%84%A2";

    it.each([
      `${shop}/city-backpack?Size=15L&Color=Black`,
      `${shop}/city-backpack?Size=22L&Color=Black`,
      `${shop}/outdoor-backpack?Size=18L&Color=Black`,
      `${shop}/outdoor-sling?Size=2L&Color=Black`,
      `${shop}/outdoor-sling?Size=4L&Color=Black`,
      `${shop}/outdoor-sling?Size=7L&Color=Black`,
      `${shop}/outdoor-backpack?Size=25L&Color=Black`,
      `${shop}/outdoor-backpack?Size=45L&Color=Black`,
      `${shop}/travel-backpack?Size=20L&Color=Black`,
      `${shop}/travel-backpack?Size=30L&Color=Black`,
      `${shop}/travel-backpack?Size=30L&Color=${coyote}`,
      `${shop}/travel-backpack?Size=45L&Color=Black`,
      `${shop}/travel-backpack?Size=45L&Color=${coyote}`,
      `${shop}/travel-duffel?Size=35L&Color=Black`,
      `${shop}/travel-duffel?Size=35L&Color=${coyote}`,
      `${shop}/travel-duffel?Size=50L&Color=Black`,
      `${shop}/travel-duffel?Size=50L&Color=${coyote}`,
      `${shop}/travel-duffel?Size=65L&Color=Black`,
      `${shop}/travel-duffel?Size=80L&Color=Black`,
      `${shop}/everyday-sling?Size=3L&Color=Black`,
      `${shop}/everyday-sling?Size=6L&Color=Black`,
      `${shop}/everyday-sling?Size=10L&Color=Black`,
    ])("publishes %s as written", (url) => {
      expect(publicUrl(url)).toBe(url);
      expect(parse(withBuild({ productUrl: url })).success).toBe(true);
    });

    const page = `${shop}/travel-backpack`;
    it.each([
      ["a size alone, which opens the 20L", `${page}?Size=45L`],
      ["a colour alone", `${page}?Color=Black`],
      ["the colour before the size", `${page}?Color=Black&Size=45L`],
      ["a third parameter", `${page}?Size=45L&Color=Black&ref=x`],
      ["a parameter before the two", `${page}?ref=x&Size=45L&Color=Black`],
      ["a repeated size", `${page}?Size=45L&Size=30L`],
      ["a repeated size before the colour", `${page}?Size=45L&Size=30L&Color=Black`],
      ["a repeated colour", `${page}?Size=45L&Color=Black&Color=Black`],
      ["an empty pair at the end", `${page}?Size=45L&Color=Black&`],
      ["an empty pair between the two", `${page}?Size=45L&&Color=Black`],
      ["another colour", `${page}?Size=45L&Color=Sage`],
      ["a listed colour with more after it", `${page}?Size=45L&Color=Blackout`],
      ["the second colour cut short", `${page}?Size=45L&Color=Coyote+X-Pac`],
      ["the second colour with its sign unencoded", `${page}?Size=45L&Color=Coyote+X-Pac\u2122`],
      ["an empty colour", `${page}?Size=45L&Color=`],
      ["the 6L alone", `${shop}/everyday-sling?Size=6L`],
      ["the 10L with a digit after it", `${shop}/everyday-sling?Size=100L&Color=Black`],
      ["a size without its unit", `${page}?Size=45&Color=Black`],
      ["the 15L with its unit in lower case", `${shop}/city-backpack?Size=15l&Color=Black`],
      ["the 22L with a digit after it", `${shop}/city-backpack?Size=220L&Color=Black`],
      ["the 22L alone, which opens the 15L", `${shop}/city-backpack?Size=22L`],
      ["the names in another case", `${page}?size=45L&color=Black`],
      ["the shop's bare host", "https://peakdesign.com/global/products/travel-backpack?Size=45L&Color=Black"],
      ["the maker's support host", "https://support.peakdesign.com/products/travel-backpack?Size=45L&Color=Black"],
      ["another maker's host", "https://maker.example.com/products/pack?Size=45L&Color=Black"],
      ["a host that starts like the shop's", "https://www.peakdesign.com.example.com/p?Size=45L&Color=Black"],
      ["a host that ends like the shop's", "https://www-peakdesign.example.com/p?Size=45L&Color=Black"],
    ])("refuses %s", (_name, url) => {
      expect(() => publicUrl(url)).toThrow(/^a published URL's query must follow the link settings rule$/);
      expect(parse(withBuild({ productUrl: url })).success).toBe(false);
    });

    it("refuses credentials and a port, and publishes a link only without its fragment", () => {
      const query = "Size=45L&Color=Black";
      const [host, path] = ["www.peakdesign.com", "/global/products/travel-backpack"];
      for (const user of ["user:secret", "user"]) {
        const url = `https://${user}@${host}${path}?${query}`;
        expect(() => publicUrl(url), url).toThrow(/^a published URL may not carry credentials$/);
        expect(PUBLIC_URL_PATTERN.test(url), url).toBe(false);
      }
      const port = `https://${host}:8443${path}?${query}`;
      expect(() => publicUrl(port)).toThrow(/^a published URL's query must follow the link settings rule$/);
      expect(PUBLIC_URL_PATTERN.test(port)).toBe(false);
      expect(PUBLIC_URL_PATTERN.test(`${page}?${query}#reviews`)).toBe(false);
      expect(publicUrl(`${page}?${query}#reviews`)).toBe(`${page}?${query}`);
    });
  });

  describe("Bellroy's size links", () => {
    const sling = "https://bellroy.com/products/venture-ready-sling";
    const messenger = "https://bellroy.com/products/venture-messenger";
    const duffel = "https://bellroy.com/products/venture-ready-duffel";
    const pack = "https://bellroy.com/products/venture-ready-pack";
    const travel = "https://bellroy.com/products/lite-travel-pack";
    const pouch = "https://bellroy.com/products/example-pouch";

    it.each([
      `${sling}?size=2.5l`,
      `${sling}?size=3l`,
      `${sling}?size=5l`,
      `${sling}?size=7l`,
      `${sling}?size=4l`,
      `${messenger}?size=14in`,
      `${messenger}?size=16in`,
      `${pack}?size=26l`,
      `${travel}?size=30l`,
      `${travel}?size=38l`,
      `${duffel}?size=40l`,
      `${duffel}?size=55l`,
      `${sling}?size=6l`,
      `${pack}?size=13l`,
      `${pack}?size=20l`,
      `${pack}?size=22l`,
      `${pack}?size=28l`,
      `${pouch}?size=standard`,
      `${pouch}?size=compact`,
    ])("publishes %s as written", (url) => {
      expect(publicUrl(url)).toBe(url);
      expect(publicUrl(`${url}#slide-0`)).toBe(url);
      expect(parse(withBuild({ productUrl: url })).success).toBe(true);
    });

    it.each([
      ["the colour and material the shop adds", `${sling}?color=black&material=baida_nylon&size=4l`],
      ["another parameter alone", `${sling}?color=black`],
      ["a parameter after the size", `${sling}?size=4l&ref=x`],
      ["a parameter before the size", `${sling}?ref=x&size=4l`],
      ["a repeated size", `${sling}?size=4l&size=4l`],
      ["an empty pair", `${sling}?size=4l&`],
      ["an empty size", `${sling}?size=`],
      ["a listed size with more after it", `${sling}?size=4lx`],
      ["a named size in another case", `${pouch}?size=Standard`],
      ["a named size with more after it", `${pouch}?size=compact-plus`],
      ["a named size that is not listed", `${pouch}?size=large`],
      ["two named sizes", `${pouch}?size=standard|compact`],
      ["another character for the point", `${sling}?size=2x5l`],
      ["the size in another case", `${sling}?size=4L`],
      ["the name in another case", `${sling}?Size=4l`],
      ["a port", "https://bellroy.com:8443/products/venture-ready-sling?size=4l"],
    ])("refuses %s", (_name, url) => {
      expect(() => publicUrl(url)).toThrow(/^a published URL's query must follow the link settings rule$/);
      expect(parse(withBuild({ productUrl: url })).success).toBe(false);
    });
  });

  describe("HEIMPLANET's country links", () => {
    const shop = "https://en.heimplanet.com/products";
    const pack = `${shop}/taschen-transit-line-travel-pack-28-black`;

    it.each([
      `${pack}?country=US`,
      pack,
      `${shop}/carry-essentials-commuter-pack-schwarz`,
      "https://en.heimplanet.com/pages/materials",
    ])("allows %s", (url) => {
      expect(publicUrl(url)).toBe(url);
      expect(parse(withBuild({ productUrl: url })).success).toBe(true);
    });

    it.each([
      ["another country", `${pack}?country=DE`],
      ["the country in another case", `${pack}?country=us`],
      ["the name in another case", `${pack}?Country=US`],
      ["no country", `${pack}?country=`],
      ["more after the country", `${pack}?country=USA`],
      ["a second parameter after it", `${pack}?country=US&variant=1`],
      ["a second parameter before it", `${pack}?variant=1&country=US`],
      ["the country twice", `${pack}?country=US&country=US`],
    ])("refuses %s", (_name, url) => {
      expect(() => publicUrl(url)).toThrow(/^a published URL's query must follow the link settings rule$/);
      expect(parse(withBuild({ productUrl: url })).success).toBe(false);
    });
  });

  describe("publicUrl", () => {
    it("returns a URL that already follows the rule unchanged, byte for byte", () => {
      for (const url of [
        "https://maker.example/products/pack-30",
        "https://Maker.example/A%20b/",
        "https://www.youtube.com/watch?v=Y4BG-XaDKCo",
        "https://nomadsnation.com/?p=104640",
        "https://reworkgear.com/products/toshi-pack-20l-v2?variant=55773160177956",
        "https://www.codeofbell.com/products/x-pod-sling-pack?variant=46568146731326",
        "https://alpakagear.com/products/elements-backpack-pro?variant=46568146731326",
      ]) {
        expect(publicUrl(url)).toBe(url);
      }
    });

    it("drops a fragment silently, and stops on any query parameter it would have to drop (35 r10)", () => {
      expect(publicUrl("https://maker.example/p#reviews")).toBe("https://maker.example/p");
      expect(publicUrl("https://www.youtube.com/watch?v=Y4BG-XaDKCo#t=30")).toBe(
        "https://www.youtube.com/watch?v=Y4BG-XaDKCo",
      );
      for (const url of [
        "https://cdn.example/preview.pdf?X-Amz-Signature=abc&X-Amz-Credential=k#page=2",
        "https://www.youtube.com/watch?t=30&v=Y4BG-XaDKCo",
        "https://www.youtube.com/watch?v=Y4BG-XaDKCo&si=share-token",
        "https://www.youtube.com/watch?v=too-short",
        "https://reworkgear.com/products/pack?variant=55773160177956&srsltid=tracking",
        "https://reworkgear.com/products/pack?variant=55773160177956&variant=55773160177956",
        "https://reworkgear.com/products/pack?variant=55773160177956x",
        "https://reworkgear.com/products/pack?variant=",
        "https://reworkgear.com/products/pack?preview_key=1",
        "https://alpakagear.com/products/elements-backpack-pro?variant=46568146731326&srsltid=tracking",
        "https://alpakagear.com/products/elements-backpack-pro?variant=black",
        "https://www.codeofbell.com/products/x-pod-sling-pack?variant=46568146731326&srsltid=tracking",
        "https://www.codeofbell.com/products/x-pod-sling-pack?variant=arid",
        "https://www.codeofbell.com/products/x-pod-sling-pack?preview_key=1",
      ]) {
        expect(() => publicUrl(url), url).toThrow(/^a published URL's query must follow the link settings rule$/);
      }
    });

    it("finds a host's listed parameter whatever the host's case, on youtube.com, www. and m. alike (35 r10)", () => {
      for (const url of [
        "https://youtube.com/watch?v=Y4BG-XaDKCo",
        "https://m.youtube.com/watch?v=Y4BG-XaDKCo",
        "https://WWW.YouTube.com/watch?v=Y4BG-XaDKCo",
        "https://BrooksReview.net/?p=35024",
      ]) {
        expect(publicUrl(url), url).toBe(url);
        expect(parse(withBuild({ productUrl: url })).success, url).toBe(true);
      }
    });

    it("refuses credentials instead of dropping them, and leaves anything but https for the schema to refuse", () => {
      expect(() => publicUrl("https://user:secret@maker.example.com/p")).toThrow(/credentials/);
      expect(publicUrl("http://maker.example/p?x=1")).toBe("http://maker.example/p?x=1");
    });

    it.each([
      ["a null at the end, after a parent segment", "https://www.example.com/a/..\x00"],
      ["a delete at the end", "https://www.example.com/p\x7f"],
      ["a tab in the path", "https://www.example.com/a\tb"],
      ["a line feed in the fragment it would drop", "https://www.example.com/p#a\nb"],
      ["a unit separator before the scheme", "\x1fhttps://www.example.com/p"],
      ["a carriage return in an address that is not https", "http://www.example.com/p\r"],
    ])("refuses %s before any URL parser reads it (75 security r1, P2)", (_name, url) => {
      expect(() => publicUrl(url), JSON.stringify(url)).toThrow(/^a published URL may not hold a control character$/);
    });
  });
});

describe("a build's names keep the public bounds (35 r9, P2)", () => {
  it.each([
    ["a name over 200 characters", { name: "a".repeat(201) }],
    ["a brand over 200 characters", { brand: "a".repeat(201) }],
    ["a slug over 120 characters", { slug: "a".repeat(121) }],
  ])("rejects %s", (_name, patch) => {
    expect(parse(withBuild(patch)).success).toBe(false);
  });

  it("accepts names at the bounds", () => {
    expect(parse(withBuild({ name: "a".repeat(200), brand: "b".repeat(200) })).success).toBe(true);
  });
});

describe("card facts and pitch (task 111)", () => {
  const checked = {
    name: "Example Maker",
    url: "https://maker.example.com/products/pack-30l-light",
    checked: "2026-12-07",
  };
  const pitchSource = {
    name: "Example Maker",
    title: null,
    url: "https://maker.example.com/products/pack-30l-light",
  };
  const fullCard = {
    opens: { value: "front_panel", words: "Front-loading", source: checked },
    laptopAccess: { value: "own_compartment", source: checked },
    laptopFits: { value: { inches: 16, device: "MacBook Pro" }, source: null },
    zips: [{ words: "YKK AquaGuard", source: checked }],
    maxLoad: {
      value: { grams: 11000, pounds: 25, metricAsPrinted: "11 kg", imperialAsPrinted: "25 lb", converted: null },
      source: checked,
    },
    hipBelt: { value: "attachment_points", words: "sold separately", source: checked },
    loadLifters: { value: true, source: checked },
    frameSheet: { value: true, words: "HDPE", source: checked },
    bottlePockets: {
      value: { count: 2, kind: "external", form: "zip_expandable" },
      words: null,
      source: null,
    },
    hiddenPocket: { value: true, words: "passport", source: checked },
    luggagePassThrough: { value: true, source: checked },
  };
  const emptyCard = {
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

  it("accepts a full card with page and ours facts, an all-null card, and a model pitch", () => {
    expect(parse(withBuild({ card: fullCard })).success).toBe(true);
    expect(parse(withBuild({ card: emptyCard })).success).toBe(true);
    expect(parse(withModel({ pitch: { text: "A light travel pack.", source: pitchSource } })).success).toBe(true);
  });

  it.each([
    ["a missing card row", { ...fullCard, hiddenPocket: undefined }],
    ["an unknown card row (including also)", { ...fullCard, also: [] }],
    ["opens without maker words", { ...fullCard, opens: { value: "clamshell", source: checked } }],
    ["opens with unknown enum", { ...fullCard, opens: { value: "panel", words: "Panel", source: checked } }],
    ["laptopFits without device", { ...fullCard, laptopFits: { value: { inches: 16 }, source: null } }],
    ["laptopFits with bare number", { ...fullCard, laptopFits: { value: 16, source: null } }],
    ["zips with null source", { ...fullCard, zips: [{ words: "YKK", source: null }] }],
    ["zips over max 4", { ...fullCard, zips: Array(5).fill({ words: "YKK", source: checked }) }],
    ["hipBelt optional", { ...fullCard, hipBelt: { value: "optional", words: null, source: checked } }],
    [
      "bottlePockets unknown kind",
      { ...fullCard, bottlePockets: { value: { count: 2, kind: "mesh" }, words: null, source: null } },
    ],
    [
      "bottlePockets count over 6",
      { ...fullCard, bottlePockets: { value: { count: 7, kind: "stretch" }, words: null, source: null } },
    ],
    [
      "maxLoad malformed metric string",
      {
        ...fullCard,
        maxLoad: {
          value: { grams: 11000, pounds: 25, metricAsPrinted: "11 kilos", imperialAsPrinted: "25 lb", converted: null },
          source: checked,
        },
      },
    ],
    [
      "a source carrying a version label",
      { ...fullCard, loadLifters: { value: true, source: { ...checked, version: "v1" } } },
    ],
    ["markup in words", { ...fullCard, frameSheet: { value: true, words: "<b>HDPE</b>", source: checked } }],
    ["an @ sign in words", { ...fullCard, frameSheet: { value: true, words: "a@example.com", source: checked } }],
    ["extra key on a fact", { ...fullCard, loadLifters: { value: true, source: checked, quote: "raw" } }],
  ])("rejects %s", (_name, card) => {
    expect(parse(withBuild({ card })).success).toBe(false);
  });

  it.each([
    ["empty pitch text", { text: "", source: pitchSource }],
    ["pitch text over 200 chars", { text: "a".repeat(201), source: pitchSource }],
    ["markup in pitch text", { text: "<em>Light</em> pack.", source: pitchSource }],
    ["an @ sign in pitch text", { text: "Ask test@example.com.", source: pitchSource }],
    ["extra key on pitch", { text: "A light pack.", source: pitchSource, decided: "2026-12-03" }],
  ])("rejects %s", (_name, pitch) => {
    expect(parse(withModel({ pitch })).success).toBe(false);
  });
});

it("bounds and closes every public photo field", () => {
  const schema = publicCatalogueSchema.shape.models.element.shape.photos.unwrap();
  const hash = "a".repeat(64);
  const p = {
    paths: {
      avif: "/photos/maker/sample-aaaaaaaa-640.avif",
      webp: "/photos/maker/sample-aaaaaaaa-640.webp",
      avif_large: "/photos/maker/sample-aaaaaaaa-1000.avif",
      webp_large: "/photos/maker/sample-aaaaaaaa-1000.webp",
    },
    widths: [640, 1000],
    trim: { left: 0, right: 0 },
    sha256: { avif: hash, webp: hash, avif_large: hash, webp_large: hash },
    alt: "Synthetic",
    caption: "Synthetic",
    viewer_caption: "Synthetic",
    versions: [{ slug: "sample", name: "Sample" }],
    tile_label: "",
    credit_text: "Maker",
    credit_url: "https://example.com/credit",
  };
  expect(schema.safeParse([p]).success).toBe(true);
  for (const bad of [
    { ...p, source_page: "https://example.com/source" },
    { ...p, caption: "x".repeat(241) },
    { ...p, trim: { left: 350, right: 350 } },
    { ...p, trim: { left: 450, right: 250 } },
    { ...p, trim: { left: 451, right: 0 } },
    { ...p, credit_url: "https://localhost/a" },
    { ...p, credit_url: "https://example.com/?token=x" },
    { ...p, paths: { ...p.paths, webp: "/private/a.webp" } },
    { ...p, paths: { ...p.paths, webp: "/photos/maker/sample-aaaaaaaa-600.webp" } },
    { ...p, sha256: { ...p.sha256, extra: hash } },
  ])
    expect(schema.safeParse([bad]).success).toBe(false);
  expect(schema.safeParse(Array(101).fill(p)).success).toBe(false);
});

it("requires a real calendar day and a safe replay for a discontinued build", () => {
  const schema = publicCatalogueSchema.shape.models.element.shape.builds.element;
  const archived = "https://web.archive.org/web/20230924230000/https://example.com/pack";
  const accepts = (lastSeen: string, url = archived) =>
    schema.safeParse({
      ...build,
      listPrice: null,
      priceSource: null,
      productUrl: null,
      discontinued: { lastSeen, archived: url },
    }).success;
  expect(accepts("2023-09-24")).toBe(true);
  expect(accepts("2023-02-29")).toBe(false);
  expect(accepts("2023-09-24", archived.replace("https://example", "http://example"))).toBe(false);
  expect(accepts("2023-09-24", `${archived}/../../other`)).toBe(false);
});

it("accepts only a nonempty, distinct subset of this bag's versions on a claim", () => {
  const scoped = (appliesTo: string[]) =>
    claimVersionsSchema([build.slug, "second"]).safeParse(appliesTo).success &&
    parse(
      withModel({
        builds: [build, { ...build, slug: "second" }],
        claims: { ...model.claims, for: [{ ...claim, appliesTo }] },
      }),
    ).success;
  for (const ids of [[], ["unknown"], [build.slug, build.slug], [build.slug, "second"]])
    expect(scoped(ids)).toBe(false);
  expect(scoped(["second"])).toBe(true);
});

it("rejects duplicate ids even when two entries fit the three-version limit", () => {
  const scope = claimVersionsSchema([build.slug, "second", "third"]);
  expect(scope.safeParse(["second", "third"]).success).toBe(true);
  expect(scope.safeParse(["second", "second"]).success).toBe(false);
});
