import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { chartLayout } from "../src/chart.ts";
import { directoryTotal, filterModels, volumePills } from "../src/directory.ts";
import { landingLineup } from "../src/landing.ts";
import { cardKeys, figuresText } from "../src/listing-view.ts";
import { BagPage } from "../src/pages.tsx";
import { updateComparisonMarks } from "../src/scripts/comparison-marks-dom.ts";
import { bagValue, directoryValue } from "../src/scripts/version-selection.ts";
import { listingRanks, listingStats, modelSummary, modelsByLightest, versionName } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";
import { PHOTO } from "./photo-fixture.ts";

const base = CATALOGUE.models[0] as PublicModel;
const build = base.builds[0] as PublicBuild;

const version = (slug: string, weightGrams: number, capacityLitres: number, more: Partial<PublicBuild>) => ({
  ...build,
  slug,
  name: `Synthetic ${slug}`,
  shortName: slug,
  weightGrams,
  capacityLitres,
  gramsPerLitre: weightGrams / capacityLitres,
  imperialWeight: { ...build.imperialWeight, pounds: weightGrams / 500 },
  ...more,
});
const usd = (amount: number) => ({ listPrice: { amount, currency: "USD" } });
const FORMER = {
  limited: true as const,
  productUrl: null,
  listPrice: null,
  priceSource: null,
  fabric: "x-pac" as const,
  shellFabrics: [{ style: "X-Pac VX21", family: "X-Pac" }],
  discontinued: {
    archived: "https://web.archive.org/web/20230924065313/https://example.com/pack",
    lastSeen: "2023-09-24",
  },
};
const light = version("light", 700, 30, usd(200));
const heavy = version("heavy", 900, 30, usd(250));
/** Lighter, smaller and denser than every version on sale, so it would move each range if it counted. */
const former = version("former", 600, 20, FORMER);
const bag = (builds: PublicBuild[], more: Partial<PublicModel> = {}): PublicModel => ({
  ...base,
  slug: "synthetic-mixed",
  name: "Synthetic Mixed",
  photos: undefined,
  claims: { for: [], against: [], notes: [] },
  makerSays: [],
  ...more,
  builds,
});
const mixed = bag([former, heavy, light]);
const onSale = bag([heavy, light]);
const retired = bag([former, { ...former, slug: "former-2", shortName: "former-2", weightGrams: 950 }]);
const slugs = (builds: readonly PublicBuild[]) => builds.map(({ slug }) => slug);

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.replaceChildren();
});
function show(page: () => ReturnType<typeof BagsPage>): HTMLElement {
  dispose = render(page, document.body);
  return document.body;
}
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

