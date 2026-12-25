import type { PublicCatalogue, PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { Card } from "./Card.tsx";
import { FacetControls } from "./Controls.tsx";
import { COMPARE_FABRICS_PATH, FABRICS_PATH } from "./content-routes.ts";
import { filterModels, makerLabels, TYPE_SECTIONS, volumePills } from "./directory.ts";
import type { DrawingScales } from "./drawing-scale.ts";
import { bagPxPerMm, drawingScales, listingSet } from "./drawing-scale.ts";
import { openingKey } from "./drawing-sets.ts";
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
  FabricIntro,
  packableBuilds,
  packableLabel,
  RefList,
  Unbroken,
} from "./pages.tsx";
import type { BackpackFallback, FabricPage } from "./routes.ts";
import { BACKPACKS_PATH, bagPath, CARDS_IN_HTML, FABRIC_PAGES, fabricTitle, listPath, pageNumber } from "./routes.ts";
import { sharedScale } from "./scripts/listing-rules.ts";
import { listingRanks, listingStats, modelSummary, modelsByLightest, sizedModels } from "./view.ts";

/** The bags on a list's other pages, whose cards the browser builds from the files named `build`; this one shows `after`. */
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
  /** The key's fabrics by colour, empty where the list has no bag in one, and none at all for a one-fabric list. */
  fabrics: string[];
  phoneRays: string;
  wideRays: string;
  short: boolean;
  /** Whether any bag has marks of two sizes, a bar between them, a mark moved beside another or one in more than one fabric. */
  sizes: boolean;
  bars: boolean;
  moved: boolean;
  split: boolean;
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
  fabric?: FabricPage | undefined;
  fallback?: BackpackFallback;
  group?: import("./directory.ts").CombinedListing;
}) {
  const models = modelsByLightest(props.models, props.fabric !== undefined);
  const types = props.group?.types
    .filter((type) => models.some((m) => m.category === type))
    .map((value) => ({ value, label: TYPE_SECTIONS[value].name }));
  const makerNames = new Set(models.flatMap((model) => [model.brand, model.collab]));
  const scales =
    props.drawingScales ?? drawingScales(models, props.drawings, undefined, undefined, [], props.group?.drawingScale);
  const mixed = singleCurrency(models) === null;
  const priced = models.some((model) => modelSummary(model).priced > 0);
  const ranks = props.group
    ? undefined
    : listingRanks(models, props.fabric ? `${props.fabric.name} backpack` : "backpack");
  const numbered = models.length > CARDS_IN_HTML && props.fallback !== "compare";
  const current = pageNumber(props.fallback);
  const start = numbered && props.later ? (current - 1) * CARDS_IN_HTML : 0;
  const inHtml = models.slice(start, props.later && start + props.later.after);

  // Use the actual card factor, including individual fit adjustments. Zero means no measured drawing.
  const factors = models.map((model) =>
    props.drawings[openingKey(model)] && modelSummary(model).versions[0]?.dimensionsMm?.height
      ? bagPxPerMm(scales, model)
      : 0,
  );
  const distinct = [...new Set([0, ...factors])];
  const groups = factors.map((factor) => distinct.indexOf(factor));
  const scaleNote = (page: number[], interactive = false) => {
    const shared = sharedScale(page);
    if (!shared && !interactive) return null;
    const text = models.some((model) => {
      const set = props.drawings[openingKey(model)];
      return set && !set.side;
    })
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
  const name = props.group?.title ?? (props.fabric ? fabricTitle(props.fabric) : "Backpacks");
  const pagesLabel = props.group ? `${name} pages` : "Backpack pages";
  const pageLinks = Array.from({ length: Math.ceil(models.length / CARDS_IN_HTML) }, (_, i) => ({
    n: i + 1,
    href: i === 0 ? base : `${base}/page/${i + 1}`,
  }));
  const card = (model: PublicModel) => (
    <Card
      mixed={mixed}
      model={model}
      drawing={listingSet(model, props.drawings[openingKey(model)])}
      pxPerMm={bagPxPerMm(scales, model)}
      rank={ranks?.get(model.slug)}
      combined={!!props.group}
      geometry={props.cardGeometry}
      filtered
    />
  );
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
            <Unbroken
              text={`${props.fabric ? `Weights and prices cover ${props.fabric.name} versions only. ` : ""}The lightest version is not always the cheapest.`}
            />
          </p>
        </div>
        <Comparison data={data} caption={`${name} side by side`} inline={!props.fallback} backpacks />
      </section>
    );
  };
  if (props.fallback === "compare")
    return (
      <>
        <header class="hero bhero">
          <h1 class="display">{name} · Comparison</h1>
          <nav class="thin" aria-label={pagesLabel}>
            <For each={pageLinks}>
              {({ n, href }) => (
                <>
                  {n > 1 && " · "}
                  <a href={href}>Page {n}</a>
                </>
              )}
            </For>
          </nav>
        </header>
        {comparison()}
      </>
    );
  const stats = models.length > 0 ? listingStats(models) : undefined;
  const prices = models.flatMap((m) => m.builds.flatMap((b) => (b.listPrice ? dollarAmount(b.listPrice) : [])));
  const classes = BUILD_CLASSES.filter((c) => models.some((m) => m.buildClass === c));
  const ranges = classRanges(models);
  const fabricCards = FAMILIES.filter((f) => !props.fabric || f.fabric === props.fabric.id)
    .map((f) => ({
      ...f,
      ...fabricCardUsage(models, f, props.graflyte),
    }))
    .filter((f) => f.used !== "");
  // The other fabric pages' own section already holds their one card's text.
  const fabricPages = FABRIC_PAGES.filter(({ id }) => filterModels(models, `?fabric=${id}`).length > 0);
  const gridCards = props.fabric && props.fabric.id !== "uhmwpe" ? [] : fabricCards;
  const fabrics = fabricGrid(gridCards.length);

  // A list where no bag has a volume has nothing to plot.
  const charted = sizedModels(models).length > 0;
  const sectionLinks = [
    { label: "Specs and reviews", href: "#packs" },
    ...(charted ? [{ label: "Chart", href: "#map" }] : []),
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
              when={props.fabric}
              fallback={
                <>
                  EDC and travel backpacks, compared by published weight, volume and fabric. See{" "}
                  <For each={fabricPages}>
                    {(fabric, i) => (
                      <>
                        {i() > 0 && (i() < fabricPages.length - 1 ? ", " : " and ")}
                        <a href={listPath({ fabric })}>
                          <Unbroken text={fabric.name} />
                        </a>
                      </>
                    )}
                  </For>{" "}
                  backpacks.
                </>
              }
            >
              <Unbroken text={`EDC and travel backpacks, showing ${props.fabric?.name} versions only.`} /> See{" "}
              <a href={BACKPACKS_PATH}>all backpacks</a>.
            </Show>
          )}
        </p>
        {stats && (
          <p class="hero-facts">
            {stats.capacity && (
              <span class="chip">
                <VolumeSpread range={stats.capacity} estimated={stats.capacityEstimated} />
              </span>
            )}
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
        <p class="dir-count" id={props.fabric?.id === "uhmwpe" ? "cj-filter-maker" : undefined}>
          <span id={props.fabric?.id === "uhmwpe" ? "cj-sort" : undefined} role="status" data-count>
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
        </ol>
        <Show when={numbered && props.later}>
          <nav aria-label={pagesLabel} data-pages>
            <For each={pageLinks}>
              {({ n, href }) => (
                <>
                  <a href={href} aria-current={n === current ? "page" : undefined}>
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
      </section>
      <Show when={charted}>
        <section id="map" aria-labelledby="mapH">
          <p class="kicker">Where each {props.group ? "bag" : "pack"} sits</p>
          <h2 class="display" id="mapH">
            {props.group || props.fabric ? "Weight against volume" : "Weight against volume (all backpacks)"}
          </h2>
          <Show
            when={current === 1}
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
                class={props.plot.short ? "short" : undefined}
              >
                <div class="plot-controls" inert>
                  <b></b>
                  <button type="button" hidden>
                    Clear filters
                  </button>
                  <br />
                  <select aria-label="Find a bag"></select>
                  <div class="held"></div>
                  <output aria-live="polite">
                    Choose a bag to see its {props.plot.fabrics.length ? "fabrics" : "versions"} and weights. Tap again
                    to cycle through nearby bags.
                  </output>
                  <strong hidden></strong>
                  <span class="sr-only" aria-live="polite"></span>
                </div>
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
                      height={props.plot.short ? 560 : 1120}
                      src={props.plot.wide}
                      alt={`${props.group ? "Bag" : "Backpack"} weights in grams against volume in litres. The comparison table lists every ${noun}.`}
                    />
                  </picture>
                  <div>
                    <svg
                      class="chart"
                      role="img"
                      aria-label={`Weight against volume. The comparison table lists every ${noun}.`}
                      font-size="12"
                      font-weight="650"
                    >
                      <g class="contrast-guides">
                        <svg aria-hidden="true" viewBox={`0 0 348 ${props.plot.short ? 560 : 1000}`}>
                          <path class="ray" d={props.plot.phoneRays} />
                        </svg>
                        <svg aria-hidden="true" viewBox={`0 0 1082 ${props.plot.short ? 560 : 1120}`}>
                          <path class="ray" d={props.plot.wideRays} />
                        </svg>
                      </g>
                    </svg>
                  </div>
                  <svg class="touch-axes" font-weight="650" aria-hidden="true" />
                </div>
                <small>
                  <Show when={props.plot.fabrics.length > 0}>
                    <bdi>
                      <For each={props.plot.fabrics.filter(Boolean)}>{(name) => <bdi>{name}</bdi>}</For>
                    </bdi>
                    <bdi>
                      <For each={props.plot.fabrics}>{(name) => <span hidden={!name}>{name}</span>}</For>
                    </bdi>
                  </Show>
                  {[
                    classes.length > 1 && `${classes.map((c) => `${MARKS[c]} ${CLASS_NAMES[c]}`).join(" ")}.`,
                    props.plot.split && "A split mark shows more than one fabric.",
                    props.plot.sizes && "The largest mark shows the lightest version.",
                    props.plot.bars && "Bars join the lightest and heaviest versions.",
                    props.plot.moved && "Marks at the same volume can shift up to 0.4 L either way.",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                </small>
              </div>
            ) : (
              props.group && (
                <>
                  <Chart preset={props.group.chart} models={models} backpacks />
                  <p class="legend">
                    <For each={classes}>{(c) => <span class={`lg c-${c}`}>{CLASS_NAMES[c]}</span>}</For>
                  </p>
                </>
              )
            )}
          </Show>
        </section>
      </Show>
      <Show when={fabricCards.length > 0}>
        <section id="fabric" class="fabric-strip" aria-labelledby="fabricH">
          <Show when={!props.fabric} fallback={props.fabric && <FabricIntro fabric={props.fabric} />}>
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
          <Show when={gridCards.length > 0}>
            <div class={fabrics.grid}>
              <For each={gridCards}>
                {(f, i) => (
                  <div class={fabrics.card(i())}>
                    <h3>
                      <a class="fab-link" href={f.href}>
                        {f.name}
                      </a>
                    </h3>
                    <p>
                      <Unbroken text={f.text} />
                    </p>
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
          </Show>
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
