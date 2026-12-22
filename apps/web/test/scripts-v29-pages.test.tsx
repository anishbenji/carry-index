import type { PublicModel } from "@cj/schema";
import { render } from "@solidjs/web";
import { afterEach, describe, expect, it } from "vitest";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { BagPage, Chart, SiteLayout } from "../src/pages.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { BOOT_SCRIPT } from "../src/scripts/boot.ts";
import { applyUnits } from "../src/scripts/controls-dom.ts";
import { initListing } from "../src/scripts/listing-dom.ts";
import { UNITS_KEY } from "../src/scripts/prefs.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";
import { choices, openPanel } from "./pack-panel.ts";

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  history.replaceState(null, "", "/");
  dispose = undefined;
});

function mountListing(models: readonly PublicModel[] = CATALOGUE.models): { root: HTMLElement; doc: Document } {
  const doc = document.implementation.createHTMLDocument("listing");
  Object.defineProperty(doc, "defaultView", { value: window, configurable: true });
  const root = doc.body;
  dispose = render(
    () => <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={{}} />,
    root,
  );
  return { root, doc };
}

const visible = (els: Iterable<Element>) => [...els].filter((el) => !(el as HTMLElement).hidden);

describe("UHMWPE backpack filters and table", () => {
  it("counts model cards as packs and filters the cards and every table row of a maker, not only its lightest build", () => {
    const { root, doc } = mountListing();
    openPanel(doc);
    initListing(doc);
    const status = root.querySelector("[data-count]");
    expect(status?.textContent).toBe("2 backpacks");

    const makers = choices(root, "Maker");
    expect(makers.map((b) => b.textContent)).toEqual(["Example Maker (1)", "Second Maker (1)"]);
    makers[1]?.click();
    expect(visible(root.querySelectorAll("[data-facet-list] > li")).map((li) => li.getAttribute("data-model"))).toEqual(
      ["test-bag-20l"],
    );
    expect(visible(root.querySelectorAll("#table tbody tr")).map((tr) => tr.getAttribute("data-model"))).toEqual([
      "test-bag-20l",
    ]);
    expect(status?.textContent).toBe("1 of 2 backpacks · Weight: lightest first");
  });

  it("leaves the cards in place, and focus where it is, when the order does not change", () => {
    const { root, doc } = mountListing();
    const link = root.querySelector<HTMLAnchorElement>(".card-link");
    link?.focus();
    expect(doc.activeElement).toBe(link);
    const before = [...root.querySelectorAll("[data-facet-list] > li")];
    openPanel(doc);
    initListing(doc);
    expect([...root.querySelectorAll("[data-facet-list] > li")]).toEqual(before);
    expect(doc.activeElement).toBe(link);
  });

  it("keeps focus on a card link when sorting moves the cards", () => {
    const { root, doc } = mountListing();
    openPanel(doc);
    initListing(doc);
    const link = root.querySelector<HTMLAnchorElement>(".card-link");
    link?.focus();
    const sort = root.querySelector<HTMLSelectElement>("#cj-sort");
    if (!sort) throw new Error("no sort select");
    sort.value = "price-asc";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    expect(root.querySelector("[data-facet-list] > li")?.getAttribute("data-model")).toBe("test-bag-20l");
    expect(doc.activeElement).toBe(link);
  });

  it("makes table headers sort buttons without losing the per-unit labels, and names the sort in words", () => {
    const { root, doc } = mountListing();
    openPanel(doc);
    initListing(doc);
    const head = root.querySelector<HTMLElement>('#table th[data-sort-key="gpl"]');
    const button = head?.querySelector("button");
    expect([...(button?.querySelectorAll(".u-m, .u-i") ?? [])].map((s) => s.textContent)).toEqual(["g/L", "L/lb"]);
    button?.click();
    expect(head?.getAttribute("aria-sort")).toBe("ascending");
    expect(root.querySelector("[data-table-status]")?.textContent).toBe("Grams per litre, lowest first.");
  });
});

