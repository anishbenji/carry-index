import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { Window } from "happy-dom";
import { afterEach, describe, expect, it } from "vitest";
import { checkBackpacksPage } from "../build/backpack-size.ts";
import { fabricLists } from "../build/later-cards.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { GRAMS_PER_POUND } from "../src/chart.ts";
import { combinedListings, filterModels, makerLabels } from "../src/directory.ts";
import { Chart } from "../src/pages.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { applyUnits } from "../src/scripts/controls-dom.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { SORT } from "../src/scripts/listing-rules.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const build = base.builds[0] as PublicBuild;
const models = [
  {
    ...base,
    slug: "mixed",
    builds: [
      {
        ...build,
        slug: "light",
        shortName: "Light",
        capacityLitres: 14,
        weightGrams: 400,
        fabric: "uhmwpe",
        converted: { ...build.converted, weight: true },
      },
      {
        ...build,
        slug: "roomy",
        shortName: "Roomy",
        capacityLitres: 24.5,
        weightGrams: 700,
        fabric: "nylon",
        imperialWeight: { ...build.imperialWeight, converted: true },
      },
    ],
  },
  { ...base, slug: "other", builds: [{ ...build, slug: "other-version", capacityLitres: 24, weightGrams: 600 }] },
] satisfies [PublicModel, PublicModel];

const front = { src: "/drawings/fixture/sketch/fixture-front.svg", width: 70, height: 100, scale: 0.9 };
const side = { ...front, src: "/drawings/fixture/sketch/fixture-side.svg", width: 50, scale: 1 };

function listingDocument() {
  return new Window({ url: "https://example.org/" }).document as unknown as Document;
}

