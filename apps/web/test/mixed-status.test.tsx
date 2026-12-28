import type { PublicBuild, PublicModel, WeightChart } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { weightAssets } from "../build/weight-chart.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { directoryTotal, filterModels, volumePills } from "../src/directory.ts";
import { landingLineup } from "../src/landing.ts";
import { cardKeys, figuresText } from "../src/listing-view.ts";
import { BagPage } from "../src/pages.tsx";
import { updateComparisonMarks } from "../src/scripts/comparison-marks-dom.ts";
import { sayBuild } from "../src/scripts/controls-dom.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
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
/** What a comparison row says under the bag's name, which a phone shows without scrolling, then its price. */
const nameAndPrice = (row: Element | null) =>
  `${text(row?.querySelector(".version-count"))} | ${text(row?.querySelector(".price-cell"))}`;
/** Each row of a bag page's Versions table: its name cell, then its price. */
const versionRows = (body: HTMLElement) =>
  [...body.querySelectorAll(".builds-sec tbody tr")].map((row) =>
    [row.firstElementChild, row.lastElementChild]
      .map((cell) => text(cell).replace(/ Sold as Synthetic \S+/, ""))
      .join(" | "),
  );

describe("a bag with versions on sale and one that is discontinued", () => {
  it("opens on a version on sale, one with a photo first, and puts the discontinued one last", () => {
    const opened = (...pictured: string[]) => {
      const photos = pictured.map((slug) => ({ ...PHOTO, versions: [{ slug, name: slug }] }));
      return slugs(modelSummary({ ...mixed, photos }).versions);
    };
    expect(opened()).toEqual(["light", "heavy", "former"]);
    expect(opened("former")).toEqual(["light", "heavy", "former"]);
    expect(opened("former", "heavy")).toEqual(["heavy", "light", "former"]);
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
    el.dataset.figures = figuresText(
      model,
      () => "",
      false,
      (b) => String(b.imperialWeight.pounds),
    );
    const { versions } = modelSummary(model);
    const row = { el, versions: versions.map((b) => ({ slug: b.slug, vol: String(b.capacityLitres) })) };
    const sorts = ["weight-asc", "weight-desc", "capacity-asc", "price-asc"];
    expect(slugs(versions)).toEqual(["light", "heavy", "former", "former-2"]);
    expect(sorts.map((sort) => bagValue(row, sort))).toEqual(["700", "900", "30", "200"]);
    const xpac = { g: [["fx-pac"]], v: [], o: "" };
    const shown = (mask: boolean[], state?: typeof xpac) => {
      directoryValue(row, mask, state, undefined);
      return [...el.children].map(text);
    };
    expect(shown([true, true, true, true])).toEqual(["30 L", "700–900 g", "1.4–1.8 lb"]);
    expect(shown([false, false, true, false], xpac)).toEqual(["20 L", "600 g", "1.2 lb"]);
    expect(shown([false, false, true, true], xpac)).toEqual(["20–25 L", "600–1 000 g", "1.2–2 lb"]);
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
      "light",
      "heavy",
      "former · Limited edition · Discontinued",
    ]);
  });

  it("says Limited edition once when every version is one", () => {
    const limited = bag(mixed.builds.map((b) => ({ ...b, limited: true as const })));
    const row = show(() => <BagsPage models={[limited]} />).querySelector(`#bag-${mixed.slug}`);
    expect(text(row?.querySelector(".dir-facts"))).toMatch(/^Limited edition · /);
    expect([...(row?.querySelectorAll("ul li") ?? [])].map(text)).toEqual(["light", "heavy", "former · Discontinued"]);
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
    expect(nameAndPrice(body.querySelector("#table .table-scroll tbody tr"))).toBe("former · Discontinued | –");
    expect(text(body.querySelector(".card .buy"))).toMatch(/^former · Limited edition · Discontinued ?Archived/);
  });

  it("says so under the name of a bag that is all discontinued, and of no other", () => {
    const models = [retired, bag([former], { slug: "one" }), { ...onSale, slug: "sale" }, { ...mixed, slug: "mix" }];
    const body = show(() => <BackpacksPage models={models} drawings={{}} references={CATALOGUE.references} />);
    const said = [...body.querySelectorAll<HTMLElement>("#table .table-scroll tbody tr")].map((row) => [
      row.dataset.model,
      text(row.querySelector(".version-count")),
    ]);
    expect(Object.fromEntries(said)).toEqual({
      "synthetic-mixed": "2 versions Discontinued",
      one: "Discontinued",
      sale: "2 versions",
      mix: "3 versions",
    });
    // The name alone sorts the column.
    const name = body.querySelector<HTMLElement>("#table tr[data-model='one'] th");
    expect(name?.dataset.sortValue).toBe("Synthetic Mixed");
  });

  it("names the version that is discontinued in its own row of the whole bag's comparison", () => {
    const body = show(() => <BackpacksPage models={[mixed]} drawings={{}} references={CATALOGUE.references} />);
    const rows = body.querySelector<HTMLTemplateElement>("template[data-vrows]")?.content;
    expect([...(rows?.querySelectorAll("tr") ?? [])].map(nameAndPrice)).toEqual([
      "1 of 3 versions Discontinued | –",
      "1 of 3 versions | ○$250 (weakest)",
      "1 of 3 versions | ●$200 (best)",
    ]);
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
    const model = bag([light, heavy, { ...former, weightGrams: 700 }]);
    const rank = listingRanks([model, ...CATALOGUE.models.slice(1)]).get(model.slug);
    const body = show(() => (
      <BagPage model={model} drawing={undefined} references={CATALOGUE.references} rank={rank} />
    ));
    const offers = [...body.querySelectorAll(".buy")].map(text);
    expect(offers).toHaveLength(3);
    expect(offers.slice(0, 2).join()).not.toMatch(/Discontinued|Last seen/);
    expect(offers[2]).toMatch(/^Limited edition · Discontinued ?Last seen for sale 24 Sep 2023/);
    expect(versionRows(body)).toEqual(["light | $200", "heavy | $250", "former Limited edition · Discontinued | –"]);
    const panes = [...body.querySelectorAll(".card-info > .bp")].map(text);
    expect(rank).toBeDefined();
    expect(panes.map((pane) => pane.includes(rank?.line ?? "?"))).toEqual([true, false, false]);
  });

  it("gives the range of the versions on sale beside each one's grams per litre, and a discontinued one's alone", () => {
    const denser = version("denser", 900, 20, FORMER);
    const rates = (model: PublicModel) => {
      const body = show(() => <BagPage model={model} drawing={undefined} references={CATALOGUE.references} />);
      const found = [...body.querySelectorAll(".card-info > .bp")].map(
        (pane) => text(pane).match(/[\d.]+ g\/L(?:.*?across its versions)?/)?.[0],
      );
      dispose?.();
      document.body.replaceChildren();
      // Its own figure, then the range's ends; the imperial range follows.
      return found.map((rate) => rate?.match(/\d+\.\d/g)?.slice(0, 3));
    };
    expect(rates(bag([light, heavy, denser]))).toEqual([["23.3", "23.3", "30.0"], ["30.0", "23.3", "30.0"], ["45.0"]]);
    expect(rates(bag([former, version("former-2", 950, 20, FORMER)]))).toEqual([
      ["30.0", "30.0", "47.5"],
      ["47.5", "30.0", "47.5"],
    ]);
  });

  it("tells screen readers a version's status when a card switches to it", () => {
    const body = show(() => <BackpacksPage models={[mixed]} drawings={{}} references={CATALOGUE.references} />);
    const said = (value: string) => {
      sayBuild(body.querySelector(`.bsw input[value="${value}"]`) as HTMLInputElement);
      return text(body.querySelector("[data-bsw-status]"));
    };
    expect(said("3")).toBe("former weighs 600 g. Limited edition · Discontinued.");
    expect(said("1")).toBe("light weighs 700 g. List price $200.");
  });

  it("has its largest chart mark on the lightest version on sale, and keeps every version's mark", async () => {
    const largest = async (model: PublicModel) => {
      const { files } = await weightAssets([model]);
      const json = [...files].find(([file]) => file.endsWith(".json"))?.[1] ?? "";
      const [grams] = (JSON.parse(json) as WeightChart).models.map(([, , , , points]) =>
        points.map((point) => point[1]),
      );
      return grams;
    };
    // The chart draws a bag's first point largest.
    expect(await largest(mixed)).toEqual([700, 900, 600]);
    expect(await largest(retired)).toEqual([600, 950]);
  });
});

