import type { PublicBuild, PublicCatalogue, PublicModel } from "@cj/schema";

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
  madeIn: { country: "Testland", source: { name: "Example Shop", title: null, url: "https://shop.example.com/heavy" } },
  weightSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  priceSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  dimensionsSource: { name: "Example Size Guide", url: "https://www.example.com/size-guide", checked: "2026-11-12" },
  openingSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  laptopSource: { name: "Example Maker", url: "https://www.example.com/products/heavy", checked: "2026-11-13" },
  converted: { weight: false, dimensions: false },
  gramsPerLitre: 41.1,
  rank: { weight: rank(2, 2, "Heaviest of the 2 builds listed"), gramsPerLitre: rank(1, 2, "Lowest of the 2") },
  otherBuilds: [
    {
      slug: "example-pack-30l-light",
      name: "Example Pack 30L Light",
      weightGrams: 812,
      differenceGrams: 422,
      converted: false,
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
  gramsPerLitre: 27.1,
  rank: null,
  otherBuilds: [
    {
      slug: "example-pack-30l-heavy",
      name: "Example Pack 30L Heavy",
      weightGrams: 1234,
      differenceGrams: -422,
      converted: false,
      comparisonOnly: false,
    },
    {
      slug: "example-pack-30l-old",
      name: "Example Pack 30L Old",
      weightGrams: 812,
      differenceGrams: 0,
      converted: true,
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
  gramsPerLitre: 46.3,
  rank: { weight: rank(1, 2, "Lightest of the 2 builds listed"), gramsPerLitre: rank(2, 2, "Highest of the 2") },
  otherBuilds: [],
};

const MODELS: PublicModel[] = [
  {
    slug: "example-pack-30l",
    name: "Example Pack 30L",
    brand: "Example Maker",
    buildClass: "ultralight",
    drawings: [],
    sourcing: "Based on two synthetic reviews and the maker's own pages.",
    claims: {
      for: [
        {
          text: "Carries well when full.",
          support: "two reviews agree",
          buildNote: "Also from a review of the Heavy build",
          sources: [SOURCE_A, SOURCE_B],
        },
        { text: "Opens wide.", support: "one review", buildNote: null, sources: [SOURCE_C] },
      ],
      against: [{ text: "The side pocket is shallow.", support: "two reviews", buildNote: null, sources: [SOURCE_A] }],
      notes: [{ text: "Sold in two colours.", support: "one review", buildNote: null, sources: [SOURCE_B] }],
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
    buildClass: "structured",
    drawings: [],
    sourcing: null,
    claims: { for: [], against: [], notes: [] },
    makerSays: [],
    builds: [SINGLE],
  },
];

/**
 * A synthetic public catalogue export: made-up makers, bags and sources, two models, three builds. The section listing
 * leaves out the light build, as if its shell material were out of the section. The second model has no made-in, no
 * sourcing sentence, no opening, laptop or claims, so the pages' handling of missing fields is covered.
 */
export const CATALOGUE: PublicCatalogue = {
  section: {
    id: "uhmwpe-backpacks",
    title: "UHMWPE backpacks",
    updated: "2026-11-18",
    revision: "AN",
    intro: {
      scope: "Synthetic scope.",
      tests: [],
      disqualifier: null,
      approach: "These pages put checked specs next to what reviewers and owners broadly agree on.",
    },
    leftOut: [{ name: "Left Out Pack", reason: "No sign of a UHMWPE build yet." }],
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
