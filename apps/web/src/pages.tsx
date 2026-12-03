import type { CatalogueModel, PublicCatalogue, PublicModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";
import { ArchivedCopy, Card, cardBuilds, ExtLink, tiedAcrossUnits, Unverified } from "./Card.tsx";
import { ListingControls, PrefsControls } from "./Controls.tsx";
import { CHART_SIZE, chartGeometry, chartPoints, fitLabels, leaderLine, modelDots, rangeBars } from "./chart.ts";
import { ABOUT_PATH, FABRICS_PATH, fabricPath, GLOSSARY_PATH, SOURCES_PATH } from "./content-routes.ts";
import type { Drawing, DrawingSet } from "./drawings.ts";
import { DRAWINGS } from "./drawings.ts";
import { formatFabric, formatGrams } from "./format.ts";
import {
  BUILD_CLASSES,
  CLASS_NAMES,
  cardKeys,
  classRanges,
  fabricGrade,
  fabricGrades,
  formatDate,
  formatLaptop,
  formatPrice,
  formatPriceRange,
  groupReferences,
  makerLine,
  referenceName,
  singleCurrency,
  usedBy,
} from "./listing-view.ts";
import { Litres, PerLitre, PerLitreRange, poundsOf, Spread, Weight } from "./measures.tsx";
import { bagPath, LISTING_PATH } from "./routes.ts";
import { SkipTarget } from "./SkipTarget.tsx";
import { distinctOptions } from "./scripts/sort-filter.ts";
import { formatPounds } from "./scripts/units.ts";
import type { Mark } from "./view.ts";
import { lightest, listingStats, modelSummary, modelsByLightest, rangeMark, tableRows } from "./view.ts";

export { byWeight } from "./view.ts";

/**
 * The public pages of the static-first build (ADR-0015, spike PR 8), laid out as the approved v29 mock: a drawing
 * sheet with a top nav, a hero, the fabric families, the weight-against-volume chart, spec-sheet cards, the
 * comparison table and the references. Rendered once at build time, with no hydration keys and no client script.
 * Every value shown comes from a `Bag` or its model's slug, name and maker: the public surface. Measurements carry
 * `data-unit` and `data-v` (the scripts slice's markup contract); the text is the metric default.
 */

/** The site's sections. The other fabric pages, the glossary included, are in the fabric notes' own nav. */
const NAV = [
  { label: "Backpacks", href: LISTING_PATH },
  { label: "Fabrics", href: FABRICS_PATH },
  { label: "About", href: ABOUT_PATH },
  { label: "Sources", href: SOURCES_PATH },
] as const;

/**
 * Which nav link is current for a page's path: the link to the page itself ("page"); else the current section
 * ("true"): "Fabrics" on a fabric note or the glossary, "Backpacks" on a bag page. At most one link is marked.
 */
export function navCurrent(current: string | undefined, href: string): "page" | "true" | undefined {
  if (current === href) return "page";
  const inFabrics = current === GLOSSARY_PATH || current?.startsWith(`${FABRICS_PATH}/`) === true;
  const section = inFabrics ? FABRICS_PATH : current?.startsWith("/bags/") ? LISTING_PATH : undefined;
  return section === href ? "true" : undefined;
}

export function SiteLayout(props: {
  current?: string | undefined;
  units?: boolean;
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
            <a class="wordmark" href={LISTING_PATH}>
              Carry Journal
            </a>
            <For each={NAV}>
              {(item) => (
                <a href={item.href} aria-current={navCurrent(props.current, item.href)}>
                  {item.label}
                </a>
              )}
            </For>
          </nav>
          <PrefsControls units={props.units === true} />
        </header>
        <main>
          <Show when={props.skipTarget !== "page"}>
            <SkipTarget />
          </Show>
          {props.children}
        </main>
      </div>
    </div>
  );
}

/** A build's fabric as the listing names it: its listed styles ("ULTRA 400X"), else its fabric class ("UHMWPE"). */
const buildFabric = (build: PublicModel["builds"][number]): string => fabricGrade(build) || formatFabric(build.fabric);

/**
 * A model's fabrics on its bag page: each build's styles in the order its listing card's switch lists the builds
 * (`cardBuilds`), each named once, with the listing's separator ("ULTRA 200X · ULTRA 400X").
 */
const fabricsOf = (model: PublicModel): string =>
  [
    ...new Set(
      cardBuilds(model).flatMap((b) => (b.shellFabrics.length > 0 ? fabricGrades(b) : [formatFabric(b.fabric)])),
    ),
  ].join(" · ");

/** A bag page sketch's height in CSS pixels, before a view's body correction. */
const SKETCH_PX = 200;

/** A bag page sketch's `width` and `height`: `SKETCH_PX` times the view's body correction, at its own aspect ratio. */
const sketchSize = (drawing: Drawing): { width: number; height: number } => {
  const height = Math.round(SKETCH_PX * (drawing.scale ?? 1));
  return { width: Math.round((height * drawing.width) / drawing.height), height };
};

/**
 * Which of a bag page's two views is drawn largest: the page's largest element (LCP), so it is the one fetched
 * first. Each is drawn at `sketchSize`, and where the row is too narrow (a phone) both shrink by the same share, so
 * the larger area stays the larger at every width; the front on a tie.
 */
export function largestView(drawing: DrawingSet): "front" | "side" {
  const drawn = (view: Drawing): number => {
    const { width, height } = sketchSize(view);
    return width * height;
  };
  return drawn(drawing.side) > drawn(drawing.front) ? "side" : "front";
}

/**
 * The front and side line-art sketches, side by side at one height (each view's body the same height, `sketchSize`),
 * on a bag page. The view drawn largest is the page's largest element on a phone (LCP), so it loads at once at high
 * priority and is decoded with the page; the other loads at once too (both are above the fold) at the normal priority.
 */
function Sketch(props: { model: CatalogueModel; drawing: DrawingSet | undefined }) {
  return (
    <figure class="draw">
      <Show when={props.drawing} fallback={<p class="no-draw">No drawing yet.</p>}>
        {(drawing) => {
          const lcp = largestView(drawing());
          return (
            <div class="views">
              <For each={["front", "side"] as const}>
                {(view) => (
                  <img
                    src={drawing()[view].src}
                    {...sketchSize(drawing()[view])}
                    alt={`Line-art sketch of the ${props.model.name}, ${view} view`}
                    fetchpriority={view === lcp ? "high" : undefined}
                    decoding={view === lcp ? undefined : "async"}
                  />
                )}
              </For>
            </div>
          );
        }}
      </Show>
      <figcaption class="fig-cap">
        {/* The fabric is in the spec grid beside the sketch, once. */}
        <span>{props.drawing ? "Sketch · front and side" : "Drawing to follow"}</span>
      </figcaption>
    </figure>
  );
}

/**
 * The spec grid in v29's order: volume, weight, grams per litre and fabric, as ranges across the model's builds. The
 * fabric names each build's listed style, as the listing does, not only its class. A one-build model has no Builds
 * table, so its build's exact name ("… Weigh Darker", "Matador® x Carryology …") closes the grid instead.
 */
function Specs(props: { model: PublicModel }) {
  const s = modelSummary(props.model);
  const [only, ...rest] = props.model.builds;
  return (
    <dl class="specs">
      <div>
        <dt>Volume</dt>
        <dd>
          <Spread range={s.capacity} unit="l" />
        </dd>
      </div>
      <div>
        <dt>Weight</dt>
        <dd>
          <Spread range={s.weight} unit="g" pounds={poundsOf(props.model.builds)} />
          {/* Units rule 2: a one-build page has no Builds table to mark a converted weight, so its spec grid does. */}
          <Show when={rest.length === 0 ? only : undefined}>{(build) => <ConvertedWeight build={build()} />}</Show>
        </dd>
      </div>
      <div>
        <dt>
          <span class="u-m">Grams / litre</span>
          <span class="u-i">Litres / pound</span>
        </dt>
        <dd>
          <PerLitreRange range={s.gramsPerLitre} />
        </dd>
      </div>
      <div>
        <dt>Fabric</dt>
        <dd>{fabricsOf(props.model)}</dd>
      </div>
      <Show when={rest.length === 0 ? only : undefined}>
        {(build) => (
          <div>
            <dt>Full name</dt>
            <dd>{build().name}</dd>
          </div>
        )}
      </Show>
    </dl>
  );
}

/** Label offsets for the chart (v29's), by drawing code; the text is the model's name. */
const LABEL_AT: Readonly<Record<string, { dx: number; dy: number; anchor: "start" | "end" }>> = {
  ctb26: { dx: 13, dy: 4, anchor: "start" },
  cpp2: { dx: 13, dy: 4, anchor: "start" },
  tp4: { dx: 22, dy: -16, anchor: "start" },
  cicada: { dx: 13, dy: 4, anchor: "start" },
  dfly: { dx: 13, dy: 4, anchor: "start" },
  ct15l: { dx: 13, dy: -9, anchor: "start" },
  ct21l: { dx: 22, dy: -16, anchor: "start" },
  ct15p: { dx: 13, dy: 13, anchor: "start" },
  ct21p: { dx: -13, dy: 4, anchor: "end" },
  edx: { dx: -13, dy: -9, anchor: "end" },
  slite: { dx: -13, dy: 13, anchor: "end" },
  wlh30: { dx: 13, dy: -9, anchor: "start" },
};

function Chart(props: { models: readonly PublicModel[] }) {
  type Build = PublicModel["builds"][number];
  const point = (build: Build) => ({ x: build.capacityLitres, y: build.weightGrams });
  const g = chartGeometry(chartPoints(props.models));
  const { width, height, left, right, top, bottom } = CHART_SIZE;
  // Each model's lightest build gets the full dot; its other builds a smaller, lighter one, one per point (v29).
  // Dots and range bars carry the model's build class (`c-<class>`), which the stylesheet colours.
  const dots = props.models.flatMap((model) => {
    const first = lightest(model) as Build;
    // Each dot names its model, so a check can tell two models at one point from one model drawn twice.
    return modelDots(point(first), model.builds.filter((build) => build !== first).map(point), g).map((dot) => ({
      ...dot,
      model: model.slug,
      c: model.buildClass,
    }));
  });
  const bars = props.models.flatMap((model) =>
    rangeBars([model.builds.map(point)], g).map((bar) => ({ ...bar, c: model.buildClass })),
  );
  const placed = props.models.map((model) => {
    const first = lightest(model) as Build;
    const at = LABEL_AT[DRAWINGS[model.slug] ?? ""] ?? { dx: 13, dy: 4, anchor: "start" as const };
    const dot = { x: g.x(first.capacityLitres), y: g.y(first.weightGrams), r: 6 };
    return { dot, label: { text: model.name, x: dot.x + at.dx, y: dot.y + at.dy, anchor: at.anchor } };
  });
  const leaders = placed.flatMap(({ dot, label }) => leaderLine(dot, label) ?? []);
  const labels = fitLabels(
    placed.map((p) => p.label),
    // As v29: labels keep clear of each model's main dot, not the smaller dots of its other builds.
    dots.filter((d) => d.r >= 6),
    { left, right: width - right, top },
  );
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-labelledby="chartT chartD"
      class="chart"
      width={width}
      height={height}
    >
      <title id="chartT">Weight against volume</title>
      <desc id="chartD">
        One mark per point, volume across and weight up, its shape and colour by build class as the legend below shows
        (structured a filled dot, ultralight a square, packable a ring), with lines of equal grams per litre. Builds of
        one model share a mark where their volume and weight match; the comparison table below lists every build.
      </desc>
      <For each={g.yTicks}>
        {(t) => (
          <>
            <line class="grid u-m" x1={left} y1={t.at} x2={width - right} y2={t.at} />
            <text class="tick u-m" x={left - 8} y={t.at + 4} text-anchor="end">
              {t.label}
            </text>
          </>
        )}
      </For>
      <For each={g.yTicksLb}>
        {(t) => (
          <>
            <line class="grid u-i" x1={left} y1={t.at} x2={width - right} y2={t.at} />
            <text class="tick u-i" x={left - 8} y={t.at + 4} text-anchor="end">
              {t.label}
            </text>
          </>
        )}
      </For>
      <For each={g.xTicks}>
        {(t) => (
          <>
            <line class="grid" x1={t.at} y1={top} x2={t.at} y2={height - bottom} />
            <text class="tick" x={t.at} y={height - bottom + 18} text-anchor="middle">
              {t.label}
            </text>
          </>
        )}
      </For>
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
                <text class="ray-l u-m" x={r().lx} y={r().ly} text-anchor={r().anchor}>
                  {r().label}
                </text>
              )}
            </Show>
            <Show when={s.imperial}>
              {(r) => (
                <text class="ray-l u-i" x={r().lx} y={r().ly} text-anchor={r().anchor}>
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
      <text class="axis u-m" x={(left + width - right) / 2} y={height - 6} text-anchor="middle">
        Volume (litres)
      </text>
      <text class="axis u-i" x={(left + width - right) / 2} y={height - 6} text-anchor="middle">
        Volume (litres) · weight in pounds
      </text>
      <For each={bars}>
        {(b) => <rect class={`vbar c-${b.c}`} x={b.x} y={b.y} width={b.width} height={b.height} rx={b.rx} />}
      </For>
      <For each={leaders}>{(l) => <line class="leader" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />}</For>
      {/* Class by shape as well as colour (WCAG 1.4.1): structured a filled dot, ultralight a square on the same
          centre and size, packable a ring; a model's other builds take the smaller size (`dot-2`). */}
      <For each={dots}>
        {(d) => {
          const className = `${d.r >= 6 ? "dot" : "dot dot-2"} c-${d.c}`;
          const corner = (at: number) => Math.round((at - d.r) * 10) / 10;
          return d.c === "ultralight" ? (
            <rect class={className} x={corner(d.x)} y={corner(d.y)} width={2 * d.r} height={2 * d.r} data-m={d.model} />
          ) : (
            <circle class={className} cx={d.x} cy={d.y} r={d.r} data-m={d.model} />
          );
        }}
      </For>
      <For each={labels}>
        {(label) => (
          <text class="lbl" x={label.x} y={label.y} text-anchor={label.anchor}>
            {label.text}
            {label.text === label.full ? null : <title>{label.full}</title>}
          </text>
        )}
      </For>
    </svg>
  );
}

