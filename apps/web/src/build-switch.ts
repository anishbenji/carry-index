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

/** The most builds any of `models` has: the panes its cards number (`cardBuilds` in `src/Card.tsx`), at least 1. */
export function maxBuilds(models: readonly { builds: readonly unknown[] }[]): number {
  return Math.max(1, ...models.map((model) => model.builds.length));
}

export function buildSwitchCss(max: number = MAX_BUILDS): string {
  if (max < 2) return "";
  const hide = Array.from({ length: max }, (_, i) => {
    const n = i + 1;
    return n === 1
      ? '.card:not(:has(.bsw input:not([value="1"]):checked)) [data-bp]:not([data-bp~="1"])'
      : `.card:has(.bsw input[value="${n}"]:checked) [data-bp]:not([data-bp~="${n}"])`;
  }).join(",");
  // When a browser lacks `:has()`, every build shows; keep at most one absolutely positioned height rule visible so
  // rotated labels never overlap (35 r19 Claude, P3).
  const noHas = `@supports not selector(:has(*)){.dh[data-bp] ~ .dh[data-bp]{display:none;}}`;
  return `@supports selector(:has(*)){${hide}{display:none;}}${noHas}`;
}

/**
 * The listing's stylesheet as inlined: the processed `src/listing.css`, the build switch rules for up to `builds`
 * builds (the listing's `maxBuilds`; every build a model may have when not given), the drawings' scale and geometry rules
 * (`listingGeometryCss` in `build/drawings.ts`), when given, and, when the listing has a chart, its line slots' angles
 * (`chartSlotCss` in `src/chart.ts`).
 */
export function listingStylesheet(css: string, drawingRules = "", chartCss = "", builds = MAX_BUILDS): string {
  return `${css}\n${buildSwitchCss(builds)}${drawingRules}${chartCss === "" ? "" : `${chartCss}\n`}`;
}

/**
 * The bag pages' shared stylesheet as inlined: the processed `src/bag.css` and the build switch rules for up to `builds`
 * builds (the number of versions on this page). Each page's own rules follow it (`assembleSite`).
 */
export function bagStylesheet(css: string, builds = MAX_BUILDS): string {
  return `${css}\n${buildSwitchCss(builds)}`;
}
