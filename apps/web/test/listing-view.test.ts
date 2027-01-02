// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fabricGrade, fabricGrades } from "../src/format.ts";
import {
  bagFabricPath,
  cardKeys,
  classRanges,
  externalHref,
  FAMILIES,
  fabricCardUsage,
  fabricModels,
  fabricNotePath,
  formatCm,
  formatDate,
  formatLaptop,
  formatPrice,
  formatPriceRange,
  groupReferences,
  hostOf,
  isIsoDate,
  isoFromDate,
  joinAnd,
  madeInLinkName,
  priceSourceLinkName,
  productLinkName,
  referenceName,
  singleCurrency,
  sourceCreditName,
  sourceLinkName,
  sourcePageNumbers,
  sourceVersion,
} from "../src/listing-view.ts";
import { CATALOGUE } from "./fixtures.ts";

describe("prices", () => {
  it("shows whole prices without cents and others with two decimals", () => {
    expect(formatPrice({ amount: 289, currency: "USD" })).toBe("$289");
    expect(formatPrice({ amount: 349.99, currency: "USD" })).toBe("$349.99");
    expect(formatPrice({ amount: 349.9, currency: "USD" })).toBe("$349.90");
    expect(formatPrice({ amount: 1200, currency: "USD" })).toBe("$1,200");
    expect(formatPrice({ amount: 99, currency: "EUR" })).toBe("€99");
  });

  it("shows each rated currency by its own sign or code, then a rounded dollar figure", () => {
    const rate = (perUsd: number) => ({ perUsd, date: "2026-12-24" });
    expect(formatPrice({ amount: 549, currency: "MYR", rate: rate(4.5) })).toBe("MYR\u00a0549 (about $120)");
    expect(formatPrice({ amount: 16500, currency: "JPY", rate: rate(150) })).toBe("¥16,500 (about $110)");
    expect(formatPrice({ amount: 240, currency: "EUR", rate: rate(0.9) })).toBe("€240 (about $270)");
    expect(formatPrice({ amount: 185.5, currency: "GBP", rate: rate(0.8) })).toBe("£185.50 (about $230)");
    expect(formatPrice({ amount: 15990, currency: "INR", rate: rate(92.33) })).toBe("₹15,990 (about $170)");
    expect(formatPrice({ amount: 1_250_000, currency: "JPY", rate: rate(150) })).toBe("¥1,250,000 (about $8,330)");
  });

  it("shows a range as two prices, or one when both ends match", () => {
    expect(formatPriceRange({ currency: "USD", min: 215, max: 425 })).toBe("$215 – $425");
    expect(formatPriceRange({ currency: "USD", min: 215, max: 215 })).toBe("$215");
  });

  it("names the one currency every listed price is in, or null when there are several or none", () => {
    expect(singleCurrency(CATALOGUE.listing)).toBe("USD");
    const [a, b] = CATALOGUE.listing;
    if (!a || !b) throw new Error("fixture has two models");
    const euro = { ...b, builds: b.builds.map((x) => ({ ...x, listPrice: { amount: 10, currency: "EUR" } })) };
    expect(singleCurrency([a, euro])).toBeNull();
    expect(singleCurrency([{ ...a, builds: a.builds.map((x) => ({ ...x, listPrice: null })) }])).toBeNull();
  });
});

