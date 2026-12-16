import type { PublicBuild, PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagsPage } from "../src/BagsPage.tsx";
import { filterModels, selectableVersions, selectedVersion, splits, versionTokens } from "../src/directory.ts";
import { FAMILIES, fabricCardUsage } from "../src/listing-view.ts";
import { initDirectory } from "../src/scripts/directory-dom.ts";
import { passes, read, selected } from "../src/scripts/listing-rules.ts";
import { modelSummary } from "../src/view.ts";
import { CATALOGUE } from "./fixtures.ts";

const base = CATALOGUE.models[0] as PublicModel;
const STYLES = { uhmwpe: "ULTRA 400X", "x-pac": "X-Pac VX21", nylon: "CORDURA 500D" } as const;
const FAMILIES_OF = { uhmwpe: "ULTRA X", "x-pac": "X-Pac", nylon: "nylon" } as const;

const version = (
  slug: string,
  fabric: keyof typeof STYLES,
  weightGrams: number,
  more: Partial<PublicBuild> = {},
): PublicBuild => ({
  ...(base.builds[0] as PublicBuild),
  slug,
  shortName: slug,
  fabric,
  shellFabrics: [{ style: STYLES[fabric], family: FAMILIES_OF[fabric] }],
  weightGrams,
  capacityLitres: 25,
  gramsPerLitre: weightGrams / 25,
  imperialWeight: { pounds: Math.round((weightGrams / 453.6) * 100) / 100, asPrinted: null, converted: true },
  listPrice: { amount: weightGrams / 2, currency: "USD" },
  ...more,
});
const bag = (slug: string, more: Partial<PublicModel>, ...builds: [PublicBuild, ...PublicBuild[]]): PublicModel => ({
  ...base,
  slug,
  name: slug,
  ...more,
  builds,
});

// One bag in three fabric families (UHMWPE lightest), one X-Pac bag between its X-Pac and UHMWPE weights.
const multi = bag(
  "multi",
  { buildClass: "structured" },
  version("multi-ultra", "uhmwpe", 600),
  version("multi-xpac", "x-pac", 1000),
  version("multi-xpac-heavy", "x-pac", 1100),
  version("multi-nylon", "nylon", 1200),
);
const square = bag(
  "square",
  { buildClass: "ultralight" },
  version("sq-ultra", "uhmwpe", 700),
  version("sq-nylon", "nylon", 900),
);
const xpac = bag("xpac", {}, version("xpac-only", "x-pac", 800));
const plain = bag("plain", {}, version("plain-a", "uhmwpe", 500), version("plain-b", "uhmwpe", 650));

afterEach(() => {
  document.body.replaceChildren();
  delete document.documentElement.dataset.units;
  history.replaceState(null, "", "/");
});

describe("which bags a filter can split", () => {
  it("is a bag whose versions differ in fabric or volume, and no other", () => {
    expect([multi, square, xpac, plain].map(splits)).toEqual([true, true, false, false]);
    expect(
      splits(bag("sizes", {}, version("s", "uhmwpe", 500), version("l", "uhmwpe", 600, { capacityLitres: 30 }))),
    ).toBe(true);
  });

  it("offers for selection only the lightest version of each set a filter cannot tell apart", () => {
    expect(selectableVersions(multi).map(({ slug }) => slug)).toEqual(["multi-ultra", "multi-xpac", "multi-nylon"]);
  });

  it("selects on the server what the browser selects: the lightest passing version", () => {
    const order = modelSummary(multi).versions;
    for (const link of ["?fabric=x-pac", "?fabric=nylon,x-pac", "?fabric=uhmwpe", "?fabric=ecopak", "?volume=0-9"]) {
      const st = read(link);
      if (!st) throw new Error(link);
      const m = order.map((build) => passes(st, versionTokens(build).t, versionTokens(build).vol));
      expect(selectedVersion(multi, link)?.slug).toBe(order[selected(m)]?.slug);
    }
    expect(selectedVersion(multi, "?fabric=x-pac")?.slug).toBe("multi-xpac");
    expect(selectedVersion(multi, "?fabric=ecopak")).toBeUndefined();
  });
});

describe("the markup of a bag no filter can split", () => {
  it("carries no figures of its versions and no extra table rows", () => {
    const dispose = render(() => <BackpacksPage models={[plain, xpac]} drawings={{}} />, document.body);
    expect(document.querySelectorAll(".bsw [data-weight-g], .bsw [data-gpl], .bsw [data-price]")).toHaveLength(0);
    expect(document.querySelectorAll("tbody tr[data-v]")).toHaveLength(0);
    dispose();
    const bags = render(() => <BagsPage models={[plain, xpac]} />, document.body);
    expect(document.querySelectorAll("li li[data-weight-g], li li[data-lb]")).toHaveLength(0);
    bags();
  });
});

