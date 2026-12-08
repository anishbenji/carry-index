/**
 * The cards' build switch rules, written at build time for as many builds as the largest model on the listing, or on
 * any bag page, has (`maxBuilds`), up to every build a model may have: the schema allows a model up to `MAX_BUILDS` builds
 * (`publicCatalogueSchema`, `builds: …max(20)`; a test reads the schema to keep the two equal). Rules for panes no card
 * has would only be parsed and matched (each a `:has()`) before the page's first paint (#52). A card marks each build's price, maker link, dimension labels or rules and pane with `data-bp` (1 first);
 * the first build shows by default, and the checked radio (`.bsw input[value="<n>"]`) shows build n instead, through
 * `:has()`.
 * The build appends these rules to the listing's and the bag pages' stylesheets (`listingStylesheet`, `bagStylesheet`),
 * so they are inlined and hashed with them.
 */

export const MAX_BUILDS = 20;

/**
 * The element kinds that carry `data-bp`, and how each one displays when its build is chosen. A drawing's height rule
 * (`.dh`, a span) keeps its flex layout: `.dh[data-bp]` outranks `span[data-bp]`. A width or depth rule (`.dw`) needs
 * no rule of its own: a flex item, it shows as a block whatever its display.
 */
const PARTS = [
  { selector: ".buy", display: "flex" },
  { selector: ".bp", display: "block" },
  { selector: "span", display: "inline" },
  { selector: ".dh", display: "flex" },
] as const;

/** The most builds any of `models` has: the panes its cards number (`cardBuilds` in `src/Card.tsx`), at least 1. */
export function maxBuilds(models: readonly { builds: readonly unknown[] }[]): number {
  return Math.max(1, ...models.map((model) => model.builds.length));
}

export function buildSwitchCss(max: number = MAX_BUILDS): string {
  const hide = `.card [data-bp]:not([data-bp="1"]),\n.card:has(.bsw input:not([value="1"]):checked) [data-bp="1"] {\n  display: none;\n}`;
  // With one build at most there is no switch, and a rule with no selector would be invalid.
  const shows =
    max < 2
      ? []
      : PARTS.map((part) => {
          const selectors = [];
          for (let n = 2; n <= max; n++) {
            selectors.push(`.card:has(.bsw input[value="${n}"]:checked) ${part.selector}[data-bp="${n}"]`);
          }
          return `${selectors.join(",\n")} {\n  display: ${part.display};\n}`;
        });
  // When a browser lacks `:has()`, the hiding selector above is dropped so every build shows; keep at most one
  // absolutely positioned height rule visible so rotated labels never overlap (35 r19 Claude, P3).
  const noHas = `@supports not selector(:has(*)) {\n  .dh[data-bp] ~ .dh[data-bp] {\n    display: none;\n  }\n}`;
  return `${[hide, ...shows, noHas].join("\n")}\n`;
}

export interface ListingHeightCounts {
  /** Number of rows in the comparison table (every listed build). */
  tableRows: number;
  /** Number of makers in `#about`'s Makers list. */
  makers: number;
  /** Number of bags linked in `#about`'s reviewed-bags list. */
  reviewedBags: number;
  /** Whether the `#map` lede uses the longer single-packable sentence (1 extra wrapped line). */
  singlePackable: boolean;
}

/**
 * Custom properties for `listing.css`'s `contain-intrinsic-block-size` rules, emitted at build time so adding bags or
 * makers keeps the reserved heights in step without inline styles (CSP forbids `'unsafe-inline'`).
 */
export function listingHeightsCss(counts: Readonly<ListingHeightCounts>): string {
  const vars = [
    `--map-lede:${counts.singlePackable ? 1 : 0}`,
    `--table-rows:${counts.tableRows}`,
    `--about-makers:${counts.makers}`,
    `--about-makers-2:${Math.ceil(counts.makers / 2)}`,
    `--about-bags-xs:${Math.ceil(counts.reviewedBags / 2)}`,
    `--about-bags-sm:${Math.ceil(counts.reviewedBags / 3)}`,
    `--about-bags-md:${Math.ceil(counts.reviewedBags / 6)}`,
    `--about-bags-lg:${Math.ceil(counts.reviewedBags / 7)}`,
  ];
  return `:root{${vars.join(";")}}`;
}

/**
 * The listing's stylesheet as inlined: the processed `src/listing.css`, the build switch rules for up to `builds`
 * builds (the listing's `maxBuilds`; every build a model may have when not given), the drawings' base alignment rules
 * (`baseAlignCss` in `build/drawings.ts`), when given, and, when the listing has a chart, its line slots' angles
 * (`chartSlotCss` in `src/chart.ts`) and reserved-height counts (`listingHeightsCss`).
 */
export function listingStylesheet(
  css: string,
  drawingRules = "",
  chartCss = "",
  builds = MAX_BUILDS,
  heightsCss = "",
): string {
  return `${css}\n${buildSwitchCss(builds)}${drawingRules}${chartCss === "" ? "" : `${chartCss}\n`}${heightsCss === "" ? "" : `${heightsCss}\n`}`;
}

/**
 * The bag pages' stylesheet as inlined: the processed `src/bag.css`, the build switch rules for up to `builds` builds
 * (the `maxBuilds` of every model with a page) and the drawings' base alignment rules, when given.
 */
export function bagStylesheet(css: string, drawingRules = "", builds = MAX_BUILDS): string {
  return `${css}\n${buildSwitchCss(builds)}${drawingRules}`;
}