describe("a bag with versions on sale and one that is discontinued", () => {
  it("orders and opens by the same rules whatever a version's status", () => {
    const photo = { ...PHOTO, versions: [{ slug: "heavy", name: "heavy" }] };
    expect(slugs(modelSummary(mixed).versions)).toEqual(["former", "light", "heavy"]);
    expect(slugs(modelSummary({ ...mixed, photos: [photo] }).versions)).toEqual(["heavy", "former", "light"]);
  });

  it("takes its ranges, prices and rank from the versions on sale, and counts every version", () => {
    const summary = modelSummary(mixed);
    const keys = cardKeys(mixed);
    expect(keys).toMatchObject({ weight: [700, 900], capacity: [30, 30], price: [200, 250] });
    expect(keys.gramsPerLitre).toEqual(cardKeys(onSale).gramsPerLitre);
    expect(summary.pounds.map(({ value }) => value)).toEqual([1.4, 1.8]);
    expect(summary).toMatchObject({ count: 3, priced: 2 });
    expect(slugs(summary.current)).toEqual(["light", "heavy"]);
    expect(listingStats([mixed])).toEqual(listingStats([onSale]));
    const others = CATALOGUE.models.slice(1);
    expect(listingRanks([mixed, ...others]).get(mixed.slug)).toEqual(
      listingRanks([onSale, ...others]).get(onSale.slug),
    );
  });

  it("goes on the home page as a version on sale", () => {
    const larger = version("larger", 700, 45, FORMER);
    const { groups } = landingLineup([bag([light, larger, former], { category: "backpack" })], () => true);
    expect(groups.flatMap(({ shown }) => shown.map((pick) => pick.build.slug))).toEqual(["light"]);
  });

  it("sorts in the browser by the versions on sale, and by the discontinued ones when only they match", () => {
    const el = document.createElement("li");
    el.innerHTML = '<span class="litres"></span><span class="u-m"></span><span class="u-i"></span>';
    const model = bag([...mixed.builds, version("former-2", 1000, 25, FORMER)]);
    el.dataset.figures = figuresText(model, (b) => String(b.imperialWeight.pounds));
    const { versions } = modelSummary(model);
    const row = { el, versions: versions.map((b) => ({ slug: b.slug, vol: String(b.capacityLitres) })) };
    const sorts = ["weight-asc", "weight-desc", "capacity-asc", "price-asc"];
    expect(slugs(versions)).toEqual(["former", "light", "heavy", "former-2"]);
    expect(sorts.map((sort) => bagValue(row, sort))).toEqual(["700", "900", "30", "200"]);
    const xpac = { g: [["fx-pac"]], v: [], o: "" };
    const shown = (mask: boolean[], state?: typeof xpac) => {
      directoryValue(row, mask, state, undefined);
      return [...el.children].map(text);
    };
    expect(shown([true, true, true, true])).toEqual(["30 L", "700–900 g", "1.4–1.8 lb"]);
    expect(shown([true, false, false, false], xpac)).toEqual(["20 L", "600 g", "1.2 lb"]);
    expect(shown([true, false, false, true], xpac)).toEqual(["20–25 L", "600–1 000 g", "1.2–2 lb"]);
  });

  it("keeps the figures of a bag that is all on sale or all discontinued as they were", () => {
    for (const model of [onSale, retired]) {
      for (const row of figuresText(model, versionName).split(";")) expect(row.split("|")).toHaveLength(5);
    }
  });

  it("is a current bag in the directory, with the status on its discontinued version only", () => {
    const row = show(() => <BagsPage models={[mixed]} />).querySelector(`#bag-${mixed.slug}`);
    expect(text(row?.querySelector(".dir-facts"))).not.toMatch(/Discontinued|Limited edition/);
    expect([...(row?.querySelectorAll("ul li") ?? [])].map(text)).toEqual([
      "former · Limited edition · Discontinued",
      "light",
      "heavy",
    ]);
  });

  it("says Limited edition once when every version is one", () => {
    const limited = bag(mixed.builds.map((b) => ({ ...b, limited: true as const })));
    const row = show(() => <BagsPage models={[limited]} />).querySelector(`#bag-${mixed.slug}`);
    expect(text(row?.querySelector(".dir-facts"))).toMatch(/^Limited edition · /);
    expect([...(row?.querySelectorAll("ul li") ?? [])].map(text)).toEqual(["former · Discontinued", "light", "heavy"]);
  });

  it("shows its price range in the comparison table, not Discontinued or a count of unpriced versions", () => {
    const body = show(() => <BackpacksPage models={[mixed]} drawings={{}} references={CATALOGUE.references} />);
    const row = body.querySelector(`#table tr[data-model="${mixed.slug}"]:not([data-version])`);
    expect(text(row?.querySelector(".price-cell"))).toMatch(/\$200.*\$250/);
    expect(text(row?.querySelector(".price-cell"))).not.toMatch(/Discontinued|priced/);
    expect(JSON.parse(row?.getAttribute("data-c") ?? "[]")[0]).toEqual([[700], [900]]);
  });

  const listed = (builds: PublicBuild[]) => {
    const models = filterModels([bag(builds)], "?fabric=x-pac");
    return show(() => <BackpacksPage models={models} drawings={{}} references={CATALOGUE.references} />);
  };

  it("names the version that is discontinued where a fabric leaves only that one", () => {
    const body = listed(mixed.builds);
    expect(text(body.querySelector("#table .price-cell"))).toBe("former · Discontinued");
    expect(text(body.querySelector(".card .buy"))).toMatch(/^former · Limited edition · Discontinued ?Archived/);
  });

  it("names the version that is discontinued in its own row of the whole bag's comparison", () => {
    const body = show(() => <BackpacksPage models={[mixed]} drawings={{}} references={CATALOGUE.references} />);
    const rows = body.querySelector<HTMLTemplateElement>("template[data-vrows]")?.content;
    const cells = [...(rows?.querySelectorAll(".price-cell") ?? [])].map(text);
    expect(cells).toHaveLength(3);
    expect(cells.filter((cell) => cell.includes("Discontinued"))).toEqual(["former · Discontinued"]);
  });

  const special = version("special", 800, 30, { ...usd(300), limited: true, shellFabrics: FORMER.shellFabrics });
  it.each([
    [[light, special], "special · Limited edition"],
    [[{ ...light, limited: true as const }, special], "Limited edition"],
  ])("names the one limited version a fabric leaves, unless every version is limited", (builds, status) => {
    expect(
      text(
        listed(builds.map((b) => (b === special ? { ...b, fabric: "x-pac" as const } : b))).querySelector(
          ".card .buy > span",
        ),
      ),
    ).toBe(status);
  });

  it("gives each version its own status on the bag's page", () => {
    // As light as the lightest on sale: the rank is for the versions a reader can buy.
    const model = bag([light, heavy, { ...former, weightGrams: 700 }]); // "former" is first by name
    const rank = listingRanks([model, ...CATALOGUE.models.slice(1)]).get(model.slug);
    const body = show(() => (
      <BagPage model={model} drawing={undefined} references={CATALOGUE.references} rank={rank} />
    ));
    const offers = [...body.querySelectorAll(".buy")].map(text);
    expect(offers).toHaveLength(3);
    expect(offers.slice(1).join()).not.toMatch(/Discontinued|Last seen/);
    expect(offers[0]).toMatch(/^Limited edition · Discontinued ?Last seen for sale 24 Sep 2023/);
    expect([...body.querySelectorAll(".builds-sec tbody tr td:last-child")].map(text)).toEqual([
      "Discontinued",
      "$200",
      "$250",
    ]);
    const panes = [...body.querySelectorAll(".card-info > .bp")].map(text);
    expect(rank).toBeDefined();
    expect(panes.map((pane) => pane.includes(rank?.line ?? "?"))).toEqual([false, true, false]);
  });

  it("gives the range of every version beside a version's grams per litre", () => {
    const body = show(() => <BagPage model={mixed} drawing={undefined} references={CATALOGUE.references} />);
    expect(text(body.querySelector(".card-info > .bp"))).toMatch(/23\.3.*30.* across its versions/);
  });
});

