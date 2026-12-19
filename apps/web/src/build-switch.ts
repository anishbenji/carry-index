import type { PublicBuild, PublicModel } from "@cj/schema";
/**
 * Each bag page gets one switch rule per version. Listings use the largest version count on the page.
 * The schema caps that count at MAX_BUILDS. Each rule costs a :has() match before first paint.
 * A card marks the versions each part belongs to with data-bp. The first version shows by default.
 * The build appends these rules to the listing's and the bag pages' stylesheets (`listingStylesheet`, `bagStylesheet`),
 * so they are inlined and hashed with them.
 */

export const MAX_BUILDS = 20;

/** The most builds any of `models` has: the panes its cards number (`cardBuilds` in `src/Card.tsx`), at least 1. */
export function maxBuilds(models: readonly { builds: readonly unknown[] }[]): number {
  return Math.max(1, ...models.map((model) => model.builds.length));
}

export function buildSwitchCss(max: number = MAX_BUILDS, switchReferences = false): string {
  if (max < 2) return "";
  const hide = Array.from({ length: max }, (_, i) => {
    const n = i + 1;
    return n === 1
      ? `.card:not(:has(.bsw input:not([value="1"]):checked)) [data-bp]:not([data-bp~="1"])`
      : `.card:has(.bsw input[value="${n}"]:checked) [data-bp]:not([data-bp~="${n}"])`;
  }).join(",");
  // When a browser lacks `:has()`, every build shows; keep at most one absolutely positioned height rule visible so
  // rotated labels never overlap (35 r19 Claude, P3).
  const noHas = `@supports not selector(:has(*)){.dh[data-bp] ~ .dh[data-bp]{display:none;}}`;
  // The reference list sits outside the bag card. Keep the card selectors shared with the listing.
  const refs = switchReferences ? `,${hide.replaceAll(".card:", "body:")}` : "";
  return `@supports selector(:has(*)){${hide}${refs}{display:none;}}${noHas}`;
}

/** The Versions table and the switch share display order. A real choice unchecks the noscript radio. */
export function initialVersionCss(model: PublicModel): string {
  if (model.builds.length < 2 || !hasScopedClaims(model)) return "";
  const initial = "body:has(.vinit:checked)";
  const panes = model.builds.map((_, i) => {
    const row =
      i === 0
        ? ":not(:has(.builds-sec tr:not(:first-child):target))"
        : `:has(.builds-sec tr:nth-child(${i + 1}):target)`;
    return `${initial}${row}`;
  });
  const hide = panes.map((selector, i) => `${selector} [data-bp]:not([data-bp~="${i + 1}"])`);
  const pills = panes.map((selector, i) => `${selector} .bsw label:has(input[value="${i + 1}"])`);
  return `${hide.join(",")}{display:none}${pills.join(",")}{background:var(--in);border-color:var(--in);color:var(--s)}`;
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
export function bagStylesheet(css: string, builds = MAX_BUILDS, switchReferences = false): string {
  return `${css}\n${buildSwitchCss(builds, switchReferences)}`;
}

export function hasScopedClaims(model: PublicModel) {
  return Object.values(model.claims).some((lines) => lines.some((line) => line.appliesTo));
}

/** The switch uses one-based positions in display order. Unmarked elements are shared. */
export function paneList(builds: readonly PublicBuild[], visible: (build: PublicBuild, index: number) => boolean) {
  const panes = builds.flatMap((build, i) => (visible(build, i) ? [i + 1] : []));
  return panes.length === builds.length ? undefined : panes.join(" ");
}

export function applies(line: { appliesTo?: string[] | undefined }, build: PublicBuild) {
  return !line.appliesTo || line.appliesTo.includes(build.slug);
}

export function hasScopedSources(model: PublicModel) {
  if (!hasScopedClaims(model)) return false;
  const lines = [...Object.values(model.claims).flat(), ...model.makerSays];
  const shared = new Set(
    lines
      .filter((line) => !line.appliesTo || line.appliesTo.length === model.builds.length)
      .flatMap((line) => line.sources.map((source) => source.url)),
  );
  return lines.some((line) => line.sources.some((source) => !shared.has(source.url)));
}