const markClass = (mark: Mark): string => (mark ? `num ${mark}` : "num");
/** Before the figure, so a column's right-set digits stay in line; a shape, so the mark does not rest on colour. */
const MarkGlyph = (props: { mark: Mark }) => (
  <Show when={props.mark}>
    <span class="mk" aria-hidden="true">
      {props.mark === "best" ? "●" : "○"}
    </span>
  </Show>
);
/** The glyph's words, for screen readers. */
const MarkNote = (props: { mark: Mark }) => (
  <Show when={props.mark}>
    <span class="vh">{props.mark === "best" ? " (best)" : " (weakest)"}</span>
  </Show>
);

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

function ComparisonTable(props: { models: readonly PublicModel[]; priced: boolean }) {
  const rows = tableRows(props.models);
  const prices = rows.map((row) => row.build.listPrice?.amount ?? null);
  // A mark is a verdict from the grams (units rule 3): where tied builds' own pounds differ, it carries the grams.
  const tied = tiedAcrossUnits(rows.map((row) => row.build));
  return (
    <table data-sortable="">
      <caption id={TABLE_CAPTION_ID} class="sr-only">
        UHMWPE backpacks side by side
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
          <SortHead sortKey={props.priced ? "price" : undefined} num content={() => "Price"} />
          <SortHead sortKey="maker" content={() => "Maker"} />
          <SortHead sortKey="class" content={() => "Class"} />
          <SortHead sortKey="laptop" num content={() => "Laptop"} />
          <SortHead sortKey="opening" content={() => "Opening"} />
        </tr>
      </thead>
      <tbody>
        <For each={rows}>
          {(row, i) => {
            const b = row.build;
            const price = props.priced ? rangeMark(prices[i()] ?? null, prices) : "";
            return (
              <tr
                data-build={b.slug}
                data-maker={row.model.brand}
                data-collab={row.model.collab}
                data-fabric={formatFabric(b.fabric)}
                data-class={row.model.buildClass}
              >
                {/* The row header is the name alone: a screen reader repeats it before every cell in the row. */}
                <th scope="row" class="sticky" data-sort-value={b.name}>
                  <a href={bagPath(row.model.slug)}>{b.name}</a>
                </th>
                <td data-sort-value={fabricGrade(b) || formatFabric(b.fabric)}>
                  {fabricGrade(b) || formatFabric(b.fabric)}
                </td>
                <td class="num" data-sort-value={String(b.capacityLitres)}>
                  <Litres l={b.capacityLitres} />
                </td>
                <td class={markClass(row.marks.weight)} data-sort-value={String(b.weightGrams)}>
                  <MarkGlyph mark={row.marks.weight} />
                  <Weight g={b.weightGrams} imperial={formatPounds(b.imperialWeight)} />
                  <ConvertedWeight build={b} />
                  <Show when={row.marks.weight && tied.has(b.weightGrams)}>
                    {" "}
                    <span class="u-i">({formatGrams(b.weightGrams)} each)</span>
                  </Show>
                  <Unverified when={b.weightSource === null} />
                  <MarkNote mark={row.marks.weight} />
                </td>
                <td class={markClass(row.marks.gramsPerLitre)} data-sort-value={row.gramsPerLitre.toFixed(1)}>
                  <MarkGlyph mark={row.marks.gramsPerLitre} />
                  <PerLitre v={row.gramsPerLitre} />
                  <MarkNote mark={row.marks.gramsPerLitre} />
                </td>
                <td class={markClass(price)} data-sort-value={b.listPrice ? String(b.listPrice.amount) : ""}>
                  <MarkGlyph mark={price} />
                  {b.listPrice ? formatPrice(b.listPrice) : "–"}
                  <Unverified when={b.listPrice !== null && b.priceSource === null} />
                  <MarkNote mark={price} />
                </td>
                <td data-sort-value={row.model.brand}>
                  {makerLine(row.model)}
                  {/* Left out on a phone so the Maker column stays narrow; wider screens show origin and version count. */}
                  <span class="sub-more">
                    <Show when={b.madeIn}>
                      {(made) => {
                        const name = () =>
                          `${made().source.name}: where the ${b.name} is made, checked ${formatDate(made().checked)}`;
                        return (
                          <>
                            {" "}
                            · made in {made().country} (
                            <ExtLink href={made().source.url} name={name()}>
                              {made().source.name}
                            </ExtLink>
                            <ArchivedCopy href={made().source.archived} name={name()} />
                            <span aria-hidden="true">, {formatDate(made().checked)}</span>)
                          </>
                        );
                      }}
                    </Show>
                    {row.model.builds.length > 1
                      ? ` · version ${row.model.builds.indexOf(b) + 1} of ${row.model.builds.length} in this comparison`
                      : ""}
                  </span>
                </td>
                <td data-sort-value={CLASS_NAMES[row.model.buildClass]}>{CLASS_NAMES[row.model.buildClass]}</td>
                <td class="num" data-sort-value={b.laptopInches === null ? "" : String(b.laptopInches)}>
                  {b.laptopInches === null ? "–" : formatLaptop(b.laptopInches)}
                  <Unverified when={b.laptopInches !== null && b.laptopSource === null} />
                </td>
                <td data-sort-value={b.opening ?? ""}>
                  {b.opening ?? "–"}
                  <Unverified when={b.opening !== null && b.openingSource === null} />
                </td>
              </tr>
            );
          }}
        </For>
      </tbody>
    </table>
  );
}