describe("the backpack maker filter on a model made with a second maker (F-8)", () => {
  it("finds the bag's card and row, under either of its makers", () => {
    const [first, second] = CATALOGUE.models as [PublicModel, PublicModel];
    const collab: PublicModel = { ...first, collab: "Partner Maker" };
    for (const pick of ["Partner Maker", "Example Maker"]) {
      const { root, doc } = mountListing([collab, second]);
      openPanel(doc);
      initListing(doc);
      const reset = [...root.querySelectorAll("button")].find((b) => b.textContent === "Reset filters");
      expect(reset?.hidden, pick).toBe(true);
      const makers = choices(root, "Maker");
      expect(makers.map((b) => b.textContent)).toEqual(["Example Maker (1)", "Partner Maker (1)", "Second Maker (1)"]);
      makers.find((b) => b.textContent === `${pick} (1)`)?.click();
      expect(
        visible(root.querySelectorAll("[data-facet-list] > li")).map((li) => li.getAttribute("data-model")),
        pick,
      ).toEqual(["example-pack-30l"]);
      const card = root.querySelector<HTMLElement>('[data-facet-list] > li[data-model="example-pack-30l"]');
      expect(card?.dataset.model).toBe("example-pack-30l");
      expect(card?.dataset.t?.split(" ")).toContain("mpartner-maker");
      const rows = visible(root.querySelectorAll("#table tbody tr")).map((tr) => tr.getAttribute("data-model"));
      expect(rows, pick).toEqual(["example-pack-30l"]);
      expect(card?.querySelectorAll(".bsw input")).toHaveLength(2);
      expect(reset?.hidden, pick).toBe(false);
      expect(root.querySelector("[data-count]")?.textContent, pick).toBe("1 of 2 backpacks · Weight: lightest first");
      dispose?.();
      dispose = undefined;
    }
  });
});

describe("the backpack price sort and build-class chips (listing content slice)", () => {
  it("sorts the cards by price and grams per litre, and filters cards and table rows by the pressed class chips", () => {
    const { root, doc } = mountListing();
    openPanel(doc);
    initListing(doc);
    const order = () => [...root.querySelectorAll("[data-facet-list] > li")].map((li) => li.getAttribute("data-model"));
    const sort = root.querySelector<HTMLSelectElement>("#cj-sort");
    if (!sort) throw new Error("no sort select");
    sort.value = "price-asc";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    expect(order()).toEqual(["test-bag-20l", "example-pack-30l"]);
    sort.value = "gpl-asc";
    sort.dispatchEvent(new Event("change", { bubbles: true }));
    expect(order()).toEqual(["example-pack-30l", "test-bag-20l"]);
    const status = root.querySelector("[data-count]");
    expect(status?.textContent).toBe("2 backpacks · Weight for volume: lightest first");

    const chip = choices(root, "Kind of pack").find((b) => b.textContent === "Structured (1)");
    chip?.click();
    expect(chip?.getAttribute("aria-pressed")).toBe("true");
    expect(visible(root.querySelectorAll("[data-facet-list] > li")).map((li) => li.getAttribute("data-model"))).toEqual(
      ["test-bag-20l"],
    );
    expect(visible(root.querySelectorAll("#table tbody tr")).map((tr) => tr.getAttribute("data-model"))).toEqual([
      "test-bag-20l",
    ]);
    const reset = [...root.querySelectorAll("button")].find((b) => b.textContent === "Reset filters");
    expect(reset?.hidden).toBe(false);
    reset?.click();
    expect(chip?.getAttribute("aria-pressed")).toBe("false");
    expect(visible(root.querySelectorAll("[data-facet-list] > li"))).toHaveLength(2);
    expect(visible(root.querySelectorAll("#table tbody tr"))).toHaveLength(2);
  });
});

