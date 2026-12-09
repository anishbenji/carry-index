import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { sitePages } from "../build/site.ts";
import { formatRange, WeightSpread } from "../src/measures.tsx";
import { BagPage, ListingPage } from "../src/pages.tsx";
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

/*
 * The owner's units rules (docs/units.md), one block per rule the pages enforce. Rule 3 (sort order) is pinned in
 * scripts-v29-pages.test.tsx, rule 5 (volume, laptop size and prices) in scripts-v29-pages.test.tsx and
 * scripts-units.test.ts, and rule 7 (the default) in scripts-prefs.test.ts and scripts-boot.test.ts. The chart's round
 * reference values (F-3) are applied by the chart branch (site audit row 0.18).
 */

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
    <ListingPage
      models={CATALOGUE.models}
      section={CATALOGUE.section}
      references={CATALOGUE.references}
      drawings={{}}
    />
  ));
const bagPage = (i: number) =>
  mount(() => <BagPage model={CATALOGUE.models[i] as PublicModel} drawing={undefined} {...FROM_CATALOGUE} />);
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();
/** The imperial text the scripts write into each matching span. */
const imperial = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map((el) => el.getAttribute("data-i"));
/** A build's pane on its card: the specs and the at-a-glance lines. */
const pane = (root: ParentNode, grams: number) =>
  [...root.querySelectorAll(".card .bp")].find((bp) =>
    bp.querySelector(`.specs [data-unit="g"][data-v="${grams}"]`),
  ) as HTMLElement;

