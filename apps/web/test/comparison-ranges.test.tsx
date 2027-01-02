import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { validVersionRows } from "../build/site.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { applyUnits, initBootedListingControls } from "../src/scripts/controls-dom.ts";
import type { ComparisonTable } from "../src/scripts/listing-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { CATALOGUE } from "./fixtures.ts";
import { openPanel } from "./pack-panel.ts";
import { blockStorage, stubListingScript } from "./shipped-controls.ts";

const [base, single] = CATALOGUE.models as [PublicModel, PublicModel];
const build = base.builds[0] as PublicBuild;
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

function listing(models: PublicModel[], verify: (doc: Document) => void) {
  const doc = document.implementation.createHTMLDocument("range examples");
  const dispose = render(
    () => <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={{}} />,
    doc.body,
  );
  try {
    verify(doc);
  } finally {
    dispose();
  }
}

function version(slug: string, grams: number, pounds: number, over: Partial<PublicBuild> = {}): PublicBuild {
  return {
    ...build,
    slug,
    shortName: slug,
    weightGrams: grams,
    gramsPerLitre: grams / 30,
    imperialWeight: { pounds, asPrinted: null, converted: false },
    ...over,
  };
}

it("marks a model name with a word too long for the phone table's first column", () => {
  const names = ["Compartment Pack", "Daybreaker 2"];
  listing(
    names.map((name, i) => ({ ...base, slug: `bag-${i}`, name })),
    (doc) => {
      const long = [...doc.querySelectorAll("#table tbody .long-word")].map((el) => el.textContent);
      expect(long).toEqual(["Compartment Pack"]);
    },
  );
});

it("marks a fabric with a code too long for the phone table's second column, but not one with a long word", () => {
  const grades = ["Madeup ABCX450RS", "Madeup ABC840", "Recycled polyester 210D"];
  listing(
    grades.map((style, i) => ({
      ...base,
      slug: `bag-${i}`,
      name: `Bag ${i}`,
      builds: [{ ...build, shellFabrics: [{ family: "nylon", style }] }],
    })),
    (doc) => {
      const long = [...doc.querySelectorAll("#table tbody td .long-word")].map((el) => el.textContent);
      expect(long).toEqual(["Madeup ABCX450RS"]);
    },
  );
});

it("keeps a long fabric code in the rows of a bag's single versions, which the build checks", () => {
  const shellFabrics = [{ family: "nylon", style: "Madeup ABCX450RS" }];
  const builds = [version("a", 800, 1.76, { shellFabrics }), version("b", 900, 1.98, { shellFabrics })];
  listing([{ ...base, builds }], (doc) => {
    expect(doc.querySelectorAll("template[data-vrows]")).toHaveLength(1);
    expect(doc.querySelector<HTMLTemplateElement>("template[data-vrows]")?.innerHTML).toContain("long-word");
    expect(validVersionRows(doc.body.innerHTML)).toBe(true);
  });
});

it("keeps flags with the displayed endpoint, including when a metric mark belongs to a different imperial end", () => {
  const a = version("a", 800, 1.8, { gramsPerLitre: 26.7, listPrice: { amount: 250, currency: "USD" } });
  const b = version("b", 805, 1.77, { gramsPerLitre: 26.8, listPrice: { amount: 220, currency: "USD" } });
  const c = version("c", 805, 1.77, {
    gramsPerLitre: 26.8,
    weightSource: null,
    priceSource: null,
    listPrice: { amount: 220, currency: "USD" },
    converted: { weight: true, dimensions: false },
    imperialWeight: { pounds: 1.77, asPrinted: null, converted: true },
  });
  const d = version("d", 805, 1.77, { gramsPerLitre: 26.8, listPrice: null });
  listing([{ ...base, builds: [a, b, c, d] }], (doc) => {
    const row = doc.querySelector("#table tbody tr");
    const weight = row?.children[3];
    expect(text(weight?.querySelector(".u-m .best"))).toBe("●800 (best)");
    expect(text(weight?.querySelector(".u-m .worst"))).toBe("○805 g* converted unverified (weakest)");
    expect(text(weight?.querySelector(".u-i .worst"))).toBe("○1.77 lb* converted unverified (weakest)");
    expect(text(weight?.querySelector(".u-i"))).toBe("○1.77 lb* converted unverified (weakest) – ●1.8 lb (best)");
    expect(text(weight?.querySelector(".u-i .best"))).toBe("●1.8 lb (best)");
    const rate = row?.children[4];
    expect(text(rate?.querySelector(".u-m .best"))).toBe("●26.7 (best)");
    expect(text(rate?.querySelector(".u-i .best"))).toBe("●17.0 L/lb (best)");
    expect(text(rate?.querySelector(".u-i .worst"))).toBe("○16.9 (weakest)");
    const price = row?.children[5];
    expect(text(price?.querySelector(".best"))).toBe("●$220 unverified (best)");
    expect(text(price?.querySelector(".worst"))).toBe("○$250 (weakest)");
    expect(text(price?.querySelector(".priced"))).toBe("3 of 4 priced");
  });
});