describe("/backpacks with a bag in several fabrics", () => {
  const open = (query: string) => {
    history.replaceState(null, "", `/backpacks${query}`);
    const dispose = render(() => <BackpacksPage models={[multi, square, xpac]} drawings={{}} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    return dispose;
  };
  const cards = () => [...document.querySelectorAll<HTMLElement>(".card:not([hidden])")].map((card) => card.id);
  const checked = (slug: string) =>
    document.querySelector(`#bag-${slug} .bsw input:checked`)?.closest("label")?.dataset.version;
  const rowsShown = () =>
    [...document.querySelectorAll<HTMLElement>("tbody tr:not([hidden])")].map(
      (row) => `${row.dataset.model}${row.dataset.v ? `/${row.dataset.v}` : ""}`,
    );
  const fullDot = (slug: string) =>
    [...document.querySelectorAll<SVGElement>(`.chart .dot[data-m="${slug}"]`)]
      .filter((dot) => !dot.classList.contains("dot-2"))
      .map((dot) => dot.dataset.v);

  it("shows every version without a filter, the lightest selected and the bag's ranges in the table", () => {
    history.replaceState(null, "", "/backpacks");
    const dispose = render(() => <BackpacksPage models={[multi, square, xpac]} drawings={{}} />, document.body);
    initDirectory(document);
    expect(document.querySelectorAll("#bag-multi .bsw label")).toHaveLength(4);
    expect(checked("multi")).toBe("multi-ultra");
    expect(rowsShown()).toEqual(["multi", "square", "xpac"]);
    expect(document.querySelectorAll("tbody tr[data-model=multi][data-v][hidden]")).toHaveLength(3);
    expect(fullDot("multi")).toEqual(["multi-ultra"]);
    dispose();
  });

  it("selects the lightest X-Pac version and moves the table row, the full dot and the sort to it", () => {
    const dispose = open("?fabric=x-pac&sort=weight-asc");
    // The X-Pac bag (800 g) now comes before the bag whose lightest X-Pac version weighs 1,000 g.
    expect(cards()).toEqual(["bag-xpac", "bag-multi"]);
    expect(checked("multi")).toBe("multi-xpac");
    expect(rowsShown()).toEqual(["multi/multi-xpac", "xpac"]);
    const row = document.querySelector("tbody tr[data-v=multi-xpac]");
    expect(row?.textContent).toContain("X-Pac VX21");
    expect(row?.textContent).not.toMatch(/600|1[\s ]?200/);
    expect(row?.querySelector("td:nth-child(4)")?.getAttribute("data-sort-value")).toBe("1000");
    expect(fullDot("multi")).toEqual(["multi-xpac"]);
    expect(document.querySelector('.chart .dot[data-v="multi-xpac"]')?.getAttribute("r")).toBe("6");
    expect(document.querySelector('.chart .dot[data-v="multi-ultra"]')?.getAttribute("r")).toBe("3.2");
    dispose();
  });

  it("sorts a split bag by its selected version's g/L and price", () => {
    for (const sort of ["gpl-asc", "price-asc"]) {
      const dispose = open(`?fabric=x-pac&sort=${sort}`);
      expect(cards()).toEqual(["bag-xpac", "bag-multi"]);
      dispose();
      document.body.replaceChildren();
    }
  });

  it("resizes a square dot about its centre", () => {
    history.replaceState(null, "", "/backpacks?fabric=nylon");
    const dispose = render(() => <BackpacksPage models={[multi, square, xpac]} drawings={{}} />, document.body);
    const dot = (v: string) => document.querySelector<SVGElement>(`.chart .dot[data-v="${v}"]`);
    const centre = (v: string) =>
      ["x", "y"].map((at, i) => {
        const length = Number(dot(v)?.getAttribute(i ? "height" : "width"));
        return Math.round((Number(dot(v)?.getAttribute(at)) + length / 2) * 10) / 10;
      });
    const before = [centre("sq-nylon"), centre("sq-ultra")];
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    expect(dot("sq-nylon")?.getAttribute("width")).toBe("12");
    expect(dot("sq-ultra")?.getAttribute("width")).toBe("6.4");
    expect(fullDot("square")).toEqual(["sq-nylon"]);
    expect([centre("sq-nylon"), centre("sq-ultra")]).toEqual(before);
    dispose();
  });

  it("goes back to the bag's own row, dot and lightest version when the filter is cleared", () => {
    const dispose = open("?fabric=x-pac");
    document.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
    const pill = [...document.querySelectorAll<HTMLButtonElement>(".facets button")].find((button) =>
      button.textContent?.startsWith("X-Pac"),
    );
    pill?.click();
    expect(checked("multi")).toBe("multi-ultra");
    expect(rowsShown()).toEqual(["multi", "square", "xpac"]);
    expect(fullDot("multi")).toEqual(["multi-ultra"]);
    expect(document.querySelector('.chart .dot[data-v="multi-ultra"]')?.getAttribute("r")).toBe("6");
    dispose();
  });

  it("keeps a reader's own version while a filter leaves the same versions showing", () => {
    const dispose = open("?fabric=x-pac");
    const heavy = document.querySelector<HTMLInputElement>('#bag-multi label[data-version="multi-xpac-heavy"] input');
    if (!heavy) throw new Error("no heavy version");
    heavy.checked = true;
    document.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
    const sort = document.querySelector<HTMLSelectElement>("#cj-sort");
    if (!sort) throw new Error("no sort");
    sort.value = "weight-desc";
    sort.dispatchEvent(new Event("change"));
    expect(checked("multi")).toBe("multi-xpac-heavy");
    dispose();
  });
});

describe("/backpacks/uhmwpe", () => {
  it("lists only UHMWPE versions, the lightest of them selected, and no row a filter there cannot select", () => {
    const listed = filterModels([multi, square, xpac], "?fabric=uhmwpe");
    const dispose = render(() => <BackpacksPage models={listed} drawings={{}} uhmwpe />, document.body);
    expect([...document.querySelectorAll<HTMLElement>(".card")].map((card) => card.id)).toEqual([
      "bag-multi",
      "bag-square",
    ]);
    expect(document.querySelectorAll("#bag-multi .bsw")).toHaveLength(0);
    expect(document.querySelector("tbody tr[data-model=multi]")?.textContent).not.toContain("X-Pac");
    expect(document.querySelectorAll("tbody tr[data-v]")).toHaveLength(0);
    dispose();
  });

  it("leaves version rows off the comparison page that has no scripts", () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ...xpac, slug: `x${i}`, name: `x${i}` }));
    const dispose = render(
      () => <BackpacksPage models={[multi, ...many]} drawings={{}} fallback="compare" />,
      document.body,
    );
    expect(document.querySelectorAll("tbody tr[data-model=multi]")).toHaveLength(1);
    dispose();
  });
});