describe("a bag whose versions are all discontinued", () => {
  it("keeps its ranges, its one status in the directory and each version's in the Versions table", () => {
    expect(cardKeys(retired)).toMatchObject({ weight: [600, 950], capacity: [20, 20], price: null });
    const directory = show(() => <BagsPage models={[retired]} />);
    expect(directory.innerHTML.match(/Discontinued/g)).toHaveLength(1);
    dispose?.();
    document.body.replaceChildren();
    const page = show(() => <BagPage model={retired} drawing={undefined} references={CATALOGUE.references} />);
    expect(versionRows(page)).toEqual([
      "former Limited edition · Discontinued | –",
      "former-2 Limited edition · Discontinued | –",
    ]);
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
    const lines = [...listingRanks(models)].map(
      ([slug, { line, position, of }]) => `${slug} ${line} ${position}/${of}`,
    );
    expect(lines).toEqual([
      "b Lightest backpack listed 1/3",
      "d 2nd lightest backpack listed 2/3",
      "f Heaviest backpack listed 3/3",
    ]);
    expect(listingRanks([gone("a", 500), one("b", 500)]).get("b")?.line).toBe("Lightest backpack listed");
    expect(listingRanks([gone("a", 400), gone("b", 500)]).size).toBe(0);
  });

  it("says the lightest backpacks only of a home line-up that is all on sale", () => {
    const heading = (model: PublicModel) => landingLineup([model, one("b", 500)], () => true).heading;
    expect(heading(one("a", 400))).toBe("The lightest backpacks by size, one per maker");
    expect(heading(gone("a", 400))).toBe("Light backpacks by size, one per maker");
  });

  it("keeps a discontinued bag in the lists, filters, counts, chart and home line-up it would be in on sale", async () => {
    const { fabric, shellFabrics } = FORMER;
    const others = [one("b", 300), one("c", 500)];
    const places = async (listed: PublicModel) => {
      const models = [listed, ...others];
      const slugsOf = (found: readonly PublicModel[]) => found.map(({ slug }) => slug);
      return {
        order: slugsOf(modelsByLightest(models)),
        filters: ["fabric=x-pac", "volume=20-24", "maker=a", "build=structured"].map((query) =>
          slugsOf(filterModels(models, `?${query}`)),
        ),
        counts: [directoryTotal(models), volumePills(models)],
        chart: [...(await weightAssets(models)).files],
        home: landingLineup(models, () => true).groups.map(({ shown }) => shown.map(({ model }) => model.slug)),
      };
    };
    const discontinued = await places(gone("a", 400));
    expect(discontinued).toEqual(await places(one("a", 400, { ...usd(200), fabric, shellFabrics })));
    expect(discontinued).toMatchObject({ order: ["b", "a", "c"], home: [["b", "a", "c"]] });
    expect(discontinued.filters.slice(0, 3)).toEqual([["a"], ["a", "b", "c"], ["a"]]);
    for (const [, text] of discontinued.chart) expect(text).toMatch(/data-m="a"|\["a",/);

    const body = table([gone("a", 400), ...others]);
    expect(body.querySelectorAll("#bag-a, #table .table-scroll tbody tr[data-model='a']")).toHaveLength(2);
    expect(body.querySelector("#bag-a .gl-rank")).toBeNull();
    expect(text(body.querySelector("#bag-a .buy"))).toMatch(/Discontinued/);
  });
});

describe("a browser filter that matches versions on sale and discontinued ones", () => {
  afterEach(() => history.replaceState(null, "", "/"));

  const canvas = { fabric: "canvas" as const, shellFabrics: [{ style: "Waxed canvas", family: "Waxed canvas" }] };
  const pack = (slug: string, builds: PublicBuild[]) =>
    bag(builds, { slug, name: slug, brand: slug, category: "backpack" });
  /** Its lightest version is discontinued. */
  const lighterFormer = pack("a", [former, light, heavy]);
  /** Its discontinued version is neither the first nor the last by weight. */
  const between = pack("b", [
    version("first", 500, 20, usd(100)),
    version("gone", 560, 20, FORMER),
    version("waxed", 800, 20, { ...usd(300), ...canvas }),
  ]);
  const rival = (weightGrams: number, more: Partial<PublicBuild>) =>
    pack("rival", [version("rival", weightGrams, 25, more)]);
  const filtered = (page: () => ReturnType<typeof BagsPage>, query: string) => {
    history.replaceState(null, "", `/${query}`);
    const body = show(page);
    initDirectory(document);
    body.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    return body;
  };
  /** The table's script mounts once a document, so each test takes its own copy. */
  const comparison = async (body: HTMLElement, slug: string) => {
    vi.resetModules();
    (await import("../src/scripts/listing-dom.ts")).initListing(document);
    return body.querySelector<HTMLElement>(`#table tr[data-model="${slug}"]`);
  };
  const order = (body: HTMLElement, rows: string) =>
    [...body.querySelectorAll<HTMLElement>(`${rows}[data-model]:not([hidden])`)].map((el) => el.dataset.model);

  // Each rival's figure lies between the discontinued version's and that of the version on sale that matches.
  it.each([
    ["every version, lightest first", lighterFormer, rival(650, usd(220)), "volume=20-34&sort=weight-asc", 700],
    ["every version, by price", lighterFormer, rival(650, usd(220)), "volume=20-34&sort=price-asc", 700],
    ["every version, by volume", lighterFormer, rival(650, usd(220)), "volume=20-34&sort=capacity-asc", 700],
    [
      "two of three fabrics, lightest first",
      between,
      rival(600, { ...usd(320), ...canvas }),
      "fabric=x-pac,canvas&sort=weight-asc",
      800,
    ],
    [
      "two of three fabrics, by price",
      between,
      rival(600, { ...usd(320), ...canvas }),
      "fabric=x-pac,canvas&sort=price-asc",
      800,
    ],
  ])("uses the one on sale: %s", async (_, model, other, query, grams) => {
    const models = [model, other];
    const expected = query.endsWith("price-asc") ? [model.slug, "rival"] : ["rival", model.slug];
    const list = filtered(
      () => <BackpacksPage models={models} drawings={{}} references={CATALOGUE.references} />,
      `?${query}`,
    );
    expect(order(list, ".card")).toEqual(expected);

    const row = await comparison(list, model.slug);
    expect(text(row)).toContain("1 of 3 versions");
    expect(text(row)).not.toContain("Discontinued");
    expect(JSON.parse(row?.dataset.c ?? "[]")[0]).toEqual([[grams]]);
    // The heavier of two bags on sale, so the mark is its own.
    expect(text(row?.children[3])).toContain("weakest");
    dispose?.();
    dispose = undefined;
    document.body.replaceChildren();

    expect(
      order(
        filtered(() => <BagsPage models={models} />, `?${query}`),
        ".dir li",
      ),
    ).toEqual(expected);
  });

  it("opens a card on the version on sale when the one it was on no longer matches", () => {
    const models = [between, rival(600, canvas)];
    const body = filtered(
      () => <BackpacksPage models={models} drawings={{}} references={CATALOGUE.references} />,
      "?fabric=x-pac,canvas",
    );
    expect(text(body.querySelector("#bag-b .bsw input:checked")?.closest("label"))).toBe("waxed");
  });

  it("uses the discontinued one, labelled and without a mark, when no other matches", async () => {
    const models = [between, rival(600, FORMER)];
    const body = filtered(
      () => <BackpacksPage models={models} drawings={{}} references={CATALOGUE.references} />,
      "?fabric=x-pac&sort=weight-asc",
    );
    expect(order(body, ".card")).toEqual(["b", "rival"]);
    const row = await comparison(body, "b");
    expect(text(row)).toContain("560 g");
    expect(nameAndPrice(row)).toBe("1 of 3 versions Discontinued | –");
    expect(text(row)).not.toMatch(/best|weakest/);
  });
});