describe("rule 1: the maker's own imperial figure is shown as printed", () => {
  it("shows the maker's ounces with our pounds on the card, and pounds alone in the tables", () => {
    const { root, done } = listing();
    try {
      // The light build's maker prints 28.6 oz: "27.4 oz (1.71 lb)" on the card, as the rounding table has it.
      expect(imperial(pane(root, 812), '.specs [data-unit="g"]')).toEqual(["28.6\u202foz (1.79\u202flb)"]);
      expect(imperial(pane(root, 812), '.gl-line [data-unit="g"]')).toEqual(["28.6\u202foz (1.79\u202flb)"]);
      const weight = root.querySelector('#table tr[data-model="example-pack-30l"] td[data-sort-max="1234"] .u-i');
      expect(text(weight)).toBe("●1.79 (best)–○2.7 lb (weakest)");
      expect(text(weight)).not.toContain("oz");
      // The heavy build's maker prints 2.7 lb, though 1234 g alone would read 2.72 lb.
      expect(imperial(pane(root, 1234), '.specs [data-unit="g"]')).toEqual(["2.7\u202flb"]);
    } finally {
      done();
    }
  });

  it("shows the maker's own inches as printed, not inches worked out from the centimetres", () => {
    const { root, done } = listing();
    try {
      // The light build's maker prints 18 × 11 × 5 in; 457 mm alone would read 18.0 in.
      expect(imperial(pane(root, 812), '.specs [data-unit="mm"]')).toEqual(["18\u202fin", "11\u202fin", "5\u202fin"]);
    } finally {
      done();
    }
  });

  it("writes the maker's figures into the page when the units switch to imperial", () => {
    const { root, done } = listing();
    try {
      applyUnits(document, "imperial");
      expect(text(pane(root, 812).querySelector('.specs [data-unit="g"]'))).toBe("28.6 oz (1.79 lb)");
      expect(text(pane(root, 812).querySelector('.specs [data-unit="mm"]'))).toBe("18 in");
      applyUnits(document, "metric");
      expect(text(pane(root, 812).querySelector('.specs [data-unit="g"]'))).toBe("812 g");
      // Converted from the maker's inches, so to the whole centimetre (rounding table).
      expect(text(pane(root, 812).querySelector('.specs [data-unit="mm"]'))).toBe("46 cm");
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
      expect(text(pane(root, 812).querySelector('.specs [data-unit="g"]'))).toBe("28.6 oz (1.79 lb)");
      expect(text(pane(root, 1234).querySelector('.specs [data-unit="g"]'))).toBe("2.7 lb");
      expect(text(pane(root, 812).querySelector('.specs [data-unit="mm"]'))).toBe("18 in");
      expect([...root.querySelectorAll(".claims")].map(text)).toEqual(points);
    } finally {
      applyUnits(document, "metric");
      done();
    }
  });

  it("shows the maker's pounds on a bag page's builds table", () => {
    const { root, done } = bagPage(0);
    try {
      expect(imperial(root, '.table-wrap [data-unit="g"]')).toEqual(["1.79\u202flb", "2.7\u202flb"]);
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

  // Codex r2 F4: the build tables mark a converted weight too, in the system where it is ours only.
  describe("in the build tables", () => {
    /** The catalogue with the 1234 g build's pounds converted from its maker's grams. */
    const oursInPounds = CATALOGUE.models.map((m) => ({
      ...m,
      builds: m.builds.map((b) =>
        b.weightGrams === 1234 ? { ...b, imperialWeight: { pounds: 2.72, asPrinted: null, converted: true } } : b,
      ),
    }));
    /** A table row's weight cell. */
    const weightCell = (row: Element | null | undefined) =>
      [...(row?.querySelectorAll("td") ?? [])].find((td) => td.querySelector('[data-unit="g"]'));

    it("marks grams converted from the maker's pounds in metric only, in the comparison table and on the bag page", () => {
      const { root, done } = listing();
      try {
        // The 950 g build's maker gives pounds only.
        const cell = weightCell(root.querySelector('#table tr[data-model="test-bag-20l"]'));
        expect(text(cell?.querySelector(".cv.u-m"))).toBe("converted");
        expect(cell?.querySelector(".cv.u-i")).toBeNull();
        // Sorting reads the grams, never the mark.
        expect(cell?.getAttribute("data-sort-value")).toBe("950");
        // The makers print both weights for the other builds: no mark.
        expect(root.querySelector('#table tr[data-model="example-pack-30l"] td[data-sort-max="1234"] .cv')).toBeNull();
      } finally {
        done();
      }
      // A one-build bag page has no Versions table (F-6), so its spec grid's Weight carries the mark.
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

    it("marks pounds converted from the maker's grams in imperial only, in the comparison table and on the bag page", () => {
      const { root, done } = mount(() => (
        <ListingPage
          models={oursInPounds}
          section={CATALOGUE.section}
          references={CATALOGUE.references}
          drawings={{}}
        />
      ));
      try {
        const cell = root.querySelector('#table tr[data-model="example-pack-30l"] td[data-sort-max="1234"]');
        expect(text(cell?.querySelector(".u-i .worst"))).toBe("○2.72 lb converted (weakest)");
        expect(text(cell?.querySelector(".u-i .worst .cv"))).toBe("converted");
        expect(cell?.querySelector(".u-m .cv")).toBeNull();
        expect(cell?.getAttribute("data-sort-max")).toBe("1234");
        expect(cell?.querySelector(".u-i .best .cv")).toBeNull();
      } finally {
        done();
      }
      const bag = mount(() => (
        <BagPage model={oursInPounds[0] as PublicModel} drawing={undefined} {...FROM_CATALOGUE} />
      ));
      try {
        const [light, heavy] = [...bag.root.querySelectorAll(".table-wrap tbody tr")].map(weightCell);
        expect(text(heavy?.querySelector(".cv.u-i"))).toBe("converted");
        expect(heavy?.querySelector(".cv.u-m")).toBeNull();
        expect(light?.querySelector(".cv")).toBeNull();
      } finally {
        bag.done();
      }
    });
  });

  it("marks the inches converted from the maker's centimetres in imperial only, and gives them to one decimal", () => {
    const { root, done } = listing();
    try {
      const heavy = pane(root, 1234);
      expect(imperial(heavy, '.specs [data-unit="mm"]')).toEqual(["19.7\u202fin", "11.8\u202fin", "7.9\u202fin"]);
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
      const spans = [...root.querySelectorAll('[data-unit="gpl"]')];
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
    // Pounds from a maker's ounces are ours: two decimals.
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
    // From the makers' own figures when both have them: 31 oz against 27.4 oz is 3.6 oz.
    expect(formatWeightDifference(maker(1.94, "31 oz"), maker(1.71, "27.4 oz"), 103)).toBe("3.6\u202foz");
    // 2.62 lb against 2.54 lb is 0.08 lb, 1.3 oz (40 g alone would read 1.4 oz).
    expect(formatWeightDifference(maker(2.62), maker(2.54), 40)).toBe("1.3\u202foz");
    // A pound or more: pounds to two decimals.
    expect(formatWeightDifference(maker(3.28), maker(2.2), 480)).toBe("1.08\u202flb");
    // Otherwise from the gram difference.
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
      // 2.7 lb is 43.2 oz, against 28.6 oz: 14.6 oz (422 g alone would read 14.9 oz). Codex r1 F1: the figures beside
      // the difference are the ones it is worked out from, the maker's 28.6 oz with our pounds, as on the card.
      expect(imperial(light, '.gl-o [data-unit="g"]').slice(0, 3)).toEqual([
        "14.6\u202foz",
        "28.6\u202foz (1.79\u202flb)",
        "2.7\u202flb",
      ]);
    } finally {
      done();
    }
  });

  it("shows both makers' ounces beside an imperial difference worked out from them, so it adds up on screen", () => {
    // ULA's Dragonfly builds: 27.4 oz (1.71 lb) and 31 oz (1.94 lb). 31 oz less 27.4 oz is 3.6 oz; the rounded
    // pounds alone (1.94 lb less 1.71 lb, 3.7 oz) would not add up.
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
      <ListingPage
        models={[{ ...first, builds }, ...rest]}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{}}
      />
    ));
    try {
      const heavy = [...pane(root, 812).querySelectorAll(".gl-o")].find((p) => p.textContent?.includes("Heavy"));
      expect(imperial(heavy as Element, '[data-unit="g"]')).toEqual([
        "3.6\u202foz",
        "27.4\u202foz (1.71\u202flb)",
        "31\u202foz (1.94\u202flb)",
      ]);
      applyUnits(document, "imperial");
      expect(text(heavy)).toBe("3.6 oz lighter than Heavy (27.4 oz (1.71 lb) against 31 oz (1.94 lb))");
      // The tables keep pounds alone (rounding table).
      const weight = root.querySelector('#table tr[data-model="example-pack-30l"] td[data-sort-max="1234"] .u-i');
      expect(text(weight)).toBe("●1.71 (best)–○2.7 lb (weakest)");
      expect(text(weight)).not.toContain("oz");
    } finally {
      done();
    }
  });
});

describe("rule 3: a verdict from the grams reads the same in both systems", () => {
  it("gives a joint rank the deciding metric figure in imperial when the tied builds' own pounds differ", () => {
    // Two listed builds of 812 g whose makers print different imperial figures (28.6 oz and 1.8 lb).
    const [first, second] = CATALOGUE.models;
    if (!first || !second) throw new Error("fixture models");
    const tiedSingle = {
      ...(second.builds[0] as PublicModel["builds"][number]),
      weightGrams: 812,
      imperialWeight: { pounds: 1.8, asPrinted: null, converted: false },
    };
    const models = [first, { ...second, builds: [tiedSingle] }];
    const { root, done } = mount(() => (
      <ListingPage models={models} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
    ));
    try {
      const rank = root.querySelector("#bag-test-bag-20l .gl-rank");
      expect(text(rank?.querySelector(".u-i"))).toBe("(812 g each)");
      expect(rank?.querySelector(".u-m")).toBeNull();
      // The table marks both builds best: in imperial each mark carries the grams too, beside 1.79 lb and 1.8 lb.
      const cells = [...root.querySelectorAll('table td[data-sort-value="812"]')];
      expect(cells.map((td) => td.querySelector(".best") !== null)).toEqual([true, true]);
      expect(text(cells[0]?.querySelector(".u-i .best"))).toContain("1.79");
      expect(imperial(cells[1] as Element, '[data-unit="g"]')[0]).toBe("1.8\u202flb");
      expect(cells.map((td) => text(td.querySelector(".u-i .cv")))).toEqual(["(812 g each)", "(812 g each)"]);
    } finally {
      done();
    }
    // The bag's own page says the same, from the listed builds' ties.
    const tiedPage = sitePages({ ...CATALOGUE, models, listing: models }).find(
      (p) => p.file === "bags/test-bag-20l.html",
    );
    const page = tiedPage?.page;
    if (page?.kind !== "bag") throw new Error("no bag page");
    const bag = mount(() => <BagPage {...page} />);
    try {
      expect(text(bag.root.querySelector(".gl-rank"))).toBe("Joint lightest bag listed (812 g each)");
      expect(text(bag.root.querySelector(".gl-rank .u-i"))).toBe("(812 g each)");
    } finally {
      bag.done();
    }
    // A build that is not listed is not ranked, so it ties with none.
    const unlisted = sitePages({ ...CATALOGUE, models, listing: models.slice(1) }).map((p) => p.page);
    expect(unlisted.flatMap((p) => (p.kind === "bag" ? [p.rank?.decidingGrams ?? 0] : []))).toEqual([0, 0]);
    // No tie, or a tie whose pounds agree, adds nothing.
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
    // 800 g against 805 g, both printed 1.76 lb: the printed figures give no difference ("0.0 oz lighter").
    expect(formatWeightDifference(maker(1.76), maker(1.76), -5)).toBe("0.2\u202foz");
    expect(differenceFromGrams(maker(1.76), maker(1.76), -5)).toBe(true);
    // 1.78 lb against 1.77 lb, but 3 g lighter by the grams: the printed figures say heavier.
    expect(formatWeightDifference(maker(1.78), maker(1.77), -3)).toBe("0.1\u202foz");
    expect(differenceFromGrams(maker(1.78), maker(1.77), -3)).toBe(true);
    expect(formatWeightDifference(maker(2.6), maker(2.59), -5)).toBe("0.2\u202foz");
    // When they agree with the grams, the makers' own figures; when either is ours, the grams.
    expect(differenceFromGrams(maker(2.62), maker(2.54), 40)).toBe(false);
    expect(differenceFromGrams(maker(1.15), { pounds: 2.71, asPrinted: null, converted: true }, 710)).toBe(true);
  });

  /** The listing with the 812 g build's comparison against `slug` changed by `change`. */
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
      <ListingPage models={models} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
    ));
  };
  const line = (root: ParentNode, name: string) =>
    [...pane(root, 812).querySelectorAll(".gl-o")].find((p) => p.textContent?.includes(name));

  // Codex r2 F3: a same-weight line reads the other build's weight as its card does, the maker's ounces kept.
  it("gives a same-weight line the maker's ounces with our pounds, as on the card", () => {
    // As ULA's two Dragonfly builds: both 28.6 oz here (both 27.4 oz on file), the same grams.
    const { root, done } = withOther("example-pack-30l-old", {
      converted: false,
      imperialWeight: { pounds: 1.79, asPrinted: "28.6 oz", converted: false },
    });
    try {
      const old = line(root, "nylon");
      expect(imperial(old as Element, '[data-unit="g"]')).toEqual(["28.6 oz (1.79 lb)"]);
      // The same figure as this build's own card: no deciding grams needed.
      expect(old?.querySelector(".u-i")).toBeNull();
      expect(text(old)).toBe("Same weight as the nylon version (812 g)");
    } finally {
      done();
    }
    // Ounces that differ under the same pounds (28.7 oz against this build's 28.6 oz) get the deciding grams.
    const apart = withOther("example-pack-30l-old", {
      converted: false,
      imperialWeight: { pounds: 1.79, asPrinted: "28.7 oz", converted: false },
    });
    try {
      const old = line(apart.root, "nylon");
      expect(imperial(old as Element, '[data-unit="g"]')).toEqual(["28.7 oz (1.79 lb)"]);
      expect(text(old?.querySelector(".u-i"))).toBe(", 812 g each");
    } finally {
      apart.done();
    }
  });

  it("puts About before an imperial difference worked out from the grams", () => {
    // 28.6 oz against 1.78 lb (28.48 oz) says heavier; the grams, 812 g against 815 g, say lighter.
    const { root, done } = withOther("example-pack-30l-heavy", {
      weightGrams: 815,
      differenceGrams: -3,
      imperialWeight: { pounds: 1.78, asPrinted: null, converted: false },
    });
    try {
      const heavy = line(root, "Heavy");
      expect(text(heavy?.querySelector(".u-i"))).toBe("About");
      expect(imperial(heavy as Element, '[data-unit="g"]')[0]).toBe("0.1\u202foz");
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
      expect(imperial(old as Element, '[data-unit="g"]')).toEqual(["1.8\u202flb"]);
      expect(text(old?.querySelector(".u-i"))).toBe(", 812 g each");
    } finally {
      done();
    }
    // When the pounds agree, nothing is added.
    const plain = listing();
    try {
      expect(line(plain.root, "nylon")?.querySelector(".u-i")).toBeNull();
    } finally {
      plain.done();
    }
  });
});

