// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  cardKeys,
  classRanges,
  defaultBuild,
  externalHref,
  fabricGrade,
  fabricGrades,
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
  usedBy,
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
    expect(madeInLinkName({ name: "Example Shop" }, "Test Bag 20L")).toBe(
      "Example Shop: where the Test Bag 20L is made",
    );
    expect(referenceName({ name: "Example Reviews", title: "A long test" })).toBe("Example Reviews: A long test");
    expect(referenceName({ name: "Example Maker", title: null })).toBe("Example Maker");
  });
});

describe("support lines", () => {
  it("names a build's exact fabric and grade from its listed shell fabrics, in order, each once", () => {
    const shell = (...styles: string[]) => ({ shellFabrics: styles.map((style) => ({ style, family: "ULTRA X" })) });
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
    for (const style of ["Example Laminate", "Ultrasuede", "X-Pac VX21", ""]) {
      expect(fabricNotePath(style), style).toBeUndefined();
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
  it("gives each build class's grams-per-litre range across its listed builds", () => {
    expect(classRanges(CATALOGUE.models)).toEqual({ ultralight: [27.1, 41.1], structured: [46.3, 46.3] });
    expect(classRanges([])).toEqual({});
  });

  it("names the models using a fabric, by maker", () => {
    expect(usedBy(CATALOGUE.models, ["ULTRA 200X"])).toBe("Example Maker Example Pack 30L");
    expect(usedBy(CATALOGUE.models, ["ULTRA 200X", "ULTRA 400X"])).toBe(
      "Example Maker Example Pack 30L (ULTRA 200X, ULTRA 400X)",
    );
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

describe("card keys", () => {
  it("takes a card's sort and filter keys from its lightest build", () => {
    const [multi, single] = CATALOGUE.models;
    if (!multi || !single) throw new Error("fixture has two models");
    expect(defaultBuild(multi).slug).toBe("example-pack-30l-light");
    expect(cardKeys(multi)).toEqual({
      build: "example-pack-30l-light",
      weightGrams: 812,
      capacityLitres: 30,
      maker: "Example Maker",
      price: 199,
      gramsPerLitre: 27.1,
      buildClass: "ultralight",
    });
    expect(cardKeys(single)).toMatchObject({ price: 150.5, buildClass: "structured", gramsPerLitre: 46.3 });
  });
});

describe("reference groups", () => {
  const MAKER = { name: "Example Maker", url: "https://www.example.com" };
  /** A listing card whose For line cites `urls`. */
  const card = (...urls: string[]) => ({
    claims: {
      for: [
        {
          text: "A line.",
          buildNote: null,
          sources: urls.map((url) => ({ name: "x", title: null, url, version: null })),
        },
      ],
      against: [],
      notes: [],
    },
    makerSays: [],
  });
  const titles = (groups: ReturnType<typeof groupReferences>) =>
    groups.map((g) => [g.title, g.items.map((i) => i.name)]);

  it("groups cited sources by kind in a fixed order, retailer pages apart from reviews, empty groups out", () => {
    expect(
      titles(groupReferences(CATALOGUE.references.reviews, CATALOGUE.references.makers, CATALOGUE.models)),
    ).toEqual([
      ["Reviews", ["Example Reviews"]],
      ["Video reviews", ["Sample Video (YouTube)"]],
      ["Owner posts", ["Example Forum"]],
      ["Owner reviews on retailers' pages", ["Example Shop"]],
    ]);
  });

  it("leaves out a listed maker's own page that a card on the page cites, whatever name it is published under", () => {
    const url = "https://example.com/products/pack";
    const all = (
      ["review", "video", "forum", "retailer", "maker-page", "maker-other", "launch-coverage", "other"] as const
    ).map((kind) => ({ name: "Example Maker", title: null, url, kind }));
    const listed = groupReferences(all, [MAKER], [card(url)]).flatMap((g) => g.items.map((i) => i.kind));
    expect(listed).toEqual(["review", "video", "forum", "retailer", "launch-coverage", "other"]);
    // Attribution is by the maker's own site, not the publisher's name.
    const renamed = { name: "Example Maker (its regional store)", title: null, url, kind: "maker-page" as const };
    expect(groupReferences([renamed], [MAKER], [card(url)])).toEqual([]);
  });

  it("keeps a listed maker's page under Other sources when no card on the page cites it (a model off the listing)", () => {
    const url = "https://www.example.com/products/unlisted";
    const ref = { name: "Example Maker", title: null, url, kind: "maker-page" as const };
    expect(titles(groupReferences([ref], [MAKER], [card("https://www.example.com/products/other")]))).toEqual([
      ["Other sources", ["Example Maker"]],
    ]);
    expect(titles(groupReferences([ref], [MAKER], []))).toEqual([["Other sources", ["Example Maker"]]]);
  });

  it("keeps a namesake maker's page under Other sources when its site is not the listed maker's", () => {
    const url = "https://namesake.example.org/products/pack";
    const ref = { name: "Example Maker", title: null, url, kind: "maker-page" as const };
    expect(titles(groupReferences([ref], [MAKER], [card(url)]))).toEqual([["Other sources", ["Example Maker"]]]);
  });

  it("lists a maker's page under Other sources when its maker is not in the Makers list, so it never vanishes", () => {
    const fabric = { name: "Example Fabrics", title: "Ultra fabric", url: "https://fabric.example.com/ultra" };
    const refs = [
      { ...fabric, kind: "maker-other" as const },
      { name: "Example News", title: null, url: "https://news.example.com/", kind: "other" as const },
    ];
    const cards = [card(fabric.url, "https://news.example.com/")];
    expect(titles(groupReferences(refs, [MAKER], cards))).toEqual([
      ["Other sources", ["Example Fabrics", "Example News"]],
    ]);
    expect(groupReferences(refs, [], cards).flatMap((g) => g.items)).toHaveLength(2);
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
