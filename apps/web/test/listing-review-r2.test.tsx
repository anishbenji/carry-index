import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PublicBuild, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { render } from "@solidjs/web";
import { describe, expect, it } from "vitest";
import { buildSwitchCss, listingHeightsCss, listingStylesheet, MAX_BUILDS, maxBuilds } from "../src/build-switch.ts";
import { ListingPage } from "../src/pages.tsx";
import { CATALOGUE } from "./fixtures.ts";

/** apps/web: Vitest runs from the package folder (happy-dom gives `import.meta.url` no file path). */
const APP = process.cwd();

/** Review round 2 on the listing content slice: unverified figures, chart shapes, `:has()` fallback, six builds. */

function mount(view: () => JSX.Element): { root: HTMLElement; done: () => void } {
  const root = document.createElement("div");
  document.body.append(root);
  const dispose = render(view, root);
  return {
    root,
    done: () => {
      dispose();
      root.remove();
    },
  };
}

const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, " ").trim();

function withModels<T>(models: readonly PublicModel[], run: (root: HTMLElement) => T): T {
  const { root, done } = mount(() => (
    <ListingPage models={models} section={CATALOGUE.section} references={CATALOGUE.references} drawings={{}} />
  ));
  try {
    return run(root);
  } finally {
    done();
  }
}

const [MULTI, SINGLE] = CATALOGUE.models as [PublicModel, PublicModel];
const SINGLE_BUILD = SINGLE.builds[0] as PublicBuild;

describe("a figure with no source is marked unverified (P2)", () => {
  // The same bag, but no check covers its weight, price or size.
  const unchecked: PublicModel = {
    ...SINGLE,
    builds: [{ ...SINGLE_BUILD, weightSource: null, priceSource: null, dimensionsSource: null }],
  };

  it("marks the weight, size and price in words on the card and in the table", () => {
    withModels([MULTI, unchecked], (root) => {
      const card = root.querySelector("#bag-test-bag-20l");
      const dd = (label: string) =>
        [...(card?.querySelectorAll(".specs > div") ?? [])]
          .find((d) => text(d.querySelector("dt")) === label)
          ?.querySelector("dd");
      expect(text(dd("Weight"))).toBe("950 g unverified converted from the maker’s pounds");
      expect(text(dd("H × W × D"))).toBe("42 cm × 28 cm × 15 cm unverified");
      expect(text(card?.querySelector(".buy"))).toBe("$150.50 unverified View on second.example.org");
      expect(text(card?.querySelector(".gl-line"))).toBe("20.5 L · 950 g unverified · 46.3 g/L · $150.50 unverified");
      // No Source row without a price source.
      expect(card?.querySelector(".specs .wide")).toBeNull();
      const row = root.querySelector('#table tr[data-build="test-bag-20l"]');
      // Its grams are converted from the maker's pounds, so the table marks them converted too (units rule 2).
      expect(text(row?.children[3])).toBe("950 g converted unverified");
      expect(text(row?.children[5])).toBe("●$150.50 unverified (best)");
      for (const note of root.querySelectorAll(".unv")) expect(note.textContent).toBe("unverified");
    });
  });

  it("marks nothing where every shown figure has its source", () => {
    withModels([MULTI], (root) => {
      expect(root.querySelector("#bag-example-pack-30l .unv, #table .unv")).toBeNull();
    });
  });

  it("marks a weight whose source is missing even when the dimensions have one", () => {
    const weightOnly: PublicModel = {
      ...SINGLE,
      builds: [{ ...SINGLE_BUILD, dimensionsSource: SINGLE_BUILD.priceSource }],
    };
    withModels([weightOnly], (root) => {
      expect(
        [...root.querySelectorAll("#bag-test-bag-20l .specs .unv")].map((n) =>
          text(n.closest("div")?.querySelector("dt")),
        ),
      ).toEqual(["Weight"]);
    });
  });
});

