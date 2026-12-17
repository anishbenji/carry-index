import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { initListing } from "../src/scripts/listing-dom.ts";
import { CATALOGUE } from "./fixtures.ts";
import { openPanel } from "./pack-panel.ts";

const [base, single] = CATALOGUE.models as [PublicModel, PublicModel];
const build = base.builds[0] as PublicBuild;
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

function listing(models: PublicModel[], verify: (doc: Document) => void) {
  const doc = document.implementation.createHTMLDocument("range examples");
  const dispose = render(
    () => <BackpacksPage uhmwpe models={models} references={CATALOGUE.references} drawings={{}} />,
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
    expect(text(weight?.querySelector(".u-m .worst"))).toBe("○805 g converted unverified (weakest)");
    expect(text(weight?.querySelector(".u-i .worst"))).toBe("○1.77 lb converted unverified (weakest)");
    expect(text(weight?.querySelector(".u-i"))).toBe("○1.77 lb converted unverified (weakest) – ●1.8 lb (best)");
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

it("prints equal ends once, lists currencies separately and shows every different opening and laptop size", () => {
  const a = version("a", 810, 1.8, {
    gramsPerLitre: 86.5,
    listPrice: { amount: 222, currency: "USD" },
    opening: "Clamshell",
    laptopInches: 15.5,
  });
  const b = version("b", 812, 1.8, {
    gramsPerLitre: 86.6,
    listPrice: { amount: 220, currency: "CHF" },
    opening: "Roll top",
    laptopInches: 16,
  });
  const c = version("c", 812, 1.8, {
    gramsPerLitre: 86.6,
    listPrice: { amount: 224, currency: "CHF" },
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
    expect(text(row?.children[5])).toBe("$222 / CHF 220 / CHF 224");
    expect(doc.querySelector('th[data-sort-key="price"]')).toBeNull();
    expect(text(doc.querySelector("#table > p.lede"))).toBe(
      "In the Weight and g/LL/lb columns, ● marks the best figure and ○ the weakest.",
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