describe("units on the v29 pages", () => {
  it("switches every measurement, grams per litre to litres per pound, and the unit labels with them", () => {
    const { root, doc } = mountListing();
    applyUnits(doc, "imperial");
    const spec = root.querySelector(".card .specs");
    expect(spec?.querySelector("[data-g]")?.textContent).toBe("28.6\u202foz (1.79\u202flb)");
    expect(spec?.querySelector('[data-i$="L/lb"]')?.textContent).toBe("16.7\u202fL/lb");
    applyUnits(doc, "metric");
    expect(spec?.querySelector("[data-g]")?.textContent).toBe("812\u202fg");
    expect(spec?.querySelector('[data-i$="L/lb"]')?.textContent).toBe("27.1\u202fg/L");
  });

  it("carries both unit labels, so CSS can show the one for the current units", () => {
    const { root } = mountListing();
    const label = root.querySelector(".card .specs div:nth-child(3) dt");
    expect(label?.querySelector(".u-m")?.textContent).toBe("Grams / litre");
    expect(label?.querySelector(".u-i")?.textContent).toBe("Litres / pound");
    const head = root.querySelector('#table th[data-sort-key="gpl"]');
    expect([...(head?.querySelectorAll(".u-m, .u-i") ?? [])].map((s) => s.textContent)).toEqual([
      "g/L",
      "L/lb",
      "g/L",
      "L/lb",
    ]);
    dispose?.();
    dispose = render(() => <Chart models={CATALOGUE.models} />, root);
    const chart = root.querySelector("svg.chart");
    expect(chart?.querySelectorAll("text.tick.u-i").length).toBeGreaterThan(0);
    expect(chart?.querySelector("text.ray-l .u-i, text.ray-l.u-i")).not.toBeNull();
  });
});

describe("volume stays in litres in imperial", () => {
  const CUBIC_INCHES = /\bcu\.?\s*in\b|in³|cubic inch/i;
  const volumes = (root: ParentNode) => [...root.querySelectorAll(".litres")].map((el) => el.textContent);

  const pages = {
    listing: () => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={CATALOGUE.models}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ),
    "bag page": () => <BagPage model={CATALOGUE.models[0] as PublicModel} drawing={undefined} {...FROM_CATALOGUE} />,
  };

  for (const [name, view] of Object.entries(pages)) {
    it(`${name}: the controls script leaves every volume as it is, in litres`, () => {
      const doc = document.implementation.createHTMLDocument(name);
      dispose = render(view, doc.body);
      const metric = volumes(doc.body);
      expect(metric.length).toBeGreaterThan(2);
      for (const v of metric) expect(v).toMatch(/^\d+(?:\.\d+)?(?:–\d+(?:\.\d+)?)?\u202fL$/);
      expect(doc.body.querySelector(".litres[data-i]")).toBeNull();

      applyUnits(doc, "imperial");
      expect(volumes(doc.body)).toEqual(metric);
      expect(doc.body.querySelector("[data-g]")?.textContent).toMatch(/\u202f(?:oz|lb)\)?$/);
      expect(doc.body.textContent).not.toMatch(CUBIC_INCHES);
    });

    it(`${name}: the boot snippet leaves every volume as it is, in litres`, () => {
      const root = document.createElement("div");
      document.body.append(root);
      const stop = render(view, root);
      try {
        const metric = volumes(root);
        localStorage.setItem(UNITS_KEY, "imperial");
        new Function(BOOT_SCRIPT)();
        expect(document.documentElement.dataset.units).toBe("imperial");
        expect(volumes(root)).toEqual(metric);
        expect(root.querySelector("[data-g]")?.textContent).toMatch(/\u202f(?:oz|lb)\)?$/);
        expect(root.textContent).not.toMatch(CUBIC_INCHES);
      } finally {
        stop();
        root.remove();
        localStorage.clear();
        delete document.documentElement.dataset.units;
      }
    });
  }

  it("the site footer names litres with both unit settings", () => {
    const doc = document.implementation.createHTMLDocument("footer");
    const stop = render(
      () => (
        <SiteLayout>
          <p>content</p>
        </SiteLayout>
      ),
      doc.body,
    );
    try {
      for (const [units, label] of [
        ["metric", "litres, grams"],
        ["imperial", "litres, pounds"],
      ] as const) {
        applyUnits(doc, units);
        const suffix = doc.documentElement.dataset.units === "imperial" ? "i" : "m";
        expect(doc.querySelector(`.site-footer .foot-${suffix}`)?.textContent).toBe(label);
      }
    } finally {
      stop();
    }
  });
});