/**
 * The fabric cards for the two UHMWPE families, Challenge ULTRA and ALUULA Graflyte (v29's copy: it describes the
 * fabrics, not any bag's owner). Each card links to the section of the fabric note that sources its claims. `styles` are the listed fabric styles (`data/materials.yaml`) the
 * card covers, for its "Used by" line. A card whose `text` ends with a maker's claim carries `afterClaim`: the
 * "(maker claim)" tag goes between them, after the claim and before what follows (docs/writing.md, Claim tags).
 */
export const FAMILIES = [
  {
    name: "ULTRA 200X",
    href: `${fabricPath("ultra")}#numbers`,
    text: "200-denier face. Challenge calls it its most popular style.",
    styles: ["ULTRA 200X"],
  },
  {
    name: "ULTRA 200TX / 400TX",
    href: `${fabricPath("ultra")}#x-tx`,
    text: "ULTRA TX adds a 70-denier recycled-polyester ripstop backer. On 23 Oct 2026, Challenge said the backer improves durability and helps hold stitches",
    afterClaim:
      ". It listed the same tear and abrasion figures for each TX style and its X counterpart. The backer adds weight.",
    styles: ["ULTRA 200TX", "ULTRA 400TX"],
  },
  {
    name: "ULTRA 400X",
    href: `${fabricPath("ultra")}#claims`,
    text: "400-denier face. On 23 Oct 2026, Challenge described ULTRA 400X as about 20% lighter, with 4 times the abrasion resistance of other 400D UHMWPE fabrics",
    afterClaim: ". It named no comparison fabric or test.",
    styles: ["ULTRA 400X"],
  },
  {
    // Every grade a card names belongs to a block (D-12): the Dragonfly's cards also list these two.
    name: "ULTRA 800 / 800TX",
    href: `${fabricPath("ultra")}#generations`,
    text: "First-generation ULTRA 800 has a woven face over 0.5 mil film with no cross-ply. ULTRA 800TX adds a cross-ply and a polyester ripstop backer. On 23 Oct 2026, Challenge listed ULTRA 800TX at 415 g/m² and described it as ULTRA 800X with a 70-denier backer.",
    styles: ["ULTRA 800", "ULTRA 800TX"],
  },
  {
    name: "ALUULA Graflyte",
    href: `${fabricPath("graflyte")}#numbers`,
    text: "A UHMWPE monomaterial. On 13 Nov 2026, Db Journey described it as 100% polyethylene, UV-resistant, water-resistant and ready to recycle",
    afterClaim: ". ALUULA’s May 2024 abrasion and tear figures give no test method.",
    styles: ["ALUULA Graflyte"],
  },
] as const;

