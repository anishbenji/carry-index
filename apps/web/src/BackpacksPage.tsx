import type { PublicCatalogue, PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { Card, LaterCard } from "./Card.tsx";
import { FacetControls } from "./Controls.tsx";
import { COMPARE_FABRICS_PATH, FABRICS_PATH } from "./content-routes.ts";
import { makerLabels, TYPE_SECTIONS, volumePills } from "./directory.ts";
import type { DrawingScales } from "./drawing-scale.ts";
import { bagPxPerMm, drawingScales, listingSet } from "./drawing-scale.ts";
import type { DrawingSet } from "./drawings.ts";
import { fabricGrid } from "./fabric-grid.ts";
import {
  BUILD_CLASSES,
  CLASS_NAMES,
  cardKeys,
  classRanges,
  dollarAmount,
  fabricCardUsage,
  formatPriceRange,
  makerLine,
  singleCurrency,
} from "./listing-view.ts";
import { VolumeSpread, WeightSpread } from "./measures.tsx";
import {
  Chart,
  ClassRange,
  Comparison,
  ComparisonKey,
  comparisonData,
  FAMILIES,
  packableBuilds,
  packableLabel,
  RefList,
  UhmwpeIntro,
} from "./pages.tsx";
import type { BackpackFallback } from "./routes.ts";
import { BACKPACKS_PATH, bagPath, CARDS_IN_HTML, listPath, pageNumber, singlePageMax, UHMWPE_PATH } from "./routes.ts";
import { sharedScale } from "./scripts/listing-rules.ts";
import { listingRanks, listingStats, modelSummary, modelsByLightest } from "./view.ts";

/** The bags whose cards the browser builds from data: those past the first `after`, in the files named `build`. */
export interface LaterBags {
  build: string;
  after: number;
}

const MARKS = { structured: "●", ultralight: "■", packable: "○" };

export interface PlotFrame {
  script: string;
  url: string;
  integrity: string;
  phone: string;
  wide: string;
  fabrics: string[];
  phoneRays: string;
  wideRays: string;
}
export function BackpacksPage(props: {
  plot?: PlotFrame;
  models: readonly PublicModel[];
  graflyte?: readonly PublicModel[];
  drawings: Readonly<Record<string, DrawingSet>>;
  drawingScales?: DrawingScales | undefined;
  cardGeometry?: boolean;
  references?: PublicCatalogue["references"] | undefined;
  later?: LaterBags | undefined;
  uhmwpe?: boolean | undefined;
  fallback?: BackpackFallback;
  group?: import("./directory.ts").CombinedListing;
}) {
  const models = modelsByLightest(props.models);
  const types = props.group?.types
    .filter((type) => models.some((m) => m.category === type))
    .map((value) => ({ value, label: TYPE_SECTIONS[value].name }));
  const makerNames = new Set(models.flatMap((model) => [model.brand, model.collab]));
  const scales =
    props.drawingScales ?? drawingScales(models, props.drawings, undefined, undefined, [], props.group?.drawingScale);
  const mixed = singleCurrency(models) === null;
  const priced = models.some((model) => modelSummary(model).priced > 0);
  const ranks = props.group ? undefined : listingRanks(models, props.uhmwpe ? "UHMWPE backpack" : "backpack");
  const numbered = models.length > singlePageMax(props) && props.fallback !== "compare";
  const current = pageNumber(props.fallback);
  const start = numbered && props.later ? (current - 1) * CARDS_IN_HTML : 0;
  const inHtml = models.slice(start, props.later && start + props.later.after);

  // Use the actual card factor, including individual fit adjustments. Zero means no measured drawing.
  const factors = models.map((model) =>
    props.drawings[model.slug] && modelSummary(model).versions[0]?.dimensionsMm?.height ? bagPxPerMm(scales, model) : 0,
  );
  const distinct = [...new Set([0, ...factors])];
  const groups = factors.map((factor) => distinct.indexOf(factor));
  const scaleNote = (page: number[], interactive = false) => {
    const shared = sharedScale(page);
    if (!shared && !interactive) return null;
    const text = models.some(({ slug }) => props.drawings[slug] && !props.drawings[slug]?.side)
      ? "The front drawings share one height scale across all cards. Each card lists height, width and depth."
      : "The front and side drawings share one height scale across all cards; read the dimension labels for width and depth.";
    return (
      <p
        hidden={!shared}
        data-scales={interactive ? groups.join(" ") : undefined}
        data-note={shared ? undefined : text}
      >
        {shared ? text : ""}
      </p>
    );
  };

  const base = listPath(props);
  const noun = props.group ? "bag" : "backpack";
  const name = props.group?.title ?? (props.uhmwpe ? "UHMWPE backpacks" : "Backpacks");
  const pagesLabel = props.group ? `${name} pages` : "Backpack pages";
  const card = (model: PublicModel) => (
    <Card
      mixed={mixed}
      model={model}
      drawing={listingSet(model, props.drawings[model.slug])}
      pxPerMm={bagPxPerMm(scales, model)}
      rank={ranks?.get(model.slug)}
      combined={!!props.group}
      geometry={props.cardGeometry}
      filtered
    />
  );
  const allUhmwpe = models.length > 0 && models.every((m) => m.builds.every((b) => b.fabric === "uhmwpe"));
  const comparison = () => {
    const data = comparisonData(models);
    return (
      <section id="table" aria-labelledby="tableH">
        <p class="kicker">Every bag</p>
        <h2 class="display" id="tableH">
          Full comparison table
        </h2>
        <ComparisonKey priced={!!data.stats.price} />
        <div class="lede range-note">
          <p>
            {allUhmwpe ? "Weights and prices cover UHMWPE versions only. " : ""}The lightest version is not always the
            cheapest.
          </p>
        </div>
        <Comparison data={data} caption={`${name} side by side`} inline={!props.fallback} backpacks />
      </section>
    );
  };
  if (props.fallback && !numbered) {
    const second = props.fallback === "page/2";
    return (
      <>
        <header class="hero bhero">
          <h1 class="display">
            {name} · {second ? "Page 2" : "Comparison"}
          </h1>
          <nav class="thin" aria-label={pagesLabel}>
            <a href={base}>Page 1</a> ·{" "}
            {second ? <a href={`${base}/compare`}>Full comparison table</a> : <a href={`${base}/page/2`}>Page 2</a>}
          </nav>
        </header>
        {second ? (
          <section id="packs" class="bpacks" aria-labelledby="packsH" data-list={base}>
            <h2 class="display" id="packsH">
              Specs and reviews
            </h2>
            {scaleNote(groups.slice(CARDS_IN_HTML))}
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role when list-style is none. */}
            <ol class="cards" role="list" start={CARDS_IN_HTML + 1} data-facet-list="backpacks">
              <For each={models.slice(CARDS_IN_HTML)}>{card}</For>
            </ol>
            <h2 class="display">
              <a href={base}>{name} on page 1</a>
            </h2>
            <ul>
              <For each={models.slice(0, CARDS_IN_HTML)}>
                {(model) => (
                  <li id={`bag-${model.slug}`}>
                    <a href={bagPath(model.slug)}>{model.name}</a>
                  </li>
                )}
              </For>
            </ul>
          </section>
        ) : (
          comparison()
        )}
      </>
    );
  }
  const stats = models.length > 0 ? listingStats(models) : undefined;
  const prices = models.flatMap((m) => m.builds.flatMap((b) => (b.listPrice ? dollarAmount(b.listPrice) : [])));
  const classes = BUILD_CLASSES.filter((c) => models.some((m) => m.buildClass === c));
  const ranges = classRanges(models);
  const fabricCards = FAMILIES.map((f) => ({
    ...f,
    ...fabricCardUsage(models, f, props.graflyte),
  })).filter((f) => f.used !== "");
  const fabrics = fabricGrid(fabricCards.length);

  const sectionLinks = [
    { label: "Specs and reviews", href: "#packs" },
    { label: "Chart", href: "#map" },
    ...(fabricCards.length > 0 ? [{ label: "Fabrics", href: "#fabric" }] : []),
    { label: "Comparison table", href: numbered ? `${base}/compare` : "#table" },
    { label: "References", href: "#about" },
  ];

  return (
    <>
      <header class="hero bhero">
        <h1 class="display">
          {name}
          {numbered && ` · Page ${current}`}
        </h1>
        <p class="thin">
          {props.group ? (
            "Weight, volume and fabric for each version."
          ) : (
            <Show
              when={props.uhmwpe}
              fallback={
                <>
                  EDC and travel backpacks, compared by published weight, volume and fabric. See{" "}
                  <a href={UHMWPE_PATH}>UHMWPE backpacks</a>.
                </>
              }
            >
              EDC and travel backpacks in UHMWPE fabrics, compared by published weight, volume and fabric. See{" "}
              <a href={BACKPACKS_PATH}>all backpacks</a>.
            </Show>
          )}
        </p>
        {stats && (
          <p class="hero-facts">
            <span class="chip">
              <VolumeSpread range={stats.capacity} />
            </span>
            <span class="chip">
              <WeightSpread grams={stats.weight} pounds={stats.pounds} />
            </span>
            <Show when={prices.length > 0}>
              <span class="chip">
                {formatPriceRange({ currency: "USD", min: Math.min(...prices), max: Math.max(...prices) })}
              </span>
            </Show>
          </p>
        )}
        <Show when={models.length > 0}>
          <nav class="jump" aria-label={props.group ? "Jump to a section or bag" : "Jump to a section or backpack"}>
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role when list-style is none. */}
            <ul class="jump-sections" role="list">
              <For each={sectionLinks}>
                {(link) => (
                  <li>
                    <a href={link.href}>{link.label}</a>
                  </li>
                )}
              </For>
            </ul>
            <Show when={models.length <= CARDS_IN_HTML}>
              {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role when list-style is none. */}
              <ul role="list">
                <For each={models}>
                  {(model) => (
                    <li>
                      <a href={`#bag-${model.slug}`}>{model.name}</a>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </nav>
        </Show>
      </header>
      <section id="packs" class="bpacks" aria-labelledby="packsH" data-list={base}>
        <h2 class="display" id="packsH">
          Specs and reviews
        </h2>
        {scaleNote(numbered ? groups.slice(start, start + inHtml.length) : groups, true)}
        <Show when={models.length > 0}>
          <FacetControls
            types={types}
            volumes={volumePills(models)}
            makers={makerLabels(models)}
            priced={!props.group && priced}
            fabrics={!props.group && new Set(models.map((m) => cardKeys(m).fabricSort)).size > 1}
          />
        </Show>
        {/* Without scripts, the old controls' bookmarks lead to the start of the full list (ADR-0056). */}
        <p class="dir-count" id={props.uhmwpe ? "cj-filter-maker" : undefined}>
          <span id={props.uhmwpe ? "cj-sort" : undefined} role="status" data-count>
            {props.group
              ? `${models.length} ${models.length === 1 ? "bag" : "bags"}`
              : models.length === 1
                ? "1 backpack"
                : `${models.length} backpacks`}
          </span>
        </p>
        <ol
          class="cards"
          // biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role when list-style is none.
          role="list"
          data-facet-list="backpacks"
          data-types={types && types.length > 1 ? types.map((type) => type.value).join(" ") : undefined}
          data-later={props.later?.build}
        >
          <For each={inHtml}>{card}</For>
          <For each={numbered ? [] : models.slice(inHtml.length)}>{(model) => <LaterCard model={model} />}</For>
        </ol>
        <Show when={numbered && props.later}>
          <nav aria-label={pagesLabel} data-pages>
            <For each={Array.from({ length: Math.ceil(models.length / CARDS_IN_HTML) }, (_, i) => i + 1)}>
              {(n) => (
                <>
                  <a href={n === 1 ? base : `${base}/page/${n}`} aria-current={n === current ? "page" : undefined}>
                    Page {n}
                  </a>{" "}
                </>
              )}
            </For>
            <a id="table" href={`${base}/compare`}>
              Full comparison table
            </a>
          </nav>
          <ul data-other aria-label={props.group ? "Bags on other pages" : "Backpacks on other pages"}>
            <For each={models.filter((model) => !inHtml.includes(model))}>
              {(model) => (
                <li id={`bag-${model.slug}`}>
                  <a href={bagPath(model.slug)}>
                    {makerLine(model)} {model.name}
                  </a>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <Show when={!numbered && props.later}>
          <noscript>
            <nav class="thin" aria-label="Backpack pages">
              <a href={`${base}/page/2`}>
                Page 2 ·{" "}
                {models.length === CARDS_IN_HTML + 1
                  ? "1 more backpack"
                  : `${models.length - CARDS_IN_HTML} more backpacks`}
              </a>{" "}
              · <a href={`${base}/compare`}>Full comparison table</a>
            </nav>
          </noscript>
        </Show>
      </section>
      <Show when={models.length > 0}>
        <section id="map" aria-labelledby="mapH">
          <p class="kicker">Where each {props.group ? "bag" : "pack"} sits</p>
          <h2 class="display" id="mapH">
            {props.group || props.uhmwpe ? "Weight against volume" : "Weight against volume (all backpacks)"}
          </h2>
          <Show
            when={current === 1 || props.uhmwpe}
            fallback={
              <p class="lede">
                <a data-chart href={`${base}#map`}>
                  Chart on page 1
                </a>
              </p>
            }
          >
            {!props.group && (
              <p class="lede">
                <ClassRange label="Ultralight packs" range={ranges.ultralight} />
                <ClassRange
                  label="Structured packs"
                  range={ranges.structured}
                  tail=" Frames, padding and heavier zips add weight."
                />
                <ClassRange label={packableLabel(models)} range={ranges.packable} one={packableBuilds(models) === 1} />
              </p>
            )}
            {props.plot ? (
              <div
                id="vplot"
                data-src={props.plot.script}
                data-json={props.plot.url}
                data-integrity={props.plot.integrity}
                data-scale={props.group?.scale}
              >
                <div class="plot-controls"></div>
                {/* In the page from the start, so its lines are held open at any width and in any font. */}
                <div class="plot-zoom" inert>
                  <button type="button" aria-label="Zoom out">
                    −
                  </button>
                  <button type="button" aria-label="Zoom in">
                    +
                  </button>
                  <button type="button" aria-label="Reset zoom">
                    Reset
                  </button>
                  <button type="button">Zoom to these</button>
                  <button type="button">Compare</button>
                  <div hidden>
                    <button type="button" aria-label="Move left">
                      ←
                    </button>
                    <button type="button" aria-label="Move up">
                      ↑
                    </button>
                    <button type="button" aria-label="Move down">
                      ↓
                    </button>
                    <button type="button" aria-label="Move right">
                      →
                    </button>
                  </div>
                </div>
                <div class="chart-wrap">
                  <picture>
                    <source media="(max-width:600px)" srcset={props.plot.phone} />
                    <img
                      loading="lazy"
                      width="1082"
                      height="1120"
                      src={props.plot.wide}
                      alt={`${props.group ? "Bag" : "Backpack"} weights in grams against volume in litres. The comparison table lists every ${noun}.`}
                    />
                  </picture>
                  <svg
                    class="chart"
                    role="img"
                    aria-label={`Weight against volume. The comparison table lists every ${noun}.`}
                    font-size="12"
                    font-weight="650"
                  >
                    <g class="contrast-guides">
                      <svg aria-hidden="true" viewBox="0 0 348 1000">
                        <path class="ray" d={props.plot.phoneRays} />
                      </svg>
                      <svg aria-hidden="true" viewBox="0 0 1082 1120">
                        <path class="ray" d={props.plot.wideRays} />
                      </svg>
                    </g>
                  </svg>
                </div>
                <small>
                  <For each={props.plot.fabrics}>{(name) => <span hidden={!name}>{name}</span>}</For>
                  <br />
                  {`${classes.map((c) => `${MARKS[c]} ${CLASS_NAMES[c]}`).join(" ")}. The largest mark shows the lightest build. Bars join the lightest and heaviest builds. Marks at the same volume can shift up to 0.4 L either way.`}
                </small>
              </div>
            ) : (
              <>
                <Chart preset={props.group?.chart} models={models} backpacks uhmwpe={props.uhmwpe} />
                <p class="legend">
                  <For each={classes}>{(c) => <span class={`lg c-${c}`}>{CLASS_NAMES[c]}</span>}</For>
                </p>
              </>
            )}
          </Show>
        </section>
      </Show>
      <Show when={fabricCards.length > 0}>
        <section id="fabric" class="fabric-strip" aria-labelledby="fabricH">
          <Show when={!props.uhmwpe} fallback={<UhmwpeIntro />}>
            <p class="kicker">The materials</p>
            <h2 class="display" id="fabricH">
              Fabrics in these {props.group ? "bags" : "backpacks"}
            </h2>
            <p class="lede">
              See <a href={FABRICS_PATH}>fabric construction</a> and{" "}
              <a href={COMPARE_FABRICS_PATH}>compare backpack fabrics</a>.
            </p>
          </Show>
          {/* Shows the finished introduction while the grid is still arriving (listing.css). */}
          <span hidden />
          <div class={fabrics.grid}>
            <For each={fabricCards}>
              {(f, i) => (
                <div class={fabrics.card(i())}>
                  <h3>
                    <a class="fab-link" href={f.href}>
                      {f.name}
                    </a>
                  </h3>
                  <p>{f.text}</p>
                  <p class="used">
                    Used by: {f.used}
                    <Show when={f.more > 0}>
                      {" "}
                      <a href={f.list}>and {f.more} more</a>
                    </Show>
                  </p>
                </div>
              )}
            </For>
          </div>
        </section>
      </Show>
      <Show when={!numbered && models.length > 0}>{comparison()}</Show>
      <section id="about" class="about" aria-labelledby="aboutH">
        <h2 class="about-h" id="aboutH">
          About and references
        </h2>
        <p class="about-p">
          Carry Journal is a hobby site. I’m grateful to the makers, reviewers and owners who shared their work.
        </p>
        <p class="about-p">
          Where a maker gives a weight or a size in one unit system only, the other is worked out here. On the cards,
          converted sizes are rounded to the whole centimetre.
        </p>
        <p class="about-p">Reviews, videos and owner posts are linked on each bag’s page.</p>
        <Show when={props.references?.makers}>
          {(makers) => (
            <RefList
              id="ref-makers"
              title="Makers"
              items={makers()
                .filter((m) => makerNames.has(m.name))
                .map((m) => ({ name: m.name, title: null, url: m.url }))}
            />
          )}
        </Show>
      </section>
    </>
  );
}
