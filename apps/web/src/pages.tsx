import type { BagSummary, PublicCatalogue, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import { applies, hasScopedSources, paneList } from "./build-switch.ts";
import { ArchivedCopy, BagCard, cardHrefs, ExtLink, pointLines, Unverified } from "./Card.tsx";
import {
  Converted,
  ConvertedNote,
  comparisonRow,
  PriceFigures,
  RateFigures,
  WeightFigures,
} from "./ComparisonFigures.tsx";
import { PrefsControls } from "./Controls.tsx";
import { laptopFigure, openingFact } from "./card-facts.ts";
import { CHART_SIZE, chartLayout, chartName } from "./chart.ts";
import type { Figure } from "./comparison-marks.ts";
import { comparisonExtrema, IMPERIAL_CONVERTED, METRIC_CONVERTED, weightFigures } from "./comparison-marks.ts";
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
import type { TypeSection } from "./directory.ts";
import { TYPE_SECTIONS, typePath } from "./directory.ts";
import type { DrawingPanelSet } from "./drawing-sets.ts";
import type { DrawingSet } from "./drawings.ts";

import { formatCapacity, formatFabric, formatRange, markEstimate, shownBase, shownFabrics } from "./format.ts";
import {
  bagReferences,
  CLASS_NAMES,
  cardKeys,
  dollarAmount,
  FABRIC_TEXTS,
  formatLaptop,
  formatPrice,
  groupReferences,
  makerLine,
  referenceName,
  singleCurrency,
} from "./listing-view.ts";
import {
  ExpandsTo,
  Litres,
  NoFigure,
  PerLitre,
  PerLitreRange,
  VolumeSpread,
  Weight,
  WeightSpread,
} from "./measures.tsx";
import { CONTACT_ALIAS } from "./notes.tsx";

export { FAMILIES } from "./listing-view.ts";

import type { FabricPage } from "./routes.ts";
import { BACKPACKS_PATH, BAGS_PATH, bagPath, HOME_PATH, versionId } from "./routes.ts";
import { SkipTarget } from "./SkipTarget.tsx";
import { compareSortValues } from "./scripts/sort-filter.ts";
import { formatPounds } from "./scripts/units.ts";
import type { VerifiedAsset } from "./scripts/verified-asset.ts";
import type { BagRank } from "./view.ts";
import {
  allVersions,
  bagExpandsTo,
  buildStatus,
  isEstimated,
  litresOf,
  modelSummary,
  poundsOf,
  sizedModels,
  statusScope,
  valuesOf,
  versionName,
  volumesStated,
} from "./view.ts";

/**
 * The public pages of the static-first build (ADR-0015, spike PR 8), laid out as the approved v29 mock: a drawing
 * sheet with a top nav, a hero, the fabric families, the weight-against-volume chart, spec-sheet cards, the
 * comparison table and the references. Rendered once at build time, with no hydration keys and no client script.
 * Every value shown comes from a `Bag` or its model's slug, name and maker: the public surface. Measurements carry
 * the imperial text in `data-i`. The text defaults to metric.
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
 * The footer's links: the menu's, with live listings after Bags. The header has no room for
 * them: a fifth link wraps a tablet's header (744 px) onto a second row.
 */
const footerLinks = (journal: boolean | undefined, sections: readonly TypeSection[] | undefined) =>
  navLinks(journal).flatMap((item) =>
    sections && item.href === BAGS_PATH
      ? [item, ...sections.map((section) => ({ label: section.name, href: typePath(section) }))]
      : [item],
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
  if (current.startsWith(`${BAGS_PATH}/`) || BAG_SECTION_PATHS.has(`/${current.split("/")[1]}`))
    return href === BAGS_PATH ? "true" : undefined;
  return undefined;
}

function SiteFooter(props: { journal: boolean | undefined; sections: readonly TypeSection[] | undefined }) {
  return (
    <footer class="site-footer">
      <nav aria-label="Footer">
        <For each={footerLinks(props.journal, props.sections)}>{(item) => <a href={item.href}>{item.label}</a>}</For>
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
  sections?: readonly TypeSection[];
  fit?: VerifiedAsset | undefined;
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
        <main class={props.home ? "home" : undefined} data-summary={props.fit?.url} data-sri={props.fit?.integrity}>
          <Show when={props.skipTarget !== "page"}>
            <SkipTarget />
          </Show>
          {props.children}
        </main>
        <SiteFooter journal={props.journal} sections={props.sections} />
      </div>
    </div>
  );
}

/**
 * A build's fabric as the Versions table names it: its listed styles ("ULTRA 400X"), else its fabric class ("UHMWPE"),
 * then any base fabric ("X-Pac X42 base").
 */
const buildFabric = (build: PublicModel["builds"][number]): string => {
  const base = shownBase(build);
  return [
    ...(build.shellFabrics.length > 0 ? shownFabrics(build) : [formatFabric(build.fabric), ...shownFabrics(build)]),
    ...(base ? [`${base} base`] : []),
  ].join(" · ");
};

export function Chart(props: {
  preset?: import("./routes.ts").TypeGroup["chart"] | undefined;
  models: readonly PublicModel[];
  backpacks?: boolean;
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
  const sized = sizedModels(props.models);
  const chart = (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-labelledby="chartT chartD"
      class={props.backpacks ? "chart bc" : "chart"}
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
            <Show when={s.metric?.captioned && s.metric}>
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
            <Show when={s.imperial?.captioned && s.imperial}>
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
        aria-label="Weight against volume chart"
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
            <For each={sized}>
              {(model) => {
                const build = modelSummary(model).weight[0].versions[0];
                return (
                  <tr>
                    <th scope="row">{chartName(model)}</th>
                    <td>
                      <Litres l={litresOf(build)} estimated={build.capacityEstimated} />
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
        <WeightNote builds={sized.map((model) => modelSummary(model).weight[0].versions[0])} />
      </Show>
    </>
  );
}

const ConvertedWeight = (props: { build: PublicModel["builds"][number] }) => (
  <>
    <Converted when={props.build.converted.weight} units="u-m" />
    <Converted when={props.build.imperialWeight.converted} units="u-i" />
  </>
);

const WeightNote = (props: { builds: readonly PublicModel["builds"][number][] }) => (
  <ConvertedNote
    metric={props.builds.some((build) => build.converted.weight)}
    imperial={props.builds.some((build) => build.imperialWeight.converted)}
  />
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

function laptopRange(figures: BagSummary["laptops"]): [number, number] | null {
  const sizes = figures.flatMap(({ value }) => value?.inches ?? []);
  return sizes.length ? [Math.min(...sizes), Math.max(...sizes)] : null;
}

export function comparisonData(models: readonly PublicModel[]) {
  const rows = models.map((model) => ({ model, figures: comparisonRow(modelSummary(model)) }));
  const marked = rows.filter(({ model }) => modelSummary(model).onSale);
  return { rows, stats: comparisonExtrema(marked.map(({ figures }) => figures)) };
}

/** For a row with nothing on sale: no figure of its own is an end of the table's ranges. */
const NO_MARKS = comparisonExtrema([]);

function ComparisonTable(props: {
  data: ReturnType<typeof comparisonData>;
  caption: string;
  backpacks?: boolean;
  inline?: boolean;
}) {
  const { rows, stats } = props.data;
  const mixed = singleCurrency(rows.map(({ model }) => model)) === null;
  const priced = rows.some(({ figures }) => figures[2].length > 0);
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
  const variants = props.inline
    ? rows.flatMap(({ model }) => {
        if (model.builds.length < 2) return [];
        const versions = model.builds.map((build) => ({
          ...model,
          builds: [build],
          catalogueBuilds: allVersions(model),
        }));
        const columns = versions.map((v) => {
          const b = modelSummary(v).versions[0];
          return JSON.stringify([
            cardKeys(v).fabricSort,
            b.capacityLitres,
            b.expandsTo?.litres,
            b.weightGrams,
            b.imperialWeight.pounds,
            b.gramsPerLitre,
            b.listPrice && dollarAmount(b.listPrice),
            laptopFigure(b),
            openingFact(b).text,
          ]);
        });
        return versions.map((version, i) => ({
          model: version,
          figures: comparisonRow(modelSummary(version)),
          count: versions.length,
          named: columns.some((value, j) => i !== j && value === columns[i]),
        }));
      })
    : [];
  const row = ({ model, figures, count, named }: (typeof rows)[number] & { count?: number; named?: boolean }) => {
    const [weights, rate, prices] = figures;
    const s = modelSummary(model);
    const range = s.onSale ? stats : NO_MARKS;
    const keys = cardKeys(model, mixed);
    const maker = makerLine(model);
    const versions = count
      ? `1 of ${count} versions${named ? ` · ${versionName(s.versions[0])}` : ""}`
      : s.count > 1
        ? `${s.count} versions`
        : "";
    // "1 of 3 versions" already says the label is that version's alone.
    const scope = count ? "" : statusScope(model, s.versions, (b) => b.discontinued !== undefined);
    const former = s.onSale ? "" : `${scope}Discontinued`;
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
    const openingKeys = firstOpening === undefined ? null : ([firstOpening, openings.at(-1) ?? firstOpening] as const);
    const compact = props.backpacks === true && !count;
    const compareData = JSON.stringify([
      weights.map(([grams, pounds]) => (possibleTies.has(grams) ? [grams, pounds] : [grams])),
      rate.length > 0 && rate[0] === rate[1] ? [rate[0]] : rate,
      prices.map(([dollars]) => [dollars]),
    ]);
    const expandsTo = bagExpandsTo(model);
    const stated = volumesStated(model);
    const { capacity } = keys;
    const volume = () => {
      if (!capacity) return <NoFigure />;
      if (!compact) return <VolumeSpread range={capacity} estimated={isEstimated(model)} />;
      return markEstimate(formatRange(formatCapacity(capacity[0]), formatCapacity(capacity[1])), isEstimated(model));
    };
    return (
      <tr
        data-model={model.slug}
        data-version={count ? s.versions[0].slug : undefined}
        data-c={s.onSale ? compareData : "[]"}
        data-maker={props.backpacks ? undefined : keys.maker}
        data-collab={props.backpacks ? undefined : keys.collab}
        data-class={props.backpacks ? undefined : keys.buildClass}
      >
        <th scope="row" class="sticky" data-sort-value={versions || former ? model.name : undefined}>
          <a href={bagPath(model.slug)} class={/\p{L}{11}/u.test(model.name) ? "long-word" : undefined}>
            {model.name}
          </a>
          {(versions || former) && (
            <span class="version-count">
              {" "}
              {versions}
              {/* On a line of its own: a phone shows this column without scrolling. */}
              {versions && former ? <span class="version-count"> {former}</span> : former}
            </span>
          )}
        </th>
        <td>
          <Unbroken text={keys.fabricSort} />
        </td>
        {/* Without a sort value the script sorts by the figures in the cell, and the larger size and the count of
            versions must not be one. */}
        <td class="num" {...(compact && !expandsTo && !stated ? {} : sortRange(capacity))}>
          {volume()}
          <ExpandsTo short l={expandsTo} />
          {stated && <span class="cv priced"> {stated}</span>}
        </td>
        <td class="num" {...(compact ? {} : sortRange(keys.weight))}>
          <WeightFigures weights={weights} global={range} possibleTies={possibleTies} />
        </td>
        <td class="num" {...(compact ? {} : sortRange(keys.gramsPerLitre))}>
          {rate.length === 0 ? <NoFigure /> : <RateFigures range={rate} global={range.rate} />}
        </td>
        <td class="num price-cell" {...sortRange(keys.price)}>
          <PriceFigures
            prices={prices}
            priced={s.priced}
            count={s.onSale ? s.current.length : 0}
            global={stats.price}
          />
        </td>
        <td data-sort-value={keys.maker === maker ? undefined : keys.maker}>{maker}</td>
        <td>{CLASS_NAMES[model.buildClass]}</td>
        {/* Without a sort value the script sorts by the numbers in the cell, and a laptop's or a source's name may hold one. */}
        <td
          class="num"
          {...(compact && s.laptops.every(({ value }) => !value?.inches || value.text === formatLaptop(value.inches))
            ? {}
            : sortRange(laptopRange(s.laptops)))}
        >
          <For each={s.laptops}>
            {({ value, versions }, i) => (
              <>
                {i() === 0 ? "" : " / "}
                <Show when={value?.words} fallback={value?.text ?? "–"}>
                  <span aria-hidden="true">{value?.text}</span>
                  <span class="sr-only">{value?.words}</span>
                </Show>
                <Show when={value?.per}>{(name) => <span class="sub"> per {name()}</span>}</Show>
                <Unverified when={versions.some((v) => v.laptopInches !== null && v.laptopSource === null)} />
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
  };
  return (
    <>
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
            <SortHead sortKey={priced ? "price" : undefined} num content={() => "Price"} />
            <SortHead sortKey="maker" content={() => "Maker"} />
            <SortHead sortKey="class" content={() => "Class"} />
            <SortHead sortKey="laptop" num content={() => "Laptop"} />
            <SortHead sortKey="opening" content={() => "Opening"} />
          </tr>
        </thead>
        <tbody>
          <For each={rows}>{row}</For>
        </tbody>
      </table>
      {variants.length > 0 && (
        <template data-vrows="">
          <table>
            <tbody>
              <For each={variants}>{row}</For>
            </tbody>
          </table>
        </template>
      )}
    </>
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
      columns, ● marks the best figure and ○ the weakest among versions still sold.
    </p>
  );
}

/** Keeps the scroll region named and the live sort announcement outside its scroll bounds. */
export function Comparison(props: Parameters<typeof ComparisonTable>[0]) {
  const { rows, stats } = props.data;
  const converted = (figure: Figure) => figure.converted;
  const drawn = rows.map(({ figures }) => weightFigures(figures[0], stats));
  return (
    <>
      <ConvertedNote
        metric={drawn.some(({ metric }) => metric.some(converted))}
        imperial={drawn.some(({ imperial, interior }) =>
          [...imperial, ...interior.filter(({ marks }) => marks.length > 0)].some(converted),
        )}
        units={rows.some(({ figures }) =>
          figures[0].some(([, , , flags = 0]) => flags & (METRIC_CONVERTED | IMPERIAL_CONVERTED)),
        )}
        price={rows.some(({ figures }) => figures[2].some(([, , ours]) => ours))}
      />
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll the comparison table even without JavaScript. */}
      <section class="table-scroll" tabindex="0" aria-labelledby={TABLE_CAPTION_ID}>
        <ComparisonTable {...props} />
      </section>
      <p class="sr-only" role="status" data-table-status />
    </>
  );
}

function UhmwpeIntro() {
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

/** A fabric page's own fabric section (`#fabric`): the whole of it, except on UHMWPE's page, where the grade cards follow. */
/** Text with "X-Pac" kept on one line: a browser may break a line at its hyphen. */
export const Unbroken = (props: { text: string }) => (
  <For each={props.text.split(/(X-Pac)/)}>{(part) => (part === "X-Pac" ? <span class="nb">{part}</span> : part)}</For>
);

export function FabricIntro(props: { fabric: FabricPage }) {
  const { id, name } = props.fabric;
  if (id === "uhmwpe") return <UhmwpeIntro />;
  return (
    <>
      <p class="kicker">The material</p>
      <h2 class="display" id="fabricH">
        {formatFabric(id)}
      </h2>
      <p class="lede">
        <Unbroken text={FABRIC_TEXTS[id]} /> See{" "}
        <a href={fabricPath(id)}>
          <Unbroken text={`${name} construction and care`} />
        </a>{" "}
        and <a href={COMPARE_FABRICS_PATH}>compare backpack fabrics</a>.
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
  panes?: ((items: readonly { url: string }[]) => string | undefined) | undefined;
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
      <div class="refs-g" data-bp={props.panes?.(props.items)}>
        <h3>{props.title}</h3>
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
        <ul class="refs" role="list">
          <For each={props.items}>
            {(item, i) => {
              const entry = () => `${props.id}-${i() + 1}`;
              return (
                <li data-bp={props.panes?.([item])}>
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
  panels?: readonly DrawingPanelSet[] | undefined;
  references: PublicCatalogue["references"];
  rank?: BagRank | undefined;
}) {
  const section = TYPE_SECTIONS[props.model.category];
  const s = modelSummary(props.model);
  const n = s.count;
  const stated = volumesStated(props.model);
  // With one version listed, the card may still compare it with others of the same bag: "1 version" would contradict it.
  const counted = n > 1 || s.versions.every((b) => b.otherBuilds.length === 0);
  const lines = pointLines(props.model);
  const panes = hasScopedSources(props.model)
    ? (items: readonly { url: string }[]) => {
        const urls = new Set(items.map((item) => item.url));
        return paneList(s.versions, (build) =>
          lines.some((line) => applies(line, build) && line.sources.some((source) => urls.has(source.url))),
        );
      }
    : undefined;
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
          <WeightSpread grams={valuesOf(s.weight)} pounds={poundsOf(s.pounds)} />
          <Show when={valuesOf(s.capacity)}>
            {(range) => (
              <>
                {" "}
                · <VolumeSpread range={range()} estimated={isEstimated(props.model)} />
              </>
            )}
          </Show>
          {stated && ` (${stated})`}
          <Show when={bagExpandsTo(props.model)}>{(litres) => <>, expands to {formatCapacity(litres())}</>}</Show>
        </p>
      </header>
      <section class="spec-sheet" aria-labelledby="specH">
        <h2 class="display" id="specH">
          Spec sheet
        </h2>
        <BagCard model={props.model} drawing={props.drawing} panels={props.panels} rank={props.rank} />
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
                        <Show when={buildStatus(build)}>
                          {(status) => <span class="version-alias"> {status()}</span>}
                        </Show>
                      </th>
                      <td class="num">
                        <Weight g={build.weightGrams} imperial={formatPounds(build.imperialWeight)} />
                        <ConvertedWeight build={build} />
                        <Unverified when={build.weightSource === null} />
                      </td>
                      <td class="num">
                        {build.capacityLitres === null ? (
                          "Not stated"
                        ) : (
                          <Litres l={build.capacityLitres} estimated={build.capacityEstimated} />
                        )}
                        <ExpandsTo l={build.expandsTo?.litres} />
                      </td>
                      <td>{buildFabric(build)}</td>
                      <td class="num">
                        {build.gramsPerLitre === null ? <NoFigure /> : <PerLitre v={build.gramsPerLitre} />}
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
          <WeightNote builds={s.versions} />
        </div>
      </Show>
      <Show when={groups.length > 0 || cited.launchCoverage.length > 0}>
        <section
          data-bp={panes?.([...groups.flatMap((group) => group.items), ...cited.launchCoverage])}
          class="bag-refs"
          aria-labelledby="refsH"
        >
          <h2 class="display" id="refsH">
            Reviews and sources
          </h2>
          <For each={groups}>
            {(group, i) => <RefList panes={panes} id={`ref-g${i() + 1}`} title={group.title} items={group.items} />}
          </For>
          <RefList panes={panes} id="ref-launch" title={LAUNCH_TITLE} items={cited.launchCoverage} />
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
        Browse <a href={BACKPACKS_PATH}>backpacks</a>.
      </p>
    </header>
  );
}