// settle-r1 F3 and F12: "About" follows the figures on screen, and no difference reads "0.0 oz".
describe("the difference between two builds", () => {
  /** The listing with the 812 g build changed by `build` and its comparison against `slug` by `change`. */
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
      <ListingPage models={models} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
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
      // 28.6 oz against 2.7 lb: the makers' own figures give the imperial difference, so only metric says About.
      expect(text(heavy?.querySelector(".u-m"))).toBe("About");
      expect(heavy?.querySelector(".u-i")).toBeNull();
      expect(text(line(root, "nylon"))).toMatch(/^About the same weight as the nylon version/);
    } finally {
      done();
    }
    // Neither build converted: no About in metric.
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
    // 1 g is 0.04 oz: "1 g" in imperial too.
    expect(formatWeightDifference(maker(1.76), maker(1.76), -1)).toBe("1\u202fg");
    expect(formatWeightDifference(maker(1.79), ours, 1)).toBe("1\u202fg");
    expect(differenceInGrams(maker(1.76), maker(1.76), -1)).toBe(true);
    // Printed figures 0.02 oz apart round to 0.0 oz: the grams decide, 2 g is 0.1 oz.
    expect(formatWeightDifference(maker(1.79, "28.62 oz"), maker(1.79, "28.6 oz"), 2)).toBe("0.1\u202foz");
    expect(differenceFromGrams(maker(1.79, "28.62 oz"), maker(1.79, "28.6 oz"), 2)).toBe(true);
    expect(differenceInGrams(maker(1.79, "28.62 oz"), maker(1.79, "28.6 oz"), 2)).toBe(false);
    // A printed difference of a tenth of an ounce still stands.
    expect(formatWeightDifference(maker(1.79, "28.7 oz"), maker(1.79, "28.6 oz"), 2)).toBe("0.1\u202foz");
    expect(differenceFromGrams(maker(1.79, "28.7 oz"), maker(1.79, "28.6 oz"), 2)).toBe(false);
  });

  it("drops About from a difference shown in grams in imperial unless either build's grams are converted", () => {
    // 812 g against 813 g; 28.6 oz against 1.79 lb (28.64 oz) is 0.04 oz, under a tenth.
    const change = {
      weightGrams: 813,
      differenceGrams: -1,
      imperialWeight: { pounds: 1.79, asPrinted: null, converted: false },
    };
    const exact = withBuild({}, "example-pack-30l-heavy", { ...change, converted: false });
    try {
      const heavy = line(exact.root, "Heavy");
      expect(imperial(heavy as Element, '[data-unit="g"]')[0]).toBe("1\u202fg");
      expect(heavy?.querySelector(".u-i, .u-m")).toBeNull();
      expect(text(heavy)).toMatch(/^1 g lighter than Heavy/);
    } finally {
      exact.done();
    }
    const converted = withBuild({}, "example-pack-30l-heavy", { ...change, converted: true });
    try {
      const heavy = line(converted.root, "Heavy");
      // "About" in both systems: plain text, not a copy per system.
      expect(heavy?.firstChild?.nodeType).toBe(Node.TEXT_NODE);
      expect(heavy?.firstChild?.textContent).toBe("About ");
      expect(heavy?.querySelector(".u-i")).toBeNull();
      expect(text(heavy)).toMatch(/^About 1 g lighter than Heavy/);
    } finally {
      converted.done();
    }
  });
});

