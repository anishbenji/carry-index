import type { PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { FacetControls } from "./Controls.tsx";
import { directorySections, entryTokens, versionTokens } from "./directory.ts";
import { cardKeys, makerLine } from "./listing-view.ts";
import { VolumeSpread, WeightSpread } from "./measures.tsx";
import { bagPath, versionPath } from "./routes.ts";
import { passes, range, VOLUME_BANDS } from "./scripts/listing-rules.ts";
import { modelSummary, poundsOf, versionName } from "./view.ts";

const ends = (range: readonly [number, number] | null | undefined) => ({
  low: range?.[0],
  high: range && range[0] !== range[1] ? range[1] : undefined,
});

/** One bag of the directory. Its data attributes are what links and the facets filter and sort by. */
function Row(props: { model: PublicModel; brief: boolean }) {
  const model = props.model;
  const s = modelSummary(model);
  const keys = cardKeys(model);
  const weight = ends(keys.weight);
  const capacity = ends(keys.capacity);
  const only = s.count === 1 ? versionTokens(s.versions[0]) : undefined;
  return (
    <li
      id={`bag-${model.slug}`}
      data-model={model.slug}
      data-maker={keys.maker}
      data-weight-g={weight.low}
      data-weight-max={weight.high}
      data-capacity-l={capacity.low}
      data-capacity-max={capacity.high}
      data-price={keys.price?.[0]}
      data-gpl={keys.gramsPerLitre[0]}
      data-t={[entryTokens(model), only?.t].filter(Boolean).join(" ")}
      data-vol={only?.vol}
    >
      <a href={bagPath(model.slug)}>
        {makerLine(model)} {model.name}
      </a>
      <span class="dir-facts">
        <VolumeSpread range={keys.capacity} />
        <Show when={!props.brief}>
          {" · "}
          <WeightSpread grams={keys.weight} pounds={poundsOf(s.pounds)} />
        </Show>
      </span>
      <Show when={s.count > 1}>
        {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
        <ul role="list" aria-label={`${model.name} versions`}>
          <For each={s.versions}>
            {(build) => {
              const data = versionTokens(build);
              return (
                <li data-t={data.t} data-vol={data.vol}>
                  <a href={versionPath(model.slug, build.slug)}>{versionName(build)}</a>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </li>
  );
}

/** `/bags`: every bag in text, a section per type, by maker then model (ADR-0056). `brief` drops the weights. */
export function BagsPage(props: { models: readonly PublicModel[]; brief?: boolean | undefined }) {
  const sections = directorySections(props.models);
  const total = sections.reduce((sum, section) => sum + section.models.length, 0);
  return (
    <>
      <header class="hero">
        <h1 class="display">Bags</h1>
        <Show when={sections.length > 1}>
          <nav class="jump" aria-label="Jump to a type of bag">
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
            <ul role="list">
              <For each={sections}>
                {(section) => (
                  <li>
                    <a href={`#${section.id}`}>{section.name}</a>
                  </li>
                )}
              </For>
            </ul>
          </nav>
        </Show>
      </header>
      <FacetControls
        volumes={VOLUME_BANDS.map((value) => {
          const band = range(value);
          if (!band) throw new Error(`Invalid volume band: ${value}`);
          return {
            value,
            count: sections
              .flatMap((section) => section.models)
              .filter((model) =>
                model.builds.some((build) => passes({ g: [], v: [band], o: "" }, "", versionTokens(build).vol)),
              ).length,
          };
        }).filter((band) => band.count > 0)}
      />
      <p class="dir-count">
        <span role="status" data-count>
          {total === 1 ? "1 bag" : `${total} bags`}
        </span>
      </p>
      {/* `<div class="dir"` marks the end of the first view for the size budget (route-budgets.json). */}
      <div class="dir">
        <For each={sections}>
          {(section) => (
            <section id={section.id} aria-labelledby={`${section.id}-h`} data-group>
              <h2 class="display" id={`${section.id}-h`}>
                {section.name}
              </h2>
              {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
              <ul role="list">
                <For each={section.models}>{(model) => <Row model={model} brief={props.brief === true} />}</For>
              </ul>
            </section>
          )}
        </For>
      </div>
    </>
  );
}
