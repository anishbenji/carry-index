import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { sitePages } from "../build/site.ts";
import { BackpacksPage } from "../src/BackpacksPage.tsx";
import { formatGrams, formatRange } from "../src/format.ts";
import { WeightSpread } from "../src/measures.tsx";
import { BagPage } from "../src/pages.tsx";
import { FABRIC_PAGES } from "../src/routes.ts";
import { metricNums } from "../src/scripts/comparison-marks-dom.ts";
import { applyUnits } from "../src/scripts/controls-dom.ts";
import {
  differenceFromGrams,
  differenceInGrams,
  formatCardWeight,
  formatInches,
  formatPounds,
  formatWeightDifference,
} from "../src/scripts/units.ts";
import { listingStats, modelSummary, poundsOf } from "../src/view.ts";
import { CATALOGUE, FROM_CATALOGUE } from "./fixtures.ts";

function mount(view: () => JSX.Element): { root: HTMLElement; done: () => void } {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(view, root);
  return {
    root,
    done: () => {
      dispose();
      root.remove();
      delete document.documentElement.dataset.units;
    },
  };
}

const listing = () =>
  mount(() => (
    <BackpacksPage fabric={FABRIC_PAGES[0]} models={CATALOGUE.models} references={CATALOGUE.references} drawings={{}} />
  ));
const bagPage = (i: number) =>
  mount(() => <BagPage model={CATALOGUE.models[i] as PublicModel} drawing={undefined} {...FROM_CATALOGUE} />);
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();
const imperial = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((el) => el.getAttribute("data-i"));
/** Every weight, by its imperial text: the lines comparing versions leave off the mark the scripts look for (`data-g`). */
const WEIGHT = '[data-i]:not([data-i$="in"], [data-i$="L/lb"])';
const pane = (root: ParentNode, grams: number) =>
  [...root.querySelectorAll(".card .bp")].find((bp) => {
    const weight = bp.querySelector(".specs [data-g]");
    return (weight?.getAttribute("data-m") ?? weight?.textContent) === formatGrams(grams);
  }) as HTMLElement;

describe("rule 1: the maker's own imperial figure is shown as printed", () => {
  it("shows the maker's ounces with our pounds on the card, and pounds alone in the tables", () => {
    const { root, done } = listing();
    try {
      expect(imperial(pane(root, 812), ".specs [data-g]")).toEqual(["28.6\u202foz (1.79\u202flb)"]);
      expect(imperial(pane(root, 812), `.gl-line ${WEIGHT}`)).toEqual(["28.6\u202foz (1.79\u202flb)"]);
      const weight = root.querySelector('#table tr[data-model="example-pack-30l"] td:nth-child(4) .u-i');
      expect(text(weight)).toBe("●1.79 (best)–○2.7 lb (weakest)");
      expect(text(weight)).not.toContain("oz");
      expect(imperial(pane(root, 1234), ".specs [data-g]")).toEqual(["2.7\u202flb"]);
    } finally {
      done();
    }
  });

  it("shows the maker's own inches as printed, not inches worked out from the centimetres", () => {
    const { root, done } = listing();
    try {
      expect(imperial(pane(root, 812), '.specs [data-i$="in"]')).toEqual(["18\u202fin", "11\u202fin", "5\u202fin"]);
    } finally {
      done();
    }
  });

  it("writes the maker's figures into the page when the units switch to imperial", () => {
    const { root, done } = listing();
    try {
      applyUnits(document, "imperial");
      expect(text(pane(root, 812).querySelector(".specs [data-g]"))).toBe("28.6 oz (1.79 lb)");
      expect(text(pane(root, 812).querySelector('.specs [data-i$="in"]'))).toBe("18 in");
      applyUnits(document, "metric");
      expect(text(pane(root, 812).querySelector(".specs [data-g]"))).toBe("812 g");
      expect(text(pane(root, 812).querySelector('.specs [data-i$="in"]'))).toBe("46 cm");
    } finally {
      done();
    }
  });

  it("writes the maker's figures into a bag page's card too, and leaves its points as written", () => {
    const { root, done } = bagPage(0);
    try {
      const points = [...root.querySelectorAll(".claims")].map(text);
      expect(points.length).toBeGreaterThan(0);
      applyUnits(document, "imperial");
      expect(text(pane(root, 812).querySelector(".specs [data-g]"))).toBe("28.6 oz (1.79 lb)");
      expect(text(pane(root, 1234).querySelector(".specs [data-g]"))).toBe("2.7 lb");
      expect(text(pane(root, 812).querySelector('.specs [data-i$="in"]'))).toBe("18 in");
      expect([...root.querySelectorAll(".claims")].map(text)).toEqual(points);
    } finally {
      applyUnits(document, "metric");
      done();
    }
  });

  it("shows the maker's pounds on a bag page's builds table", () => {
    const { root, done } = bagPage(0);
    try {
      expect(imperial(root, ".table-wrap [data-g]")).toEqual(["1.79\u202flb", "2.7\u202flb"]);
    } finally {
      done();
    }
  });
});

