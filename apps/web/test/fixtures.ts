import type { PublicBuild, PublicCatalogue, PublicModel } from "@cj/schema";
import { tiedAcrossUnits } from "../src/listing-view.ts";

const SOURCE_A = {
  name: "Example Reviews",
  title: "Example Pack 30L, a long test",
  url: "https://reviews.example.com/a",
};
const SOURCE_B = { name: "Sample Video (YouTube)", title: null, url: "https://video.example.org/watch?v=1&t=2" };
const SOURCE_C = { name: "Example Forum", title: "Owner thread", url: "https://forum.example.net/t/1" };

const rank = (position: number, of: number, line: string) => ({ position, of, line });

const HEAVY: PublicBuild = {
  slug: "example-pack-30l-heavy",
  name: "Example Pack 30L Heavy",
  brand: "Example Maker",
  weightGrams: 1234,
  capacityLitres: 30,
  fabric: "uhmwpe",
  productUrl: "https://www.example.com/products/heavy",
  listPrice: { amount: 249, currency: "USD" },
  dimensionsMm: { height: 500, width: 300, depth: 200 },
  fabricAsNamed: "Example ULTRA 400X shell",
  shellFabrics: [{ style: "ULTRA 400X", family: "ULTRA X" }],
  opening: "Clamshell",
  laptopInches: 16,
  madeIn: {
    country: "Testland",
    source: { name: "Example Shop", title: null, url: "https://shop.example.com/heavy" },
    checked: "2026-11-17",
  },
  weightSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  priceSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  dimensionsSource: { name: "Example Size Guide", url: "https://www.example.com/size-guide", checked: "2026-11-12" },
  openingSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  laptopSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  converted: { weight: false, dimensions: false },
  imperialWeight: { pounds: 2.7, asPrinted: null, converted: false },
  dimensionsInches: { height: 19.7, width: 11.8, depth: 7.9, converted: true },
  gramsPerLitre: 41.1,
  rank: {
    weight: rank(2, 2, "Heaviest version listed"),
    gramsPerLitre: rank(1, 2, "Lowest weight per litre of the versions listed"),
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
  ],
};

const LIGHT: PublicBuild = {
  ...HEAVY,
  slug: "example-pack-30l-light",
  name: "Example Pack 30L Light",
  weightGrams: 812,
  productUrl: "https://www.example.com/products/light",
  listPrice: { amount: 199, currency: "USD" },
  dimensionsMm: { height: 457, width: 279, depth: 127 },
  fabricAsNamed: "Example ULTRA 200X shell",
  shellFabrics: [{ style: "ULTRA 200X", family: "ULTRA X" }],
  laptopInches: 15.5,
  weightSource: { name: "Example Maker", url: "https://www.example.com/products/light", checked: "2026-11-14" },
  priceSource: { name: "Example Maker", url: "https://www.example.com/products/light", checked: "2026-11-14" },
  converted: { weight: false, dimensions: true },
  imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
  dimensionsInches: { height: 18, width: 11, depth: 5, converted: false },
  gramsPerLitre: 27.1,
  rank: null,
  otherBuilds: [
    {
      slug: "example-pack-30l-heavy",
      name: "Example Pack 30L Heavy",
      weightGrams: 1234,
      differenceGrams: -422,
      converted: false,
      imperialWeight: { pounds: 2.7, asPrinted: null, converted: false },
      comparisonOnly: false,
    },
    {
      slug: "example-pack-30l-old",
      name: "Example Pack 30L Old",
      weightGrams: 812,
      differenceGrams: 0,
      converted: true,
      imperialWeight: { pounds: 1.79, asPrinted: null, converted: false },
      comparisonOnly: true,
    },
  ],
};