describe("/bags with a bag in several fabrics", () => {
  const open = (query: string) => {
    history.replaceState(null, "", `/bags${query}`);
    const dispose = render(() => <BagsPage models={[multi, xpac]} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    return dispose;
  };
  const facts = () => document.querySelector("#bag-multi .dir-facts");

  it("works out the row's weight range from the versions a filter leaves", () => {
    const whole = render(() => <BagsPage models={[multi, xpac]} />, document.body);
    const full = facts()?.textContent;
    whole();
    expect(full).toMatch(/600–1 200 g/);
    const dispose = open("?fabric=x-pac");
    expect(facts()?.querySelector(".u-m")?.textContent).toBe("1 000–1 100 g");
    expect(facts()?.querySelector(".u-i")?.textContent).toBe("2.20–2.43 lb");
    expect(facts()?.querySelector(".litres")?.textContent).toBe("25 L");
    document.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
    [...document.querySelectorAll<HTMLButtonElement>(".facets button")]
      .find((button) => button.textContent?.startsWith("X-Pac"))
      ?.click();
    expect(facts()?.textContent).toBe(full);
    dispose();
  });

  it("brings back a single weight in the units the reader switched to while the filter was on", () => {
    const one = bag(
      "one",
      {},
      version("one-ultra", "uhmwpe", 700),
      version("one-nylon", "nylon", 700, {
        imperialWeight: { pounds: 1.54, asPrinted: null, converted: true },
        capacityLitres: 30,
      }),
    );
    history.replaceState(null, "", "/bags?fabric=nylon");
    const dispose = render(() => <BagsPage models={[one]} />, document.body);
    initDirectory(document);
    document.querySelector<HTMLButtonElement>("[data-facets-apply]")?.click();
    const weight = document.querySelector<HTMLElement>("#bag-one .dir-facts [data-unit]");
    expect(weight).toBeNull();
    document.documentElement.dataset.units = "imperial";
    document.querySelector<HTMLButtonElement>("[data-facets-open]")?.click();
    [...document.querySelectorAll<HTMLButtonElement>(".facets button")]
      .find((button) => button.textContent?.startsWith("Nylon"))
      ?.click();
    expect(document.querySelector("#bag-one .dir-facts [data-unit]")?.textContent).toBe("1.54 lb");
    dispose();
  });
});

describe("a fabric card's Used by line", () => {
  it("counts a bag with two versions in the card's fabric once", () => {
    const card = FAMILIES.find((family) => family.id === "x-pac");
    if (!card) throw new Error("no X-Pac card");
    const bags = Array.from({ length: 8 }, (_, i) => ({ ...xpac, slug: `x${i}`, name: `X ${i}` }));
    const usage = fabricCardUsage([multi, ...bags], card);
    expect(usage.used.match(/multi/g)).toHaveLength(1);
    expect(usage.more).toBe(3);
  });
});