describe("rule 2: only what is missing is converted, and it is marked converted in the system on screen", () => {
  it("marks the metric figures converted from the maker's inches or pounds in metric only", () => {
    const { root, done } = listing();
    try {
      const light = pane(root, 812);
      expect(text(light.querySelector(".specs .u-m.sub"))).toBe("converted from the maker’s inches");
      expect(light.querySelector(".specs .u-i.sub")).toBeNull();
      const single = pane(root, 950);
      expect(text(single.querySelector(".specs .u-m.sub"))).toBe("converted from the maker’s pounds");
    } finally {
      done();
    }
  });

  describe("in the build tables", () => {
    const oursInPounds = CATALOGUE.models.map((m) => ({
      ...m,
      builds: m.builds.map((b) =>
        b.weightGrams === 1234 ? { ...b, imperialWeight: { pounds: 2.72, asPrinted: null, converted: true } } : b,
      ),
    }));
    const weightCell = (row: Element | null | undefined) =>
      [...(row?.querySelectorAll("td") ?? [])].find((td) => td.querySelector("[data-g]"));

    it("marks grams converted from the maker's pounds in metric only, in the comparison table and on the bag page", () => {
      const { root, done } = listing();
      try {
        const cell = weightCell(root.querySelector('#table tr[data-model="test-bag-20l"]'));
        expect(text(cell?.querySelector(".u-m"))).toBe("* converted");
        expect(cell?.querySelector(".u-i")).toBeNull();
        expect(text(root.querySelector("#table > .sub.u-m"))).toBe("* Converted from the maker’s own units.");
        expect(cell && metricNums(cell)).toEqual(["950"]);
        expect(root.querySelector('#table tr[data-model="example-pack-30l"] td:nth-child(4) .star')).toBeNull();
      } finally {
        done();
      }
      const bag = bagPage(1);
      try {
        expect(bag.root.querySelector(".table-wrap")).toBeNull();
        const weight = [...bag.root.querySelectorAll(".specs dt")].find((dt) => dt.textContent === "Weight");
        const cell = weight?.nextElementSibling;
        expect(text(cell?.querySelector(".sub.u-m"))).toBe("converted from the maker’s pounds");
        expect(cell?.querySelector(".u-i")).toBeNull();
      } finally {
        bag.done();
      }
    });

    it("says the source's units, not the maker's, for a weight another source gives", () => {
      const others = oursInPounds.map((m) => ({
        ...m,
        builds: m.builds.map((b) => ({
          ...b,
          ...(b.weightGrams === 1234 && { weightFrom: "other-source" as const }),
          otherBuilds: b.otherBuilds.map((o) =>
            o.weightGrams === 1234
              ? {
                  ...o,
                  weightFrom: "other-source" as const,
                  imperialWeight: { pounds: 2.72, asPrinted: null, converted: true },
                }
              : o,
          ),
        })),
      }));
      const table = mount(() => (
        <BackpacksPage fabric={FABRIC_PAGES[0]} models={others} references={CATALOGUE.references} drawings={{}} />
      ));
      try {
        // Another bag's grams there are converted from its maker's pounds.
        expect(text(table.root.querySelector("#table > .sub"))).toBe(
          "* Converted from the maker’s or source’s own units.",
        );
      } finally {
        table.done();
      }
      const bag = mount(() => <BagPage model={others[0] as PublicModel} drawing={undefined} {...FROM_CATALOGUE} />);
      try {
        expect(text(bag.root.querySelector(".builds-sec > .sub.u-i"))).toBe("* Converted from the source’s own units.");
        const notes = [...bag.root.querySelectorAll(".specs .sub.u-i")].map(text);
        expect(notes).toContain("converted from the source’s grams");
        expect(notes).not.toContain("converted from the maker’s grams");
        const lines = [...bag.root.querySelectorAll(".gl-o")].map(text).join(" ");
        expect(lines).toContain("converted from the source’s grams");
        expect(lines).not.toContain("converted from the maker’s grams");
      } finally {
        bag.done();
      }
    });

    it("marks pounds converted from the maker's grams in imperial only, in the comparison table and on the bag page", () => {
      const { root, done } = mount(() => (
        <BackpacksPage fabric={FABRIC_PAGES[0]} models={oursInPounds} references={CATALOGUE.references} drawings={{}} />
      ));
      try {
        const cell = root.querySelector('#table tr[data-model="example-pack-30l"] td:nth-child(4)');
        expect(text(cell?.querySelector(".u-i .worst"))).toBe("○2.72 lb* converted (weakest)");
        expect(text(cell?.querySelector(".u-i .worst .star"))).toBe("*");
        expect(cell?.querySelector(".u-i .worst .star")?.getAttribute("aria-hidden")).toBe("true");
        expect(text(cell?.querySelector(".u-i .worst .sr-only"))).toBe("converted");
        expect(cell?.querySelector(".u-m .star")).toBeNull();
        expect(cell && metricNums(cell).at(-1)).toBe("1234");
        expect(text(cell?.querySelector(".u-i .best"))).toBe("●1.79 (best)");
        expect(cell?.querySelector(".u-i .best :is(.star, .sr-only)")).toBeNull();
      } finally {
        done();
      }
      const bag = mount(() => (
        <BagPage model={oursInPounds[0] as PublicModel} drawing={undefined} {...FROM_CATALOGUE} />
      ));
      try {
        const [light, heavy] = [...bag.root.querySelectorAll(".table-wrap tbody tr")].map(weightCell);
        expect(text(heavy?.querySelector(".u-i"))).toBe("* converted");
        expect(heavy?.querySelector(".u-m")).toBeNull();
        expect(light?.querySelector(".star")).toBeNull();
        expect(text(bag.root.querySelector(".builds-sec > .sub.u-i"))).toBe("* Converted from the maker’s own units.");
      } finally {
        bag.done();
      }
    });
  });

  it("marks the inches converted from the maker's centimetres in imperial only, and gives them to one decimal", () => {
    const { root, done } = listing();
    try {
      const heavy = pane(root, 1234);
      expect(imperial(heavy, '.specs [data-i$="in"]')).toEqual(["19.7\u202fin", "11.8\u202fin", "7.9\u202fin"]);
      expect(text(heavy.querySelector(".specs .u-i.sub"))).toBe("converted from the maker’s centimetres");
      expect(heavy.querySelector(".specs .u-m.sub")).toBeNull();
    } finally {
      done();
    }
  });
});