describe("the opening and laptop size carry their own source (r19, P2)", () => {
  const specDd = (root: HTMLElement, cardId: string, label: string) =>
    [...(root.querySelector(cardId)?.querySelectorAll(".specs > div") ?? [])]
      .find((d) => text(d.querySelector("dt")) === label)
      ?.querySelector("dd");

  it("links each to the page it was read from, named with what it sources and when it was checked", () => {
    const sourced: PublicModel = {
      ...SINGLE,
      builds: [
        {
          ...SINGLE_BUILD,
          opening: "Top-loading",
          laptopInches: 14,
          openingSource: { name: "Opening Page", url: "https://second.example.org/opening", checked: "2026-11-16" },
          laptopSource: { name: "Laptop Page", url: "https://second.example.org/laptop", checked: "2026-11-17" },
        },
      ],
    };
    withModels([sourced], (root) => {
      const opening = specDd(root, "#bag-test-bag-20l", "Opening");
      expect(text(opening)).toBe("Top-loading per Opening Page");
      const openingLink = opening?.querySelector("a.ext");
      expect(openingLink?.getAttribute("href")).toBe("https://second.example.org/opening");
      expect(openingLink?.getAttribute("aria-label")).toBe(
        "Opening Page: opening source for the Test Bag 20L, checked 16 Nov 2026",
      );
      const laptop = specDd(root, "#bag-test-bag-20l", "Laptop");
      expect(text(laptop)).toBe("14\u2033 per Laptop Page");
      const laptopLink = laptop?.querySelector("a.ext");
      expect(laptopLink?.getAttribute("href")).toBe("https://second.example.org/laptop");
      expect(laptopLink?.getAttribute("aria-label")).toBe(
        "Laptop Page: laptop size source for the Test Bag 20L, checked 17 Nov 2026",
      );
      expect(opening?.querySelector(".unv")).toBeNull();
      expect(laptop?.querySelector(".unv")).toBeNull();
      const row = root.querySelector('#table tr[data-build="test-bag-20l"]');
      expect(text(row?.children[8])).toBe("14\u2033");
      expect(text(row?.children[9])).toBe("Top-loading");
    });
  });

  it("marks each unverified on the card and in the table when no check covers it", () => {
    const unsourced: PublicModel = {
      ...SINGLE,
      builds: [
        {
          ...SINGLE_BUILD,
          weightSource: SINGLE_BUILD.priceSource,
          dimensionsSource: SINGLE_BUILD.priceSource,
          opening: "Top-loading",
          laptopInches: 14,
          openingSource: null,
          laptopSource: null,
        },
      ],
    };
    withModels([unsourced], (root) => {
      expect(text(specDd(root, "#bag-test-bag-20l", "Opening"))).toBe("Top-loading unverified");
      expect(text(specDd(root, "#bag-test-bag-20l", "Laptop"))).toBe("14\u2033 unverified");
      expect(specDd(root, "#bag-test-bag-20l", "Opening")?.querySelector("a")).toBeNull();
      const row = root.querySelector('#table tr[data-build="test-bag-20l"]');
      expect(text(row?.children[8])).toBe("14\u2033 unverified");
      expect(text(row?.children[9])).toBe("Top-loading unverified");
    });
  });
});

describe("the chart tells the build classes apart by shape as well as colour (P2)", () => {
  const packable: PublicModel = { ...SINGLE, slug: "pack-flat", name: "Pack Flat", buildClass: "packable" };

  it("draws structured builds as filled circles, ultralight as squares and packable as rings, as the legend does", () => {
    withModels([MULTI, SINGLE, packable], (root) => {
      const marks = [...root.querySelectorAll("#map svg .dot")].map((m) => [
        m.tagName.toLowerCase(),
        m.getAttribute("class"),
      ]);
      expect(marks.filter(([, c]) => c?.includes("c-ultralight")).map(([t]) => t)).toEqual(["rect", "rect"]);
      expect(marks.filter(([, c]) => c?.includes("c-structured")).map(([t]) => t)).toEqual(["circle"]);
      expect(marks.filter(([, c]) => c?.includes("c-packable")).map(([t]) => t)).toEqual(["circle"]);
      // A square is drawn on its dot's centre with the dot's size, so labels keep clear of it as of a dot.
      for (const sq of root.querySelectorAll("#map svg rect.dot")) {
        expect(sq.getAttribute("width")).toBe(sq.getAttribute("height"));
      }
      expect([...root.querySelectorAll("#map .legend .lg")].map((s) => s.className)).toEqual([
        "lg c-structured",
        "lg c-ultralight",
        "lg c-packable",
      ]);
    });
  });

  it("styles the legend's swatches with the same cues: a square for ultralight, a ring for packable", () => {
    const css = readFileSync(resolve(APP, "src/listing.css"), "utf8");
    expect(css).toMatch(/\.lg\.c-ultralight::before \{[^}]*border-radius: 0;/);
    expect(css).toMatch(/\.lg\.c-packable::before \{[^}]*border: 3px solid var\(--packable\);/);
    expect(css).toMatch(/\.chart \.c-packable \{[^}]*fill: var\(--sheet\);[^}]*stroke: var\(--packable\);/);
  });
});

