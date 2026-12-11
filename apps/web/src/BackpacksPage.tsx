import type { PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { Card } from "./Card.tsx";
import { FacetControls } from "./Controls.tsx";
import { volumePills } from "./directory.ts";
import type { DrawingSet } from "./drawings.ts";
import { fabricGrade, formatFabric } from "./format.ts";
import { makerLine } from "./listing-view.ts";
import { Litres, Weight } from "./measures.tsx";
import { SortHead } from "./pages.tsx";
import { versionPath } from "./routes.ts";
import { formatCardWeight } from "./scripts/units.ts";
import { listingRanks, modelsByLightest, versionName } from "./view.ts";

export type BackpackTreatment = "slim" | "without-glance" | "compact";

function BackpackTable(props: { models: readonly PublicModel[] }) {
  const versions = props.models
    .flatMap((model) => model.builds.map((build) => ({ model, build })))
    .sort((a, b) => a.build.weightGrams - b.build.weightGrams);
  return (
    <section id="table" aria-labelledby="tableH">
      <h2 class="display" id="tableH">
        Comparison table
      </h2>
      <section class="table-scroll" tabindex="0" aria-labelledby="table-cap">
        <table data-sortable="">
          <caption id="table-cap" class="sr-only">
            Backpack versions side by side
          </caption>
          <thead>
            <tr>
              <SortHead sortKey="name" sticky content={() => "Model"} />
              <SortHead sortKey="fabric" content={() => "Fabric"} />
              <SortHead sortKey="capacity" num content={() => "Volume"} />
              <SortHead sortKey="weight" sorted num content={() => "Weight"} />
            </tr>
          </thead>
          <tbody>
            <For each={versions}>
              {({ model, build }) => (
                <tr data-compare-model={model.slug} data-version={build.slug}>
                  <th scope="row" class="sticky" data-sort-value={`${makerLine(model)} ${model.name}`}>
                    <a href={versionPath(model.slug, build.slug)}>
                      {makerLine(model)} {model.name}
                      <Show when={model.builds.length > 1}>
                        <span class="version-count"> · {versionName(build)}</span>
                      </Show>
                    </a>
                  </th>
                  <td>{fabricGrade(build) || formatFabric(build.fabric)}</td>
                  <td class="num" data-sort-value={build.capacityLitres}>
                    <Litres l={build.capacityLitres} />
                  </td>
                  <td class="num" data-sort-value={build.weightGrams}>
                    <Weight g={build.weightGrams} imperial={formatCardWeight(build.imperialWeight)} />
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </section>
      <p class="sr-only" role="status" data-table-status />
    </section>
  );
}

export function BackpacksPage(props: {
  models: readonly PublicModel[];
  drawings: Readonly<Record<string, DrawingSet>>;
  treatment?: BackpackTreatment;
}) {
  const models = modelsByLightest(props.models);
  const treatment = props.treatment ?? "slim";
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
                pxPerMm={0}
                rank={ranks?.get(model.slug)}
                treatment={treatment}
              />
            )}
          </For>
        </ol>
      </section>
      <Show when={models.length > 0}>
        <BackpackTable models={models} />
      </Show>
    </>
  );
}