describe("rule 4: sourced wording is never converted", () => {
  it("leaves pros, cons, good-to-know and maker lines as written in imperial", () => {
    const { root, done } = listing();
    try {
      const before = [...root.querySelectorAll(".pros, .pc, .maker-says")].map(text);
      expect(before.length).toBeGreaterThan(0);
      expect(root.querySelector(".pros [data-i], .pc [data-i], .maker-says [data-i]")).toBeNull();
      applyUnits(document, "imperial");
      expect([...root.querySelectorAll(".pros, .pc, .maker-says")].map(text)).toEqual(before);
    } finally {
      done();
    }
  });
});

describe("rule 6: weight per litre is g/L in metric and L/lb in imperial, to one decimal", () => {
  it("gives every grams-per-litre span its litres per pound", () => {
    const { root, done } = listing();
    try {
      const spans = [...root.querySelectorAll('[data-i$="L/lb"]')];
      expect(spans.length).toBeGreaterThan(0);
      for (const span of spans) {
        expect(span.textContent).toMatch(/^\d+\.\d\u202fg\/L$/);
        expect(span.getAttribute("data-i")).toMatch(/^\d+\.\d\u202fL\/lb$/);
      }
    } finally {
      done();
    }
  });
});

describe("the rounding table", () => {
  it("shows a maker's pounds as printed and ours to two decimals", () => {
    expect(formatPounds({ pounds: 2.6, asPrinted: null, converted: false })).toBe("2.6\u202flb");
    expect(formatPounds({ pounds: 2.57, asPrinted: null, converted: false })).toBe("2.57\u202flb");
    expect(formatPounds({ pounds: 2.7, asPrinted: null, converted: true })).toBe("2.70\u202flb");
    expect(formatPounds({ pounds: 3.5, asPrinted: "3 lb 8 oz", converted: false })).toBe("3.50\u202flb");
  });

  it('shows a maker\'s ounces as "27.4 oz (1.71 lb)" on the card', () => {
    expect(formatCardWeight({ pounds: 1.71, asPrinted: "27.4 oz", converted: false })).toBe(
      "27.4\u202foz (1.71\u202flb)",
    );
    expect(formatCardWeight({ pounds: 3.22, asPrinted: "3 lb 3.5 oz", converted: false })).toBe(
      "3\u202flb 3.5\u202foz (3.22\u202flb)",
    );
    expect(formatCardWeight({ pounds: 2.57, asPrinted: null, converted: false })).toBe("2.57\u202flb");
  });

  it("shows a maker's inches as printed and ours to one decimal", () => {
    expect(formatInches(19.25, false)).toBe("19.25\u202fin");
    expect(formatInches(18, false)).toBe("18\u202fin");
    expect(formatInches(18, true)).toBe("18.0\u202fin");
    expect(formatInches(20.5, true)).toBe("20.5\u202fin");
  });

  it("gives a difference between two builds in ounces to one decimal under a pound, else pounds to two decimals", () => {
    const maker = (pounds: number, asPrinted: string | null = null) => ({ pounds, asPrinted, converted: false });
    expect(formatWeightDifference(maker(1.94, "31 oz"), maker(1.71, "27.4 oz"), 103)).toBe("3.6\u202foz");
    expect(formatWeightDifference(maker(2.62), maker(2.54), 40)).toBe("1.3\u202foz");
    expect(formatWeightDifference(maker(3.28), maker(2.2), 480)).toBe("1.08\u202flb");
    expect(formatWeightDifference(maker(1.15), { pounds: 2.71, asPrinted: null, converted: true }, 710)).toBe(
      "1.57\u202flb",
    );
    expect(formatWeightDifference(maker(1.15), { pounds: 1.3, asPrinted: null, converted: true }, 70)).toBe(
      "2.5\u202foz",
    );
  });

  it("works out the imperial difference on the card from the makers' own figures", () => {
    const { root, done } = listing();
    try {
      const light = pane(root, 812);
      expect(imperial(light, `.gl-o ${WEIGHT}`).slice(0, 3)).toEqual([
        "14.6\u202foz",
        "28.6\u202foz (1.79\u202flb)",
        "2.7\u202flb",
      ]);
    } finally {
      done();
    }
  });

  it("shows both makers' ounces beside an imperial difference worked out from them, so it adds up on screen", () => {
    const [first, ...rest] = CATALOGUE.models;
    if (!first) throw new Error("fixture model");
    const builds = first.builds.map((b) =>
      b.weightGrams !== 812
        ? b
        : {
            ...b,
            imperialWeight: { pounds: 1.71, asPrinted: "27.4 oz", converted: false },
            otherBuilds: b.otherBuilds.map((o) =>
              o.slug === "example-pack-30l-heavy"
                ? {
                    ...o,
                    weightGrams: 879,
                    differenceGrams: -67,
                    imperialWeight: { pounds: 1.94, asPrinted: "31 oz", converted: false },
                  }
                : o,
            ),
          },
    );
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[{ ...first, builds }, ...rest]}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const heavy = [...pane(root, 812).querySelectorAll(".gl-o")].find((p) => p.textContent?.includes("Heavy"));
      expect(imperial(heavy as Element, WEIGHT)).toEqual([
        "3.6\u202foz",
        "27.4\u202foz (1.71\u202flb)",
        "31\u202foz (1.94\u202flb)",
      ]);
      applyUnits(document, "imperial");
      expect(text(heavy)).toBe("3.6 oz lighter than Heavy (27.4 oz (1.71 lb) against 31 oz (1.94 lb))");
      const weight = root.querySelector('#table tr[data-model="example-pack-30l"] td:nth-child(4) .u-i');
      expect(text(weight)).toBe("●1.71 (best)–○2.7 lb (weakest)");
      expect(text(weight)).not.toContain("oz");
    } finally {
      done();
    }
  });
});

