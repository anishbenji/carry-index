import type { Bag, CatalogueModel } from "@cj/schema";
import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { ListingControls, PrefsControls } from "./Controls.tsx";
import { CHART_SIZE, chartGeometry, fitLabels, leaderLine, modelDots, rangeBars } from "./chart.ts";
import {
  ABOUT_PATH,
  COMPARE_FABRICS_PATH,
  FABRICS_PATH,
  fabricPath,
  GLOSSARY_PATH,
  SOURCES_PATH,
} from "./content-routes.ts";
import type { DrawingSet } from "./drawings.ts";
import { DRAWINGS } from "./drawings.ts";
import { formatCapacity, formatFabric, formatGrams } from "./format.ts";
import { bagPath, LISTING_PATH } from "./routes.ts";
import type { BuildCardData } from "./scripts/sort-filter.ts";
import { distinctOptions } from "./scripts/sort-filter.ts";
import type { Mark, Range } from "./view.ts";
import {
  formatGramsPerLitre,
  gramsPerLitre,
  lightest,
  listingStats,
  modelSummary,
  modelsByLightest,
  tableRows,
} from "./view.ts";

export { byWeight } from "./view.ts";

/**
 * The public pages of the static-first build (ADR-0015, spike PR 8), laid out as the approved v29 mock: a drawing
 * sheet with a top nav, a hero, the fabric families, the weight-against-volume chart, spec-sheet cards, the
 * comparison table and the references. Rendered once at build time, with no hydration keys and no client script.
 * Every value shown comes from a `Bag` or its model's slug, name and maker: the public surface. Measurements carry
 * `data-unit` and `data-v` (the scripts slice's markup contract); the text is the metric default.
 */

/**
 * The site's sections: v29's top nav (UHMWPE backpacks, Fabric notes, ULTRA, Graflyte, Compare fabrics, Glossary),
 * plus About and Sources, which v29 keeps in its "About and references" footer.
 */
const NAV = [
  { label: "UHMWPE backpacks", href: LISTING_PATH },
  { label: "Fabric notes", href: FABRICS_PATH },
  { label: "ULTRA", href: fabricPath("ultra") },
  { label: "Graflyte", href: fabricPath("graflyte") },
  { label: "Compare fabrics", href: COMPARE_FABRICS_PATH },
  { label: "Glossary", href: GLOSSARY_PATH },
  { label: "About", href: ABOUT_PATH },
  { label: "Sources", href: SOURCES_PATH },
] as const;

/**
 * Which nav link is current for a page's path: the link to the page itself ("page"); else, on a fabric note with no
 * link of its own, "Fabric notes" ("true", the current section). At most one link is marked.
 */
export function navCurrent(current: string | undefined, href: string): "page" | "true" | undefined {
  if (current === undefined) return undefined;
  if (current === href) return "page";
  const own = NAV.some((item) => item.href === current);
  return !own && href === FABRICS_PATH && current.startsWith(`${FABRICS_PATH}/`) ? "true" : undefined;
}

export function SiteLayout(props: { current?: string | undefined; units?: boolean; children: JSX.Element }) {
  return (
    <div class="sheet">
      <div class="inner">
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
        <main id="main">{props.children}</main>
      </div>
    </div>
  );
}

/* Measurements: one span per number, the canonical value in data-v, the metric text inside. */

const Weight = (props: { g: number }) => (
  <span data-unit="g" data-v={String(props.g)}>
    {formatGrams(props.g)}
  </span>
);
const Litres = (props: { l: number }) => (
  <span data-unit="l" data-v={String(props.l)}>
    {formatCapacity(props.l)}
  </span>
);
const PerLitre = (props: { v: number }) => (
  <span data-unit="gpl" data-v={props.v.toFixed(1)}>
    {formatGramsPerLitre(props.v)}
  </span>
);

function Spread(props: { range: Range; as: (props: { n: number }) => JSX.Element }) {
  return (
    <Show when={props.range[0] !== props.range[1]} fallback={props.as({ n: props.range[0] })}>
      {props.as({ n: props.range[0] })} – {props.as({ n: props.range[1] })}
    </Show>
  );
}
const asWeight = (p: { n: number }) => <Weight g={p.n} />;
const asLitres = (p: { n: number }) => <Litres l={p.n} />;
/**
 * A grams-per-litre range, low to high in each unit system: litres per pound is its inverse, so the imperial copy
 * lists the ends the other way round. CSS shows the copy for the current units.
 */