it("names Price in the comparison key when a dollar estimate differs from the one USD price, before and after filtering", () => {
  const usd = { amount: 250, currency: "USD" };
  const inr = { amount: 5999, currency: "INR", rate: { perUsd: 92.33, date: "2026-12-11" } };
  listing(
    [
      { ...base, builds: base.builds.map((b) => ({ ...b, listPrice: usd })) },
      { ...single, builds: [{ ...build, listPrice: inr }] },
    ],
    (doc) => {
      const check = () =>
        expect(text(doc.querySelector("#table > p.lede"))).toBe(
          "In the Weight, g/LL/lb and Price columns, ● marks the best figure and ○ the weakest among versions still sold.",
        );
      check();
      initListing(doc);
      doc.querySelector("#table table")?.dispatchEvent(new Event("comparison-filter", { bubbles: true }));
      check();
    },
  );
});

it("shows and marks dollar figures for every currency while mixed-list sort keys stay the same", () => {
  const rate = { perUsd: 92.33, date: "2026-12-11" };
  const bags = [
    { amount: 170, currency: "USD" },
    { amount: 300, currency: "USD" },
    { amount: 15990, currency: "INR", rate },
    { amount: 5999, currency: "INR", rate },
  ].map((listPrice, i) => ({ ...base, slug: `bag-${i}`, builds: [{ ...build, listPrice }] }));
  listing(bags, (doc) => {
    const cells = () => [...doc.querySelectorAll("#table tbody tr:not([hidden]) .price-cell")];
    const check = () =>
      expect(cells().map(text)).toEqual(["$170", "○$300 (weakest)", "$170* converted", "●$60* converted (best)"]);
    check();
    initListing(doc);
    const filter = (hidden: boolean) => {
      for (const row of doc.querySelectorAll<HTMLTableRowElement>(
        "#table tr[data-model=bag-0], #table tr[data-model=bag-1]",
      ))
        row.hidden = hidden;
      doc.querySelector("#table table")?.dispatchEvent(new Event("comparison-filter", { bubbles: true }));
    };
    filter(true);
    expect(cells().map(text)).toEqual(["○$170* converted (weakest)", "●$60* converted (best)"]);
    expect(cells().map((cell) => cell.getAttribute("data-sort-value"))).toEqual(["170", "60"]);
    filter(false);
    check();
    const note = doc.querySelector<HTMLElement>("#table > .sub");
    expect(text(note)).toBe("* Converted from the maker’s own currency.");
    const rows = [...doc.querySelectorAll<HTMLTableRowElement>("#table tbody tr")];
    const only = (slugs: string[]) => {
      for (const row of rows) row.hidden = !slugs.includes(row.dataset.model as string);
      doc.querySelector("#table table")?.dispatchEvent(new Event("comparison-filter", { bubbles: true }));
    };
    only(["bag-0"]);
    expect(note?.className).toBe("sub u-m u-i");
    only(["bag-0", "bag-2"]);
    expect(note?.className).toBe("sub");
  });
});