/** The drawings' shared scale: the tallest listed bag's sketch is this many pixels high. */
const TALLEST_SKETCH_PX = 200;

/** The listed packable builds, with their models. */
const packables = (models: readonly PublicModel[]) =>
  models.filter((m) => m.buildClass === "packable").flatMap((m) => m.builds.map(() => m));

/** How many packable builds are listed. */
const packableBuilds = (models: readonly PublicModel[]): number => packables(models).length;

/** The chart lede's subject for the packable class: the one build by name ("The one packable build, Matador × Carryology's EDX,"). */
function packableLabel(models: readonly PublicModel[]): string {
  const all = packables(models);
  const [only] = all;
  return all.length === 1 && only ? `The one packable build, ${makerLine(only)}'s ${only.name},` : "Packable builds";
}

/**
 * The chart lede's sentence for one build class's grams-per-litre range, in the current units' copy. `one` is a
 * single build ("sits at"); several builds "sit at" one figure or "run" a spread. `tail` is a sentence that follows.
 */
function ClassRange(props: {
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
}) {
  const models = modelsByLightest(props.models);
  const section = props.section;
  const kicker = (
    <p class="kicker">
      Updated <time datetime={section.updated}>{formatDate(section.updated)}</time>
    </p>
  );
  // A section that lists no builds still builds: the hero says so, and nothing below it is worked out from an empty
  // set (ranges, chart geometry), so every bag page builds as usual.
  if (models.length === 0) {
    return (
      <header class="hero">
        {kicker}
        <h1 class="display">UHMWPE backpacks</h1>
        <p class="thin">My running list of EDC and travel packs in Challenge ULTRA and ALUULA Graflyte.</p>
        <p class="lede empty">No backpacks are listed in this section yet.</p>
      </header>
    );
  }
  const stats = listingStats(models);
  const tied = tiedAcrossUnits(models.flatMap((m) => m.builds));
  const keys = models.map(cardKeys);
  const currency = singleCurrency(models);
  const classes = BUILD_CLASSES.filter((c) => models.some((m) => m.buildClass === c));
  const ranges = classRanges(models);
  const tallest = Math.max(...models.flatMap((m) => m.builds.map((b) => b.dimensionsMm?.height ?? 0)));
  const pxPerMm = tallest > 0 ? TALLEST_SKETCH_PX / tallest : 0;
  return (
    <>
      <header class="hero">
        {kicker}
        <h1 class="display">UHMWPE backpacks</h1>
        <p class="thin">My running list of EDC and travel packs in Challenge ULTRA and ALUULA Graflyte.</p>
        <p class="hero-facts">
          <span class="chip">
            <Spread range={stats.capacity} unit="l" />
          </span>
          <span class="chip">
            <Spread range={stats.weight} unit="g" pounds={poundsOf(models.flatMap((m) => m.builds))} />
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
        <p class="kicker">The material</p>
        <h2 class="display" id="fabricH">
          Two UHMWPE fabric families
        </h2>
        <p class="lede">
          Challenge ULTRA has a woven face of UHMWPE and high-tenacity polyester over a waterproof PET film. X and TX
          styles add a cross-ply. In a release dated 15 Apr 2026, Avient described its UHMWPE fibre as{" "}
          <a href={`${fabricPath("uhmwpe")}#fibre`}>15 times stronger than steel by weight</a> <em>(maker claim)</em>.
          On 23 Oct 2026, Solstice's Spectra page put its fibre at 15 times the strength of steel by weight{" "}
          <em>(maker claim)</em>. DSM's brochure gave an upper limit of 15 times on the same date. ALUULA Graflyte is
          the newer family. On 13 Nov 2026, Db Journey described ALUULA Graflyte as a 100% polyethylene monomaterial{" "}
          <em>(maker claim)</em>. The <a href={FABRICS_PATH}>fabric notes</a> explain how these fabrics are built and
          how they compare with X-Pac, ECOPAK, DCF and nylon.
        </p>
        <div class="fabric-grid">
          <For each={FAMILIES}>
            {(f) => {
              const used = usedBy(models, f.styles);
              return (
                <div class="fab-card">
                  <h3>
                    <a class="fab-link" href={f.href}>
                      {f.name}
                    </a>
                  </h3>
                  <p>
                    {f.text}
                    <Show when={"afterClaim" in f ? f.afterClaim : undefined}>
                      {(after) => (
                        <>
                          {" "}
                          <em>(maker claim)</em>
                          {after()}
                        </>
                      )}
                    </Show>
                  </p>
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
          Construction makes more difference to <span class="u-m">weight per litre</span>
          <span class="u-i">volume per pound</span> than the choice of fabric.
          <ClassRange label="Ultralight builds" range={ranges.ultralight} />
          <ClassRange
            label="Structured packs"
            range={ranges.structured}
            tail=" Frames, padding and heavier zips add weight."
          />
          <ClassRange label={packableLabel(models)} range={ranges.packable} one={packableBuilds(models) === 1} />
        </p>
        <p class="lede" id="chartNote">
          On a narrow screen the chart scrolls sideways.
        </p>
        {/* Focusable so a keyboard can scroll the chart on a screen narrower than it. */}
        <section class="chart-wrap" tabindex="0" aria-label="Weight against volume chart" aria-describedby="chartNote">
          <Chart models={models} />
        </section>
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
          depth. A switch shows the back and three-quarter views.
        </p>
        <ListingControls
          {...distinctOptions(
            models.map((m, i) => ({
              ...(keys[i] as (typeof keys)[number]),
              fabric: formatFabric(lightest(m)?.fabric ?? "uhmwpe"),
            })),
          )}
          price={currency !== null}
          gramsPerLitre
          classes={classes.map((c) => ({ value: c, label: CLASS_NAMES[c] }))}
        />
        {/* role="list": Safari drops the list role from a list styled with list-style: none (G4). */}
        {/* biome-ignore lint/a11y/noRedundantRoles: the role is not redundant in Safari, see above. */}
        <ol class="cards" role="list" data-list="builds">
          <For each={models}>
            {(model) => <Card model={model} drawing={props.drawings[model.slug]} pxPerMm={pxPerMm} tied={tied} />}
          </For>
        </ol>
      </section>

      <section id="table" aria-labelledby="tableH">
        <p class="kicker">Every build</p>
        <h2 class="display" id="tableH">
          Full comparison table
        </h2>
        <p class="lede">
          In the Weight, <span class="u-m">g/L</span>
          <span class="u-i">L/lb</span>
          {currency !== null ? " and Price columns" : " columns"}, ● marks the best figure and ○ the weakest.
        </p>
        <p class="lede" id="tableNote">
          On narrow screens, scroll the table up and down or sideways. The header row and model column stay in view.
        </p>
        {/* Focusable so a keyboard can scroll the table when a narrow screen makes it wider than the page; the
            controls script takes it out of the tab order while it does not scroll. The status line sits after the box
            (not inside it, where `.sr-only` would add scrollable height to it) and says each sort. */}
        <section class="table-scroll" tabindex="0" aria-labelledby={TABLE_CAPTION_ID} aria-describedby="tableNote">
          <ComparisonTable models={models} priced={currency !== null} />
        </section>
        <p class="sr-only" role="status" data-table-status />
      </section>

      <section id="about" class="about" aria-labelledby="aboutH">
        <h2 class="about-h" id="aboutH">
          About and references
        </h2>
        <p class="about-p">
          Carry Journal is a hobby site. See the makers’ pages, independent reviews, owner posts and reviews, and launch
          coverage below.
        </p>
        <p class="about-p">
          Where a maker gives a weight or a size in one unit system only, the other is worked out here; on the cards,
          converted sizes are rounded to the whole centimetre.
        </p>
        <p class="about-p">
          For more on any of these bags, go to the sites below. They did the testing and the writing, and I'm grateful
          for it.
        </p>
        <RefList
          id="ref-makers"
          title="Makers"
          items={props.references.makers.map((m) => ({ name: m.name, title: null, url: m.url }))}
        />
        <For each={groupReferences(props.references.reviews)}>
          {(group, i) => <RefList id={`ref-g${i() + 1}`} title={group.title} items={group.items} />}
        </For>
        <RefList
          id="ref-launch"
          title="Launch coverage behind “Maker says” lines"
          items={props.references.launchCoverage}
        />
      </section>

      <div class="titleblock">
        <div>
          <b>Carry Journal</b>UHMWPE backpacks · EDC &amp; travel
        </div>
        <div>
          <b>Units</b>
          <span class="u-m">litres · grams</span>
          <span class="u-i">litres · pounds</span>
        </div>
      </div>
    </>
  );
}

/**
 * One of the references' link lists, each entry followed by its archived copy when it has one; left out when empty.
 * `id` is unique to the list on its page and starts the ids of an entry with a copy (`<id>-<n>-src`, `<id>-<n>-copy`),
 * so the copy is named by its own text and the source link's (`aria-labelledby`): the quoted title stays in a link
 * marked `data-cite` and never enters an attribute the copy-voice check reads. Entries whose name repeats in the list
 * (untitled pages of one publisher) are told apart by a number only assistive technology reads: their links are named
 * "ULA Equipment, source 2", and their copies after them.
 */
function RefList(props: {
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
 * A bag page: the summary line, the spec sheet and, for a model with more than one build, the Builds table. A
 * one-build page has no table: its one build's weight and volume are already in the summary line and the spec sheet.
 */
export function BagPage(props: { model: PublicModel; drawing: DrawingSet | undefined }) {
  const n = props.model.builds.length;
  const s = modelSummary(props.model);
  return (
    <>
      <header class="hero bag-hero">
        <p class="maker kicker">{makerLine(props.model)}</p>
        <h1 class="display">{props.model.name}</h1>
        <p class="lede">
          {n === 1 ? "1 build" : `${n} builds`} ·{" "}
          <Spread range={s.weight} unit="g" pounds={poundsOf(props.model.builds)} /> ·{" "}
          <Spread range={s.capacity} unit="l" />
        </p>
      </header>
      <section class="spec-sheet" aria-labelledby="specH">
        <h2 class="display" id="specH">
          Spec sheet
        </h2>
        <div class="card">
          <div class="card-body">
            <Sketch model={props.model} drawing={props.drawing} />
            <div class="card-info">
              <Specs model={props.model} />
            </div>
          </div>
        </div>
      </section>
      <Show when={n > 1}>
        <div class="builds-sec">
          <h2 class="display" id="builds">
            Builds
          </h2>
          {/* Focusable so a keyboard can scroll the table when a narrow screen makes it wider than the page. */}
          <section class="table-wrap" tabindex="0" aria-labelledby="builds-cap">
            <table>
              <caption id="builds-cap" class="sr-only">
                Versions of the {props.model.name}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Build</th>
                  <th scope="col">Weight</th>
                  <th scope="col">Volume</th>
                  <th scope="col">Fabric</th>
                </tr>
              </thead>
              <tbody>
                <For each={props.model.builds}>
                  {(build) => (
                    <tr>
                      <th scope="row">{build.name}</th>
                      <td class="num">
                        <Weight g={build.weightGrams} imperial={formatPounds(build.imperialWeight)} />
                        <ConvertedWeight build={build} />
                      </td>
                      <td class="num">
                        <Litres l={build.capacityLitres} />
                      </td>
                      <td>{buildFabric(build)}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </section>
        </div>
      </Show>
      <p class="back">
        <a href={LISTING_PATH}>All backpacks</a>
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
        There is no page at this address. Every bag is on the <a href={LISTING_PATH}>UHMWPE backpacks</a> page.
      </p>
    </header>
  );
}