function PerLitreRange(props: { range: Range }) {
  return (
    <Show when={props.range[0] !== props.range[1]} fallback={<PerLitre v={props.range[0]} />}>
      <span class="u-m">
        <PerLitre v={props.range[0]} /> – <PerLitre v={props.range[1]} />
      </span>
      <span class="u-i">
        <PerLitre v={props.range[1]} /> – <PerLitre v={props.range[0]} />
      </span>
    </Show>
  );
}

const fabricsOf = (model: CatalogueModel): string => modelSummary(model).fabrics.map(formatFabric).join(", ");

/**
 * The front and side line-art sketches, side by side at one height. `lazy` for the listing's cards, below the fold;
 * a bag page's sketch is its largest element on a phone (LCP), so it loads at once, the front view first.
 */
function Sketch(props: { model: CatalogueModel; drawing: DrawingSet | undefined; lazy: boolean }) {
  return (
    <figure class="draw">
      <Show when={props.drawing} fallback={<p class="no-draw">No drawing yet.</p>}>
        {(drawing) => (
          <div class="views">
            <img
              src={drawing().front.src}
              width={drawing().front.width}
              height={drawing().front.height}
              alt={`Line-art sketch of the ${props.model.name}, front view`}
              loading={props.lazy ? "lazy" : undefined}
              fetchpriority={props.lazy ? undefined : "high"}
              decoding="async"
            />
            <img
              src={drawing().side.src}
              width={drawing().side.width}
              height={drawing().side.height}
              alt={`Line-art sketch of the ${props.model.name}, side view`}
              loading={props.lazy ? "lazy" : undefined}
              decoding="async"
            />
          </div>
        )}
      </Show>
      <figcaption class="fig-cap">
        <span>{props.drawing ? "line-art sketch · front and side" : "drawing to follow"}</span>
        <span>{fabricsOf(props.model)}</span>
      </figcaption>
    </figure>
  );
}

/** The spec grid in v29's order: volume, weight, grams per litre and fabric, as ranges across the model's builds. */
function Specs(props: { model: CatalogueModel }) {
  const s = modelSummary(props.model);
  return (
    <dl class="specs">
      <div>
        <dt>Volume</dt>
        <dd>
          <Spread range={s.capacity} as={asLitres} />
        </dd>
      </div>
      <div>
        <dt>Weight</dt>
        <dd>
          <Spread range={s.weight} as={asWeight} />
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
    </dl>
  );
}

const buildLine = (build: Bag) => (
  <>
    <Weight g={build.weightGrams} /> · <Litres l={build.capacityLitres} /> · <PerLitre v={gramsPerLitre(build)} />
  </>
);

/**
 * What a card carries for the listing island (the markup contract): its model's lightest build. The filters' options
 * are built from the same values, so the static HTML lists exactly what the island filters on.
 */
function cardData(model: CatalogueModel): BuildCardData & { weightGrams: number; capacityLitres: number } {
  const first = lightest(model) as Bag;
  return {
    build: first.slug,
    weightGrams: first.weightGrams,
    capacityLitres: first.capacityLitres,
    maker: model.brand,
    fabric: formatFabric(first.fabric),
  };
}