it("shows dollars in a list priced in one other currency, and keeps its sort keys in the maker's currency", () => {
  const rate = { perUsd: 92.33, date: "2026-12-11" };
  const bags = [15990, 5999].map((amount, i) => ({
    ...base,
    slug: `bag-${i}`,
    builds: [{ ...build, listPrice: { amount, currency: "INR", rate } }],
  }));
  listing(bags, (doc) => {
    const cells = [...doc.querySelectorAll("#table .price-cell")];
    expect(cells.map(text)).toEqual(["○$170* converted (weakest)", "●$60* converted (best)"]);
    expect(cells.map((cell) => cell.getAttribute("data-sort-value"))).toEqual(["15990", "5999"]);
    expect([...doc.querySelectorAll(".hero-facts .chip")].slice(2).map(text)).toEqual(["$60 – $170"]);
    expect(text(doc.querySelector(".card .price"))).toBe("₹15,990 (about $170)");
  });
});

it("shows ringgit, yen, euro and pound prices on their cards and compares and sorts them by dollars", () => {
  const rate = (perUsd: number) => ({ perUsd, date: "2026-12-24" });
  const bags = [
    { amount: 250, currency: "USD" },
    { amount: 549, currency: "MYR", rate: rate(4.5) },
    { amount: 16500, currency: "JPY", rate: rate(150) },
    { amount: 240, currency: "EUR", rate: rate(0.9) },
    { amount: 185, currency: "GBP", rate: rate(0.8) },
  ].map((listPrice, i) => ({ ...base, slug: `bag-${i}`, builds: [{ ...build, listPrice }] }));
  listing(bags, (doc) => {
    const cells = [...doc.querySelectorAll("#table .price-cell")];
    expect(cells.map(text)).toEqual([
      "$250",
      "$120* converted",
      "●$110* converted (best)",
      "○$270* converted (weakest)",
      "$230* converted",
    ]);
    expect(cells.map((cell) => cell.getAttribute("data-sort-value"))).toEqual(["250", "120", "110", "270", "230"]);
    expect([...doc.querySelectorAll(".hero-facts .chip")].slice(2).map(text)).toEqual(["$110 – $270"]);
    expect([...doc.querySelectorAll(".card .price")].map(text)).toEqual([
      "$250",
      "MYR 549 (about $120)",
      "¥16,500 (about $110)",
      "€240 (about $270)",
      "£185 (about $230)",
    ]);
  });
});

it("shows a seven-digit yen price in full and sorts it by dollars after cheaper bags", () => {
  const rate = { perUsd: 150, date: "2026-12-24" };
  const bags = [
    { amount: 1_250_000, currency: "JPY", rate },
    { amount: 250, currency: "USD" },
  ].map((listPrice, i) => ({ ...base, slug: `bag-${i}`, builds: [{ ...build, listPrice }] }));
  listing(bags, (doc) => {
    const cells = [...doc.querySelectorAll("#table .price-cell")];
    expect(cells.map((cell) => cell.getAttribute("data-sort-value"))).toEqual(["8330", "250"]);
    expect([...doc.querySelectorAll(".hero-facts .chip")].slice(2).map(text)).toEqual(["$250 – $8,330"]);
    expect(text(doc.querySelector(".card .price"))).toBe("¥1,250,000 (about $8,330)");
  });
});