describe("rule 3: a verdict from the grams reads the same in both systems", () => {
  it("counts a lighter non-UHMWPE backpack on the main list and bag pages only", () => {
    const [first, second] = CATALOGUE.models;
    if (!first || !second) throw new Error("fixture models");
    const tied = [first, { ...first, slug: "tied-pack" }];
    const lighter = { ...second, builds: second.builds.map((build) => ({ ...build, weightGrams: 500 })) };
    const pages = sitePages({ ...CATALOGUE, models: [...tied, lighter], listing: tied });
    for (const file of ["backpacks.html", "backpacks/uhmwpe.html"]) {
      const page = pages.find((p) => p.file === file)?.page;
      if (page?.kind !== "backpacks") throw new Error(file);
      const { root, done } = mount(() => <BackpacksPage {...page} />);
      try {
        const rank = (slug: string) => text(root.querySelector(`#bag-${slug} .gl-rank`));
        expect(rank(lighter.slug)).toBe(page.fabric ? undefined : "Lightest backpack listed");
        for (const { slug } of tied) {
          expect(rank(slug)).toBe(
            page.fabric ? "Joint lightest UHMWPE backpack listed" : "Joint 2nd lightest backpack listed",
          );
          if (!page.fabric) {
            const bag = pages.find((p) => p.file === `bags/${slug}.html`)?.page;
            expect(bag?.kind === "bag" && bag.rank?.line).toBe(rank(slug));
          }
        }
      } finally {
        done();
      }
    }
  });

  it("gives a joint rank the deciding metric figure in imperial when the tied builds' own pounds differ", () => {
    const [first, second] = CATALOGUE.models;
    if (!first || !second) throw new Error("fixture models");
    const tiedSingle = {
      ...(second.builds[0] as PublicModel["builds"][number]),
      weightGrams: 812,
      imperialWeight: { pounds: 1.8, asPrinted: null, converted: false },
    };
    const models = [first, { ...second, builds: [tiedSingle] }];
    const { root, done } = mount(() => (
      <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      const rank = root.querySelector("#bag-test-bag-20l .gl-rank");
      expect(text(rank?.querySelector(".u-i"))).toBe("(812 g each)");
      expect(rank?.querySelector(".u-m")).toBeNull();
      const cells = [...root.querySelectorAll("table tbody td:nth-child(4)")];
      expect(cells.map((td) => td.querySelector(".best") !== null)).toEqual([true, true]);
      expect(text(cells[0]?.querySelector(".u-i .best"))).toContain("1.79");
      expect(imperial(cells[1] as Element, "[data-g]")[0]).toBe("1.8\u202flb");
      expect(cells.map((td) => text(td.querySelector(".u-i .cv")))).toEqual(["(812 g each)", "(812 g each)"]);
    } finally {
      done();
    }
    const tiedPage = sitePages({ ...CATALOGUE, models, listing: models }).find(
      (p) => p.file === "bags/test-bag-20l.html",
    );
    const page = tiedPage?.page;
    if (page?.kind !== "bag") throw new Error("no bag page");
    const bag = mount(() => <BagPage {...page} />);
    try {
      expect(text(bag.root.querySelector(".gl-rank"))).toBe("Joint lightest backpack listed (812 g each)");
      expect(text(bag.root.querySelector(".gl-rank .u-i"))).toBe("(812 g each)");
    } finally {
      bag.done();
    }
    const unlisted = sitePages({
      ...CATALOGUE,
      models: [{ ...first, category: "sling" }, ...models.slice(1)],
      listing: models.slice(1),
    }).map((p) => p.page);
    expect(unlisted.find((page) => page.kind === "bag" && page.model.slug === first.slug)).toMatchObject({
      rank: undefined,
    });
    expect(unlisted.flatMap((p) => (p.kind === "bag" ? [p.rank?.decidingGrams ?? 0] : []))).toEqual([0, 0]);
    const plain = listing();
    try {
      expect(plain.root.querySelector(".gl-rank .u-i")).toBeNull();
      for (const span of plain.root.querySelectorAll("table td .u-i")) {
        expect(text(span)).not.toContain("each");
      }
    } finally {
      plain.done();
    }
  });

  it("works an imperial difference out from the grams when the makers' own figures give none or point the other way", () => {
    const maker = (pounds: number) => ({ pounds, asPrinted: null, converted: false });
    expect(formatWeightDifference(maker(1.76), maker(1.76), -5)).toBe("0.2\u202foz");
    expect(differenceFromGrams(maker(1.76), maker(1.76), -5)).toBe(true);
    expect(formatWeightDifference(maker(1.78), maker(1.77), -3)).toBe("0.1\u202foz");
    expect(differenceFromGrams(maker(1.78), maker(1.77), -3)).toBe(true);
    expect(formatWeightDifference(maker(2.6), maker(2.59), -5)).toBe("0.2\u202foz");
    expect(differenceFromGrams(maker(2.62), maker(2.54), 40)).toBe(false);
    expect(differenceFromGrams(maker(1.15), { pounds: 2.71, asPrinted: null, converted: true }, 710)).toBe(true);
  });

  const withOther = (slug: string, change: Partial<PublicModel["builds"][number]["otherBuilds"][number]>) => {
    const [first, ...rest] = CATALOGUE.models;
    if (!first) throw new Error("fixture model");
    const builds = first.builds.map((b) =>
      b.weightGrams !== 812
        ? b
        : { ...b, otherBuilds: b.otherBuilds.map((o) => (o.slug === slug ? { ...o, ...change } : o)) },
    );
    const models = [{ ...first, builds }, ...rest];
    return mount(() => (
      <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={{}} />
    ));
  };
  const line = (root: ParentNode, name: string) =>
    [...pane(root, 812).querySelectorAll(".gl-o")].find((p) => p.textContent?.includes(name));

  it("gives a same-weight line the maker's ounces with our pounds, as on the card", () => {
    const { root, done } = withOther("example-pack-30l-old", {
      converted: false,
      imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
    });
    try {
      const old = line(root, "nylon");
      expect(imperial(old as Element, WEIGHT)).toEqual(["28.6 oz (1.79 lb)"]);
      expect(old?.querySelector(".u-i")).toBeNull();
      expect(text(old)).toBe("Same weight as the nylon version (812 g)");
    } finally {
      done();
    }
    const apart = withOther("example-pack-30l-old", {
      converted: false,
      imperialWeight: { pounds: 1.79, asPrinted: "28.7 oz", converted: false },
    });
    try {
      const old = line(apart.root, "nylon");
      expect(imperial(old as Element, WEIGHT)).toEqual(["28.7 oz (1.79 lb)"]);
      expect(text(old?.querySelector(".u-i"))).toBe(", 812 g each");
    } finally {
      apart.done();
    }
  });

  it("puts About before an imperial difference worked out from the grams", () => {
    const { root, done } = withOther("example-pack-30l-heavy", {
      weightGrams: 815,
      differenceGrams: -3,
      imperialWeight: { pounds: 1.78, asPrinted: null, converted: false },
    });
    try {
      const heavy = line(root, "Heavy");
      expect(text(heavy?.querySelector(".u-i"))).toBe("About");
      expect(imperial(heavy as Element, WEIGHT)[0]).toBe("0.1\u202foz");
      expect(text(heavy)).toContain("lighter than Heavy");
    } finally {
      done();
    }
  });

  it("gives a same-weight line the grams in imperial when the two builds' pounds differ", () => {
    const { root, done } = withOther("example-pack-30l-old", {
      imperialWeight: { pounds: 1.8, asPrinted: null, converted: false },
    });
    try {
      const old = line(root, "nylon");
      expect(imperial(old as Element, WEIGHT)).toEqual(["1.8\u202flb"]);
      expect(text(old?.querySelector(".u-i"))).toBe(", 812 g each");
    } finally {
      done();
    }
    const plain = listing();
    try {
      expect(line(plain.root, "nylon")?.querySelector(".u-i")).toBeNull();
    } finally {
      plain.done();
    }
  });
});

describe("the difference between two builds", () => {
  const withBuild = (
    build: Partial<PublicModel["builds"][number]>,
    slug: string,
    change: Partial<PublicModel["builds"][number]["otherBuilds"][number]>,
  ) => {
    const [first, ...rest] = CATALOGUE.models;
    if (!first) throw new Error("fixture model");
    const builds = first.builds.map((b) =>
      b.weightGrams !== 812
        ? b
        : {
            ...b,
            ...build,
            otherBuilds: b.otherBuilds.map((o) => (o.slug === slug ? { ...o, ...change } : o)),
          },
    );
    const models = [{ ...first, builds }, ...rest];
    return mount(() => (
      <BackpacksPage fabric={FABRIC_PAGES[0]} models={models} references={CATALOGUE.references} drawings={{}} />
    ));
  };
  const line = (root: ParentNode, name: string) =>
    [...pane(root, 812).querySelectorAll(".gl-o")].find((p) => p.textContent?.includes(name));

  it("puts About before a metric difference when this build's grams are converted, though the other's are not", () => {
    const { root, done } = withBuild({ converted: { weight: true, dimensions: true } }, "example-pack-30l-old", {
      converted: false,
    });
    try {
      const heavy = line(root, "Heavy");
      expect(text(heavy?.querySelector(".u-m"))).toBe("About");
      expect(heavy?.querySelector(".u-i")).toBeNull();
      expect(text(line(root, "nylon"))).toMatch(/^About the same weight as the nylon version/);
    } finally {
      done();
    }
    const plain = withBuild({}, "example-pack-30l-old", { converted: false });
    try {
      expect(line(plain.root, "Heavy")?.querySelector(".u-m")).toBeNull();
      expect(text(line(plain.root, "nylon"))).toMatch(/^Same weight as the nylon version/);
    } finally {
      plain.done();
    }
  });

  it("gives a difference too small for a tenth of an ounce in grams, never 0.0 oz", () => {
    const maker = (pounds: number, asPrinted: string | null = null) => ({ pounds, asPrinted, converted: false });
    const ours = { pounds: 1.79, asPrinted: null, converted: true };
    expect(formatWeightDifference(maker(1.76), maker(1.76), -1)).toBe("1\u202fg");
    expect(formatWeightDifference(maker(1.79), ours, 1)).toBe("1\u202fg");
    expect(differenceInGrams(maker(1.76), maker(1.76), -1)).toBe(true);
    expect(formatWeightDifference(maker(1.79, "28.62 oz"), maker(1.79, "28.6 oz"), 2)).toBe("0.1\u202foz");
    expect(differenceFromGrams(maker(1.79, "28.62 oz"), maker(1.79, "28.6 oz"), 2)).toBe(true);
    expect(differenceInGrams(maker(1.79, "28.62 oz"), maker(1.79, "28.6 oz"), 2)).toBe(false);
    expect(formatWeightDifference(maker(1.79, "28.7 oz"), maker(1.79, "28.6 oz"), 2)).toBe("0.1\u202foz");
    expect(differenceFromGrams(maker(1.79, "28.7 oz"), maker(1.79, "28.6 oz"), 2)).toBe(false);
  });

  it("drops About from a difference shown in grams in imperial unless either build's grams are converted", () => {
    const change = {
      weightGrams: 813,
      differenceGrams: -1,
      imperialWeight: { pounds: 1.79, asPrinted: null, converted: false },
    };
    const exact = withBuild({}, "example-pack-30l-heavy", { ...change, converted: false });
    try {
      const heavy = line(exact.root, "Heavy");
      expect(imperial(heavy as Element, WEIGHT)[0]).toBe("1\u202fg");
      expect(heavy?.querySelector(".u-i, .u-m")).toBeNull();
      expect(text(heavy)).toMatch(/^1 g lighter than Heavy/);
    } finally {
      exact.done();
    }
    const converted = withBuild({}, "example-pack-30l-heavy", { ...change, converted: true });
    try {
      const heavy = line(converted.root, "Heavy");
      expect(heavy?.firstChild?.nodeType).toBe(Node.TEXT_NODE);
      expect(heavy?.firstChild?.textContent).toBe("About ");
      expect(heavy?.querySelector(".u-i")).toBeNull();
      expect(text(heavy)).toMatch(/^About 1 g lighter than Heavy/);
    } finally {
      converted.done();
    }
  });
});

describe("a weight range in imperial", () => {
  const spread = (range: readonly [number, number], pounds: ReadonlyArray<readonly [number, string]>) => {
    const model = CATALOGUE.models[0] as PublicModel;
    const example = model.builds[0] as PublicBuild;
    const builds = pounds.map(([grams, text], i) => ({
      ...example,
      slug: `test-${i}`,
      weightGrams: grams,
      imperialWeight: {
        pounds: Number.parseFloat(text) / (text.endsWith("oz") ? 16 : 1),
        converted: /\.\d0/.test(text),
        asPrinted: null,
      },
    }));
    const ends = poundsOf(modelSummary({ ...model, builds }).pounds);
    const { root, done } = mount(() => <WeightSpread grams={range} pounds={ends} />);
    try {
      return [text(root.querySelector(".u-m")), text(root.querySelector(".u-i"))];
    } finally {
      done();
    }
  };

  it("writes ends that read the same once", () => {
    expect(formatRange("1.76\u202flb", "1.76\u202flb")).toBe("1.76\u202flb");
    expect(
      spread(
        [800, 805],
        [
          [800, "1.76\u202flb"],
          [805, "1.76\u202flb"],
        ],
      ),
    ).toEqual(["800–805 g", "1.76 lb"]);
    expect(
      spread(
        [800, 816],
        [
          [800, "1.8\u202flb"],
          [816, "1.80\u202flb"],
        ],
      ),
    ).toEqual(["800–816 g", "1.8 lb"]);
  });

  it("runs from the lowest to the highest of the builds' own figures, whichever way they run against the grams", () => {
    expect(
      spread(
        [800, 805],
        [
          [800, "1.78\u202flb"],
          [805, "1.77\u202flb"],
        ],
      ),
    ).toEqual(["800–805 g", "1.77–1.78 lb"]);
    expect(
      spread(
        [340, 545],
        [
          [545, "1.2 lb"],
          [340, "12.0 oz"],
        ],
      ),
    ).toEqual(["340–545 g", "0.75–1.2 lb"]);
    expect(formatRange("12.0\u202foz", "1.2\u202flb")).toBe("12.0\u202foz – 1.2\u202flb");
    expect(
      spread(
        [800, 1234],
        [
          [800, "1.76\u202flb"],
          [1234, "2.7\u202flb"],
        ],
      ),
    ).toEqual(["800–1 234 g", "1.76–2.7 lb"]);
  });

  it("starts at the lower of two figures for the same grams, as the listing hero does for Matador and Db", () => {
    expect(
      spread(
        [520, 1480],
        [
          [520, "1.15 lb"],
          [520, "1.13 lb"],
          [777, "1.71 lb"],
          [1480, "3.28 lb"],
        ],
      ),
    ).toEqual(["520–1 480 g", "1.13–3.28 lb"]);
    expect(
      spread(
        [520, 520],
        [
          [520, "1.15\u202flb"],
          [520, "1.13\u202flb"],
        ],
      ),
    ).toEqual(["520 g", "1.13–1.15 lb"]);
  });

  it("writes equal maker and converted pound figures once across bags", () => {
    const [first, second] = CATALOGUE.models as [PublicModel, PublicModel];
    const models = [first, second].map((model, i) => ({
      ...model,
      builds: [
        {
          ...(model.builds[0] as PublicBuild),
          weightGrams: i === 0 ? 815 : 816,
          imperialWeight: { pounds: 1.8, asPrinted: null, converted: i === 1 },
        },
      ],
    }));
    const stats = listingStats(models);
    const { root, done } = mount(() => <WeightSpread grams={stats.weight} pounds={stats.pounds} />);
    try {
      expect(text(root.querySelector(".u-m"))).toBe("815–816 g");
      expect(text(root.querySelector(".u-i"))).toBe("1.8 lb");
    } finally {
      done();
    }
  });
});

describe("the drawing's size labels", () => {
  const DRAWING = {
    front: { src: "/drawings/expk/sketch/expk-sketch-front.svg", width: 300, height: 400 },
    side: { src: "/drawings/expk/sketch/expk-sketch-side.svg", width: 120, height: 400 },
  };
  const heights = (converted: [boolean, boolean]) => {
    const model = CATALOGUE.models[0] as PublicModel;
    const builds = model.builds.map((b, i) => ({
      ...b,
      dimensionsMm: { height: 457, width: 279, depth: 127 },
      dimensionsInches: { height: 18, width: 11, depth: 5, converted: false },
      converted: { weight: false, dimensions: converted[i] ?? false },
    }));
    const { root, done } = mount(() => (
      <BackpacksPage
        fabric={FABRIC_PAGES[0]}
        models={[{ ...model, builds }]}
        references={CATALOGUE.references}
        drawings={{ [model.slug]: DRAWING }}
      />
    ));
    try {
      return [...root.querySelectorAll(`#bag-${model.slug} .dim.dh [data-i$="in"]`)].map((el) => [
        text(el),
        el.getAttribute("data-i"),
      ]);
    } finally {
      done();
    }
  };

  it("keeps a label per build when the same millimetres read differently in centimetres", () => {
    expect(heights([false, true])).toEqual([
      ["46 cm", "18\u202fin"],
      ["45.7 cm", "18\u202fin"],
    ]);
    expect(heights([true, true])).toEqual([["46 cm", "18\u202fin"]]);
  });
});