describe("dates and dimensions", () => {
  it("writes an ISO date as day, short month and year", () => {
    expect(formatDate("2026-11-13")).toBe("13 Nov 2026");
    expect(formatDate("2026-01-05")).toBe("5 Jan 2026");
    expect(() => formatDate("13 Nov 2026")).toThrow(/ISO date/);
    expect(() => formatDate("2026-13-01")).toThrow(/ISO date/);
  });

  it("reads a shown date back as an ISO date, and refuses one that is not a real day", () => {
    expect(isoFromDate("23 Oct 2026")).toBe("2026-10-23");
    expect(isoFromDate("5 Jan 2026")).toBe("2026-01-05");
    expect(isoFromDate("29 Feb 2028")).toBe("2028-02-29");
    for (const bad of ["31 Feb 2026", "29 Feb 2026", "0 Jan 2026", "1 Foo 2026", "2026-10-23", "1 Jan 0000", ""]) {
      expect(() => isoFromDate(bad), bad).toThrow(/not a date/);
    }
  });

  it("refuses year zero, which has no valid HTML datetime or sitemap lastmod", () => {
    expect(isIsoDate("0000-01-01")).toBe(false);
    expect(isIsoDate("0001-01-01")).toBe(true);
  });

  it("shows millimetres as centimetres, rounding sizes converted from inches to the whole centimetre", () => {
    expect(formatCm(490, false)).toBe("49\u202fcm");
    expect(formatCm(482, false)).toBe("48.2\u202fcm");
    expect(formatCm(457, true)).toBe("46\u202fcm");
    expect(formatCm(127, true)).toBe("13\u202fcm");
  });

  it("writes a laptop size in inches as published", () => {
    expect(formatLaptop(16)).toBe("16\u2033");
    expect(formatLaptop(15.5)).toBe("15.5\u2033");
  });
});