it("prints equal ends once, gives one dollar range across currencies and shows every different opening and laptop size", () => {
  const a = version("a", 810, 1.8, {
    gramsPerLitre: 86.5,
    listPrice: { amount: 222, currency: "USD" },
    opening: "Clamshell",
    laptopInches: 15.5,
  });
  const b = version("b", 812, 1.8, {
    gramsPerLitre: 86.6,
    listPrice: {
      amount: 220,
      currency: "CHF",
      rate: { perUsd: 0.8, date: "2026-11-01" },
    },
    opening: "Roll top",
    laptopInches: 16,
  });
  const c = version("c", 812, 1.8, {
    gramsPerLitre: 86.6,
    listPrice: {
      amount: 224,
      currency: "CHF",
      rate: { perUsd: 0.8, date: "2026-11-01" },
    },
    opening: "Roll top",
    laptopInches: 16,
    openingSource: null,
    laptopSource: null,
  });
  listing([{ ...base, builds: [a, b, c] }], (doc) => {
    const row = doc.querySelector("#table tbody tr");
    expect(text(row?.children[2])).toBe("30 L");
    expect(row?.children[3]?.querySelectorAll(".u-i .figure")).toHaveLength(1);
    expect(text(row?.children[3]?.querySelector(".u-i"))).toBe("●○1.8 lb (best) (weakest)");
    expect(row?.children[3]?.querySelector(".u-i .best .mk.worst")?.textContent).toBe("○");
    expect(row?.children[4]?.querySelectorAll(".u-i .figure")).toHaveLength(1);
    expect(text(row?.children[4]?.querySelector(".u-i"))).toBe("○●5.2 L/lb (weakest) (best)");
    expect(row?.children[4]?.querySelector(".u-i .figure.best .mk.worst")?.textContent).toBe("○");
    expect(text(row?.children[5])).toBe("●$222 (best) – ○$280* converted (weakest)");
    expect(doc.querySelector('th[data-sort-key="price"]')).not.toBeNull();
    expect(text(doc.querySelector("#table > p.lede"))).toBe(
      "In the Weight, g/LL/lb and Price columns, ● marks the best figure and ○ the weakest among versions still sold.",
    );
    expect(text(row?.children[8])).toBe("15.5″ / 16″ unverified");
    expect(text(row?.children[9])).toBe("Clamshell / Roll top unverified");
  });
});

it("shows an interior marked weight beside the two imperial range ends", () => {
  const a = version("a", 500, 1.15);
  const b = version("b", 501, 1.1);
  const c = version("c", 520, 1.32);
  listing([{ ...base, builds: [a, b, c] }], (doc) => {
    const weight = doc.querySelector("#table tbody tr")?.children[3];
    expect(text(weight?.querySelector(".u-i"))).toBe("1.1–○1.32 lb (weakest), ●1.15 lb (best)");
  });
});

it("sorts the Opening column by its case-insensitive low and high ends", () => {
  const first = {
    ...base,
    builds: [version("a", 800, 1.8, { opening: "clamshell" }), version("b", 805, 1.77, { opening: "Top-loading" })],
  };
  const other = { ...single, builds: [version("c", 900, 1.99, { opening: "Panel-loading" })] };
  listing([other, first], (doc) => {
    initListing(doc);
    const button = doc.querySelector('th[data-sort-key="opening"] button') as HTMLButtonElement;
    const slugs = () => [...doc.querySelectorAll("#table tbody tr")].map((row) => row.getAttribute("data-model"));
    button.click();
    expect(slugs()).toEqual([first.slug, other.slug]);
    button.click();
    expect(slugs()).toEqual([first.slug, other.slug]);
  });
});

it("lists laptop sizes from smallest to largest, with an unknown size last", () => {
  const a = version("a", 800, 1.8, { laptopInches: null });
  const b = version("b", 805, 1.77, { laptopInches: 16 });
  const c = version("c", 900, 1.99, { laptopInches: 15.5 });
  listing([{ ...base, builds: [a, b, c] }], (doc) => {
    const row = doc.querySelector("#table tbody tr");
    expect(text(row?.children[8])).toBe("15.5″ / 16″ / –");
  });
});

const page = { name: base.brand, url: "https://example.org/maker", checked: "2026-12-25" };
const reviewer = { ...page, name: "Example Reviews", url: "https://example.org/review" };
type Card = NonNullable<PublicBuild["card"]>;
const noFacts: Card = {
  opens: null,
  laptopAccess: null,
  laptopFits: null,
  zips: [],
  maxLoad: null,
  hipBelt: null,
  loadLifters: null,
  frameSheet: null,
  bottlePockets: null,
  hiddenPocket: null,
  luggagePassThrough: null,
};
const pocket: Card = { ...noFacts, laptopAccess: { value: "own_compartment", source: page } };
const fits = (inches: number, device: string, source = page): Card => ({
  ...pocket,
  laptopFits: { value: { inches, device }, source },
});
const unsized = (slug: string, card: Card) => version(slug, 800, 1.8, { laptopInches: null, laptopSource: null, card });

