import { describe, expect, expectTypeOf, it } from "vitest";
import type { CatalogueExport, PublicBuild, PublicCatalogue, PublicModel } from "../src/index.ts";
import { publicCatalogueSchema } from "../src/index.ts";
import { PUBLIC_QUERY_PARAMS, PUBLIC_URL_PATTERN, publicUrl } from "../src/public-url.ts";

// The WHATWG URL parser the tests run on; the package's type settings name no runtime (as in `public-url.ts`).
declare const URL: new (input: string) => { readonly hostname: string };

// Synthetic: made-up makers, bags, fabrics and sources in the shape the pipeline exports.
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
    weight: { position: 1, of: 2, line: "Lightest of the 2 builds listed" },
    gramsPerLitre: { position: 1, of: 2, line: "Lowest weight per litre of the 2 builds listed" },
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

// A claim's source also says which version of the bag it covered, when not the listed one (null when it is).
const claimSource = { ...source, version: null };
const claim = { text: "Light for its size.", buildNote: null, sources: [claimSource] };

const model: PublicModel = {
  slug: "example-pack-30l",
  name: "Example Pack 30L",
  brand: "Example Maker",
  buildClass: "ultralight",
  drawings: [{ view: "front", file: "drawings/example/sketch/example-sketch-front.svg" }],
  claims: { for: [claim], against: [], notes: [] },
  makerSays: [{ text: "Stands up on its own.", sources: [source] }],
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
        { makerSays: [{ text: "x", sources: [{ ...source, version: "first version" }] }] },
      ],
      ["a claim with an unknown key", { claims: { ...model.claims, for: [{ ...claim, wordingNote: "x" }] } }],
      ["a claim group outside the three", { claims: { ...model.claims, held: [] } }],
      ["a maker statement with no source", { makerSays: [{ text: "x", sources: [] }] }],
      ["a model with no build", { builds: [] }],
      ["an unknown key", { photos: [] }],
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
    ["an allow-listed name on another host", "https://maker.example/?p=1"],
    ["an allow-listed name with a bad value", "https://www.youtube.com/watch?v=not-eleven"],
    ["an empty query", "https://maker.example/p?"],
    ["a port", "https://maker.example:8443/p"],
  ])("rejects a URL with %s", (_name, url) => {
    expect(parse(withUrl(url)).success).toBe(false);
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

    // Reading a host name, a browser maps the ideographic and full-width full stops (U+3002, U+FF0E) to `.`, drops a
    // soft hyphen (U+00AD), folds a full-width letter and decodes `%2E`, so each of these reaches the preview host.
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

  // 35 r18, P3: names that never reach the public internet, as the site's own link check refuses them
  // (apps/web/src/markdown.ts). `.example` stays allowed: the fixtures use it.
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
      expect(() => publicUrl(url), url).toThrow(/^a published URL may keep only its host's listed query parameter$/);
      expect(PUBLIC_URL_PATTERN.test(url), url).toBe(false);
    }
  });

  it("holds each listed value form whole, so an alternation in one cannot escape its anchors (35 r18, P3)", () => {
    for (const params of Object.values(PUBLIC_QUERY_PARAMS)) {
      for (const [name, form] of Object.entries(params)) {
        expect(PUBLIC_URL_PATTERN.source).toContain(`\\?${name}=(?:${form})`);
      }
    }
    // publicUrl reads the table when it runs: a form with an alternation must still match the whole value.
    const table = PUBLIC_QUERY_PARAMS as Record<string, Record<string, string>>;
    table["alternation.example"] = { id: "[0-9]{2}|x" };
    try {
      expect(publicUrl("https://alternation.example/?id=12")).toBe("https://alternation.example/?id=12");
      expect(publicUrl("https://alternation.example/?id=x")).toBe("https://alternation.example/?id=x");
      for (const url of ["https://alternation.example/?id=12abc", "https://alternation.example/?id=abcx"]) {
        expect(() => publicUrl(url), url).toThrow(/^a published URL may keep only its host's listed query parameter$/);
      }
    } finally {
      delete table["alternation.example"];
    }
  });

  it("starts from the parameters existing sources need, and no others", () => {
    expect(PUBLIC_QUERY_PARAMS).toEqual({
      "www.youtube.com": { v: "[A-Za-z0-9_-]{11}" },
      "www.stokedfortravel.com": { p: "[0-9]{1,12}" },
      "brooksreview.net": { p: "[0-9]{1,12}" },
      "www.ula-equipment.com": { p: "[0-9]{1,12}" },
      "nomadsnation.com": { p: "[0-9]{1,12}" },
    });
  });

  describe("publicUrl", () => {
    it("returns a URL that already follows the rule unchanged, byte for byte", () => {
      for (const url of [
        "https://maker.example/products/pack-30",
        "https://Maker.example/A%20b/",
        "https://www.youtube.com/watch?v=Y4BG-XaDKCo",
        "https://nomadsnation.com/?p=104640",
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
        "https://maker.example/?p=1",
      ]) {
        expect(() => publicUrl(url), url).toThrow(/^a published URL may keep only its host's listed query parameter$/);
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