function Card(props: { model: CatalogueModel; drawing: DrawingSet | undefined }) {
  const data = cardData(props.model);
  const multi = props.model.builds.length > 1;
  return (
    <li
      class="card"
      id={`bag-${props.model.slug}`}
      data-model={props.model.slug}
      data-build={data.build}
      data-weight-g={String(data.weightGrams)}
      data-capacity-l={String(data.capacityLitres)}
      data-maker={data.maker}
      data-fabric={data.fabric}
    >
      <div class="card-head">
        <span class="brand">{props.model.brand}</span>
        <h3>
          <a class="card-link" href={bagPath(props.model.slug)}>
            {props.model.name}
          </a>
        </h3>
      </div>
      <div class="card-body">
        <Sketch model={props.model} drawing={props.drawing} lazy />
        <div class="card-info">
          <Specs model={props.model} />
          <Show when={multi}>
            <div class="builds">
              <h4>{props.model.builds.length} builds</h4>
              <For each={props.model.builds}>
                {(build) => (
                  <div class="bld">
                    <div class="bn">{build.name}</div>
                    <div class="bfab">{formatFabric(build.fabric)}</div>
                    <div class="bline">{buildLine(build)}</div>
                  </div>
                )}
              </For>
            </div>
          </Show>
        </div>
      </div>
    </li>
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

function Chart(props: { models: readonly CatalogueModel[] }) {
  const point = (build: Bag) => ({ x: build.capacityLitres, y: build.weightGrams });
  const g = chartGeometry(props.models.flatMap((model) => model.builds.map(point)));
  const { width, height, left, right, top, bottom } = CHART_SIZE;
  // Each model's lightest build gets the full dot; its other builds a smaller, lighter one, one per point (v29).
  const dots = props.models.flatMap((model) => {
    const first = lightest(model) as Bag;
    // Each dot names its model, so a check can tell two models at one point from one model drawn twice.
    return modelDots(point(first), model.builds.filter((build) => build !== first).map(point), g).map((dot) => ({
      ...dot,
      model: model.slug,
    }));
  });
  const bars = rangeBars(
    props.models.map((model) => model.builds.map(point)),
    g,
  );
  const placed = props.models.map((model) => {
    const first = lightest(model) as Bag;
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
        One dot per point, volume across and weight up, with lines of equal grams per litre. Builds of one model share a
        dot where their volume and weight match; the comparison table below lists every build.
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
      <For each={g.rays}>
        {(r) => (
          <g class={r.className}>
            <line class="ray" x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} />
            <text class="ray-l u-m" x={r.lx} y={r.ly} text-anchor={r.anchor}>
              {r.label}
            </text>
            <text class="ray-l u-i" x={r.lx} y={r.ly} text-anchor={r.anchor}>
              {r.labelImperial}
            </text>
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
      <For each={bars}>{(b) => <rect class="vbar" x={b.x} y={b.y} width={b.width} height={b.height} rx={b.rx} />}</For>
      <For each={leaders}>{(l) => <line class="leader" x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />}</For>
      <For each={dots}>
        {(d) => <circle class={d.r >= 6 ? "dot" : "dot dot-2"} cx={d.x} cy={d.y} r={d.r} data-m={d.model} />}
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
const MarkNote = (props: { mark: Mark }) => (
  <Show when={props.mark}>
    <span class="vh">{props.mark === "best" ? " (best)" : " (weakest)"}</span>
  </Show>
);

function ComparisonTable(props: { models: readonly CatalogueModel[] }) {
  return (
    <table data-sortable="">
      <thead>
        <tr>
          <th scope="col" class="sticky" data-sort-key="name">
            Model
          </th>
          <th scope="col" data-sort-key="fabric">
            Fabric
          </th>
          <th scope="col" data-sort-key="capacity">
            Volume
          </th>
          <th scope="col" data-sort-key="weight">
            Weight
          </th>
          <th scope="col" data-sort-key="gpl" data-sort-label="weight per volume" data-sort-imperial="inverse">
            <span class="u-m">g/L</span>
            <span class="u-i">L/lb</span>
          </th>
        </tr>
      </thead>
      <tbody>
        <For each={tableRows(props.models)}>
          {(row) => (
            <tr data-build={row.build.slug} data-maker={row.model.brand} data-fabric={formatFabric(row.build.fabric)}>
              <th scope="row" class="sticky" data-sort-value={row.build.name}>
                <a href={bagPath(row.model.slug)}>{row.build.name}</a>
                <span class="sub">
                  {row.model.brand}
                  {row.model.builds.length > 1
                    ? ` · ${row.model.builds.indexOf(row.build) + 1} of ${row.model.builds.length} builds`
                    : ""}
                </span>
              </th>
              <td data-sort-value={formatFabric(row.build.fabric)}>{formatFabric(row.build.fabric)}</td>
              <td class="num" data-sort-value={String(row.build.capacityLitres)}>
                <Litres l={row.build.capacityLitres} />
              </td>
              <td class={markClass(row.marks.weight)} data-sort-value={String(row.build.weightGrams)}>
                <Weight g={row.build.weightGrams} />
                <MarkNote mark={row.marks.weight} />
              </td>
              <td class={markClass(row.marks.gramsPerLitre)} data-sort-value={row.gramsPerLitre.toFixed(1)}>
                <PerLitre v={row.gramsPerLitre} />
                <MarkNote mark={row.marks.gramsPerLitre} />
              </td>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

/**
 * The two fabric families (v29's copy: it describes the fabrics, not any bag's owner), each linking to the fabric
 * note that sources its claims (v29's anchors).
 */
export const FAMILIES = [
  {
    name: "ULTRA 200X",
    href: `${fabricPath("ultra")}#numbers`,
    text: "200-denier face. Challenge calls it its most popular style.",
  },
  {
    name: "ULTRA 200TX / 400TX",
    href: `${fabricPath("ultra")}#x-tx`,
    text: "The X fabric plus a 70d recycled-polyester ripstop backer, for durability and stitch-holding. Same tear and abrasion figures as X, more weight.",
  },
  {
    name: "ULTRA 400X",
    href: `${fabricPath("ultra")}#claims`,
    text: "400-denier face. Challenge's own claim: about 20% lighter, with four times the abrasion resistance of other 400d UHMWPE fabrics. It names no comparison fabric or test.",
  },
  {
    name: "ALUULA Graflyte",
    href: fabricPath("graflyte"),
    text: "UHMWPE monomaterial, 100% polyethylene per Db, which calls it UV-resistant, water-resistant and ready to recycle. A laminate of mixed polymers can’t claim that. No test data published yet.",
  },
] as const;

export function ListingPage(props: {
  models: readonly CatalogueModel[];
  drawings: Readonly<Record<string, DrawingSet>>;
}) {
  const models = modelsByLightest(props.models);
  // A section that lists no builds still builds: the hero says so, and nothing below it is worked out from an empty
  // set (ranges, chart geometry), so every bag page builds as usual.
  if (models.length === 0) {
    return (
      <header class="hero">
        <h1 class="display">UHMWPE backpacks</h1>
        <p class="thin">EDC and travel packs in Challenge ULTRA and ALUULA Graflyte</p>
        <p class="lede empty">No backpacks are listed in this section yet.</p>
      </header>
    );
  }
  const stats = listingStats(models);
  const rows = tableRows(models);
  const rates = rows.map((r) => r.gramsPerLitre);
  const makers = [...new Set(models.map((m) => m.brand))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return (
    <>
      <header class="hero">
        <h1 class="display">UHMWPE backpacks</h1>
        <p class="thin">EDC and travel packs in Challenge ULTRA and ALUULA Graflyte</p>
        <p class="lede">
          {stats.models} backpacks from {stats.makers} brands, <Spread range={stats.capacity} as={asLitres} />.
        </p>
        <p class="hero-facts">
          <span class="chip">{stats.models} packs</span>
          <span class="chip">{stats.builds} builds</span>
          <span class="chip">{stats.makers} brands</span>
          <span class="chip">
            <Spread range={stats.weight} as={asWeight} />
          </span>
        </p>
        <aside class="pscope" aria-labelledby="scopeH">
          <h2 class="pscope-h" id="scopeH">
            What’s on this page
          </h2>
          <p>
            EDC and travel backpacks with a UHMWPE fabric shell. Which fabrics count is decided fabric by fabric, on
            three tests:
          </p>
          <p class="pt">
            The fibre does real work: UHMWPE is a main structural part of the fabric, going by the maker's own
            description.
          </p>
          <p class="pt">The maker sells it as a UHMWPE fabric.</p>
          <p class="pt">
            Bags in it stand apart from the maker's nylon bags the way UHMWPE bags usually do: lighter, with the
            technical look and feel.
          </p>
          <p>
            A fabric is out if UHMWPE is only a ripstop grid or a minor reinforcement in an ordinary nylon or polyester
            weave.
          </p>
        </aside>
      </header>

      <section id="fabric" class="fabric-strip" aria-labelledby="fabricH">
        <p class="kicker">The material</p>
        <h2 class="display" id="fabricH">
          Two UHMWPE fabric families
        </h2>
        <p class="lede">
          Challenge ULTRA weaves UHMWPE, a fibre its makers rate at up to 15 times stronger than steel weight for
          weight, with high-tenacity polyester, then laminates it to a cross-ply and a waterproof PET film. ALUULA
          Graflyte is the newcomer: Db describes it as a 100% polyethylene monomaterial.
        </p>
        <div class="fabric-grid">
          <For each={FAMILIES}>
            {(f) => (
              <div class="fab-card">
                <h3>
                  <a class="fab-link" href={f.href}>
                    {f.name}
                  </a>
                </h3>
                <p>{f.text}</p>
              </div>
            )}
          </For>
        </div>
      </section>

      <section id="map" aria-labelledby="mapH">
        <p class="kicker">Where each pack sits</p>
        <h2 class="display" id="mapH">
          Weight against volume
        </h2>
        <p class="lede">
          <span class="u-m">
            The listed builds run from <PerLitre v={Math.min(...rates)} /> to <PerLitre v={Math.max(...rates)} />.
          </span>
          <span class="u-i">
            The listed builds run from <PerLitre v={Math.max(...rates)} /> to <PerLitre v={Math.min(...rates)} />.
          </span>
        </p>
        {/* Focusable so a keyboard can scroll the chart on a screen narrower than it. */}
        <section class="chart-wrap" tabindex="0" aria-label="Weight against volume chart">
          <Chart models={models} />
        </section>
      </section>

      <section id="packs" aria-labelledby="packsH">
        <p class="kicker">The packs</p>
        <h2 class="display" id="packsH">
          Spec sheets &amp; drawings
        </h2>
        <p class="lede">
          Each card shows the bag's line-art sketch, front and side, beside its weight, volume and fabric. Lightest
          first.
        </p>
        <ListingControls {...distinctOptions(models.map(cardData))} />
        {/* role="list": Safari drops the list role from a list styled with list-style: none (G4). */}
        {/* biome-ignore lint/a11y/noRedundantRoles: the role is not redundant in Safari, see above. */}
        <ol class="cards" role="list" data-list="builds">
          <For each={models}>{(model) => <Card model={model} drawing={props.drawings[model.slug]} />}</For>
        </ol>
      </section>

      <section id="table" aria-labelledby="tableH">
        <p class="kicker">Side by side</p>
        <h2 class="display" id="tableH">
          Full comparison table
        </h2>
        <p class="lede">
          Green marks the best value in a column, red the weakest. Scroll sideways on a phone — the model column stays
          put.
        </p>
        {/* Focusable so a keyboard can scroll the table when a narrow screen makes it wider than the page. */}
        <section class="table-scroll" tabindex="0" aria-label="Comparison table, scrolls sideways">
          <ComparisonTable models={models} />
        </section>
      </section>

      <section id="about" class="about" aria-labelledby="aboutH">
        <h2 class="about-h" id="aboutH">
          About and references
        </h2>
        <p class="about-p">Compiled from the makers' product pages.</p>
        <div class="refs-g">
          <h3>Makers</h3>
          <p class="refs">{makers.join(" · ")}</p>
        </div>
      </section>

      <div class="titleblock">
        <div>
          <b>Carry Journal</b>UHMWPE backpacks · EDC &amp; travel
        </div>
        <div>
          <b>Units</b>
          <span class="u-m">litres · grams</span>
          <span class="u-i">cubic inches · pounds</span>
        </div>
      </div>
    </>
  );
}

export function BagPage(props: { model: CatalogueModel; drawing: DrawingSet | undefined }) {
  const n = props.model.builds.length;
  const s = modelSummary(props.model);
  return (
    <>
      <header class="hero bag-hero">
        <p class="maker kicker">{props.model.brand}</p>
        <h1 class="display">{props.model.name}</h1>
        <p class="lede">
          {n === 1 ? "1 build" : `${n} builds`} · <Spread range={s.weight} as={asWeight} /> ·{" "}
          <Spread range={s.capacity} as={asLitres} />
        </p>
      </header>
      <section class="spec-sheet" aria-labelledby="specH">
        <h2 class="display" id="specH">
          Spec sheet
        </h2>
        <div class="card">
          <div class="card-body">
            <Sketch model={props.model} drawing={props.drawing} lazy={false} />
            <div class="card-info">
              <Specs model={props.model} />
            </div>
          </div>
        </div>
      </section>
      <div class="builds-sec">
        <h2 class="display" id="builds">
          Builds
        </h2>
        {/* Focusable so a keyboard can scroll the table when a narrow screen makes it wider than the page. */}
        <section class="table-wrap" tabindex="0" aria-labelledby="builds">
          <table>
            <thead>
              <tr>
                <th scope="col">Build</th>
                <th scope="col">Weight</th>
                <th scope="col">Capacity</th>
                <th scope="col">Fabric</th>
              </tr>
            </thead>
            <tbody>
              <For each={props.model.builds}>
                {(build) => (
                  <tr>
                    <th scope="row">{build.name}</th>
                    <td class="num">
                      <Weight g={build.weightGrams} />
                    </td>
                    <td class="num">
                      <Litres l={build.capacityLitres} />
                    </td>
                    <td>{formatFabric(build.fabric)}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </section>
      </div>
      <p class="back">
        <a href={LISTING_PATH}>All backpacks</a>
      </p>
    </>
  );
}

export function NotFoundPage() {
  return (
    <header class="hero">
      <h1>Page not found</h1>
      <p class="lede">
        There is no page at this address. The <a href={LISTING_PATH}>backpack listing</a> has every bag.
      </p>
    </header>
  );
}
