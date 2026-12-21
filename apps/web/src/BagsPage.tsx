import type { PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { FacetControls } from "./Controls.tsx";
import { directorySections, entryTokens, typePath, versionTokens, volumePills } from "./directory.ts";
import { groupThousands } from "./format.ts";
import { cardKeys, makerLine, singleCurrency, sortPrice } from "./listing-view.ts";
import { VolumeSpread, WeightSpread } from "./measures.tsx";
import { bagPath, versionPath } from "./routes.ts";
import { formatPounds } from "./scripts/units.ts";
import type { Figures } from "./scripts/version-selection.ts";
import { modelSummary, poundsOf, statusText, versionName } from "./view.ts";

const ends = (range: readonly [number, number] | null | undefined) => ({
  low: range?.[0],
  high: range && range[0] !== range[1] ? range[1] : undefined,
});

/** One bag of the directory. Its data attributes are what links and the facets filter and sort by. */
function Row(props: { model: PublicModel; mixed: boolean; brief: boolean }) {
  const model = props.model;
  const s = modelSummary(model);
  const keys = cardKeys(model, props.mixed);
  const weight = ends(keys.weight);
  const capacity = ends(keys.capacity);
  const only = s.count === 1 ? versionTokens(s.versions[0]) : undefined;
  // The bag's line says "Limited edition" only when every version is one; otherwise each limited version says it.
  const allLimited = s.versions.every((b) => b.limited);
  const status = statusText(allLimited, s.versions[0]?.discontinued !== undefined);
  return (
    <li
      id={`bag-${model.slug}`}
      data-model={model.slug}
      data-figures={
        s.count > 1
          ? JSON.stringify(
              s.versions.map(
                (b): Figures => [
                  b.slug,
                  b.weightGrams,
                  b.capacityLitres,
                  sortPrice(b.listPrice, props.mixed) ?? "",
                  b.gramsPerLitre,
                  b.imperialWeight.pounds,
                  formatPounds(b.imperialWeight).split(" ")[0] ?? "",
                  groupThousands(b.weightGrams),
                ],
              ),
            )
          : undefined
      }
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
        <Show when={status}>{status} · </Show>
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
                <li data-version={build.slug} data-t={data.t} data-vol={data.vol}>
                  <a href={versionPath(model.slug, build.slug)}>{versionName(build)}</a>
                  <Show when={!allLimited && build.limited}> · Limited edition</Show>
                </li>
              );
            }}
          </For>
        </ul>
      </Show>
    </li>
  );
}

/**
 * `/bags`: every bag in text, a section per type, by maker then model (ADR-0056). `brief` drops the weights. A section's
 * heading links to its type's page only when `typePages` names it: a type without a page has `/bags#<id>` as its short
 * address, so a link there would only come back.
 */
export function BagsPage(props: {
  models: readonly PublicModel[];
  brief?: boolean | undefined;
  typePages?: readonly string[] | undefined;
}) {
  const mixed = singleCurrency(props.models) === null;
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
      <FacetControls volumes={volumePills(props.models)} />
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
                {props.typePages?.includes(section.id) ? <a href={typePath(section)}>{section.name}</a> : section.name}
              </h2>
              {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
              <ul role="list">
                <For each={section.models}>
                  {(model) => <Row mixed={mixed} model={model} brief={props.brief === true} />}
                </For>
              </ul>
            </section>
          )}
        </For>
      </div>
    </>
  );
}