describe("a bag whose versions are all discontinued", () => {
  it("keeps its ranges, its one status and a dash in the Versions table", () => {
    expect(cardKeys(retired)).toMatchObject({ weight: [600, 950], capacity: [20, 20], price: null });
    const directory = show(() => <BagsPage models={[retired]} />);
    expect(directory.innerHTML.match(/Discontinued/g)).toHaveLength(1);
    dispose?.();
    document.body.replaceChildren();
    const page = show(() => <BagPage model={retired} drawing={undefined} references={CATALOGUE.references} />);
    expect([...page.querySelectorAll(".builds-sec tbody tr td:last-child")].map(text)).toEqual(["–", "–"]);
  });
});

describe("marks, ranks and the word lightest", () => {
  const one = (slug: string, weightGrams: number, more: Partial<PublicBuild> = usd(200)) =>
    bag([version(slug, weightGrams, 20, more)], { slug, name: slug, brand: slug, category: "backpack" });
  const gone = (slug: string, weightGrams: number) => one(slug, weightGrams, FORMER);
  const table = (models: PublicModel[]) =>
    show(() => <BackpacksPage models={models} drawings={{}} references={CATALOGUE.references} />);
  /** Which rows hold a mark for weight and for g/L, as `slug best weakest`. */
  const holders = (body: HTMLElement) =>
    [...body.querySelectorAll<HTMLElement>("#table > .table-scroll tbody tr[data-model]")].map((row) => {
      const cells = [...row.children].slice(3, 5);
      return [row.dataset.model, ...cells.map((cell) => [...new Set(text(cell).match(/best|weakest/g))].join())].join(
        " ",
      );
    });

  it.each([
    [
      "the ends on sale, past a lighter and a heavier discontinued bag",
      [gone("a", 400), one("b", 500), gone("c", 600), one("d", 700), gone("e", 800)],
      ["a  ", "b best best", "c  ", "d weakest weakest", "e  "],
    ],
    [
      "only the bag on sale, of two that share an end",
      [gone("a", 500), one("b", 500), one("c", 700)],
      ["a  ", "b best best", "c weakest weakest"],
    ],
    ["neither of two at one weight, when one is discontinued", [gone("a", 500), one("b", 500)], ["a  ", "b  "]],
    ["nothing, when nothing is on sale", [gone("a", 400), gone("b", 500)], ["a  ", "b  "]],
  ])("marks %s, and says the same after a filter", (_, models, expected) => {
    const body = table(models);
    expect(holders(body)).toEqual(expected);
    updateComparisonMarks(body.querySelector("#table table") as HTMLTableElement);
    expect(holders(body)).toEqual(expected);
  });

  it("moves a mark in the browser to the next version on sale, never to a discontinued one", () => {
    const body = table([gone("a", 400), one("b", 500), one("c", 600), one("d", 700)]);
    (body.querySelector('#table tr[data-model="b"]') as HTMLElement).hidden = true;
    updateComparisonMarks(body.querySelector("#table table") as HTMLTableElement);
    expect(holders(body).filter((row) => !row.startsWith("b"))).toEqual(["a  ", "c best best", "d weakest weakest"]);
  });

  it("ranks only the bags on sale, and numbers them without a gap", () => {
    const models = [gone("a", 400), one("b", 500), gone("c", 600), one("d", 700), gone("e", 800), one("f", 900)];
    const lines = [...listingRanks(models)].map(([slug, { line }]) => `${slug} ${line}`);
    expect(lines).toEqual([
      "b Lightest backpack listed",
      "d 2nd lightest backpack listed",
      "f Heaviest backpack listed",
    ]);
    expect(listingRanks([gone("a", 500), one("b", 500)]).get("b")?.line).toBe("Lightest backpack listed");
    expect(listingRanks([gone("a", 400), gone("b", 500)]).size).toBe(0);
  });

  it("keeps a discontinued bag in the lists, filters, counts, chart and home line-up it would be in on sale", () => {
    const { fabric, shellFabrics } = FORMER;
    const others = [one("b", 300), one("c", 500)];
    const places = (listed: PublicModel) => {
      const models = [listed, ...others];
      const slugsOf = (found: readonly PublicModel[]) => found.map(({ slug }) => slug);
      return {
        order: slugsOf(modelsByLightest(models)),
        filters: ["fabric=x-pac", "volume=20-24", "maker=a", "build=structured"].map((query) =>
          slugsOf(filterModels(models, `?${query}`)),
        ),
        counts: [directoryTotal(models), volumePills(models)],
        chart: chartLayout(models).dots,
        home: landingLineup(models, () => true).groups.map(({ shown }) => shown.map(({ model }) => model.slug)),
      };
    };
    const discontinued = places(gone("a", 400));
    expect(discontinued).toEqual(places(one("a", 400, { ...usd(200), fabric, shellFabrics })));
    expect(discontinued).toMatchObject({ order: ["b", "a", "c"], home: [["b", "a", "c"]] });
    expect(discontinued.filters.slice(0, 3)).toEqual([["a"], ["a", "b", "c"], ["a"]]);
    expect(discontinued.chart.map(({ model }) => model)).toContain("a");

    const body = table([gone("a", 400), ...others]);
    expect(body.querySelectorAll("#bag-a, #table .table-scroll tbody tr[data-model='a']")).toHaveLength(2);
    expect(body.querySelector("#bag-a .gl-rank")).toBeNull();
    expect(text(body.querySelector("#bag-a .buy"))).toMatch(/Discontinued/);
  });
});
