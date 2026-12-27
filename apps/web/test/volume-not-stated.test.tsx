import { join } from "node:path";
import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { sharingCards } from "../build/sharing.ts";
import { sitePages } from "../build/site.ts";
import { weightAssets } from "../build/weight-chart.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { cardHrefs } from "../src/Card.tsx";
import { combinedListings, filterModels, versionTokens, volumePills } from "../src/directory.ts";
import { drawingBand } from "../src/drawing-scale.ts";
import { landingLineup } from "../src/landing.ts";
import { classRanges, figuresText } from "../src/listing-view.ts";
import { BagPage } from "../src/pages.tsx";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { listingRanks, listingStats, modelSummary } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";

const [pair, single] = CATALOGUE.models as [PublicModel, PublicModel];
const [heavy, light] = pair.builds as [PublicBuild, PublicBuild];
const only = single.builds[0] as PublicBuild;
const unstated = (build: PublicBuild): PublicBuild => ({ ...build, capacityLitres: null, gramsPerLitre: null });
const sized = (build: PublicBuild, litres: number): PublicBuild => ({
  ...build,
  capacityLitres: litres,
  gramsPerLitre: Math.round((build.weightGrams / litres) * 10) / 10,
});
const bag = (slug: string, builds: PublicBuild[], more: Partial<PublicModel> = {}): PublicModel => ({
  ...single,
  slug,
  name: slug,
  builds: builds.map((build, i) => ({ ...build, slug: `${slug}-${i}` })),
  ...more,
});
/** No volume at all; one version of two with a volume; and two ordinary bags either side of it. */
const none = bag("none", [unstated(only)]);
const mixed = bag("mixed", [sized(heavy, 30), unstated(light)]);
const small = bag("small", [sized(only, 20)]);
const large = bag("large", [sized(only, 40)]);
const all = [none, small, mixed, large];

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();
let dispose = () => {};
afterEach(() => {
  dispose();
  dispose = () => {};
  history.replaceState(null, "", "/");
});
/** A listing's scripts stay on the document they were started on, so a test that sorts a table takes a fresh one. */
function mount(page: () => JSX.Element, doc = document): Document {
  dispose = render(page, doc.body);
  return doc;
}
const bagPage = (model: PublicModel) =>
  mount(() => <BagPage model={model} drawing={undefined} references={CATALOGUE.references} />);
const list = (models: PublicModel[], fallback?: "compare") => () => (
  <BackpacksPage
    models={models}
    references={CATALOGUE.references}
    drawings={{}}
    {...(fallback === undefined ? {} : { fallback })}
  />
);
const row = (doc: Document, slug: string) => doc.querySelector(`#table tbody tr[data-model="${slug}"]`);
/** What no page may show for a missing figure. */
const made = /\b0\s?(?:L|g\/L|L\/lb)\b|NaN|null|undefined|Infinity/;

describe("a bag page", () => {
  it("says the volume is not stated and gives no weight per litre", () => {
    const doc = bagPage(none);
    const volume = [...doc.querySelectorAll(".specs dt")].find((dt) => text(dt) === "Volume");
    expect(text(volume?.nextElementSibling)).toBe("Not stated");
    expect(text(doc.body)).not.toMatch(/Grams \/ litre|g\/L|L\/lb/);
    expect(text(doc.body)).not.toMatch(made);
    expect(doc.body.innerHTML).not.toMatch(/data-(?:capacity-l|gpl)/);
  });

  it("says which version has a volume when only one does", () => {
    const doc = bagPage(mixed);
    expect(text(doc.querySelector(".lede"))).toContain("30 L (1 of 2 stated)");
    const rows = [...doc.querySelectorAll(".builds-sec tbody tr")].map((tr) => text(tr.children[2]));
    // The lightest version comes first.
    expect(rows).toEqual(["Not stated", "30 L"]);
    expect(text(doc.body)).not.toMatch(made);
  });
});