describe("without :has(), every build and view shows (P3)", () => {
  // The listing's sheet imports the bag pages', so both carry these rules.
  const css = readFileSync(resolve(APP, "src/bag.css"), "utf8");
  /** The text of each `@supports <condition> { … }` block, by its condition. */
  const supportsBlocks = (source: string) => {
    const out: { condition: string; body: string }[] = [];
    for (const m of source.matchAll(/@supports ([^{]+)\{/g)) {
      let depth = 1;
      let i = (m.index ?? 0) + m[0].length;
      const start = i;
      for (; i < source.length && depth > 0; i++) depth += source[i] === "{" ? 1 : source[i] === "}" ? -1 : 0;
      out.push({ condition: m[1]?.trim() ?? "", body: source.slice(start, i - 1) });
    }
    return out;
  };
  const outside = (source: string) =>
    supportsBlocks(source).reduce((rest, block) => rest.replace(block.body, ""), source);

  it("hides the back and ¾ views only where :has() works, and the dead switches where it does not", () => {
    const blocks = supportsBlocks(css);
    const has = blocks.find((b) => b.condition === "selector(:has(*))");
    const hasNot = blocks.find((b) => b.condition === "not selector(:has(*))");
    expect(has?.body).toMatch(/\.v-bi \{\s*display: none;\s*\}/);
    expect(outside(css)).not.toMatch(/\.v-bi \{\s*display: none;/);
    expect(hasNot?.body).toMatch(/\.bsw,\s*\.vsw \{\s*display: none;\s*\}/);
  });
});

describe("the build switch handles as many builds as the schema allows (P3)", () => {
  const six: PublicModel = {
    ...MULTI,
    slug: "six-pack",
    name: "Six Pack",
    builds: Array.from({ length: 6 }, (_, i) => ({
      ...(MULTI.builds[0] as PublicBuild),
      slug: `six-pack-${i + 1}`,
      name: `Six Pack ${i + 1}`,
      weightGrams: 900 + i * 10,
    })),
  };

  it("takes its maximum from the schema's limit on a model's builds", () => {
    const schema = readFileSync(resolve(APP, "../../packages/schema/src/public.ts"), "utf8");
    const max = /builds: z\.array\(publicBuild\)\.min\(1\)\.max\((\d+)\)/.exec(schema)?.[1];
    expect(Number(max)).toBe(MAX_BUILDS);
  });

  it("gives every pane of a six-build card a rule that shows it when its build is chosen", () => {
    withModels([six], (root) => {
      const card = root.querySelector("#bag-six-pack");
      expect([...(card?.querySelectorAll<HTMLInputElement>(".bsw input") ?? [])].map((r) => r.value)).toEqual([
        "1",
        "2",
        "3",
        "4",
        "5",
        "6",
      ]);
      const css = buildSwitchCss();
      for (const el of card?.querySelectorAll("[data-bp]") ?? []) {
        const n = el.getAttribute("data-bp");
        if (n === "1") continue;
        const shown = `.card:has(.bsw input[value="${n}"]:checked) ${el.tagName === "SPAN" ? "span" : `.${el.classList[0]}`}[data-bp="${n}"]`;
        expect(css, shown).toContain(shown);
      }
    });
  });

  it("writes rules up to the maximum and adds them to the listing stylesheet", () => {
    const css = buildSwitchCss();
    expect(css).toContain(`.card:has(.bsw input[value="${MAX_BUILDS}"]:checked) .bp[data-bp="${MAX_BUILDS}"]`);
    expect(css).not.toContain(`[value="${MAX_BUILDS + 1}"]`);
    expect(css).toMatch(
      /\.card \[data-bp\]:not\(\[data-bp="1"\]\),\s*\.card:has\(\.bsw input:not\(\[value="1"\]\):checked\) \[data-bp="1"\] \{\s*display: none;\s*\}/,
    );
    expect(listingStylesheet(".a{}")).toBe(`.a{}\n${css}`);
    // The build writes them only as far as the listing's largest model goes (#52), and with one build, none at all.
    expect(maxBuilds([{ builds: [1] }, { builds: [1, 2, 3] }, { builds: [1, 2] }])).toBe(3);
    expect(maxBuilds([])).toBe(1);
    const three = buildSwitchCss(3);
    expect(three).toContain('.card:has(.bsw input[value="3"]:checked) .dh[data-bp="3"]');
    expect(three).not.toContain('[value="4"]');
    expect(three.match(/:has\(/g)).toHaveLength(2 + 2 * 4);
    expect(listingStylesheet(".a{}", "", "", 3)).toBe(`.a{}\n${three}`);
    const one = buildSwitchCss(1);
    expect(one).not.toMatch(/input\[value="\d+"\]/);
    expect(one).not.toMatch(/(^|\n)\s*\{/);
    // The hand-written sheet no longer carries its own copy of the switch rules.
    for (const sheet of ["src/bag.css", "src/listing.css"]) {
      expect(readFileSync(resolve(APP, sheet), "utf8")).not.toMatch(/input\[value="2"\]/);
    }
    const heights = listingHeightsCss({ tableRows: 26, makers: 9, reviewedBags: 14, singlePackable: false });
    expect(heights).toBe(
      ":root{--map-lede:0;--table-rows:26;--about-makers:9;--about-makers-2:5;--about-bags-xs:7;--about-bags-sm:5;--about-bags-md:3;--about-bags-lg:2}",
    );
    expect(listingStylesheet(".a{}", "", "", 3, heights)).toBe(`.a{}\n${three}${heights}\n`);
  });
});
