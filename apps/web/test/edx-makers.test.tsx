import type { PublicCatalogue, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { Card } from "../src/Card.tsx";
import { ContentPageView } from "../src/notes.tsx";
import { BagPage, ListingPage } from "../src/pages.tsx";
import { distinctOptions, matchesBuildFilter } from "../src/scripts/sort-filter.ts";
import { CATALOGUE } from "./fixtures.ts";

/*
 * F-8: a collaborator named on a model is a maker of it, and a source can carry an archived copy of its page. All
 * synthetic: the second fixture model is made with a made-up "Partner Maker", and some of the first model's sources
 * have made-up Wayback Machine copies.
 */

const SNAPSHOT = "https://web.archive.org/web/20261201093000/";
const HEAVY_PAGE = "https://www.example.com/products/heavy";
const SHOP_PAGE = "https://shop.example.com/heavy";
const REVIEW_PAGE = "https://reviews.example.com/a";
const copyOf = (page: string) => `${SNAPSHOT}${page}`;

const [first, second] = CATALOGUE.models as [PublicModel, PublicModel];
const [heavy, ...otherBuilds] = first.builds as [PublicModel["builds"][number], ...PublicModel["builds"]];

const archivedHeavy = {
  ...heavy,
  madeIn: heavy.madeIn && { ...heavy.madeIn, source: { ...heavy.madeIn.source, archived: copyOf(SHOP_PAGE) } },
  weightSource: heavy.weightSource && { ...heavy.weightSource, archived: copyOf(HEAVY_PAGE) },
  priceSource: heavy.priceSource && { ...heavy.priceSource, archived: copyOf(HEAVY_PAGE) },
};
const withCopy = <T extends { url: string }>(source: T) =>
  source.url === REVIEW_PAGE ? { ...source, archived: copyOf(REVIEW_PAGE) } : source;
const FIRST: PublicModel = {
  ...first,
  claims: {
    for: first.claims.for.map((c) => ({ ...c, sources: c.sources.map(withCopy) })),
    against: first.claims.against.map((c) => ({ ...c, sources: c.sources.map(withCopy) })),
    notes: first.claims.notes,
  },
  builds: [archivedHeavy, ...otherBuilds],
};
const SECOND: PublicModel = { ...second, collab: "Partner Maker" };
const MODELS = [FIRST, SECOND];
const LISTING = MODELS.map((m) => ({ ...m, builds: m.builds.filter((b) => b.slug !== "example-pack-30l-light") }));
const REFERENCES: PublicCatalogue["references"] = {
  ...CATALOGUE.references,
  makers: [
    { name: "Example Maker", url: "https://www.example.com" },
    { name: "Partner Maker", url: "https://partner.example.org" },
    { name: "Second Maker", url: "https://second.example.org" },
  ],
  reviews: CATALOGUE.references.reviews.map(withCopy),
};

function mount(view: () => JSX.Element): { root: HTMLElement; done: () => void } {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(view, root);
  return {
    root,
    done: () => {
      dispose();
      root.remove();
    },
  };
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

function withListing<T>(run: (root: HTMLElement) => T): T {
  const { root, done } = mount(() => (
    <ListingPage models={LISTING} section={CATALOGUE.section} references={REFERENCES} drawings={{}} />
  ));
  try {
    return run(root);
  } finally {
    done();
  }
}

describe("a model made with a second maker (F-8)", () => {
  it("reads 'Second Maker × Partner Maker' where its card and comparison row name the maker", () => {
    withListing((root) => {
      const card = root.querySelector("#bag-test-bag-20l");
      expect(text(card?.querySelector(".card-head .brand"))).toBe("Second Maker × Partner Maker · Structured");
      expect(text(root.querySelector("#bag-example-pack-30l .card-head .brand"))).toBe("Example Maker · Ultralight");
      const row = root.querySelector('tr[data-build="test-bag-20l"]');
      expect(text(row?.querySelector("th .sub"))).toMatch(/^Second Maker × Partner Maker\b/);
    });
  });

  it("keeps its own brand as the sort key and lets the maker filter find it under either maker", () => {
    withListing((root) => {
      const card = root.querySelector<HTMLElement>("#bag-test-bag-20l");
      expect(card?.dataset.maker).toBe("Second Maker");
      expect(card?.dataset.collab).toBe("Partner Maker");
      expect(root.querySelector<HTMLElement>("#bag-example-pack-30l")?.hasAttribute("data-collab")).toBe(false);
      const row = root.querySelector<HTMLElement>('tr[data-build="test-bag-20l"]');
      expect(row?.dataset.maker).toBe("Second Maker");
      expect(row?.dataset.collab).toBe("Partner Maker");
      const options = [...root.querySelectorAll("[data-filter-maker] option")].map(text);
      expect(options).toEqual(["All makers", "Example Maker", "Partner Maker", "Second Maker"]);
    });
    const card = { build: "b", weightGrams: 1, capacityLitres: 1, maker: "Second Maker", fabric: "X-Pac" };
    const made = { ...card, collab: "Partner Maker" };
    for (const maker of ["Second Maker", "Partner Maker"]) {
      expect(matchesBuildFilter(made, { maker, fabric: "" }), maker).toBe(true);
    }
    expect(matchesBuildFilter(made, { maker: "Example Maker", fabric: "" })).toBe(false);
    expect(matchesBuildFilter(card, { maker: "Partner Maker", fabric: "" })).toBe(false);
    expect(distinctOptions([made]).makers).toEqual(["Partner Maker", "Second Maker"]);
  });

  it("reads 'Second Maker × Partner Maker' as the maker line on its bag page", () => {
    const { root, done } = mount(() => <BagPage model={SECOND} drawing={undefined} />);
    try {
      expect(text(root.querySelector(".bag-hero .maker"))).toBe("Second Maker × Partner Maker");
    } finally {
      done();
    }
    const plain = mount(() => <BagPage model={FIRST} drawing={undefined} />);
    try {
      expect(text(plain.root.querySelector(".bag-hero .maker"))).toBe("Example Maker");
    } finally {
      plain.done();
    }
  });
});

describe("no count of makers (F-8)", () => {
  it("describes the catalogue on the about page without a count", () => {
    const { root, done } = mount(() => <ContentPageView page={{ kind: "about" }} />);
    try {
      expect(text(root.querySelector(".lede"))).toBe(
        "Carry Journal is a catalogue of backpacks, with each build's weight, capacity and main fabric.",
      );
      expect(text(root)).not.toMatch(/\d+\s+(?:bags|makers|brands)\b/);
    } finally {
      done();
    }
  });
});

describe("an archived copy of a source (F-8)", () => {
  it("follows the source's own link with a link whose text is exactly 'archived copy', wherever the source is listed", () => {
    withListing((root) => {
      const copies = [...root.querySelectorAll("a")].filter((a) => text(a) === "archived copy");
      const hrefs = copies.map((a) => a.getAttribute("href"));
      // The weight and price sources and the made-in source on the card, the made-in source in the table, the
      // review cited by two lines on the card, and the review in the references.
      expect(new Set(hrefs)).toEqual(new Set([copyOf(HEAVY_PAGE), copyOf(SHOP_PAGE), copyOf(REVIEW_PAGE)]));
      expect(hrefs.filter((h) => h === copyOf(HEAVY_PAGE))).toHaveLength(2);
      expect(hrefs.filter((h) => h === copyOf(SHOP_PAGE))).toHaveLength(2);
      expect(hrefs.filter((h) => h === copyOf(REVIEW_PAGE))).toHaveLength(3);
      for (const copy of copies) {
        const own = copy.previousElementSibling;
        expect(own?.tagName).toBe("A");
        expect(own?.getAttribute("href")).toBe(copy.getAttribute("href")?.slice(SNAPSHOT.length));
        expect(copy.getAttribute("rel")).toBe("noopener");
        expect(copy.getAttribute("aria-label")).toBe(
          `archived copy of ${own?.getAttribute("aria-label") ?? text(own)}`,
        );
      }
      // Sources with no copy get no second link.
      const second = root.querySelector("#bag-test-bag-20l");
      expect([...(second?.querySelectorAll("a") ?? [])].map(text)).not.toContain("archived copy");
    });
  });

  it("names the copies of two pages from one publisher differently", () => {
    const pages = ["https://reviews.example.com/one", "https://reviews.example.com/two"];
    const reviews = pages.map((url, i) => ({
      name: "Example Reviews",
      title: `Review ${i + 1}`,
      url,
      kind: "review" as const,
      archived: copyOf(url),
    }));
    const { root, done } = mount(() => (
      <ListingPage models={LISTING} section={CATALOGUE.section} references={{ ...REFERENCES, reviews }} drawings={{}} />
    ));
    try {
      const names = pages.map((url) => root.querySelector(`a[href="${copyOf(url)}"]`)?.getAttribute("aria-label"));
      expect(names).toEqual([
        "archived copy of Example Reviews: Review 1",
        "archived copy of Example Reviews: Review 2",
      ]);
    } finally {
      done();
    }
  });

  it("follows each numbered page of a publisher cited for several with that page's own copy, named by its number", () => {
    // A card line citing three pages of one publisher is grouped (U-13): "Example Reviews (3 pages) 1 2 3". Two of
    // the pages have a copy, cited once without it and once with it; the third has none.
    const pages = [
      "https://reviews.example.com/one",
      "https://reviews.example.com/two",
      "https://reviews.example.com/three",
    ];
    const cite = (url: string, archived?: string) => ({
      name: "Example Reviews",
      title: null,
      url,
      version: null,
      ...(archived === undefined ? {} : { archived }),
    });
    const line = (sources: ReturnType<typeof cite>[]) => ({ text: "A synthetic line.", buildNote: null, sources });
    const model: PublicModel = {
      ...FIRST,
      claims: {
        for: [
          line([
            cite(pages[0] as string),
            cite(pages[0] as string, copyOf(pages[0] as string)),
            cite(pages[1] as string, copyOf(pages[1] as string)),
            cite(pages[2] as string),
          ]),
        ],
        against: [],
        notes: [],
      },
    };
    const { root, done } = mount(() => <Card model={model} drawing={undefined} pxPerMm={0.4} />);
    try {
      const list = root.querySelector(".claims .sup");
      expect(text(list)).toBe("Example Reviews (3 pages) 1 (archived copy) 2 (archived copy) 3");
      const copies = [...(list?.querySelectorAll("a") ?? [])].filter((a) => text(a) === "archived copy");
      expect(copies.map((a) => a.getAttribute("href"))).toEqual([
        copyOf(pages[0] as string),
        copyOf(pages[1] as string),
      ]);
      expect(copies.map((a) => a.getAttribute("aria-label"))).toEqual([
        `archived copy of Example Reviews on the ${model.name}, source 1`,
        `archived copy of Example Reviews on the ${model.name}, source 2`,
      ]);
      // On a card a copy is the site's own words, read by the copy-voice check: never marked as a quoted title.
      for (const copy of copies) expect(copy.hasAttribute("data-cite")).toBe(false);
    } finally {
      done();
    }
  });

  it("marks a copy in a reference list as part of the citation, as every link in that list is", () => {
    withListing((root) => {
      const inRefs = [...root.querySelectorAll("ul.refs a")];
      expect(inRefs.some((a) => text(a) === "archived copy")).toBe(true);
      for (const a of inRefs) expect(a.hasAttribute("data-cite"), text(a)).toBe(true);
    });
  });

  it("never says why the copy is there", () => {
    withListing((root) => {
      for (const copy of [...root.querySelectorAll("a")].filter((a) => text(a) === "archived copy")) {
        expect(text(copy.parentElement)).not.toMatch(/redirect|unavailable|region|India|not available/i);
      }
    });
  });
});