describe("a list page", () => {
  it("shows the bag on a card and in the comparison, with words for a screen reader", () => {
    const doc = mount(list(all));
    const card = doc.querySelector("#bag-none");
    const volume = [...(card?.querySelectorAll(".specs dt") ?? [])].find((dt) => text(dt) === "Volume");
    expect(text(volume?.nextElementSibling)).toBe("Not stated");
    expect(card?.getAttribute("data-vol")).toBe("Volume not stated");
    expect(text(card)).not.toMatch(/g\/L|L\/lb/);
    const [volumeCell, ...others] = [...(row(doc, "none")?.children ?? [])].slice(2);
    expect(text(volumeCell?.querySelector(".sr-only"))).toBe("Not stated");
    expect(volumeCell?.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(others.filter((cell) => text(cell.querySelector(".sr-only")) === "Not stated")).toHaveLength(1);
    expect(text(row(doc, "mixed")?.children[2])).toBe("30 L 1 of 2 stated");
    expect(text(doc.body)).not.toMatch(made);
  });

  it("says the same in the comparison page a reader without scripts gets", () => {
    const doc = mount(list(all, "compare"));
    expect(text(row(doc, "none")?.children[2]?.querySelector(".sr-only"))).toBe("Not stated");
  });

  it.each(["capacity", "gpl"])("sorts it last by %s in both directions", (key) => {
    const doc = mount(list(all), document.implementation.createHTMLDocument("sorted"));
    initListing(doc);
    const button = doc.querySelector<HTMLButtonElement>(`#table th[data-sort-key="${key}"] button`);
    if (!button) throw new Error(`no ${key} sort`);
    const order = () => {
      button.click();
      return [...doc.querySelectorAll<HTMLElement>("#table tbody tr")].map((tr) => tr.dataset.model);
    };
    const [first, second] = [order(), order()];
    expect(first.at(-1)).toBe("none");
    expect(second.at(-1)).toBe("none");
    expect(second.slice(0, -1)).toEqual(first.slice(0, -1).reverse());
  });

  it("keeps it out of every volume range", () => {
    const slugs = (query: string) => filterModels(all, query).map(({ slug }) => slug);
    expect(slugs("?volume=0-3")).toEqual([]);
    expect(slugs("?volume=30-34")).toEqual(["mixed"]);
    expect(volumePills([none])).toEqual([]);
    expect(versionTokens(unstated(only)).vol).toBe("Volume not stated");
  });

  it("builds without a volume chart or volume filter when no bag has a volume", () => {
    const doc = mount(list([none]));
    expect(doc.querySelector("#map")).toBeNull();
    expect(doc.querySelector('a[href="#map"]')).toBeNull();
    expect(row(doc, "none")).not.toBeNull();
    expect(listingStats([none]).capacity).toBeNull();
  });

  it("does the same on the pouches page, and charts it once one pouch has a volume", () => {
    const pouch = bag("none", [unstated(only)], { category: "pouch" });
    const page = (models: PublicModel[]) => {
      const group = combinedListings(models).find(({ title }) => title === "Pouches");
      if (!group) throw new Error("no pouches page");
      return mount(() => <BackpacksPage models={models} drawings={{}} group={group} />);
    };
    const doc = page([pouch]);
    expect(doc.querySelector("#map")).toBeNull();
    expect(doc.querySelector('a[href="#map"]')).toBeNull();
    expect(row(doc, "none")).not.toBeNull();
    dispose();
    const both = page([pouch, bag("small", [sized(only, 1)], { category: "pouch" })]);
    expect(both.querySelector("#map")).not.toBeNull();
    expect(both.querySelector('a[href="#map"]')).not.toBeNull();
    expect(row(both, "none")).not.toBeNull();
  });
});

it("keeps a hip pack without a volume in the slings list, its count and the type filter", () => {
  const models = [
    { ...small, category: "sling" as const },
    { ...none, category: "hip-pack" as const },
  ];
  const [group] = combinedListings(models);
  if (!group) throw new Error("no combined list");
  const shown = (query: string) => {
    history.replaceState(null, "", `${group.path}${query}`);
    const doc = mount(() => <BackpacksPage group={group} models={group.models} drawings={{}} />);
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const slugs = models
      .map(({ slug }) => slug)
      .filter((slug) => doc.querySelector(`.card[data-model="${slug}"]:not([hidden])`));
    const count = text(doc.querySelector("[data-count]"));
    dispose();
    doc.body.replaceChildren();
    return [count, ...slugs];
  };
  expect(shown("")).toEqual(["2 bags", "small", "none"]);
  expect(shown("?type=hip-pack")).toEqual(["1 of 2 bags · Weight: lightest first", "none"]);
  expect(shown("?volume=20-24")).toEqual(["1 of 2 bags · Weight: lightest first", "small"]);
});

describe("the all-bags page", () => {
  const rows = (doc: Document) =>
    [...doc.querySelectorAll<HTMLElement>(".dir li[data-model]")].filter((el) => el.closest("[hidden]") === null);
  const open = (query = "") => {
    history.replaceState(null, "", `/bags${query}`);
    const doc = mount(() => <BagsPage models={all} />);
    initDirectory(doc);
    // A shared link's filter or sort waits for this button (ADR-0056).
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    return doc;
  };

  it("lists the bag with its volume said to be missing", () => {
    const doc = open();
    const line = rows(doc).find((el) => text(el)?.includes("none"));
    expect(text(line)).toContain("Volume not stated");
    expect(rows(doc)).toHaveLength(4);
    expect(text(doc.querySelector(".dir"))).not.toMatch(made);
  });

  it("leaves it out under a volume filter", () => {
    expect(rows(open("?volume=20-24")).map((el) => text(el))).toEqual([expect.stringContaining("small")]);
  });

  it("says a bag's volume is not stated when a filter leaves only the version without one", () => {
    const builds = [
      { ...sized(heavy, 30), shellFabrics: [], fabric: "uhmwpe" as const },
      { ...unstated(light), shellFabrics: [], fabric: "nylon" as const },
    ];
    history.replaceState(null, "", "/bags?fabric=nylon");
    const doc = mount(() => <BagsPage models={[bag("split", builds), small]} />);
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(rows(doc).map((el) => text(el.querySelector(".litres")))).toContain("Volume not stated");
  });

  it.each(["capacity-asc", "capacity-desc", "gpl-asc"])("puts a bag of two such versions last for %s", (sort) => {
    history.replaceState(null, "", `/bags?sort=${sort}`);
    const doc = mount(() => <BagsPage models={[bag("both", [unstated(heavy), unstated(light)]), small, large]} />);
    initDirectory(doc);
    doc.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(
      rows(doc)
        .map((el) => el.dataset.model)
        .at(-1),
    ).toBe("both");
  });

  it.each(["capacity-asc", "capacity-desc", "gpl-asc"])("puts it last for %s", (sort) => {
    const doc = open(`?sort=${sort}`);
    expect(text(rows(doc).at(-1))).toContain("none");
  });
});

describe("figures made from volume", () => {
  it("rank, range and chart only the versions that have one", async () => {
    // The rank is by weight, which the bag has; it says nothing per litre.
    expect(listingRanks(all).get("none")).toEqual(listingRanks([...all.slice(1), none]).get("none"));
    expect(modelSummary(none).capacity).toBeNull();
    expect(modelSummary(mixed).capacity?.map(({ value }) => value)).toEqual([30, 30]);
    expect(listingStats(all).capacity).toEqual(listingStats([small, mixed, large]).capacity);
    expect(classRanges(all)).toEqual(classRanges([small, mixed, large]));
    expect(figuresText(none, () => "")).not.toMatch(/NaN|null|undefined/);
    const files = JSON.stringify([...(await weightAssets(all)).files]);
    expect(files).not.toMatch(/none-0|mixed-1|NaN/);
  });

  it.each([
    ["backpacks", [20, 30, 40]],
    ["slings", [1, 2, 4]],
  ] as const)("draw the %s graph as if the versions without one were not there", async (scale, litres) => {
    const [low, middle, high] = litres.map((l) => sized(heavy, l)) as [PublicBuild, PublicBuild, PublicBuild];
    const drawn = async (models: PublicModel[]) => {
      const { files, frame } = await weightAssets(models, scale);
      return { files: [...files], frame };
    };
    const ends = [bag("small", [low]), bag("large", [high])];
    const given = await drawn([none, ...ends, bag("mixed", [middle, unstated(light)])]);
    expect(given).toEqual(await drawn([...ends, bag("mixed", [middle])]));
    expect(JSON.stringify(given)).not.toMatch(/"none"|NaN/);
  });

  it("keep it out of the home line-up and the drawing size groups", () => {
    const shown = landingLineup(all, () => true).groups.flatMap((group) => group.shown.map(({ model }) => model.slug));
    expect(shown).not.toContain("none");
    expect(drawingBand({ ...none, category: "sling" })).toBe("sling:not-stated");
    expect(drawingBand({ ...none, category: "sling" })).not.toBe(
      drawingBand({ ...bag("tiny", [sized(only, 1)]), category: "sling" }),
    );
  });
});

it("leaves the volume out of page descriptions and the sharing picture", () => {
  const iso = { src: "/drawings/x/sketch/x-sketch-iso.svg", width: 100, height: 100 };
  const pages = sitePages({ ...CATALOGUE, models: [none], listing: [none] }, { none: { front: iso, side: iso, iso } });
  const page = pages.find((p) => p.page.kind === "bag");
  if (!page) throw new Error("no bag page");
  expect(page.description).toMatch(/^Weight and fabric of every version/);
  const svg = '<svg><path d="M0 0L1 1"/></svg>';
  const [card] = sharingCards(join(import.meta.dirname, ".."), [page], new Map([[iso.src, svg]])).cards;
  expect(card?.alt).toMatch(/none · 950/);
  expect(`${card?.alt} ${card?.html}`).not.toMatch(/\bL\b · |NaN|null/);
  for (const listing of pages.filter((p) => p.page.kind !== "bag"))
    expect(listing.description).not.toMatch(/ from |NaN|null/);
  expect(combinedListings([none]).every(({ models }) => models.length === 1)).toBe(true);
});

it("credits a volume to the reviewer it came from on the bag page, and only there", () => {
  const source = { name: "Example Reviews", url: "https://reviews.example.com/pouch", checked: "2026-12-25" };
  const model = bag("reviewed", [{ ...sized(only, 3), capacitySource: source }]);
  const volume = (doc: Document) =>
    text([...doc.querySelectorAll(".specs dt")].find((dt) => text(dt) === "Volume")?.nextElementSibling);
  expect(volume(bagPage(model))).toMatch(/^3 L per Example Reviews/);
  expect(document.querySelector(`.specs a[href="${source.url}"]`)?.getAttribute("aria-label")).toContain(
    "volume source",
  );
  expect(cardHrefs(model)).toContain(source.url);
  dispose();
  document.body.replaceChildren();
  expect(volume(mount(list([model])))).toBe("3 L");
});