// settle-r1 F8: a weight range never reads "1.76–1.76 lb" or runs high to low. Codex r1 F6: its imperial ends are the
// lowest and highest of the builds' own figures, so every figure the tables show falls inside it.
describe("a weight range in imperial", () => {
  /** A range over builds of these grams and imperial figures (a build with none is converted, as the export does). */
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
    // A maker's 1.8 lb and our 1.80 lb are the same weight: one figure, never "1.8–1.80 lb".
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
    // The lighter build printed 1.78 lb, the heavier 1.77 lb: both figures fall inside the range, low to high.
    expect(
      spread(
        [800, 805],
        [
          [800, "1.78\u202flb"],
          [805, "1.77\u202flb"],
        ],
      ),
    ).toEqual(["800–805 g", "1.77–1.78 lb"]);
    // Ounces against pounds compare by weight, not by the number: 12.0 oz is under 1.2 lb.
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
    // Matador prints 18 oz (1.13 lb) and Db 1.15 lb, both 520 g; Aer prints 3.28 lb for the heaviest, 1 480 g.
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
    // One weight in grams whose builds print different pounds is a range in imperial, one weight in metric.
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

// settle-r1 F4: one drawing label only when every build reads the same, as shown, in both unit systems.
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
      <ListingPage
        models={[{ ...model, builds }]}
        section={CATALOGUE.section}
        references={CATALOGUE.references}
        drawings={{ [model.slug]: DRAWING }}
      />
    ));
    try {
      return [...root.querySelectorAll(`#bag-${model.slug} .dim.dh [data-unit="mm"]`)].map((el) => [
        text(el),
        el.getAttribute("data-i"),
      ]);
    } finally {
      done();
    }
  };

  it("keeps a label per build when the same millimetres read differently in centimetres", () => {
    // 457 mm measured is 45.7 cm; converted from the maker's inches it is rounded to 46 cm. The heavy build is
    // measured, the light one converted; the card lists the light build first.
    expect(heights([false, true])).toEqual([
      ["46 cm", "18\u202fin"],
      ["45.7 cm", "18\u202fin"],
    ]);
    expect(heights([true, true])).toEqual([["46 cm", "18\u202fin"]]);
  });
});
