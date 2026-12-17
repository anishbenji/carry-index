import type { PublicCatalogue, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import { ArchivedCopy, BagCard, Card, cardHrefs, ExtLink, Unverified } from "./Card.tsx";
import { comparisonRow, PriceFigures, RateFigures, WeightFigures } from "./ComparisonFigures.tsx";
import { ListingControls, PrefsControls } from "./Controls.tsx";
import { openingFact } from "./card-facts.ts";
import { CHART_SIZE, chartLayout, chartName } from "./chart.ts";
import { comparisonExtrema } from "./comparison-marks.ts";
import {
  ABOUT_PATH,
  COMPARE_FABRICS_PATH,
  FABRICS_PATH,
  fabricPath,
  GLOSSARY_PATH,
  JOURNAL_PATH,
  LEARN_PATH,
  SOURCES_PATH,
} from "./content-routes.ts";
import { TYPE_SECTIONS, typePath } from "./directory.ts";
import type { DrawingScales } from "./drawing-scale.ts";
import { bagPxPerMm, drawingScales, listingSet } from "./drawing-scale.ts";
import type { DrawingSet } from "./drawings.ts";
import { fabricGrid } from "./fabric-grid.ts";

import { fabricGrade, formatCapacity, formatFabric, formatRange } from "./format.ts";
import {
  BUILD_CLASSES,
  bagReferences,
  CLASS_NAMES,
  cardKeys,
  classRanges,
  FAMILIES,
  formatLaptop,
  formatPrice,
  formatPriceRange,
  groupReferences,
  makerLine,
  referenceName,
  singleCurrency,
  usedBy,
} from "./listing-view.ts";
import { Litres, PerLitre, PerLitreRange, VolumeSpread, Weight, WeightSpread } from "./measures.tsx";
import { CONTACT_ALIAS } from "./notes.tsx";

export { FAMILIES } from "./listing-view.ts";

import { BAGS_PATH, bagPath, HOME_PATH, LISTING_PATH, UHMWPE_PATH, versionId } from "./routes.ts";
import { SkipTarget } from "./SkipTarget.tsx";
import { compareSortValues, distinctOptions } from "./scripts/sort-filter.ts";
import { formatPounds } from "./scripts/units.ts";
import type { BagRank } from "./view.ts";
import { listingRanks, listingStats, modelSummary, modelsByLightest, poundsOf, valuesOf, versionName } from "./view.ts";

/**
 * The public pages of the static-first build (ADR-0015, spike PR 8), laid out as the approved v29 mock: a drawing
 * sheet with a top nav, a hero, the fabric families, the weight-against-volume chart, spec-sheet cards, the
 * comparison table and the references. Rendered once at build time, with no hydration keys and no client script.
 * Every value shown comes from a `Bag` or its model's slug, name and maker: the public surface. Measurements carry
 * `data-unit` and the imperial text in `data-i`. The text defaults to metric.
 */

const NAV = [
  { label: "Bags", href: BAGS_PATH },
  { label: "Learn", href: LEARN_PATH },
  { label: "Journal", href: JOURNAL_PATH },
  { label: "About", href: ABOUT_PATH },
] as const;

/** The menu's links: Journal only once there is a post, as the page doesn't exist before. */
const navLinks = (journal: boolean | undefined) => NAV.filter(({ href }) => journal || href !== JOURNAL_PATH);

/**
 * The footer's links: the menu's, with Slings after Bags while there is a sling to show. The header has no room for
 * it: a fifth link wraps a tablet's header (744 px) onto a second row.
 */
const footerLinks = (journal: boolean | undefined, slings: boolean | undefined) =>
  navLinks(journal).flatMap((item) =>
    slings && item.href === BAGS_PATH ? [item, { label: "Slings", href: typePath(TYPE_SECTIONS.sling) }] : [item],
  );

const BAG_SECTION_PATHS = new Set(Object.values(TYPE_SECTIONS).map(({ id }) => `/${id}`));

/** The page itself is marked "page". A deeper page marks its parent section "true". */
export function navCurrent(current: string | undefined, href: string): "page" | "true" | undefined {
  if (current === href) return "page";
  if (current === undefined) return undefined;
  if (current === FABRICS_PATH || current === GLOSSARY_PATH || current.startsWith(`${FABRICS_PATH}/`)) {
    return href === LEARN_PATH ? "true" : undefined;
  }
  if (current.startsWith(`${JOURNAL_PATH}/`)) return href === JOURNAL_PATH ? "true" : undefined;
  if (current === SOURCES_PATH) return href === ABOUT_PATH ? "true" : undefined;
  if (
    current === LISTING_PATH ||
    current.startsWith(`${BAGS_PATH}/`) ||
    current.startsWith("/backpacks/") ||
    BAG_SECTION_PATHS.has(current)
  )
    return href === BAGS_PATH ? "true" : undefined;
  return undefined;
}

function SiteFooter(props: { journal: boolean | undefined; slings: boolean | undefined }) {
  return (
    <footer class="site-footer">
      <nav aria-label="Footer">
        <For each={footerLinks(props.journal, props.slings)}>{(item) => <a href={item.href}>{item.label}</a>}</For>
        <a href={SOURCES_PATH}>Sources</a>
      </nav>
      <p>
        Units: <span class="foot-m">litres, grams</span>
        <span class="foot-i">litres, pounds</span>
      </p>
      <p>Information comes from makers’ published specs, public reviews and my own opinions.</p>
      <p>
        Catalogue data: <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
      </p>
    </footer>
  );
}

export function SiteLayout(props: {
  current?: string | undefined;
  units?: boolean;
  home?: boolean;
  /** Whether the site has a journal post. */
  journal?: boolean;
  /** Whether `/bags` has slings to show. */
  slings?: boolean;
  /** "page": the page places its own `SkipTarget` (after its own repeated navigation); else it opens <main>. */
  skipTarget?: "start" | "page";
  children: JSX.Element;
}) {
  return (
    <div class="sheet">
      <div class="inner">
        {/* The first thing Tab reaches, shown only while it has focus (WCAG 2.4.1). */}
        <a class="skip" href="#main">
          Skip to content
        </a>
        <header class="site">
          <nav class="topnav" aria-label="Site">
            <a class="wordmark" href={HOME_PATH} aria-current={navCurrent(props.current, HOME_PATH)}>
              Carry Journal
            </a>
            <For each={navLinks(props.journal)}>
              {(item) => (
                <a href={item.href} aria-current={navCurrent(props.current, item.href)}>
                  {item.label}
                </a>
              )}
            </For>
          </nav>
          <PrefsControls units={props.units === true} />
        </header>
        <main class={props.home ? "home" : undefined}>
          <Show when={props.skipTarget !== "page"}>
            <SkipTarget />
          </Show>
          {props.children}
        </main>
        <SiteFooter journal={props.journal} slings={props.slings} />
      </div>
    </div>
  );
}

/** A build's fabric as the listing names it: its listed styles ("ULTRA 400X"), else its fabric class ("UHMWPE"). */
const buildFabric = (build: PublicModel["builds"][number]): string => fabricGrade(build) || formatFabric(build.fabric);

export function Chart(props: {
  preset?: import("./routes.ts").TypeGroup["chart"] | undefined;
  models: readonly PublicModel[];
  backpacks?: boolean;
  uhmwpe?: boolean | undefined;
}) {
  const { geometry: g, dots, bars, labels } = chartLayout(props.models, props.preset);
  const { width, left, right, top, bottom } = CHART_SIZE;
  const { height } = g;
  const leaders = labels.flatMap(({ model, leader }) => (leader ? [{ ...leader, model }] : []));
  const multiVersion = new Set(props.models.filter((m) => m.builds.length > 1).map((m) => m.slug));
  const plotW = width - right - left;
  const plotH = height - bottom - top;
  const yGridM = g.yTicks.map((t) => `M${left} ${t.at}h${plotW}`).join("");
  const yGridI = g.yTicksLb.map((t) => `M${left} ${t.at}h${plotW}`).join("");
  const xGrid = g.xTicks.map((t) => `M${t.at} ${top}v${plotH}`).join("");
  const caption = "Volume and weight of each bag’s lightest version";
  const chart = (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-labelledby="chartT chartD"
      class={props.uhmwpe ? "chart bc uc" : props.backpacks ? "chart bc" : "chart"}
      width={width}
      height={height}
    >
      <title id="chartT">Weight against volume</title>
      <desc id="chartD">
        One mark per point, volume across and weight up, its shape and colour by kind of pack as the legend below shows
        (structured a filled dot, ultralight a square, packable a ring), with lines of equal grams per litre. Versions
        of one model share a mark where their volume and weight match.{" "}
        {labels.length ? "The comparison table has one row per bag." : `See the table “${caption}”.`} Each bag’s page
        lists its versions.
      </desc>
      <path class="grid u-m" d={yGridM} />
      <path class="grid u-i" d={yGridI} />
      <path class="grid" d={xGrid} />
      <g text-anchor="end" transform={`translate(${left - 8})`}>
        <For each={g.yTicks}>
          {(t) => (
            <text class="tick u-m" y={t.at + 4}>
              {t.label}
            </text>
          )}
        </For>
        <For each={g.yTicksLb}>
          {(t) => (
            <text class="tick u-i" y={t.at + 4}>
              {t.label}
            </text>
          )}
        </For>
      </g>
      <g text-anchor="middle" transform={`translate(0 ${height - bottom + 18})`}>
        <For each={g.xTicks}>
          {(t) => (
            <text class="tick" x={t.at}>
              {t.label}
            </text>
          )}
        </For>
      </g>
      {/* The plot box, for the density lines. A line's clip is set on its translated group, so the box is given
          relative to the origin. */}
      <clipPath id="chartPlot">
        <rect x={g.plotClip.x} y={g.plotClip.y} width={g.plotClip.width} height={g.plotClip.height} />
      </clipPath>
      {/* Each line slot is one long line from the data origin, rotated by the stylesheet to its angle in the unit
          showing (`chartSlotCss`) and clipped to the plot, with a label for each unit that has a line there. */}
      <For each={g.slots}>
        {(s) => (
          <g class={`${s.className} s${s.index}${s.metric ? "" : " no-m"}${s.imperial ? "" : " no-i"}`}>
            <g transform={`translate(${g.origin.x} ${g.origin.y})`} clip-path="url(#chartPlot)">
              <line class="ray" x2={g.rayLength} />
            </g>
            <Show when={s.metric}>
              {(r) => (
                <text
                  class="ray-l u-m"
                  x={r().lx}
                  y={r().ly}
                  text-anchor={r().anchor === "start" ? undefined : r().anchor}
                >
                  {r().label}
                </text>
              )}
            </Show>
            <Show when={s.imperial}>
              {(r) => (
                <text
                  class="ray-l u-i"
                  x={r().lx}
                  y={r().ly}
                  text-anchor={r().anchor === "start" ? undefined : r().anchor}
                >
                  {r().label}
                </text>
              )}
            </Show>
          </g>
        )}
      </For>
      {/* The left and bottom axes; the top and right edges are the last grid lines (v29 has no frame). */}
      <line class="ax" x1={left} y1={top} x2={left} y2={height - bottom} />
      <line class="ax" x1={left} y1={height - bottom} x2={width - right} y2={height - bottom} />
      <For each={bars}>
        {(b) => (
          <rect
            class={`vbar c-${b.c}`}
            x={b.x}
            y={b.y}
            width={b.width}
            height={b.height}
            rx={b.rx}
            data-m={props.backpacks ? b.model : undefined}
            data-v={props.backpacks ? b.v : undefined}
          />
        )}
      </For>
      <For each={leaders}>
        {(l) => <line class="leader" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} data-m={l.model} />}
      </For>
      {/* Class by shape as well as colour (WCAG 1.4.1): structured a filled dot, ultralight a square on the same
          centre and size, packable a ring; a model's other builds take the smaller size (`dot-2`). */}
      <For each={dots}>
        {(d) => {
          const className = `${d.r >= 6 ? "dot" : "dot dot-2"} c-${d.c}`;
          const corner = (at: number) => Math.round((at - d.r) * 10) / 10;
          const version = props.backpacks && multiVersion.has(d.model) ? d.v : undefined;
          return d.c === "ultralight" ? (
            <rect
              class={className}
              x={corner(d.x)}
              y={corner(d.y)}
              width={2 * d.r}
              height={2 * d.r}
              data-m={d.model}
              data-v={version}
            />
          ) : (
            <circle class={className} cx={d.x} cy={d.y} r={d.r} data-m={d.model} data-v={version} />
          );
        }}
      </For>
      <For each={labels}>
        {(label) => (
          <text
            class="lbl"
            x={label.x}
            y={label.y}
            text-anchor={label.anchor === "start" ? undefined : label.anchor}
            data-m={label.model}
          >
            {label.text}
          </text>
        )}
      </For>
    </svg>
  );
  return (
    <>
      <section
        class="chart-wrap"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the chart on narrow screens even without JavaScript.
        tabindex="0"
        aria-label={
          props.backpacks && !props.uhmwpe && !props.preset
            ? "Weight against volume chart for all backpacks"
            : "Weight against volume chart"
        }
      >
        {chart}
      </section>
      <Show when={!labels.length}>
        <table class="chart-table">
          <caption>{caption}</caption>
          <thead>
            <tr>
              <th scope="col">Bag</th>
              <th scope="col">Volume</th>
              <th scope="col">Weight</th>
            </tr>
          </thead>
          <tbody>
            <For each={props.models}>
              {(model) => {
                const build = modelSummary(model).versions[0];
                return (
                  <tr>
                    <th scope="row">{chartName(model)}</th>
                    <td>
                      <Litres l={build.capacityLitres} />
                    </td>
                    <td>
                      <Weight g={build.weightGrams} imperial={formatPounds(build.imperialWeight)} />
                      <ConvertedWeight build={build} />
                    </td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </Show>
    </>
  );
}

/**
 * Units rule 2 in a table: a weight we worked out is marked converted, in the unit system that shows it only (the cards
 * name the maker's unit). Beside the figure, so sorting, which reads the cell's `data-sort-value`, is unaffected.
 */
const ConvertedWeight = (props: { build: PublicModel["builds"][number] }) => (
  <>
    <Show when={props.build.converted.weight}>
      <span class="cv u-m"> converted</span>
    </Show>
    <Show when={props.build.imperialWeight.converted}>
      <span class="cv u-i"> converted</span>
    </Show>
  </>
);

/**
 * A comparison table column's header. A sortable one ships its sort button in the HTML, `hidden`, with the same words
 * as plain text beside it at the same size. The controls script reveals the button, so a page without scripts, or whose
 * controls script never loads, shows the text and offers no dead button (as does a failed island load, which hides the
 * button again). A click on a revealed button before the island loads is replayed once it mounts (`controls-dom.ts`).
 * `content` is called once per copy.
 */
function SortHead(props: {
  sortKey?: string | undefined;
  sorted?: boolean;
  label?: string;
  imperialLabel?: string;
  inverse?: boolean;
  sticky?: boolean;
  num?: boolean;
  content: () => JSX.Element;
}) {
  const cls = [props.sticky && "sticky", props.num && "num"].filter(Boolean).join(" ") || undefined;
  return (
    <th
      scope="col"
      class={cls}
      data-sort-key={props.sortKey}
      aria-sort={props.sorted ? "ascending" : undefined}
      data-sort-label={props.label}
      data-sort-imperial-label={props.imperialLabel}
      data-sort-imperial={props.inverse ? "inverse" : undefined}
    >
      <Show when={props.sortKey} fallback={props.content()}>
        <button type="button" class="sort-btn" data-controls="listing" hidden>
          {props.content()}
          <span class="sort-ind" aria-hidden="true" />
        </button>
        <span class="sort-txt">
          {props.content()}
          <span class="sort-ind" aria-hidden="true" />
        </span>
      </Show>
    </th>
  );
}

/** The comparison table's caption: the region around the table is named by it. */
const TABLE_CAPTION_ID = "table-cap";

function sortRange<T extends number | string>(range: readonly [T, T] | null) {
  return {
    "data-sort-value": range?.[0] ?? "",
    "data-sort-max": range && range[0] !== range[1] ? range[1] : undefined,
  };
}

function laptopRange(figures: readonly { value: number | null }[]): [number, number] | null {
  const sizes = figures.flatMap(({ value }) => value ?? []);
  return sizes.length ? [Math.min(...sizes), Math.max(...sizes)] : null;
}

function ComparisonTable(props: { models: readonly PublicModel[]; caption: string; backpacks?: boolean }) {
  const rows = props.models.map((model) => ({ model, figures: comparisonRow(modelSummary(model)) }));
  const stats = comparisonExtrema(rows.map(({ figures }) => figures));
  const currencies = [...new Set(rows.flatMap(({ figures: [, , prices] }) => prices.map(([, currency]) => currency)))];
  // A deciding-grams note can appear under a filter only for a gram weight shared by two builds with different pounds.
  const poundsByGrams = new Map<number, number>();
  const possibleTies = new Set<number>();
  for (const {
    figures: [weights],
  } of rows) {
    for (const [grams, pounds] of weights) {
      const seen = poundsByGrams.get(grams);
      if (seen === undefined) poundsByGrams.set(grams, pounds);
      else if (seen !== pounds) possibleTies.add(grams);
    }
  }
  return (
    <table data-sortable="">
      <caption id={TABLE_CAPTION_ID} class="sr-only">
        {props.caption}
      </caption>
      <thead>
        <tr>
          <SortHead sortKey="name" sticky content={() => "Model"} />
          <SortHead sortKey="fabric" content={() => "Fabric"} />
          <SortHead sortKey="capacity" num content={() => "Volume"} />
          {/* The table is built lightest first. */}
          <SortHead sortKey="weight" sorted num content={() => "Weight"} />
          <SortHead
            sortKey="gpl"
            label="Grams per litre"
            imperialLabel="Litres per pound"
            inverse
            num
            content={() => (
              <>
                <span class="u-m">g/L</span>
                <span class="u-i">L/lb</span>
              </>
            )}
          />
          {/* Amounts in different currencies do not compare, so Price sorts only when they share one. */}
          <SortHead sortKey={stats.price ? "price" : undefined} num content={() => "Price"} />
          <SortHead sortKey="maker" content={() => "Maker"} />
          <SortHead sortKey="class" content={() => "Class"} />
          <SortHead sortKey="laptop" num content={() => "Laptop"} />
          <SortHead sortKey="opening" content={() => "Opening"} />
        </tr>
      </thead>
      <tbody>
        <For each={rows}>
          {({ model, figures }) => {
            const [weights, rate, prices] = figures;
            const s = modelSummary(model);
            const keys = cardKeys(model);
            const maker = makerLine(model);
            const labels = s.openings.map(({ value, versions }) => {
              const facts = versions.map(openingFact);
              return {
                value,
                unverified: value !== null && facts.some((fact) => !fact.sources.length && !fact.ours),
                ours: facts.some((fact) => fact.ours),
              };
            });
            const openings = labels.flatMap(({ value }) => value ?? []).sort((a, b) => compareSortValues(a, b, "asc"));
            const firstOpening = openings[0];
            const plainOpening =
              labels.length === 1 && firstOpening !== undefined && !labels[0]?.unverified && !labels[0]?.ours;
            const openingKeys =
              firstOpening === undefined ? null : ([firstOpening, openings.at(-1) ?? firstOpening] as const);
            const compact = props.backpacks === true;
            const compareData = JSON.stringify([
              weights.map(([grams, pounds]) => (possibleTies.has(grams) ? [grams, pounds] : [grams])),
              rate[0] === rate[1] ? [rate[0]] : rate,
              prices.map(([amount, currency]) => {
                const idx = currencies.indexOf(currency);
                return idx === 0 ? [amount] : [amount, idx];
              }),
            ]);
            const capText =
              keys.capacity[0] === keys.capacity[1]
                ? formatCapacity(keys.capacity[0])
                : formatRange(formatCapacity(keys.capacity[0]), formatCapacity(keys.capacity[1]));
            return (
              <tr
                data-model={model.slug}
                data-c={compareData}
                data-maker={compact ? undefined : keys.maker}
                data-collab={compact ? undefined : keys.collab}
                data-class={compact ? undefined : keys.buildClass}
              >
                <th scope="row" class="sticky" data-sort-value={s.count > 1 ? model.name : undefined}>
                  <a href={bagPath(model.slug)}>{model.name}</a>
                  <Show when={s.count > 1}>
                    <span class="version-count"> {s.count} versions</span>
                  </Show>
                </th>
                <td>{keys.fabricSort}</td>
                <td class="num" {...(compact ? {} : sortRange(keys.capacity))}>
                  {compact ? capText : <VolumeSpread range={keys.capacity} />}
                </td>
                <td class="num" {...(compact ? {} : sortRange(keys.weight))}>
                  <WeightFigures weights={weights} global={stats} possibleTies={possibleTies} />
                </td>
                <td class="num" {...(compact ? {} : sortRange(keys.gramsPerLitre))}>
                  <RateFigures range={rate} global={stats.rate} />
                </td>
                <td class="num price-cell" {...sortRange(keys.price)}>
                  <PriceFigures prices={prices} priced={s.priced} count={s.count} global={stats.price} />
                </td>
                <td data-sort-value={keys.maker === maker ? undefined : keys.maker}>{maker}</td>
                <td>{CLASS_NAMES[model.buildClass]}</td>
                <td class="num" {...(compact ? {} : sortRange(laptopRange(s.laptops)))}>
                  <For each={s.laptops}>
                    {({ value, versions }, i) => (
                      <>
                        {i() === 0 ? "" : " / "}
                        {value === null ? "–" : formatLaptop(value)}
                        <Unverified when={value !== null && versions.some((v) => v.laptopSource === null)} />
                      </>
                    )}
                  </For>
                </td>
                <td {...(plainOpening ? {} : sortRange(openingKeys))}>
                  <For each={labels}>
                    {({ value, unverified, ours }, i) => (
                      <>
                        {i() === 0 ? "" : " / "}
                        {value ?? "–"}
                        <Unverified when={unverified} />
                        <Show when={ours}>
                          <span class="sub"> our assessment</span>
                        </Show>
                      </>
                    )}
                  </For>
                </td>
              </tr>
            );
          }}
        </For>
      </tbody>
    </table>
  );
}

export function ComparisonKey(props: { priced: boolean }) {
  return (
    <p class="lede">
      In the Weight
      <span data-mark-price-key>
        {props.priced ? ", " : " and "}
        <span class="u-m">g/L</span>
        <span class="u-i">L/lb</span>
        <span>{props.priced ? " and Price" : ""}</span>
      </span>{" "}
      columns, ● marks the best figure and ○ the weakest.
    </p>
  );
}

/** Keeps the scroll region named and the live sort announcement outside its scroll bounds. */
export function Comparison(props: Parameters<typeof ComparisonTable>[0]) {
  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the comparison table even without JavaScript. */}
      <section class="table-scroll" tabindex="0" aria-labelledby={TABLE_CAPTION_ID}>
        <ComparisonTable {...props} />
      </section>
      <p class="sr-only" role="status" data-table-status />
    </>
  );
}

/** The opening of the fabric section (`#fabric`) on both UHMWPE listings. */
export function UhmwpeIntro() {
  return (
    <>
      <p class="kicker">The material</p>
      <h2 class="display" id="fabricH">
        Three UHMWPE fabric families
      </h2>
      <p class="lede">
        The ULTRA grades used in these packs have a woven face of UHMWPE and high-tenacity polyester over a waterproof
        PET film. X and TX styles add a cross-ply. See the{" "}
        <a href={`${fabricPath("uhmwpe")}#fibre`}>UHMWPE fibre figures</a>,{" "}
        <a href={fabricPath("graflyte")}>ALUULA Graflyte</a>,{" "}
        <a href={`${fabricPath("uhmwpe")}#house`}>ALPAKA Axodyne</a> and <a href={FABRICS_PATH}>fabric construction</a>,
        and <a href={COMPARE_FABRICS_PATH}>compare ULTRA and Graflyte with X-Pac, ECOPAK, DCF and nylon</a>.
      </p>
    </>
  );
}

/** The listed packable builds, with their models. */
const packables = (models: readonly PublicModel[]) =>
  models.filter((m) => m.buildClass === "packable").flatMap((m) => modelSummary(m).versions.map(() => m));

/** How many packable builds are listed. */
export const packableBuilds = (models: readonly PublicModel[]): number => packables(models).length;

/** The chart lede's subject for the packable class: the one build by name ("The one packable backpack, Matador × Carryology’s EDX,"). */
export function packableLabel(models: readonly PublicModel[]): string {
  const all = packables(models);
  const [only] = all;
  return all.length === 1 && only
    ? `The one packable backpack, ${makerLine(only)}’s ${only.name},`
    : "Packable backpacks";
}

/**
 * The chart lede's sentence for one build class's grams-per-litre range, in the current units' copy. `one` is a
 * single build ("sits at"); several builds "sit at" one figure or "run" a spread. `tail` is a sentence that follows.
 */
export function ClassRange(props: {
  label: string;
  range: readonly [number, number] | undefined;
  tail?: string;
  one?: boolean;
}) {
  return (
    <Show when={props.range}>
      {(range) => (
        <>
          {" "}
          {props.label} {range()[0] === range()[1] ? (props.one ? "sits at " : "sit at ") : "run "}
          <PerLitreRange range={range()} sep=" to " />.{props.tail ?? ""}
        </>
      )}
    </Show>
  );
}

/** The listing's sections the jump nav links to, in page order. */
const SECTIONS = [
  { label: "Chart", href: "#map" },
  { label: "Specs, drawings and reviews", href: "#packs" },
  { label: "Comparison table", href: "#table" },
  { label: "References", href: "#about" },
] as const;

export function ListingPage(props: {
  models: readonly PublicModel[];
  section: PublicCatalogue["section"];
  references: PublicCatalogue["references"];
  drawings: Readonly<Record<string, DrawingSet>>;
  drawingScales?: DrawingScales | undefined;
}) {
  const models = modelsByLightest(props.models);
  const scales = props.drawingScales ?? drawingScales(models, props.drawings);
  const section = props.section;
  // A section that lists no builds still builds: the hero says so, and nothing below it is worked out from an empty
  // set (ranges, chart geometry), so every bag page builds as usual.
  if (models.length === 0) {
    return (
      <header class="hero">
        <h1 class="display">UHMWPE backpacks</h1>
        <p class="thin">My running list of EDC and travel packs in Challenge ULTRA and ALUULA Graflyte.</p>
        <p class="lede empty">No backpacks are listed in this section yet.</p>
      </header>
    );
  }
  const stats = listingStats(models);
  const ranks = listingRanks(props.models);
  const keys = models.map(cardKeys);
  const currency = singleCurrency(models);
  const classes = BUILD_CLASSES.filter((c) => models.some((m) => m.buildClass === c));
  const ranges = classRanges(models);
  const uhmwpeFamilies = FAMILIES.filter((f) => f.fabric === "uhmwpe");
  const fabrics = fabricGrid(uhmwpeFamilies.length);
  return (
    <>
      <header class="hero">
        <h1 class="display">UHMWPE backpacks</h1>
        <p class="thin">My running list of EDC and travel packs in Challenge ULTRA and ALUULA Graflyte.</p>
        <p class="hero-facts">
          <span class="chip">
            <VolumeSpread range={stats.capacity} />
          </span>
          <span class="chip">
            <WeightSpread grams={stats.weight} pounds={stats.pounds} />
          </span>
          <For each={section.priceRanges}>{(range) => <span class="chip">{formatPriceRange(range)}</span>}</For>
        </p>
        <nav class="jump" aria-label="Jump to a section or backpack">
          {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
          <ul class="jump-sections" role="list">
            <For each={SECTIONS}>
              {(section) => (
                <li>
                  <a href={section.href}>{section.label}</a>
                </li>
              )}
            </For>
          </ul>
          {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
          <ul role="list">
            <For each={models}>
              {(model) => (
                <li>
                  <a href={`#bag-${model.slug}`}>{model.name}</a>
                </li>
              )}
            </For>
          </ul>
        </nav>
      </header>

      <section id="fabric" class="fabric-strip" aria-labelledby="fabricH">
        <UhmwpeIntro />
        {/* Shows the finished introduction while the grid is still arriving (listing.css). */}
        <span hidden />
        <div class={fabrics.grid}>
          <For each={uhmwpeFamilies}>
            {(f, i) => {
              const used = usedBy(models, f.styles, f.families);
              return (
                <div class={fabrics.card(i())}>
                  <h3>
                    <a class="fab-link" href={f.href}>
                      {f.name}
                    </a>
                  </h3>
                  <p>{f.text}</p>
                  <Show when={used !== ""}>
                    <p class="used">Used by: {used}</p>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </section>

      <section id="map" aria-labelledby="mapH">
        <p class="kicker">Where each pack sits</p>
        <h2 class="display" id="mapH">
          Weight against volume
        </h2>
        <p class="lede">
          <ClassRange label="Ultralight packs" range={ranges.ultralight} />
          <ClassRange
            label="Structured packs"
            range={ranges.structured}
            tail=" Frames, padding and heavier zips add weight."
          />
          <ClassRange label={packableLabel(models)} range={ranges.packable} one={packableBuilds(models) === 1} />
        </p>
        <Chart models={models} />
        <p class="legend">
          <For each={classes}>{(c) => <span class={`lg c-${c}`}>{CLASS_NAMES[c]}</span>}</For>
        </p>
      </section>

      <section id="packs" aria-labelledby="packsH">
        <p class="kicker">The packs</p>
        <h2 class="display" id="packsH">
          Specs, drawings and reviews
        </h2>
        <p class="lede">
          The front and side drawings share one height scale across all cards; read the dimension labels for width and
          depth.
        </p>
        <ListingControls
          {...distinctOptions(keys)}
          price={currency !== null}
          gramsPerLitre
          classes={classes.map((c) => ({ value: c, label: CLASS_NAMES[c] }))}
        />
        {/* role="list": Safari drops the list role from a list styled with list-style: none (G4). */}
        {/* biome-ignore lint/a11y/noRedundantRoles: the role is not redundant in Safari, see above. */}
        <ol class="cards" role="list" data-list="builds">
          <For each={models}>
            {(model) => (
              <Card
                model={model}
                drawing={listingSet(model, props.drawings[model.slug])}
                pxPerMm={bagPxPerMm(scales, model)}
                rank={ranks.get(model.slug)}
              />
            )}
          </For>
        </ol>
      </section>

      <section id="table" aria-labelledby="tableH">
        <p class="kicker">Every bag</p>
        <h2 class="display" id="tableH">
          Full comparison table
        </h2>
        <ComparisonKey priced={currency !== null} />
        <p class="lede range-note">
          Weights and prices cover UHMWPE versions only. The lightest version is not always the cheapest.
        </p>
        {/* Focusable so a keyboard can scroll the table when a narrow screen makes it wider than the page; the
            controls script takes it out of the tab order while it does not scroll. The status line sits after the box
            (not inside it, where `.sr-only` would add scrollable height to it) and says each sort. */}
        <Comparison models={models} caption="UHMWPE backpacks side by side" />
      </section>

      <section id="about" class="about" aria-labelledby="aboutH">
        <h2 class="about-h" id="aboutH">
          About and references
        </h2>
        <p class="about-p">
          Carry Journal is a hobby site. I’m grateful to the makers, reviewers and owners who shared their work.
        </p>
        <p class="about-p">
          Where a maker gives a weight or a size in one unit system only, the other is worked out here; on the cards,
          converted sizes are rounded to the whole centimetre.
        </p>
        <p class="about-p">Reviews, videos and owner posts are linked on each bag’s page.</p>
        <RefList
          id="ref-makers"
          title="Makers"
          items={props.references.makers.map((m) => ({ name: m.name, title: null, url: m.url }))}
        />
      </section>
    </>
  );
}

const LAUNCH_TITLE = "Launch coverage behind “Maker says” lines";

/**
 * One of the references' link lists, each entry followed by its archived copy when it has one; left out when empty.
 * `id` is unique to the list on its page and starts the ids of an entry with a copy (`<id>-<n>-src`, `<id>-<n>-copy`),
 * so the copy is named by its own text and the source link's (`aria-labelledby`): the quoted title stays in a link
 * marked `data-cite` and never enters an attribute the copy-voice check reads. Entries whose name repeats in the list
 * (untitled pages of one publisher) are told apart by a number only assistive technology reads: their links are named
 * "ULA Equipment, source 2", and their copies after them.
 */
export function RefList(props: {
  id: string;
  title: string;
  items: readonly { name: string; title: string | null; url: string; archived?: string | undefined }[];
}) {
  // Worked out once per list, never per row: a group may hold 2,000 references.
  const numbers = createMemo(() => {
    const names = props.items.map(referenceName);
    const counts = new Map<string, number>();
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
    const seen = new Map<string, number>();
    return names.map((name) => {
      if (counts.get(name) === 1) return undefined;
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      return n;
    });
  });
  return (
    <Show when={props.items.length > 0}>
      <div class="refs-g">
        <h3>{props.title}</h3>
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
        <ul class="refs" role="list">
          <For each={props.items}>
            {(item, i) => {
              const entry = () => `${props.id}-${i() + 1}`;
              return (
                <li>
                  <ExtLink href={item.url} id={item.archived === undefined ? undefined : `${entry()}-src`} cite>
                    {referenceName(item)}
                    <Show when={numbers()[i()]}>{(n) => <span class="sr-only">, source {n()}</span>}</Show>
                  </ExtLink>
                  <ArchivedCopy
                    href={item.archived}
                    id={`${entry()}-copy`}
                    labelledBy={`${entry()}-copy ${entry()}-src`}
                  />
                </li>
              );
            }}
          </For>
        </ul>
      </div>
    </Show>
  );
}

/**
 * A bag page: the summary line, the spec sheet (the full card), for a model with more than one build the Builds table,
 * the reviews and sources the card's lines cite, and a link that emails a correction (ADR-0033). A one-build page has no
 * table: its one build's figures are already in the spec sheet. The rank comes from the listing selection.
 */
export function BagPage(props: {
  model: PublicModel;
  drawing: DrawingSet | undefined;
  references: PublicCatalogue["references"];
  rank?: BagRank | undefined;
}) {
  const section = TYPE_SECTIONS[props.model.category];
  const s = modelSummary(props.model);
  const n = s.count;
  // With one version listed, the card may still compare it with others of the same bag: "1 version" would contradict it.
  const counted = n > 1 || s.versions.every((b) => b.otherBuilds.length === 0);
  const cited = bagReferences(props.model, props.references);
  const groups = groupReferences(cited.reviews, new Set(cardHrefs(props.model)));
  return (
    <>
      <header class="hero bag-hero">
        <p class="maker kicker">{makerLine(props.model)}</p>
        <h1 class="display">{props.model.name}</h1>
        <Show when={n === 1 && s.versions[0].name !== props.model.name}>
          <p class="sold-as">Sold as {s.versions[0].name}</p>
        </Show>
        <p class="lede">
          <Show when={counted}>{n === 1 ? "1 version" : `${n} versions`} · </Show>
          <WeightSpread grams={valuesOf(s.weight)} pounds={poundsOf(s.pounds)} /> ·{" "}
          <VolumeSpread range={valuesOf(s.capacity)} />
        </p>
      </header>
      <section class="spec-sheet" aria-labelledby="specH">
        <h2 class="display" id="specH">
          Spec sheet
        </h2>
        <BagCard model={props.model} drawing={props.drawing} rank={props.rank} />
      </section>
      <Show when={n > 1}>
        <div class="builds-sec">
          <h2 class="display" id="builds">
            Versions
          </h2>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the Versions table on narrow screens even without JavaScript. */}
          <section class="table-wrap" tabindex="0" aria-labelledby="builds-cap">
            <table>
              <caption id="builds-cap" class="sr-only">
                Versions of the {props.model.name}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col">Weight</th>
                  <th scope="col">Volume</th>
                  <th scope="col">Fabric</th>
                  <th scope="col">
                    <span class="u-m">g/L</span>
                    <span class="u-i">L/lb</span>
                  </th>
                  <th scope="col">Price</th>
                </tr>
              </thead>
              <tbody>
                <For each={s.versions}>
                  {(build) => (
                    <tr id={versionId(build.slug)}>
                      <th scope="row">
                        {versionName(build)}
                        <Show
                          when={
                            build.name !== props.model.name &&
                            build.name !== versionName(build) &&
                            s.versions.find((version) => version.name === build.name) === build
                          }
                        >
                          <span class="version-alias"> Sold as {build.name}</span>
                        </Show>
                      </th>
                      <td class="num">
                        <Weight g={build.weightGrams} imperial={formatPounds(build.imperialWeight)} />
                        <ConvertedWeight build={build} />
                        <Unverified when={build.weightSource === null} />
                      </td>
                      <td class="num">
                        <Litres l={build.capacityLitres} />
                      </td>
                      <td>{buildFabric(build)}</td>
                      <td class="num">
                        <PerLitre v={build.gramsPerLitre} />
                      </td>
                      <td class="num">
                        {build.listPrice ? formatPrice(build.listPrice) : "–"}
                        <Unverified when={build.listPrice !== null && build.priceSource === null} />
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </section>
        </div>
      </Show>
      <Show when={groups.length > 0 || cited.launchCoverage.length > 0}>
        <section class="bag-refs" aria-labelledby="refsH">
          <h2 class="display" id="refsH">
            Reviews and sources
          </h2>
          <For each={groups}>
            {(group, i) => <RefList id={`ref-g${i() + 1}`} title={group.title} items={group.items} />}
          </For>
          <RefList id="ref-launch" title={LAUNCH_TITLE} items={cited.launchCoverage} />
        </section>
      </Show>
      <p class="fix">
        <a href={`mailto:${CONTACT_ALIAS}?subject=${encodeURIComponent(`Correction: ${props.model.name}`)}`}>
          Suggest a correction
        </a>
      </p>
      <p class="back">
        <a href={`/${section.id}`}>All {section.name.toLowerCase()}</a>
      </p>
    </>
  );
}

export function NotFoundPage() {
  return (
    <header class="hero nf">
      <p class="kicker">Error 404</p>
      <h1>Page not found</h1>
      <p class="lede">
        Browse <a href={UHMWPE_PATH}>UHMWPE backpacks</a>.
      </p>
    </header>
  );
}