const SINGLE: PublicBuild = {
  slug: "test-bag-20l",
  name: "Test Bag 20L",
  brand: "Second Maker",
  weightGrams: 950,
  capacityLitres: 20.5,
  fabric: "x-pac",
  productUrl: "https://second.example.org/test-bag",
  listPrice: { amount: 150.5, currency: "USD" },
  dimensionsMm: { height: 420, width: 280, depth: 150 },
  fabricAsNamed: null,
  shellFabrics: [{ style: "Example Laminate", family: "Example Laminate" }],
  opening: null,
  laptopInches: null,
  madeIn: null,
  weightSource: null,
  priceSource: { name: "Second Maker", url: "https://second.example.org/test-bag", checked: "2026-11-15" },
  dimensionsSource: null,
  openingSource: null,
  laptopSource: null,
  converted: { weight: true, dimensions: false },
  imperialWeight: { pounds: 2.09, asPrinted: null, converted: false },
  dimensionsInches: { height: 16.5, width: 11, depth: 5.9, converted: false },
  gramsPerLitre: 46.3,
  rank: {
    weight: rank(1, 2, "Lightest version listed"),
    gramsPerLitre: rank(2, 2, "Highest weight per litre of the versions listed"),
  },
  otherBuilds: [],
};

const MODELS: PublicModel[] = [
  {
    slug: "example-pack-30l",
    name: "Example Pack 30L",
    brand: "Example Maker",
    category: "backpack",
    subStyles: ["daypack"],
    carryModes: ["backpack_straps", "hand"],
    buildClass: "ultralight",
    drawings: [],
    claims: {
      for: [
        {
          text: "Carries well when full.",
          buildNote: "Also from a review of the Heavy build",
          sources: [
            { ...SOURCE_A, version: null },
            { ...SOURCE_B, version: "Heavy version" },
          ],
        },
        { text: "Opens wide.", buildNote: null, sources: [{ ...SOURCE_C, version: null }] },
      ],
      against: [{ text: "The side pocket is shallow.", buildNote: null, sources: [{ ...SOURCE_A, version: null }] }],
      notes: [{ text: "Sold in two colours.", buildNote: null, sources: [{ ...SOURCE_B, version: null }] }],
    },
    makerSays: [
      {
        text: "A frame sheet that comes out.",
        sources: [{ name: "Example Maker", title: null, url: HEAVY.productUrl ?? "" }],
      },
    ],
    builds: [HEAVY, LIGHT],
  },
  {
    slug: "test-bag-20l",
    name: 'Test Bag <20L> & "Co"',
    brand: "Second Maker",
    category: "backpack",
    carryModes: ["backpack_straps", "hand"],
    buildClass: "structured",
    drawings: [],
    claims: { for: [], against: [], notes: [] },
    makerSays: [],
    builds: [SINGLE],
  },
];

/**
 * A synthetic public catalogue export: made-up makers, bags and sources, two models, three builds. The section listing
 * leaves out the light build, as if its shell material were out of the section. The second model has no made-in, no
 * opening, laptop or claims, so the pages' handling of missing fields is covered.
 */
export const CATALOGUE: PublicCatalogue = {
  section: {
    id: "uhmwpe-backpacks",
    title: "UHMWPE backpacks",
    updated: "2026-11-18",
    revision: "AN",
    intro: { scope: "Synthetic scope." },
    priceRanges: [{ currency: "USD", min: 150.5, max: 249 }],
  },
  models: MODELS,
  listing: MODELS.map((model) => ({
    ...model,
    builds: model.builds.filter((build) => build.slug !== "example-pack-30l-light"),
  })),
  references: {
    makers: [
      { name: "Example Maker", url: "https://www.example.com" },
      { name: "Second Maker", url: "https://second.example.org" },
    ],
    reviews: [
      { ...SOURCE_A, kind: "review" },
      { ...SOURCE_B, kind: "video" },
      { ...SOURCE_C, kind: "forum" },
      { name: "Example Shop", title: "Owner reviews", url: "https://shop.example.com/heavy", kind: "retailer" },
    ],
    launchCoverage: [
      {
        name: "Example News",
        title: "A launch story",
        url: "https://news.example.com/launch",
        kind: "launch-coverage",
      },
    ],
  },
};

/** What a bag page takes from the whole catalogue, as `sitePages` gives it. */
export const FROM_CATALOGUE = {
  references: CATALOGUE.references,
  tied: tiedAcrossUnits(CATALOGUE.listing.flatMap((m) => m.builds)),
};