it.each([
  { name: "the maker's named laptop", card: fits(16, "Test Book Pro"), shown: "16″ Test Book Pro" },
  {
    name: "a short form of an open-ended size, read out in full",
    card: fits(17, "and larger laptops"),
    shown: "17″+",
    read: "17″ and larger laptops",
  },
  {
    name: "a reviewer's laptop, credited to the reviewer",
    card: fits(16, "Test Book Pro", reviewer),
    shown: "16″ Test Book Pro per Example Reviews",
  },
  { name: "a laptop pocket with no size", card: pocket, shown: "Yes", read: "Has a laptop pocket" },
  {
    name: "a laptop pocket inside the main compartment with no size",
    card: { ...noFacts, laptopAccess: { value: "inside_main" as const, source: page } },
    shown: "Yes",
    read: "Has a laptop pocket",
  },
  { name: "no fact about a laptop", card: noFacts, shown: "–" },
])("shows $name in the laptop column", ({ card, shown, read = shown }) => {
  listing([{ ...base, builds: [unsized("a", card)] }], (doc) => {
    const cell = doc.querySelector("#table tbody tr")?.children[8]?.cloneNode(true) as Element;
    const heard = cell.cloneNode(true) as Element;
    for (const el of cell.querySelectorAll(".sr-only")) el.remove();
    for (const el of heard.querySelectorAll("[aria-hidden]")) el.remove();
    expect([text(cell), text(heard)]).toEqual([shown, read]);
  });
});

it("lists a bag's laptop sizes first, then a pocket with no size, then an unknown one", () => {
  const builds = [
    unsized("a", noFacts),
    unsized("b", pocket),
    unsized("c", fits(16, "Test Book Pro", reviewer)),
    unsized("d", fits(16, "Test Book Pro")),
    unsized("e", pocket),
    version("f", 900, 1.99, { laptopInches: 14 }),
  ];
  listing([{ ...base, builds }], (doc) => {
    expect(text(doc.querySelector("#table tbody tr")?.children[8])).toBe(
      "14″ / 16″ Test Book Pro per Example Reviews / 16″ Test Book Pro / YesHas a laptop pocket / –",
    );
  });
});

it("sorts the Laptop column by size, with both kinds of missing size last in either direction", () => {
  const bag = (slug: string, card: Card) => ({ ...single, slug, builds: [unsized(slug, card)] });
  const models = [
    bag("unknown", noFacts),
    bag("unsized", pocket),
    bag("larger", fits(17, "and larger laptops")),
    // Digits in a device or a reviewer's name are not a size.
    bag("smaller", fits(14, "Test Book 99", { ...reviewer, name: "Reviews 360" })),
  ];
  listing(models, (doc) => {
    initListing(doc);
    const button = doc.querySelector('th[data-sort-key="laptop"] button') as HTMLButtonElement;
    const slugs = () => [...doc.querySelectorAll("#table tbody tr")].map((row) => row.getAttribute("data-model"));
    button.click();
    expect(slugs().slice(0, 2)).toEqual(["smaller", "larger"]);
    button.click();
    expect(slugs().slice(0, 2)).toEqual(["larger", "smaller"]);
  });
});

it("returns to the starting order on tied fabric keys after a different sort", () => {
  const first = { ...base, builds: [version("a", 800, 1.8)] };
  const other = {
    ...single,
    builds: [
      {
        ...version("b", 900, 1.99),
        fabric: "x-pac" as const,
      },
    ],
  };
  const third = {
    ...single,
    slug: "third",
    builds: [version("third", 1000, 2.2, { shellFabrics: [{ style: "X-Pac", family: "X-Pac" }] })],
  };
  listing([other, first, third], (doc) => {
    Object.defineProperty(doc, "defaultView", { value: window });
    openPanel(doc);
    initListing(doc);
    const select = doc.querySelector<HTMLSelectElement>("#cj-sort") as HTMLSelectElement;
    const table = doc.querySelector('th[data-sort-key="fabric"] button') as HTMLButtonElement;
    const slugs = (selector: string) => [...doc.querySelectorAll(selector)].map((el) => el.getAttribute("data-model"));
    const choose = (value: string) => {
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    };
    choose("weight-desc");
    (doc.querySelector('th[data-sort-key="weight"] button') as HTMLButtonElement).click();
    expect(slugs(".cards > li")).toEqual([third.slug, other.slug, first.slug]);
    expect(slugs("#table tbody tr")).toEqual([third.slug, other.slug, first.slug]);
    choose("fabric-asc");
    table.click();
    expect(slugs(".cards > li")).toEqual([first.slug, other.slug, third.slug]);
    expect(slugs("#table tbody tr")).toEqual([first.slug, other.slug, third.slug]);
  });
});

