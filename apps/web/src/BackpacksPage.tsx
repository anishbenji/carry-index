import type { PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { Card } from "./Card.tsx";
import { FacetControls } from "./Controls.tsx";
import { volumePills } from "./directory.ts";
import type { DrawingScales } from "./drawing-scale.ts";
import { drawingBand, drawingScales } from "./drawing-scale.ts";
import type { DrawingSet } from "./drawings.ts";
import { singleCurrency } from "./listing-view.ts";
import { Comparison, ComparisonKey } from "./pages.tsx";
import { listingRanks, listingStats, modelsByLightest } from "./view.ts";

export type BackpackTreatment = "slim" | "without-glance" | "compact";

export function BackpacksPage(props: {
  models: readonly PublicModel[];
  drawings: Readonly<Record<string, DrawingSet>>;
  drawingScales?: DrawingScales | undefined;
  treatment?: BackpackTreatment;
}) {
  const models = modelsByLightest(props.models);
  const scales = props.drawingScales ?? drawingScales(models, props.drawings);
  const treatment = props.treatment ?? "slim";
  const priced = singleCurrency(models) !== null;
  const ranks = treatment === "slim" ? listingRanks(models) : undefined;
  return (
    <>
      <header class="hero">
        <h1 class="display">Backpacks</h1>
        <Show when={models.length > 0}>
          <nav class="jump" aria-label="Jump to a section or backpack">
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role when list-style is none. */}
            <ul class="jump-sections" role="list">
              <li>
                <a href="#packs">Specs, drawings and reviews</a>
              </li>
              <li>
                <a href="#table">Comparison table</a>
              </li>
            </ul>
            <Show when={models.length <= 20}>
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
      <section id="packs" aria-labelledby="packsH">
        <h2 class="display" id="packsH">
          Specs, drawings and reviews
        </h2>
        <Show when={models.length > 0}>
          <FacetControls volumes={volumePills(models)} />
        </Show>
        <p class="dir-count">
          <span role="status" data-count>
            {models.length === 1 ? "1 backpack" : `${models.length} backpacks`}
          </span>
        </p>
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role when list-style is none. */}
        <ol class="cards" role="list" data-facet-list="backpacks">
          <For each={models}>
            {(model) => (
              <Card
                model={model}
                drawing={props.drawings[model.slug]}
                pxPerMm={scales[drawingBand(model)]?.pxPerMm ?? 0}
                rank={ranks?.get(model.slug)}
                treatment={treatment}
              />
            )}
          </For>
        </ol>
      </section>
      <Show when={models.length > 0}>
        <section id="table" aria-labelledby="tableH">
          <h2 class="display" id="tableH">
            Comparison table
          </h2>
          <ComparisonKey priced={priced} />
          <Comparison models={models} priced={priced} stats={listingStats(models)} caption="Backpacks side by side" />
        </section>
      </Show>
    </>
  );
}