afterEach(() => {
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

describe("backpack listing", () => {
  const packs: PublicModel[] = [
    { ...models[0], brand: "Able Carry", collab: "Carryology", buildClass: "structured" },
    {
      ...models[1],
      brand: "ALPAKA",
      buildClass: "packable",
      builds: models[1].builds.map((b) => ({ ...b, gramsPerLitre: 25 })),
    },
  ];
  it.each([true, false])("explains the shared height scale under the cards heading (UHMWPE %s)", (uhmwpe) => {
    const drawings = { mixed: { front, side }, other: { front, side } };
    const dispose = render(
      () => <BackpacksPage models={models} drawings={drawings} fabric={uhmwpe ? FABRIC_PAGES[0] : undefined} />,
      document.body,
    );
    expect(document.querySelector("#packsH + p")?.textContent).toBe(
      "The front and side drawings share one height scale across all cards; read the dimension labels for width and depth.",
    );
    dispose();
  });

  it.each([true, false])("explains the scale for pouches with a side on the second card (%s)", (withSide) => {
    const pouches = models.map((model) => ({ ...model, category: "pouch" as const }));
    const group = combinedListings(pouches).find((group) => group.path === "/pouches");
    if (!group) throw new Error("missing pouch listing");
    const drawings = {
      mixed: { front, back: front, iso: front },
      other: withSide ? { front, side } : { front, back: front, iso: front },
    };
    const dispose = render(() => <BackpacksPage models={pouches} drawings={drawings} group={group} />, document.body);
    expect(document.querySelector("#packsH + p")?.textContent).toContain("Each card lists height, width and depth.");
    expect([...document.querySelectorAll("#bag-mixed .draw .vw")].map((el) => el.className)).toEqual([
      "vw view-front",
      "vw view-back",
      "vw view-iso",
    ]);
    dispose();
  });

  it("offers sorts for comparable prices and different fabric labels", () => {
    const mount = (bags: PublicModel[]) => {
      const dispose = render(() => <BackpacksPage models={bags} drawings={{}} />, document.body);
      initDirectory(document);
      document.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
      return dispose;
    };
    const options = () => [...document.querySelectorAll<HTMLOptionElement>("#cj-sort option")].map((o) => o.value);
    const dispose = mount([
      {
        ...(packs[0] as PublicModel),
        builds: [{ ...build, weightGrams: 300, listPrice: { currency: "USD", amount: 500 } }],
      },
      {
        ...models[1],
        builds: [{ ...build, weightGrams: 600, shellFabrics: [{ style: "ALUULA Graflyte", family: "ALUULA" }] }],
      },
    ]);
    expect(options()).toEqual(expect.arrayContaining(["price-asc", "fabric-asc", "gpl-asc"]));
    const select = document.querySelector<HTMLSelectElement>("#cj-sort");
    if (!select) throw Error();
    for (const value of ["price-asc", "weight-asc", "fabric-asc"]) {
      select.value = value;
      select.dispatchEvent(new Event("change"));
      expect(document.querySelector(".card")?.id).toBe(value === "weight-asc" ? "bag-mixed" : "bag-other");
    }
    dispose();
    history.replaceState(null, "", "/backpacks");
    const close = mount([{ ...base, builds: [{ ...build, listPrice: null }] }]);
    expect(options()).not.toContain("price-asc");
    expect(options()).not.toContain("fabric-asc");
    expect(options()).toContain("gpl-asc");
    close();
  });
  it("sorts single-version cards by primary maker and volume with multiple makers and kinds selected", () => {
    const bags = [
      {
        ...models[0],
        brand: "Zulu",
        collab: "Able Carry",
        buildClass: "structured" as const,
        builds: [{ ...build, capacityLitres: 30, weightGrams: 400 }],
      },
      { ...models[1], brand: "Bravo", buildClass: "packable" as const },
    ];
    const query = "?maker=able-carry,bravo&build=structured,packable&sort=maker-asc";
    history.replaceState(null, "", `/backpacks${query}`);
    const dispose = render(() => <BackpacksPage models={bags} drawings={{}} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const shown = () => [...document.querySelectorAll(".card:not([hidden])")].map((el) => el.id);
    expect(shown()).toEqual(["bag-other", "bag-mixed"]);
    expect(location.search).toBe("?maker=able-carry,bravo&build=packable,structured&sort=maker-asc");
    const select = document.querySelector<HTMLSelectElement>("#cj-sort");
    if (!select) throw Error();
    select.value = "capacity-desc";
    select.dispatchEvent(new Event("change"));
    expect(shown()).toEqual(["bag-mixed", "bag-other"]);
    dispose();
  });
  it("pins maker links and rejects ambiguous or unusable names", () => {
    expect(makerLabels(packs)).toEqual({ "able-carry": "Able Carry", carryology: "Carryology", alpaka: "ALPAKA" });
    for (const brand of ["Able-Carry", "!!!", "a".repeat(41)])
      expect(() => makerLabels([...packs, { ...base, brand }])).toThrow();
  });
  it("matches collaborators and kinds across groups, and resets fields without losing sort", () => {
    const query = "?maker=carryology,alpaka,stale&build=structured,unknown&sort=gpl-asc";
    history.replaceState(null, "", `/backpacks${query}`);
    const dispose = render(() => <BackpacksPage models={packs} drawings={{}} />, document.body);
    initDirectory(document);
    const click = (selector: string) => document.querySelector<HTMLButtonElement>(selector)?.click();
    click("[data-facets-apply]");
    expect(location.search).toBe("?maker=alpaka,carryology&build=structured&sort=gpl-asc");
    const shown = () =>
      [...document.querySelectorAll<HTMLElement>(".card:not([hidden])")].map((el) => el.dataset.model);
    expect(shown()).toEqual(["mixed"]);
    expect(shown()).toEqual(filterModels(packs, query).map((m) => m.slug));
    expect([...document.querySelectorAll(".facets legend")].map((el) => el.textContent)).toEqual(
      expect.arrayContaining(["Maker", "Kind of pack"]),
    );
    const button = (text: string) =>
      [...document.querySelectorAll<HTMLButtonElement>(".facets button")].find((b) => b.textContent?.startsWith(text));
    expect(button("ALPAKA (0)")?.getAttribute("aria-pressed")).toBe("true");
    button("Carryology")?.click();
    expect(button("Structured (0)")?.hidden).toBe(false);
    button("Structured")?.click();
    expect(shown()).toEqual(["other"]);
    const from = document.querySelector<HTMLInputElement>("#volume-from");
    if (!from) throw Error();
    from.value = "1000";
    from.dispatchEvent(new Event("change"));
    expect(from.getAttribute("aria-invalid")).toBe("true");
    button("Reset filters")?.click();
    expect([from.value, from.hasAttribute("aria-invalid"), location.search]).toEqual(["", false, "?sort=gpl-asc"]);
    expect(shown()).toEqual(["other", "mixed"]);
    expect(document.activeElement).toBe(button("Able Carry"));
    dispose();
  });
  it("resets a range matching every bag and focuses Sort when Maker is redundant", () => {
    history.replaceState(null, "", "/backpacks?volume=0-99");
    const dispose = render(() => <BackpacksPage models={models} drawings={{}} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const reset = [...document.querySelectorAll<HTMLButtonElement>(".facets button")].find(
      (b) => b.textContent === "Reset filters",
    );
    expect(reset?.hidden).toBe(false);
    reset?.click();
    expect(document.activeElement?.id).toBe("cj-sort");
    expect(location.search).toBe("");
    dispose();
  });
  it.each([
    ["ULTRA 200X", ""],
    ["ALUULA Graflyte", "/fabrics/graflyte#fabric-bags"],
    ["Axodyne", ""],
  ])("names every %s bag unless a static page lists exactly those bags", (style, path) => {
    const bags = Array.from({ length: 9 }, (_, i) => ({
      ...base,
      slug: `bag-${i}`,
      name: `Pack ${i}`,
      builds: base.builds.map((version) => ({
        ...version,
        slug: `v-${i}-${version.slug}`,
        shellFabrics: [{ style, family: style }],
      })),
    }));
    for (const [count, listed] of [
      [8, 8],
      [9, 9],
      [9, 8],
    ] as const) {
      const dispose = render(
        () => (
          <BackpacksPage
            models={bags.slice(0, count)}
            graflyte={bags.slice(0, listed).map((bag) => ({ ...bag }))}
            drawings={{}}
            fabric={FABRIC_PAGES[0]}
          />
        ),
        document.body,
      );
      const line = document.querySelector(".fab-card .used");
      expect(line?.textContent.match(/Pack \d/g)).toEqual(
        bags.slice(0, listed === 9 && path ? 6 : count).map((bag) => bag.name),
      );
      const link = line?.querySelector("a");
      if (listed !== 9 || !path) expect(link).toBeNull();
      else {
        expect(link?.textContent).toBe("and 3 more");
        expect(link?.getAttribute("href")).toBe(path);
      }
      dispose();
    }
  });

  it("gives an X-Pac bag the X-Pac card on /backpacks, beside the UHMWPE bags' cards", () => {
    const shelled = (slug: string, style: string, family: string, fabric: PublicBuild["fabric"]): PublicModel => ({
      ...base,
      slug,
      name: slug,
      builds: [{ ...build, slug: `${slug}-v`, fabric, shellFabrics: [{ style, family }] }],
    });
    // A grade no card names: the X-Pac card covers the whole family.
    const bags = [
      shelled("ultra-pack", "ULTRA 200X", "ULTRA X", "uhmwpe"),
      shelled("xpac-pack", "X-Pac X99", "X-Pac", "x-pac"),
    ];
    const dispose = render(() => <BackpacksPage models={bags} drawings={{}} />, document.body);
    const cards = [...document.querySelectorAll(".fab-card")].map((card) => [
      card.querySelector("h3 a")?.getAttribute("href"),
      card.querySelector(".used")?.textContent.includes("xpac-pack"),
    ]);
    expect(cards).toEqual([
      ["/fabrics/ultra#x-tx", false],
      ["/fabrics/x-pac#build", true],
    ]);
    dispose();
  });

  it("lists the measurements outside the plot when a cluster blocks leaders at the rate captions", () => {
    const points = [
      [44, 1580],
      [43.5, 1880],
      [43.5, 1860],
      [43.5, 1900],
      [44, 1830],
      [12, 400],
    ] as const;
    const cluster = points.map(([capacityLitres, weightGrams], i) => ({
      ...base,
      slug: `pack-${i}`,
      name: `Example Pack ${i}`,
      builds: [
        {
          ...build,
          capacityLitres,
          weightGrams,
          imperialWeight: { pounds: weightGrams / GRAMS_PER_POUND, asPrinted: null, converted: true },
        },
      ],
    }));
    const dispose = render(() => <Chart models={cluster} backpacks />, document.body);
    const table = document.querySelector(".chart-wrap + table");
    expect(table?.querySelector("caption")?.textContent).toBe("Volume and weight of each bag’s lightest version");
    expect(document.querySelector("#chartD")?.textContent).toContain(
      "Volume and weight of each bag’s lightest version",
    );
    expect(document.querySelectorAll(".lbl")).toHaveLength(0);
    const rows = [...document.querySelectorAll("tbody tr")];
    expect(rows).toHaveLength(cluster.length);
    for (const [i, model] of cluster.entries()) {
      const row = rows[i];
      expect(row?.querySelector("th")?.textContent).toBe(model.name);
      expect(row?.querySelector(".litres")?.textContent).toContain(String(model.builds[0]?.capacityLitres));
      expect(row?.querySelector("[data-g]")?.textContent?.replace(/\D/g, "")).toBe(
        String(model.builds[0]?.weightGrams),
      );
    }
    applyUnits(document, "imperial");
    for (const [i, [, grams]] of points.entries()) {
      expect(rows[i]?.querySelector("[data-g]")?.textContent).toBe(`${(grams / GRAMS_PER_POUND).toFixed(2)}\u202flb`);
    }
    applyUnits(document, "metric");
    dispose();
  });

  it("keeps a pouches chart dot that stands for two versions while one of them matches", () => {
    const version = (slug: string, fabric: PublicBuild["fabric"]) =>
      ({ ...build, slug, fabric, capacityLitres: 2, weightGrams: 100 }) satisfies PublicBuild;
    const pouches = [
      { ...base, slug: "mixed", builds: [version("a", "nylon"), version("b", "uhmwpe")] },
      { ...base, slug: "other", builds: [{ ...version("c", "uhmwpe"), weightGrams: 300 }] },
    ].map((model): PublicModel => ({ ...model, category: "pouch" }));
    const group = combinedListings(pouches).find((group) => group.path === "/pouches");
    if (!group) throw new Error("missing pouch listing");
    history.replaceState(null, "", "/pouches?fabric=nylon");
    const dispose = render(() => <BackpacksPage models={pouches} drawings={{}} group={group} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(
      [...document.querySelectorAll(".chart .dot")].map((el) => [
        el.getAttribute("data-m"),
        el.getAttribute("data-v"),
        el.classList.contains("dimmed"),
      ]),
    ).toEqual([
      ["mixed", "a b", false],
      ["other", null, true],
    ]);
    dispose();
  });

  it("dims the pouches chart's marks, bars and names outside the chosen volumes", () => {
    const version = (slug: string, capacityLitres: number, weightGrams: number) =>
      ({ ...build, slug, capacityLitres, weightGrams }) satisfies PublicBuild;
    const pouches = [
      { ...base, slug: "mixed", builds: [version("a", 2, 100), version("b", 2, 160), version("c", 5, 200)] },
      { ...base, slug: "other", builds: [version("d", 5, 300)] },
    ].map((model): PublicModel => ({ ...model, category: "pouch" }));
    const group = combinedListings(pouches).find((group) => group.path === "/pouches");
    if (!group) throw new Error("missing pouch listing");
    history.replaceState(null, "", "/pouches?volume=0-3");
    const dispose = render(() => <BackpacksPage models={pouches} drawings={{}} group={group} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const dimmed = (selector: string) =>
      [...document.querySelectorAll(`.chart ${selector}`)].map((el) => el.classList.contains("dimmed"));
    expect([dimmed(".vbar"), dimmed('[data-v="a"], [data-v="b"]'), dimmed('[data-v="c"]')]).toEqual([
      [false],
      [false, false],
      [true],
    ]);
    expect([dimmed('.lbl[data-m="mixed"]'), dimmed('.lbl[data-m="other"]')]).toEqual([[false], [true]]);
    dispose();
  });

  it.each([
    [800, 800, 1000, true],
    [800, 900, 1000, true],
    [900, 1000, 800, true],
    [800, 1000, 800, false],
  ] as const)("checks both endpoints with nylon at %i and %i g and UHMWPE at %i g", (a, b, c, dim) => {
    const builds = [a, b, c].map(
      (weightGrams, i): PublicBuild => ({
        ...build,
        weightGrams,
        capacityLitres: 24,
        slug: `variant-${i}`,
        fabric: i === 2 ? "uhmwpe" : "nylon",
      }),
    );
    const pouch: PublicModel = { ...base, category: "pouch", builds };
    const group = combinedListings([pouch]).find((group) => group.path === "/pouches");
    if (!group) throw new Error("missing pouch listing");
    history.replaceState(null, "", "/pouches?fabric=nylon");
    const dispose = render(() => <BackpacksPage models={[pouch]} drawings={{}} group={group} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(document.querySelector(".chart .vbar")?.classList.contains("dimmed")).toBe(dim);
    dispose();
  });

  describe("a fabric's page and the full list under its filter", () => {
    const nylon = (slug: string, weightGrams: number, amount: number, capacityLitres: number, style = "Robic") => ({
      ...build,
      slug,
      shortName: slug,
      fabric: "nylon" as const,
      weightGrams,
      capacityLitres,
      gramsPerLitre: weightGrams / capacityLitres,
      listPrice: { currency: "USD", amount },
      shellFabrics: [{ style, family: "nylon" }],
    });
    const bag = (slug: string, brand: string, ...builds: [PublicBuild, ...PublicBuild[]]): PublicModel => ({
      ...base,
      slug,
      name: slug,
      brand,
      builds,
    });
    const tied = nylon("tied", 1000, 200, 25);
    const bags = [
      // Its heaviest version is also its largest, cheapest and lightest for its volume.
      bag("wide", "Aer", nylon("small", 700, 300, 20), nylon("large", 1200, 100, 40, "Ballistic")),
      bag("middle", "ULA", nylon("only", 900, 250, 30, "CORDURA")),
      // Level with the next bag in every other sort. Its version in another fabric puts it first in the full list.
      bag("late", "Matador", { ...tied, slug: "light", fabric: "uhmwpe", weightGrams: 300, shellFabrics: [] }, tied),
      bag("early", "Matador", { ...tied, weightGrams: 950, gramsPerLitre: tied.gramsPerLitre }),
    ];
    const fabric = FABRIC_PAGES.find(({ id }) => id === "nylon");
    const listed = fabricLists(bags).find((list) => list.fabric === fabric)?.models ?? [];
    const order = (address: string, page: () => JSX.Element) => {
      document.defaultView?.history.replaceState(null, "", address);
      const dispose = render(page, document.body);
      initDirectory(document);
      document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
      const shown = [...document.querySelectorAll("#packs .card:not([hidden])")].map(({ id }) => id.slice(4));
      dispose();
      document.body.replaceChildren();
      return shown;
    };

    const orders: Record<keyof typeof SORT, string[]> = {
      "weight-asc": ["wide", "middle", "early", "late"],
      "weight-desc": ["late", "early", "middle", "wide"],
      "capacity-asc": ["wide", "early", "late", "middle"],
      "capacity-desc": ["middle", "early", "late", "wide"],
      "price-asc": ["early", "late", "middle", "wide"],
      "gpl-asc": ["middle", "wide", "early", "late"],
      "maker-asc": ["wide", "early", "late", "middle"],
      "fabric-asc": ["middle", "wide", "early", "late"],
    };

    it.each(Object.keys(SORT))("list their bags in one order by %s", (sort) => {
      const full = order(`/backpacks?fabric=nylon&sort=${sort}`, () => <BackpacksPage models={bags} drawings={{}} />);
      const page = order(`/backpacks/nylon?sort=${sort}`, () => (
        <BackpacksPage models={listed} drawings={{}} fabric={fabric} />
      ));
      expect({ full, page }).toEqual({ full: orders[sort], page: orders[sort] });
    });
  });

  it("puts bags level on a sort in the order of the weights their cards show, on a list of slings", () => {
    const sling = (slug: string, ...weights: [PublicBuild["fabric"], number][]): PublicModel => ({
      ...base,
      slug,
      name: slug,
      category: "sling",
      builds: weights.map(([fabric, weightGrams]) => ({
        ...build,
        slug: fabric,
        shortName: fabric,
        fabric,
        weightGrams,
      })) as [PublicBuild],
    });
    const slings = [sling("two", ["nylon", 300], ["x-pac", 700]), sling("one", ["x-pac", 500])];
    const group = combinedListings(slings).find(({ path }) => path === "/slings");
    if (!group) throw new Error("missing sling listing");
    const order = (query: string) => {
      history.replaceState(null, "", `/slings${query}`);
      const dispose = render(() => <BackpacksPage models={slings} drawings={{}} group={group} />, document.body);
      initDirectory(document);
      document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
      const shown = [...document.querySelectorAll("#packs .card:not([hidden])")].map(({ id }) => id);
      dispose();
      document.body.replaceChildren();
      return shown;
    };
    expect(order("?sort=maker-asc")).toEqual(["bag-two", "bag-one"]);
    // The filter leaves the 700 g version of the first bag against the 500 g of the other.
    expect(order("?fabric=x-pac&sort=maker-asc")).toEqual(["bag-one", "bag-two"]);
  });

  it("ranks all-pass bags by the lightest match and keeps a preview only across sorts", () => {
    const document = listingDocument();
    const mixed = {
      ...models[0],
      builds: models[0].builds.map((b, i) => ({
        ...b,
        listPrice: { currency: "USD", amount: i ? 100 : 300 },
      })),
    };
    document.defaultView?.history.replaceState(null, "", "/backpacks?volume=0-&sort=weight-desc");
    const dispose = render(() => <BackpacksPage models={[mixed, models[1]]} drawings={{}} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const first = () => document.querySelector(".card")?.id;
    const row = document.querySelector("tr[data-model=mixed]");
    expect(first()).toBe("bag-other");
    initListing(document);
    expect(row?.querySelector(".price-cell")?.textContent).toContain("$300");
    const preview = document.querySelector<HTMLInputElement>("[data-version=roomy] input");
    preview?.click();
    const sort = document.querySelector<HTMLSelectElement>("#cj-sort");
    if (!sort) throw Error("No sort");
    sort.value = "price-asc";
    sort.dispatchEvent(new Event("change"));
    expect(first()).toBe("bag-other");
    expect(preview?.checked).toBe(true);
    expect(row?.querySelector(".price-cell")?.textContent).toContain("$300");
    const to = document.querySelector<HTMLInputElement>("#volume-to");
    if (!to) throw Error("No volume");
    to.value = "30";
    const status = document.querySelector("#bag-mixed [data-bsw-status]");
    expect(status).not.toBeNull();
    if (status) status.textContent = "The preview's figures";
    to.dispatchEvent(new Event("change"));
    expect(preview?.checked).toBe(false);
    expect(status?.textContent).toBe("");
    document.querySelector<HTMLButtonElement>("#cj-sort + button")?.click();
    expect(first()).toBe("bag-mixed");
    expect(row?.querySelector(".price-cell")?.textContent).toMatch(/100.*300/);
    dispose();
  });

  it("counts one bag for either fabric, and clears before table mount", () => {
    const document = listingDocument();
    const mixed = {
      ...models[0],
      builds: models[0].builds.map((b) => ({
        ...b,
        shellFabrics: [],
        weightGrams: 500,
        capacityLitres: 20,
      })),
    };
    const dispose = render(() => <BackpacksPage models={[mixed]} drawings={{}} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
    expect(document.querySelector('option[value="fabric-asc"]')).toBeNull();
    const pills = [...document.querySelectorAll<HTMLButtonElement>("#cj-filter-fabric button:not([hidden])")];
    expect(pills.map((p) => p.textContent)).toEqual(["Nylon (1)", "UHMWPE (1)"]);
    pills[0]?.click();
    expect(document.querySelector("[data-version=roomy] input:checked")).not.toBeNull();
    pills[0]?.click();
    initListing(document);
    expect(document.querySelector("tr[data-model=mixed] th")?.textContent).not.toContain("1 of");
    expect(document.querySelector("tr[data-model=mixed] th")?.textContent).toContain("2 versions");
    dispose();
  });

  it("matches a shared filter against the same version in cards and table", () => {
    const document = listingDocument();
    document.defaultView?.history.replaceState(
      null,
      "",
      "/backpacks?fabric=nylon&volume=20-24&sort=weight-desc#bag-other",
    );
    const dispose = render(
      () => <BackpacksPage models={models} drawings={{ mixed: { front, side } }} />,
      document.body,
    );
    initListing(document);
    initDirectory(document);
    expect([...document.querySelectorAll(".card")].map(({ id }) => id)).toEqual(["bag-mixed", "bag-other"]);
    expect(document.querySelectorAll("#bag-mixed .dviews img[loading=lazy]")).toHaveLength(2);
    expect([...document.querySelectorAll("tbody tr:not([hidden])")].map((el) => el.getAttribute("data-model"))).toEqual(
      ["mixed", "other"],
    );
    expect(document.querySelector("#bag-mixed .dviews img")?.getAttribute("height")).toBe("244");
    expect(document.querySelector("tbody tr[data-model=mixed]")?.textContent).toContain("2 versions");
    expect(document.querySelector("tbody tr[data-model=mixed] td:nth-child(4)")?.textContent).toMatch(/400.*700/);
    const versionLink = document.querySelector('#bag-mixed a[href$="#v-light"]');
    expect(versionLink?.textContent).toBe(`Light of the ${base.name}`);
    expect(versionLink?.querySelector(".sr-only")?.textContent).toBe(` of the ${base.name}`);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(document.querySelector("[data-count]")?.textContent).toContain("1 of 2 backpacks");
    expect([...document.querySelectorAll(".card:not([hidden])")].map(({ id }) => id)).toEqual(["bag-mixed"]);
    expect([...document.querySelectorAll("tbody tr:not([hidden])")].map((el) => el.getAttribute("data-model"))).toEqual(
      ["mixed"],
    );
    const picked = document.querySelector("tbody tr[data-model=mixed]");
    expect(picked?.textContent).toContain("1 of 2 versions");
    expect(picked?.querySelector("td:nth-child(3)")?.textContent).toContain("24.5");
    expect(picked?.querySelector("td:nth-child(4)")?.textContent).toContain("700");
    expect(picked?.querySelector("td:nth-child(4)")?.textContent).not.toContain("400");
    expect(document.querySelector("#bag-mixed [data-version=roomy]")?.textContent).toContain("Roomy");
    expect(document.querySelector("#bag-mixed [data-version=light]")?.hasAttribute("hidden")).toBe(true);
    expect(document.querySelector("#bag-mixed [data-version=roomy]")?.hasAttribute("hidden")).toBe(false);
    expect(
      [...document.querySelectorAll<HTMLAnchorElement>(".dir-count a:not([hidden])")].map((a) => a.pathname),
    ).toContain("/bags/other");
    expect(document.activeElement?.hasAttribute("data-facets-open")).toBe(true);
    expect(document.querySelector("#bag-mixed input:checked")?.getAttribute("value")).toBe("2");
    dispose();
  });

  it("credits only makers and collaborators of the backpacks shown", () => {
    const references = {
      ...CATALOGUE.references,
      makers: [...CATALOGUE.references.makers, { name: "Other Maker", url: "https://other.example.net" }],
    };
    const dispose = render(
      () => <BackpacksPage models={[{ ...base, collab: "Second Maker" }]} drawings={{}} references={references} />,
      document.body,
    );
    expect([...document.querySelectorAll("#about .refs a")].map((a) => a.textContent)).toEqual([
      "Example Maker",
      "Second Maker",
    ]);
    dispose();
  });

  it("shows one dollar price range across currencies and names the fabric under a fabric list's table", () => {
    const mixed = [
      {
        ...models[0],
        builds: [
          { ...build, slug: "light", listPrice: { amount: 170, currency: "USD" } },
          {
            ...build,
            slug: "roomy",
            fabric: "nylon",
            listPrice: { amount: 140, currency: "EUR", rate: { perUsd: 0.9, date: "2026-11-01" } },
          },
        ],
      },
      { ...models[1], builds: [{ ...build, slug: "other-version", listPrice: { amount: 210, currency: "USD" } }] },
    ] satisfies PublicModel[];
    const dispose = render(() => <BackpacksPage models={mixed} drawings={{}} />, document.body);
    const prices = [...document.querySelectorAll(".hero-facts .chip")].slice(2).map((el) => el.textContent);
    expect(prices).toEqual(["$160 – $210"]);
    expect(document.querySelector("#table .range-note")?.textContent).toBe(
      "The lightest version is not always the cheapest.",
    );
    dispose();
    const clear = render(
      () => <BackpacksPage models={[models[1]]} drawings={{}} fabric={FABRIC_PAGES[0]} />,
      document.body,
    );
    expect(document.querySelector("#table .range-note")?.textContent).toBe(
      "Weights and prices cover UHMWPE versions only. The lightest version is not always the cheapest.",
    );
    clear();
  });

  it("sorts compact table columns and recomputes marks and deciding-grams notes across units", () => {
    const tied = [
      {
        ...base,
        slug: "pack-a",
        name: "Pack A",
        builds: [
          {
            ...build,
            slug: "a-v1",
            capacityLitres: 20,
            weightGrams: 520,
            gramsPerLitre: 26,
            imperialWeight: { pounds: 1.13, asPrinted: null, converted: false },
            listPrice: { amount: 200, currency: "USD" },
            laptopInches: 14,
            opening: "Top-loading",
            openingSource: null,
          },
        ],
      },
      {
        ...base,
        slug: "pack-b",
        name: "Pack B",
        builds: [
          {
            ...build,
            slug: "b-v1",
            capacityLitres: 30,
            weightGrams: 520,
            gramsPerLitre: 17.3,
            imperialWeight: { pounds: 1.15, asPrinted: null, converted: true },
            listPrice: { amount: 350, currency: "USD" },
            laptopInches: 16,
            opening: "Clamshell",
          },
        ],
      },
      {
        ...base,
        slug: "pack-c",
        name: "Pack C",
        builds: [
          {
            ...build,
            slug: "c-v1",
            capacityLitres: 25,
            weightGrams: 900,
            gramsPerLitre: 36,
            imperialWeight: { pounds: 1.98, asPrinted: null, converted: true },
            listPrice: null,
            laptopInches: null,
            opening: null,
          },
        ],
      },
    ] satisfies PublicModel[];
    const dispose = render(() => <BackpacksPage models={tied} drawings={{}} />, document.body);
    initListing(document);
    const slugs = () => [...document.querySelectorAll("#table tbody tr")].map((tr) => tr.getAttribute("data-model"));
    const clickSort = (key: string) =>
      document.querySelector<HTMLButtonElement>(`#table th[data-sort-key="${key}"] button`)?.click();

    // Verify sorting without redundant data-sort-value attributes in imperial too.
    applyUnits(document, "imperial");
    clickSort("capacity");
    expect(slugs()).toEqual(["pack-a", "pack-c", "pack-b"]);
    clickSort("capacity");
    expect(slugs()).toEqual(["pack-b", "pack-c", "pack-a"]);
    clickSort("price");
    expect(slugs()).toEqual(["pack-a", "pack-b", "pack-c"]);
    clickSort("laptop");
    expect(slugs()).toEqual(["pack-a", "pack-b", "pack-c"]);
    clickSort("opening");
    expect(slugs()).toEqual(["pack-b", "pack-a", "pack-c"]);
    clickSort("gpl");
    expect(slugs()).toEqual(["pack-c", "pack-a", "pack-b"]);
    clickSort("gpl");
    expect(slugs()).toEqual(["pack-b", "pack-a", "pack-c"]);
    applyUnits(document, "metric");
    clickSort("weight");
    expect(slugs()).toEqual(["pack-a", "pack-b", "pack-c"]);
    applyUnits(document, "imperial");

    // Initially pack-a and pack-b tie at 520 g with different pounds (1.13 vs 1.15), so both carry deciding-grams notes.
    expect(document.querySelectorAll("#table .deciding-grams")).toHaveLength(2);
    // Hide pack-a so pack-b is no longer tied; marks and deciding-grams update.
    const rowA = document.querySelector<HTMLElement>('#table tbody tr[data-model="pack-a"]');
    if (rowA) rowA.hidden = true;
    document.querySelector("#table table")?.dispatchEvent(new Event("comparison-filter", { bubbles: true }));
    expect(document.querySelectorAll("#table tbody tr:not([hidden]) .deciding-grams")).toHaveLength(0);
    // Restore pack-a; deciding-grams notes return.
    if (rowA) rowA.hidden = false;
    document.querySelector("#table table")?.dispatchEvent(new Event("comparison-filter", { bubbles: true }));
    expect(document.querySelectorAll("#table .deciding-grams")).toHaveLength(2);
    applyUnits(document, "metric");
    dispose();
  });

  it("sorts and marks prices that differ only below displayed precision (e.g. KWD 19.991 vs 19.994)", () => {
    const kwdBags = [
      {
        ...base,
        slug: "kwd-high",
        name: "KWD High",
        builds: [
          {
            ...build,
            slug: "kwd-high-v1",
            listPrice: { amount: 19.994, currency: "KWD" },
          },
        ],
      },
      {
        ...base,
        slug: "kwd-low",
        name: "KWD Low",
        builds: [
          {
            ...build,
            slug: "kwd-low-v1",
            listPrice: { amount: 19.991, currency: "KWD" },
          },
        ],
      },
    ] satisfies PublicModel[];
    const doc = document.implementation.createHTMLDocument();
    const dispose = render(() => <BackpacksPage models={kwdBags} drawings={{}} />, doc.body);
    initListing(doc);
    const slugs = () => [...doc.querySelectorAll("#table tbody tr")].map((tr) => tr.getAttribute("data-model"));
    const priceBtn = doc.querySelector<HTMLButtonElement>('#table th[data-sort-key="price"] button');
    expect(priceBtn).not.toBeNull();

    // Both print "KWD 19.99", yet exact values still sort and mark cleanly.
    priceBtn?.click();
    expect(slugs()).toEqual(["kwd-low", "kwd-high"]);
    priceBtn?.click();
    expect(slugs()).toEqual(["kwd-high", "kwd-low"]);

    doc.querySelector("#table table")?.dispatchEvent(new Event("comparison-filter", { bubbles: true }));
    const lowPrice = doc.querySelector('#table tbody tr[data-model="kwd-low"] td.price-cell');
    const highPrice = doc.querySelector('#table tbody tr[data-model="kwd-high"] td.price-cell');
    expect(lowPrice?.querySelector(".figure.best .mk")?.textContent).toBe("●");
    expect(highPrice?.querySelector(".figure.worst .mk")?.textContent).toBe("○");
    dispose();
  });

  it.each([20, 21])("keeps the card anchors at %i models and limits the hero jumps", (count) => {
    const many = Array.from({ length: count }, (_, i) => ({ ...(models[1] as PublicModel), slug: `pack-${i}` }));
    const dispose = render(() => <BackpacksPage models={many} drawings={{}} />, document.body);
    expect(document.querySelectorAll(".jump a")).toHaveLength(5 + (count === 20 ? count : 0));
    expect(document.querySelectorAll(".cards [id^=bag-]")).toHaveLength(count);
    dispose();
  });
});

describe("what stops a backpack page from shipping", () => {
  const sized = (gzip: number, brotli: number) => ({ measure: () => [gzip, brotli] as const });

  it("accepts HTML at 39,999 B and stops the build at 40,000 B in either encoding", () => {
    expect(() => checkBackpacksPage(20, "", sized(39_999, 39_999))).not.toThrow();
    expect(() => checkBackpacksPage(20, "", sized(40_000, 39_999))).toThrow(/limit 39999 B/);
    expect(() => checkBackpacksPage(20, "", sized(39_999, 40_000))).toThrow(/limit 39999 B/);
  });

  it("accepts 20 published bags and stops the build at 21", () => {
    expect(() => checkBackpacksPage(20, "", sized(1, 1))).not.toThrow();
    expect(() => checkBackpacksPage(21, "", sized(1, 1))).toThrow(
      /without scripts need page 2 and the comparison page/,
    );
  });
});

it.each(["crossbody", "sling"])("omits Type and ignores %s when the alias has no live bags", (type) => {
  const members: PublicModel[] = [{ ...models[0], category: "sling" }];
  const group = combinedListings(members)[0];
  if (!group) throw new Error("missing listing");
  history.replaceState(null, "", `/slings?type=${type}#type=${type}`);
  const dispose = render(() => <BackpacksPage group={group} models={members} drawings={{}} />, document.body);
  initDirectory(document);
  expect(document.querySelector("#cj-type")).toBeNull();
  expect(document.querySelector("[data-count]")?.textContent).toBe("1 bag");
  expect(document.querySelectorAll(".card:not([hidden])")).toHaveLength(1);
  expect(document.querySelector("[data-facets-apply]")?.classList.contains("off")).toBe(true);
  dispose();
});

it("keeps Type and maker order on combined listings without the backpack-only controls", () => {
  const members: PublicModel[] = [
    { ...models[0], category: "sling", brand: "Zulu" },
    { ...models[1], category: "crossbody", brand: "Alpha" },
  ];
  const group = combinedListings(members)[0];
  if (!group) throw new Error("missing listing");
  history.replaceState(null, "", "/slings?maker=alpha&build=structured&sort=fabric-asc#type=sling");
  const dispose = render(() => <BackpacksPage group={group} models={members} drawings={{}} />, document.body);
  initDirectory(document);
  expect(location.search).toBe("?type=sling");
  expect(document.querySelector(".card:not([hidden])")?.id).toBe("bag-mixed");
  expect(document.querySelector(".gl-line")).not.toBeNull();
  expect(document.querySelector(".gl-rank")).toBeNull();
  document.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
  const panel = document.querySelector("#facets");
  expect(panel?.textContent).not.toMatch(/Kind of pack|Reset filters|Price:|Fabric: A|Weight for volume:/);
  expect([...document.querySelectorAll("#facets legend")].map((el) => el.textContent)).not.toContain("Maker");
  const type = document.querySelector<HTMLSelectElement>("#cj-type");
  const sort = document.querySelector<HTMLSelectElement>("#cj-sort");
  if (!type || !sort) throw new Error("missing controls");
  type.value = "";
  type.dispatchEvent(new Event("change"));
  sort.value = "maker-asc";
  sort.dispatchEvent(new Event("change"));
  expect([...document.querySelectorAll(".card:not([hidden])")].map((el) => el.id)).toEqual(["bag-other", "bag-mixed"]);
  dispose();
});