it("uses the latest pick on late mount, keeps the live row and restores ranges on clear", () => {
  const light = version("light", 400, 0.88, { gramsPerLitre: 13.3 });
  const heavy = version("heavy", 700, 1.54, { gramsPerLitre: 23.3, listPrice: null });
  listing(
    [
      { ...base, builds: [heavy, light] },
      { ...single, builds: [version("middle", 600, 1.32)] },
    ],
    (doc) => {
      const table = doc.querySelector("#table table") as ComparisonTable;
      const row = table.querySelector(`tr[data-model="${base.slug}"]`) as HTMLTableRowElement;
      const original = row.firstElementChild;
      const pick = (slug?: string) => {
        if (slug) table.versionPicks = new Map([[base.slug, slug]]);
        else delete table.versionPicks;
        table.toggleAttribute("data-mark-filtered", !!slug);
        table.dispatchEvent(new Event("comparison-filter"));
      };
      doc.documentElement.dataset.units = "imperial";
      pick("heavy");
      initListing(doc);
      expect(text(row.querySelector(".version-count"))).toBe("1 of 2 versions");
      expect(text(row.querySelector("[data-g]"))).toBe("1.54 lb");
      expect(row.children[5]?.getAttribute("data-sort-value")).toBe("");
      expect(table.querySelector("tbody tr:last-child")).toBe(row);
      expect(row.querySelector(".worst")).toBeTruthy();
      pick("light");
      expect(table.querySelector("tbody tr")).toBe(row);
      pick();
      expect(row.firstElementChild).toBe(original);
      expect(text(original)).toContain("2 versions");
      doc.documentElement.dataset.units = "metric";
      pick("heavy");
      expect(text(row.querySelector("[data-g]"))).toBe("700 g");
      expect(text(doc.querySelector("[data-table-status]"))).toBe("");
    },
  );
});

it("admits only one inert table of version rows with safe cells and bag links", () => {
  const row =
    '<tr data-model="bag" data-version="a" data-c="[[[720]],[28.8],[]]"><th scope="row" class="sticky" data-sort-value="Bag"><a href="/bags/bag">Bag</a><span class="version-count">1 of 2 versions</span></th>';
  const html = `</table><template data-vrows><table><tbody>${row}${"<td>value</td>".repeat(9)}</tr></tbody></table></template>`;
  expect(validVersionRows(html)).toBe(true);
  for (const bad of [
    html + html,
    html.replace("data-vrows", "other"),
    html.replace("/bags/bag", "javascript:alert(1)"),
    html.replace("<td>", "<td onclick>"),
    html.replace("<td>value</td>", ""),
    ...["<script></script>", "<iframe></iframe>", '<span onload="alert(1)"></span>', "<img src=x>"].map((tag) =>
      html.replace(">value<", `>${tag}<`),
    ),
  ]) {
    expect(validVersionRows(bad)).toBe(false);
  }
});

