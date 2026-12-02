import type { PublicCatalogue, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { hasProcessVoice } from "../../../packages/deploy/src/copy-voice.ts";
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

/** A link's accessible name: the text of the elements its `aria-labelledby` lists, else its `aria-label`, else its text. */
function nameOf(link: Element): string | undefined {
  const ids = link.getAttribute("aria-labelledby");
  if (ids === null) return link.getAttribute("aria-label") ?? text(link);
  return ids
    .split(" ")
    .map((id) => text(link.ownerDocument.getElementById(id)))
    .join(" ");
}

/** Every id `aria-labelledby` names in the root is on exactly one element there. */
function expectLabelsResolveOnce(root: HTMLElement): void {
  const named = [...root.querySelectorAll("[aria-labelledby]")].flatMap(
    (el) => el.getAttribute("aria-labelledby")?.split(" ") ?? [],
  );
  for (const id of named) expect(root.querySelectorAll(`[id="${id}"]`), id).toHaveLength(1);
}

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
        if (copy.closest("ul.refs") === null) {
          expect(copy.getAttribute("aria-label")).toBe(
            `archived copy of ${own?.getAttribute("aria-label") ?? text(own)}`,
          );
        } else {
          // In a reference list the copy is named by its own text and the source link's, never by an aria-label
          // that would repeat the quoted title as the site's words.
          expect(copy.hasAttribute("aria-label")).toBe(false);
          expect(nameOf(copy)).toBe(`archived copy ${text(own)}`);
        }
      }
      expect(copies.filter((copy) => copy.closest("ul.refs") !== null)).toHaveLength(1);
      expectLabelsResolveOnce(root);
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
      const copies = pages.map((url) => root.querySelector(`a[href="${copyOf(url)}"]`));
      expect(copies.map((copy) => copy && nameOf(copy))).toEqual([
        "archived copy Example Reviews: Review 1",
        "archived copy Example Reviews: Review 2",
      ]);
      expectLabelsResolveOnce(root);
    } finally {
      done();
    }
  });

  it("names the copies of two untitled pages from one publisher differently, and their source links, by number", () => {
    const pages = ["https://ula.example.com/one", "https://ula.example.com/two"];
    const SINGLE = "https://reviews.example.com/untitled";
    const reviews = [
      // A publisher listed once keeps its plain name. It comes first, so the numbers count a publisher's pages, not the
      // list's entries.
      { name: "Example Reviews", title: null, url: SINGLE, kind: "review" as const, archived: copyOf(SINGLE) },
      ...pages.map((url) => ({
        name: "ULA Equipment",
        title: null,
        url,
        kind: "review" as const,
        archived: copyOf(url),
      })),
    ];
    const { root, done } = mount(() => (
      <ListingPage models={LISTING} section={CATALOGUE.section} references={{ ...REFERENCES, reviews }} drawings={{}} />
    ));
    try {
      const copies = [...pages, SINGLE].map((url) => root.querySelector(`ul.refs a[href="${copyOf(url)}"]`));
      expect(copies.map((copy) => copy && nameOf(copy))).toEqual([
        "archived copy ULA Equipment, source 1",
        "archived copy ULA Equipment, source 2",
        "archived copy Example Reviews",
      ]);
      const sources = [...pages, SINGLE].map((url) => root.querySelector(`ul.refs a[href="${url}"]`));
      expect(sources.map((link) => link && nameOf(link))).toEqual([
        "ULA Equipment, source 1",
        "ULA Equipment, source 2",
        "Example Reviews",
      ]);
      // The number is for assistive technology only: the visible text stays the publisher's name.
      for (const link of sources.slice(0, 2)) {
        expect(link?.querySelector(".sr-only")?.textContent).toMatch(/^, source [12]$/);
      }
      expectLabelsResolveOnce(root);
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

  it("marks only a reference list's quoted citation links, never a copy, which is the site's own words", () => {
    withListing((root) => {
      const inRefs = [...root.querySelectorAll("ul.refs a")];
      const copies = inRefs.filter((a) => text(a) === "archived copy");
      expect(copies.length).toBeGreaterThan(0);
      for (const a of copies) expect(a.hasAttribute("data-cite"), "a copy").toBe(false);
      const titles = inRefs.filter((a) => !copies.includes(a));
      expect(titles.length).toBeGreaterThan(0);
      for (const a of titles) expect(a.hasAttribute("data-cite"), text(a)).toBe(true);
    });
  });

  it("keeps a quoted title that reads like research narration out of the copy-voice check, copy and all", () => {
    // A third party's title stays as published, even when it reads like the narration the check refuses.
    const reviews = ["I couldn't find a lighter bag", "Sold out on 23 October 2026, as when I checked"].map(
      (title, i) => ({
        name: "Example Reviews",
        title,
        url: `https://reviews.example.com/narrated-${i + 1}`,
        kind: "review" as const,
        archived: copyOf(`https://reviews.example.com/narrated-${i + 1}`),
      }),
    );
    const { root, done } = mount(() => (
      <ListingPage models={LISTING} section={CATALOGUE.section} references={{ ...REFERENCES, reviews }} drawings={{}} />
    ));
    try {
      const html = `<!doctype html><html lang="en"><title>Example</title><body>${root.innerHTML}</body></html>`;
      expect([...root.querySelectorAll("ul.refs")].map(text).join(" ")).toContain("I couldn't find a lighter bag");
      expect(hasProcessVoice(html)).toBe(false);
      // The check does read the same words when nothing marks them as a quoted title.
      expect(hasProcessVoice(html.replaceAll(' data-cite=""', ""))).toBe(true);
    } finally {
      done();
    }
  });

  it("never says why the copy is there", () => {
    withListing((root) => {
      for (const copy of [...root.querySelectorAll("a")].filter((a) => text(a) === "archived copy")) {
        expect(text(copy.parentElement)).not.toMatch(/redirect|unavailable|region|India|not available/i);
      }
    });
  });
});