describe("links", () => {
  it("shows a host without www and accepts only https links with a host", () => {
    expect(hostOf("https://www.example.com/a")).toBe("example.com");
    expect(hostOf("https://shop.example.org")).toBe("shop.example.org");
    expect(externalHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    const version = "https://www.peakdesign.com/global/products/travel-backpack?Size=45L&Color=Coyote+X-Pac%E2%84%A2";
    expect(externalHref(version)).toBe(version);
    for (const bad of ["http://example.com/", "javascript:alert(1)", "data:text/html,x", "/relative"]) {
      expect(() => externalHref(bad), bad).toThrow();
    }
  });

  it("names every outbound link so it makes sense out of context, its visible text first", () => {
    expect(sourceLinkName({ name: "Example Reviews" }, "Example Pack 30L")).toBe(
      "Example Reviews on the Example Pack 30L",
    );
    expect(productLinkName("https://www.example.com/p", "Example Pack 30L Light")).toBe(
      "View on example.com: Example Pack 30L Light",
    );
    expect(priceSourceLinkName("https://example.com/p", "Test Bag 20L")).toBe(
      "example.com: price source for the Test Bag 20L",
    );
    expect(sourceCreditName({ name: "Example Maker", checked: "2026-11-13" }, "weight", "Test Bag 20L")).toBe(
      "Example Maker: weight source for the Test Bag 20L, checked 13 Nov 2026",
    );
    expect(madeInLinkName({ source: { name: "Example Shop" }, checked: "2026-11-17" }, "Test Bag 20L")).toBe(
      "Example Shop: where the Test Bag 20L is made, checked 17 Nov 2026",
    );
    expect(referenceName({ name: "Example Reviews", title: "A long test" })).toBe("Example Reviews: A long test");
    expect(referenceName({ name: "Example Maker", title: null })).toBe("Example Maker");
  });
});

describe("support lines", () => {
  it("names a build's exact fabric and grade from its listed shell fabrics, in order, each once", () => {
    const shell = (...styles: string[]) => ({
      fabric: "uhmwpe" as const,
      shellFabrics: styles.map((style) => ({ style, family: "ULTRA X" })),
    });
    expect(fabricGrade(shell("ULTRA 400X"))).toBe("ULTRA 400X");
    expect(fabricGrade(shell("ULTRA 400X", "ULTRA 200X"))).toBe("ULTRA 400X · ULTRA 200X");
    expect(fabricGrade(shell("ULTRA 400TX", "ULTRA 400TX"))).toBe("ULTRA 400TX");
    expect(fabricGrade(shell())).toBe("");
    expect(fabricGrades(shell("ULTRA 400X", "ULTRA 200X", "ULTRA 400X"))).toEqual(["ULTRA 400X", "ULTRA 200X"]);
  });

  it("links a grade to the fabric note that covers it, and leaves any other grade unlinked", () => {
    for (const style of ["ULTRA 200X", "ULTRA 200TX", "ULTRA 400X", "Ultra 400TX"]) {
      expect(fabricNotePath(style), style).toBe("/fabrics/ultra");
    }
    expect(fabricNotePath("ALUULA Graflyte")).toBe("/fabrics/graflyte");
    for (const style of ["DCF", "Dyneema Composite Fabric"]) expect(fabricNotePath(style), style).toBe("/fabrics/dcf");
    for (const style of ["Example Laminate", "Ultrasuede", "X-Pac VX21", ""]) {
      expect(fabricNotePath(style), style).toBeUndefined();
    }
  });

  it("links a bag page's fabric by its family where the grade has no note of its own, and leaves the rest unlinked", () => {
    const linked = (style: string, family: string, maker?: string) =>
      bagFabricPath(style, {
        shellFabrics: [
          { style: "ULTRA 200X", family: "ULTRA X" },
          { style, family, ...(maker && { maker }) },
        ],
      });
    for (const [style, family, path, maker] of [
      ["ULTRA 400X", "ULTRA X", "/fabrics/ultra"],
      ["ALUULA Graflyte", "ALUULA", "/fabrics/graflyte"],
      ["X-Pac VX21", "X-Pac", "/fabrics/x-pac"],
      ["ECOPAK EPX200", "ECOPAK", "/fabrics/ecopak"],
      ["1000D CORDURA nylon", "nylon", "/fabrics/nylon"],
      ["Example House Weave", "nylon", "/fabrics/nylon"],
      ["1680D CORDURA ballistic nylon", "nylon", "/fabrics/nylon"],
      ["Baida Nylon", "nylon", "/fabrics/nylon-makers#bellroy", "Bellroy"],
      ["CarbonLite 330D Kodra", "nylon", "/fabrics/nylon-makers#fyro", "Fyro"],
      ["Urban Ripstop 420D nylon", "nylon", "/fabrics/nylon-makers#moment", "Moment"],
      ["NEO Shield 210D", "nylon", "/fabrics/nylon-makers#niid", "NIID"],
      ["Baby Ballistic 640D", "nylon", "/fabrics/nylon-makers#pioneer-carry", "Pioneer Carry"],
      ["MANDARIN 840", "nylon", "/fabrics/nylon-makers#pioneer-carry", "Pioneer Carry"],
      ["Everlast Nylon", "nylon", "/fabrics/nylon-makers#scarters", "Scarters"],
      ["Versa Shell 400D nylon", "nylon", "/fabrics/nylon-makers#peak-design", "Peak Design"],
      ["210D high-tenacity nylon 6,6", "nylon", "/fabrics/nylon-makers#evergoods", "EVERGOODS"],
      ["Coated Baida Ripstop", "nylon", "/fabrics/nylon-makers#bellroy", "Bellroy"],
      ["Axoflux 400D ripstop nylon", "nylon", "/fabrics/nylon-makers#alpaka", "ALPAKA"],
      ["Axoflux 600D", "polyester", "/fabrics/polyester-makers#alpaka", "ALPAKA"],
      ["Example Waxed Duck", "canvas", "/fabrics/canvas"],
      ["Axodyne", "Axodyne", "/fabrics/uhmwpe#house"],
      ["Ultradyne 100D", "Ultradyne", "/fabrics/uhmwpe#house"],
      ["840D recycled polyester", "polyester", "/fabrics/polyester"],
      ["Example Microfibre", "microfibre", undefined],
    ] as const) {
      expect(linked(style, family, maker), style).toBe(path);
    }
    const nylon = { style: "Example Ripstop", family: "nylon" };
    const shell = { shellFabrics: [] };
    expect(bagFabricPath(nylon.style, { ...shell, secondaryFabrics: [nylon] })).toBe("/fabrics/nylon");
    expect(bagFabricPath(nylon.style, { ...shell, baseFabric: nylon })).toBe("/fabrics/nylon");
  });

  it("leaves one name sold in two fabrics unlinked, as no one note covers it", () => {
    const build = {
      fabric: "polyester" as const,
      alsoFabrics: ["nylon" as const],
      shellFabrics: ["polyester", "nylon"].map((family) => ({ style: "Example Shield", family })),
    };
    const [name = ""] = fabricGrades(build);
    expect(name).toBe("Example Shield (Polyester / Nylon)");
    expect(bagFabricPath(name, build)).toBeUndefined();
    const house = (family: string) => ({ style: "Example House", family });
    for (const second of ["nylon", "microfibre"]) {
      const mixed = { shellFabrics: [house("polyester")], secondaryFabrics: [house(second)] };
      expect(bagFabricPath("Example House", mixed), second).toBeUndefined();
    }
  });

  it("tags a source that covered another version with a dash and that version, and any other source with nothing", () => {
    expect(sourceVersion({ version: "first EDX" })).toBe(" – first EDX");
    expect(sourceVersion({ version: null })).toBe("");
  });

  it("joins names with commas and a last 'and'", () => {
    expect(joinAnd([])).toBe("");
    expect(joinAnd(["a"])).toBe("a");
    expect(joinAnd(["a", "b"])).toBe("a and b");
    expect(joinAnd(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("chart and fabric figures", () => {
  const usedBy = (models: Parameters<typeof fabricCardUsage>[0], styles: readonly string[]) => {
    const [card] = FAMILIES;
    if (!card) throw new Error("no fabric card");
    return fabricCardUsage(models, { ...card, styles }).used;
  };

  it("gives each build class's grams-per-litre range across its listed builds", () => {
    expect(classRanges(CATALOGUE.models)).toEqual({ ultralight: [27.1, 41.1], structured: [46.3, 46.3] });
    expect(classRanges([])).toEqual({});
  });

  it("names the models using a fabric, by maker", () => {
    expect(usedBy(CATALOGUE.models, ["ULTRA 200X"])).toBe("Example Maker Example Pack 30L");
    expect(usedBy(CATALOGUE.models, ["ULTRA 200X", "ULTRA 400X"])).toBe("Example Maker Example Pack 30L");
    expect(usedBy(CATALOGUE.models, ["Example Laminate"])).toBe('Second Maker Test Bag <20L> & "Co"');
    expect(usedBy(CATALOGUE.models, ["Nothing"])).toBe("");
  });

  it("groups a model made with a second maker under its maker line, apart from its brand's own models", () => {
    const [first, second] = CATALOGUE.models;
    if (!first || !second) throw new Error("fixture has two models");
    const ownBrand = { ...second, slug: "own-bag", name: "Own Bag" };
    const collab = { ...second, collab: "Partner Maker" };
    expect(usedBy([first, collab, ownBrand], ["Example Laminate"])).toBe(
      'Second Maker × Partner Maker Test Bag <20L> & "Co"; Second Maker Own Bag',
    );
  });
});

describe("which bags use a fabric (D115)", () => {
  const [ultra, laminate] = CATALOGUE.models;
  if (!ultra || !laminate) throw new Error("fixture has two models");

  it("keeps the models with a build in one of the grades, in their order, and leaves out one with no build", () => {
    const noBuild = { ...ultra, slug: "no-build", builds: [] };
    const later = { ...ultra, slug: "later", name: "Later" };
    expect(fabricModels([laminate, ultra, noBuild, later], ["ULTRA 200X"])).toEqual([ultra, later]);
    expect(fabricModels([laminate, ultra], ["Nothing"])).toEqual([]);
  });
});

describe("card keys", () => {
  it("takes a card's sort and filter keys from its lightest build", () => {
    const [multi, single] = CATALOGUE.models;
    if (!multi || !single) throw new Error("fixture has two models");
    expect(cardKeys(multi)).toEqual({
      weight: [812, 1234],
      capacity: [30, 30],
      maker: "Example Maker",
      collab: undefined,
      fabric: "UHMWPE",
      fabricSort: "ULTRA 200X / ULTRA 400X",
      price: [199, 249],
      gramsPerLitre: [27.1, 41.1],
      buildClass: "ultralight",
    });
    expect(cardKeys(single)).toMatchObject({
      price: [150.5, 150.5],
      buildClass: "structured",
      gramsPerLitre: [46.3, 46.3],
    });
  });
});

describe("reference groups", () => {
  const PAGE = "https://www.example.com/products/pack";
  const COPY = "https://web.archive.org/web/2026/https://www.example.com/products/pack";
  const maker = (url: string, archived?: string) => ({
    name: "Example Maker",
    title: null,
    url,
    kind: "maker-page" as const,
    ...(archived === undefined ? {} : { archived }),
  });
  const titles = (groups: ReturnType<typeof groupReferences>) =>
    groups.map((g) => [g.title, g.items.map((i) => i.name)]);

  it("groups cited sources by kind in a fixed order, retailer pages apart from reviews, empty groups out", () => {
    expect(titles(groupReferences(CATALOGUE.references.reviews, new Set()))).toEqual([
      ["Reviews", ["Example Reviews"]],
      ["Video reviews", ["Sample Video (YouTube)"]],
      ["Owner posts", ["Example Forum"]],
      ["Retailers' pages", ["Example Shop"]],
    ]);
  });

  it("leaves out a maker's page whose every link is already on the page, whoever publishes it", () => {
    expect(groupReferences([maker(PAGE)], new Set([PAGE]))).toEqual([]);
    expect(groupReferences([{ ...maker(PAGE), kind: "maker-other" }], new Set([PAGE]))).toEqual([]);
    expect(groupReferences([{ ...maker(PAGE), name: "Example Maker (its regional store)" }], new Set([PAGE]))).toEqual(
      [],
    );
    expect(groupReferences([maker(PAGE, COPY)], new Set([PAGE, COPY]))).toEqual([]);
  });

  it("never leaves out a source of another kind, even when its link is on the page", () => {
    const kinds = ["review", "video", "forum", "retailer", "launch-coverage", "other"] as const;
    const refs = kinds.map((kind) => ({ ...maker(PAGE), kind }));
    expect(groupReferences(refs, new Set([PAGE])).flatMap((g) => g.items.map((i) => i.kind))).toEqual([...kinds]);
  });

  it("keeps a maker's page under Other sources when no card links it (a model off the listing, a fabric maker)", () => {
    expect(titles(groupReferences([maker(PAGE)], new Set(["https://www.example.com/products/other"])))).toEqual([
      ["Other sources", ["Example Maker"]],
    ]);
    const fabric = {
      name: "Example Fabrics",
      title: null,
      url: "https://fabric.example.com/ultra",
      kind: "maker-other" as const,
    };
    expect(titles(groupReferences([fabric], new Set([PAGE])))).toEqual([["Other sources", ["Example Fabrics"]]]);
  });

  it("keeps a maker's page whose archived copy no card links, so the copy is not lost", () => {
    expect(titles(groupReferences([maker(PAGE, COPY)], new Set([PAGE])))).toEqual([
      ["Other sources", ["Example Maker"]],
    ]);
  });

  it("compares links as the page writes them, so a host's letter case does not matter", () => {
    expect(groupReferences([maker("https://WWW.Example.com/products/pack")], new Set([PAGE]))).toEqual([]);
    expect(groupReferences([maker("https://www.example.com/products/PACK")], new Set([PAGE]))).toHaveLength(1);
  });
});

describe("source page numbers", () => {
  it("numbers a page once when two publishers cite the same URL, so no number stands for two pages", () => {
    const u = (n: number) => `https://example.com/p${n}`;
    const numbers = sourcePageNumbers([
      { name: "A", url: u(1) },
      { name: "A", url: u(2) },
      { name: "B", url: u(1) },
      { name: "B", url: u(3) },
    ]);
    expect([...numbers]).toEqual([
      [u(1), 1],
      [u(2), 2],
      [u(3), 3],
    ]);
  });
});
