import type { PublicCatalogue, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { hasProcessVoice } from "../../../packages/deploy/src/copy-voice.ts";
import { BagCard } from "../src/Card.tsx";
import { ContentPageView } from "../src/notes.tsx";
import { BagPage, ListingPage } from "../src/pages.tsx";
import { distinctOptions, matchesBuildFilter } from "../src/scripts/sort-filter.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";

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
      const makerCol = [...root.querySelectorAll("#table thead th")].findIndex(
        (th) => text(th.querySelector(".sort-txt") ?? th) === "Maker",
      );
      expect(makerCol).toBeGreaterThan(0);
      const row = root.querySelector('tr[data-build="test-bag-20l"]');
      expect(text(row?.children[makerCol])).toMatch(/^Second Maker × Partner Maker\b/);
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
    const { root, done } = mount(() => <BagPage model={SECOND} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(text(root.querySelector(".bag-hero .maker"))).toBe("Second Maker × Partner Maker");
    } finally {
      done();
    }
    const plain = mount(() => <BagPage model={FIRST} drawing={undefined} {...FROM_CATALOGUE} />);
    try {
      expect(text(plain.root.querySelector(".bag-hero .maker"))).toBe("Example Maker");
    } finally {
      plain.done();
    }
  });
});

describe("no count of makers (F-8)", () => {
  it("describes the site on the about page without a count", () => {
    const { root, done } = mount(() => <ContentPageView page={{ kind: "about" }} />);
    try {
      expect(text(root.querySelector("p"))).toBe(
        "Hi, I’m Anish. Carry Journal is where I write about the bags and kit I use every day and when I travel, and the fabrics they’re made from.",
      );
      expect(text(root)).not.toMatch(/\d+\s+(?:bags|makers|brands)\b/);
    } finally {
      done();
    }
  });
});