it.each(["imperial", "metric"] as const)(
  "syncs parked Daybreaker figures starting in %s and keeps templates inert",
  (initial) => {
    const builds = ["one", "two"].map((slug) => version(slug, 720, 1.59, { capacityLitres: 25, gramsPerLitre: 28.8 }));
    listing([{ ...base, name: "Daybreaker 2", builds }], (doc) => {
      blockStorage("localStorage", "sessionStorage");
      // The test mounts the listing script itself, at a set point; the page's own request for it never answers.
      stubListingScript(() => new Promise(() => {}));
      initBootedListingControls(doc);
      expect(doc.querySelectorAll("#table table")).toHaveLength(1);
      const table = doc.querySelector("#table table") as ComparisonTable;
      const pick = () => {
        if (table.versionPicks) delete table.versionPicks;
        else table.versionPicks = new Map([[base.slug, "two"]]);
        table.toggleAttribute("data-mark-filtered", !!table.versionPicks);
        table.dispatchEvent(new Event("comparison-filter"));
      };
      const weight = () => text(table.querySelector("[data-g]"));
      applyUnits(doc, initial);
      pick();
      pick();
      initListing(doc);
      expect(text(table.querySelector(".version-count"))).toBe("2 versions");
      pick();
      expect(text(table.querySelector(".version-count"))).toContain("two");
      expect(weight()).toBe(initial === "metric" ? "720 g" : "1.59 lb");
      applyUnits(doc, initial === "metric" ? "imperial" : "metric");
      pick();
      expect(weight()).toBe(initial === "metric" ? "1.59 lb" : "720 g");
      pick();
      expect(weight()).toBe(initial === "metric" ? "1.59 lb" : "720 g");
    });
  },
);

it("retains the rate sort and link focus, reverses its imperial arrow and restores maxima", () => {
  const light = version("light", 400, 0.88, { gramsPerLitre: 13.3 });
  const heavy = version("heavy", 700, 1.54, { gramsPerLitre: 23.3 });
  listing(
    [
      { ...base, builds: [light, heavy] },
      { ...single, builds: [version("middle", 600, 1.32)] },
    ],
    (doc) => {
      const table = doc.querySelector("#table table") as ComparisonTable;
      const header = table.querySelector('th[data-sort-key="gpl"]') as HTMLElement;
      const row = table.querySelector(`tr[data-model="${base.slug}"]`) as HTMLTableRowElement;
      initListing(doc);
      header.click();
      header.click();
      row.querySelector("a")?.focus();
      applyUnits(doc, "imperial");
      table.versionPicks = new Map([[base.slug, "light"]]);
      table.dispatchEvent(new Event("comparison-filter"));
      expect(header.getAttribute("aria-sort")).toBe("ascending");
      expect(text(doc.querySelector("[data-table-status]"))).toBe("Litres per pound, lowest first.");
      expect(table.querySelector("tbody tr:last-child")).toBe(row);
      expect(doc.activeElement).toBe(row.querySelector("a"));
      delete table.versionPicks;
      table.dispatchEvent(new Event("comparison-filter"));
      expect(table.querySelector("tbody tr")).toBe(row);
    },
  );
});

it("shows the star's note only while a starred figure is drawn, and brings it in with a version or a filter", () => {
  const ours = { pounds: 1.78, asPrinted: null, converted: true };
  const bag = {
    ...base,
    builds: [
      version("a", 800, 1.76),
      version("b", 805, 1.77, { converted: { weight: true, dimensions: false } }),
      version("c", 810, 1.78, { imperialWeight: ours }),
      version("d", 807, 1.8),
    ],
  };
  const heavy = { ...single, builds: [version("heavy", 900, 2)] };
  listing([bag, heavy], (doc) => {
    const note = () => {
      const classes = doc.querySelector("#table > .sub")?.classList;
      // Each unit class hides the note in the other system.
      return [classes?.contains("u-i") || "metric", classes?.contains("u-m") || "imperial"].filter(
        (shown) => shown !== true,
      );
    };
    const table = doc.querySelector("#table table") as ComparisonTable;
    const other = doc.querySelector(`#table tr[data-model="${heavy.slug}"]`) as HTMLTableRowElement;
    const refresh = () => table.dispatchEvent(new Event("comparison-filter", { bubbles: true }));
    // Neither middle figure is drawn: metric shows only the ends, and 810 g is no extreme beside the heavy bag.
    expect(note()).toEqual([]);
    initListing(doc);
    other.hidden = true;
    refresh();
    expect(note()).toEqual(["imperial"]);
    other.hidden = false;
    refresh();
    expect(note()).toEqual([]);
    table.versionPicks = new Map([[bag.slug, "b"]]);
    refresh();
    expect(note()).toEqual(["metric"]);
  });
});