describe("an archived copy of a source (F-8)", () => {
  function expectArchivedCopies(root: HTMLElement, expectedInRefs: number) {
    const copies = [...root.querySelectorAll("a")].filter((a) => text(a) === "archived copy");
    expect(copies.length).toBeGreaterThan(0);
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
    expect(copies.filter((copy) => copy.closest("ul.refs") !== null)).toHaveLength(expectedInRefs);
    expectLabelsResolveOnce(root);
    return copies;
  }

  it("follows the source's own link with a link whose text is exactly 'archived copy', wherever the source is listed", () => {
    withListing((root) => {
      const copies = expectArchivedCopies(root, 0);
      const hrefs = copies.map((a) => a.getAttribute("href"));
      // On the listing, the weight and price sources and the made-in source on the card, and the made-in source in the table.
      expect(new Set(hrefs)).toEqual(new Set([copyOf(HEAVY_PAGE), copyOf(SHOP_PAGE)]));
      expect(hrefs.filter((h) => h === copyOf(HEAVY_PAGE))).toHaveLength(2);
      expect(hrefs.filter((h) => h === copyOf(SHOP_PAGE))).toHaveLength(2);
      // The comparison table's archived copy exists only on the listing; confirm it was checked too.
      expect(copies.filter((copy) => copy.closest(".table-scroll") !== null)).toHaveLength(1);
      // Sources with no copy get no second link.
      const second = root.querySelector("#bag-test-bag-20l");
      expect([...(second?.querySelectorAll("a") ?? [])].map(text)).not.toContain("archived copy");
    });
    const { root, done } = mount(() => (
      <BagPage model={FIRST} drawing={undefined} references={REFERENCES} tied={new Set()} />
    ));
    try {
      const copies = expectArchivedCopies(root, 1);
      const hrefs = copies.map((a) => a.getAttribute("href"));
      // On the bag page: the weight, price and made-in sources on the card, the review cited by two lines on the card,
      // and the review in the bag's references.
      expect(new Set(hrefs)).toEqual(new Set([copyOf(HEAVY_PAGE), copyOf(SHOP_PAGE), copyOf(REVIEW_PAGE)]));
      expect(hrefs.filter((h) => h === copyOf(HEAVY_PAGE))).toHaveLength(2);
      expect(hrefs.filter((h) => h === copyOf(SHOP_PAGE))).toHaveLength(1);
      expect(hrefs.filter((h) => h === copyOf(REVIEW_PAGE))).toHaveLength(3);
    } finally {
      done();
    }
    const noCopy = mount(() => <BagPage model={SECOND} drawing={undefined} references={REFERENCES} tied={new Set()} />);
    try {
      expect([...noCopy.root.querySelectorAll("a")].map(text)).not.toContain("archived copy");
    } finally {
      noCopy.done();
    }
  });

  /** A bag page whose claims cite `reviews` (one per claim, so `Sources` is not given one 1,500-item list). */
  const bagCiting = (reviews: PublicCatalogue["references"]["reviews"]) => {
    const model: PublicModel = {
      ...SECOND,
      claims: {
        for: reviews.map((r, i) => ({
          text: `Synthetic line ${i + 1}.`,
          buildNote: null,
          sources: [
            {
              name: r.name,
              title: r.title,
              url: r.url,
              version: null,
              ...(r.archived === undefined ? {} : { archived: r.archived }),
            },
          ],
        })),
        against: [],
        notes: [],
      },
      makerSays: [],
    };
    return mount(() => (
      <BagPage model={model} drawing={undefined} references={{ ...REFERENCES, reviews }} tied={new Set()} />
    ));
  };

  it("names the copies of two pages from one publisher differently", () => {
    const pages = ["https://reviews.example.com/one", "https://reviews.example.com/two"];
    const reviews = pages.map((url, i) => ({
      name: "Example Reviews",
      title: `Review ${i + 1}`,
      url,
      kind: "review" as const,
      archived: copyOf(url),
    }));
    const { root, done } = bagCiting(reviews);
    try {
      const copies = pages.map((url) => root.querySelector(`ul.refs a[href="${copyOf(url)}"]`));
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
    const { root, done } = bagCiting(reviews);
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

  /** Untitled review pages, one for each publisher named, in order. */
  const untitled = (names: readonly string[]) =>
    names.map((name, i) => ({
      name,
      title: null,
      url: `https://reviews.example.com/page-${i + 1}`,
      kind: "review" as const,
    }));
  const bagWithReviews = (names: readonly string[]) => bagCiting(untitled(names));
  const numbersIn = (root: HTMLElement, count: number) => {
    const links = new Map([...root.querySelectorAll("ul.refs a")].map((a) => [a.getAttribute("href"), a]));
    return Array.from({ length: count }, (_, i) => {
      const link = links.get(`https://reviews.example.com/page-${i + 1}`);
      return link?.querySelector(".sr-only")?.textContent ?? null;
    });
  };

  it("numbers each repeated name by its own count, in list order, and leaves a name listed once unnumbered", () => {
    const { root, done } = bagWithReviews(["Alpha", "Beta", "Alpha", "Gamma", "Alpha", "Beta"]);
    try {
      expect(numbersIn(root, 6)).toEqual([", source 1", ", source 1", ", source 2", null, ", source 3", ", source 2"]);
    } finally {
      done();
    }
  });

  it("numbers 2,000 references in one list, each name's pages counted on their own", () => {
    // Within the schema's bound on a reference group; every third name is listed once and stays unnumbered.
    const names = Array.from({ length: 2000 }, (_, i) => (i % 3 === 2 ? `Single ${i}` : `Publisher ${i % 3}`));
    const { root, done } = bagWithReviews(names);
    try {
      const seen = new Map<string, number>();
      const expected = names.map((name) => {
        if (name.startsWith("Single")) return null;
        const n = (seen.get(name) ?? 0) + 1;
        seen.set(name, n);
        return `, source ${n}`;
      });
      expect(numbersIn(root, 2000)).toEqual(expected);
    } finally {
      done();
    }
  });

  it("renders a reference list without a cubic blowup in its length", () => {
    // Thread CPU time, sizes alternated, the least of each kept (rule: never a wall-clock threshold). Tripling the
    // list triples linear work and multiplies cubic work by 27; the bound, twice linear, sits well clear of both, as
    // DOM work under load is noisy. The next test holds the list to a fixed amount of work per reference exactly.
    const cpu = (count: number) => {
      const names = Array.from({ length: count }, (_, i) => `Publisher ${i}`);
      const start = process.threadCpuUsage();
      const { root, done } = bagCiting(untitled(names));
      const used = process.threadCpuUsage(start);
      const rendered = root.querySelectorAll("ul.refs li").length;
      done();
      expect(rendered).toBeGreaterThanOrEqual(count);
      return used.user + used.system;
    };
    const best = { small: Number.POSITIVE_INFINITY, large: Number.POSITIVE_INFINITY };
    for (let round = 0; round < 3; round++) {
      best.small = Math.min(best.small, cpu(500));
      best.large = Math.min(best.large, cpu(1500));
    }
    expect(best.large / best.small).toBeLessThan(6);
  });

  it("reads each reference's name a fixed number of times, however long its list", () => {
    // An exact count of work: a list that worked out its numbers per row would read every name once per row.
    const readsPerReference = (count: number) => {
      let reads = 0;
      const reviews = untitled(Array.from({ length: count }, () => "Publisher"));
      const model: PublicModel = {
        ...SECOND,
        claims: {
          for: [
            {
              text: "A synthetic line.",
              buildNote: null,
              sources: reviews.map((r) => ({ name: r.name, title: r.title, url: r.url, version: null })),
            },
          ],
          against: [],
          notes: [],
        },
        makerSays: [],
      };
      const tracked = reviews.map((review) =>
        Object.defineProperty({ ...review }, "name", {
          get: () => {
            reads++;
            return "Publisher";
          },
        }),
      );
      mount(() => (
        <BagPage model={model} drawing={undefined} references={{ ...REFERENCES, reviews: tracked }} tied={new Set()} />
      )).done();
      return reads / count;
    };
    const few = readsPerReference(10);
    expect(few).toBeGreaterThan(0);
    expect(readsPerReference(2000)).toBe(few);
  });

  it("follows each numbered page of a publisher cited for several with that page's own copy, named by its number", () => {
    // A bag-page card line citing three pages of one publisher is grouped (U-13): "Example Reviews (3 pages) 1 2 3". Two of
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
    const { root, done } = mount(() => <BagCard model={model} drawing={undefined} />);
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
      expect(inRefs.length).toBeGreaterThan(0);
      for (const a of inRefs) expect(a.hasAttribute("data-cite"), text(a)).toBe(true);
    });
    const { root, done } = mount(() => (
      <BagPage model={FIRST} drawing={undefined} references={REFERENCES} tied={new Set()} />
    ));
    try {
      const inRefs = [...root.querySelectorAll("ul.refs a")];
      const copies = inRefs.filter((a) => text(a) === "archived copy");
      expect(copies.length).toBeGreaterThan(0);
      for (const a of copies) expect(a.hasAttribute("data-cite"), "a copy").toBe(false);
      const titles = inRefs.filter((a) => !copies.includes(a));
      expect(titles.length).toBeGreaterThan(0);
      for (const a of titles) expect(a.hasAttribute("data-cite"), text(a)).toBe(true);
    } finally {
      done();
    }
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
    const { root, done } = bagCiting(reviews);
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
    const expectNoReason = (root: HTMLElement) => {
      const copies = [...root.querySelectorAll("a")].filter((a) => text(a) === "archived copy");
      expect(copies.length).toBeGreaterThan(0);
      for (const copy of copies) {
        expect(text(copy.parentElement)).not.toMatch(/redirect|unavailable|region|India|not available/i);
      }
    };
    withListing(expectNoReason);
    const { root, done } = mount(() => (
      <BagPage model={FIRST} drawing={undefined} references={REFERENCES} tied={new Set()} />
    ));
    try {
      expectNoReason(root);
    } finally {
      done();
    }
  });
});
