import type { PublicModel } from "@cj/schema";
import { For, Show } from "solid-js";
import { FacetControls } from "./Controls.tsx";
import {
  directoryPages,
  directorySections,
  directoryTotal,
  entryTokens,
  headingLink,
  sectionPages,
  versionTokens,
} from "./directory.ts";
import { fabricGrade, formatFabric, NNBSP } from "./format.ts";
import { cardKeys, figuresText, makerLine, singleCurrency } from "./listing-view.ts";
import { VolumeSpread, WeightSpread } from "./measures.tsx";
import { bagPath, bagsPagePath, versionPath } from "./routes.ts";
import { NO_VOLUME } from "./scripts/listing-rules.ts";
import { formatPounds } from "./scripts/units.ts";
import { isEstimated, modelSummary, poundsOf, statusText, versionName, volumeRange } from "./view.ts";

/** What the sort reads on a bag of one version. With several, the script works it out from `data-figures` (`bagValue`). */
const sortValues = (keys: ReturnType<typeof cardKeys>) => ({
  "data-weight-g": keys.weight[0],
  "data-capacity-l": keys.capacity?.[0],
  "data-price": keys.price?.[0],
  "data-gpl": keys.gramsPerLitre?.[0],
  "data-fabric-sort": keys.fabricSort,
});

/** One bag of the directory. Its data attributes are what links and the facets filter and sort by. */
function Row(props: { model: PublicModel; mixed: boolean; brief: boolean }) {
  const model = props.model;
  const s = modelSummary(model);
  const keys = cardKeys(model, props.mixed);
  const only = s.count === 1 ? versionTokens(s.versions[0]) : undefined;
  // The bag's line gives a status only when every version has it; otherwise each version that has it says it.
  const allLimited = s.versions.every((b) => b.limited);
  const allDiscontinued = !s.onSale;
  const status = statusText(allLimited, allDiscontinued);
  return (
    <li
      id={`bag-${model.slug}`}
      data-model={model.slug}
      data-figures={
        s.count > 1
          ? figuresText(
              model,
              (b) => fabricGrade(b) || formatFabric(b.fabric),
              props.mixed,
              (b) => formatPounds(b.imperialWeight).split(NNBSP)[0] ?? "",
            )
          : undefined
      }
      data-maker={keys.maker}
      {...(s.count > 1 ? {} : sortValues(keys))}
      data-t={[entryTokens(model), only?.t].filter(Boolean).join(" ")}
      data-vol={only?.vol}
    >
      <a href={bagPath(model.slug)}>
        {makerLine(model)} {model.name}
      </a>
      <span class="dir-facts">
        <Show when={status}>{status} · </Show>
        <Show when={volumeRange(s.current)} fallback={<span class="litres">{NO_VOLUME}</span>}>
          {(range) => <VolumeSpread range={range()} estimated={isEstimated(model)} />}
        </Show>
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
              const own = statusText(
                !allLimited && build.limited,
                !allDiscontinued && build.discontinued !== undefined,
              );
              return (
                <li data-t={data.t} data-vol={data.vol}>
                  <a href={versionPath(model.slug, build.slug)}>{versionName(build)}</a>
                  <Show when={own}> · {own}</Show>
                  {keys.capacity && build.capacityLitres === null && ` · ${NO_VOLUME}`}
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
 * heading links to the page that lists its type only when `typePages` names that page: a type without one has
 * `/bags#<id>` as its short address, so a link there would only come back.
 *
 * Past `BAGS_PER_PAGE` bags it has numbered pages (`directoryPages`), of which this is the one `number` names. Every page
 * links each type and has its id: on the type's section where it is on the page, and otherwise on its link, so that an
 * address such as `/bags#totes` still leads to the totes, without a script too.
 */
export function BagsPage(props: {
  models: readonly PublicModel[];
  number?: number | undefined;
  brief?: boolean | undefined;
  typePages?: readonly string[] | undefined;
}) {
  const mixed = singleCurrency(props.models) === null;
  const types = directorySections(props.models);
  const pages = directoryPages(props.models);
  const starts = sectionPages(pages);
  const number = props.number ?? 1;
  const path = bagsPagePath(number);
  const sections = pages[number - 1];
  if (!sections) throw new Error(`/bags has no page ${number}`);
  const here = (id: string) => sections.some((section) => section.id === id);
  // Weights would fit on some pages and not on others, and a row reads the same on all of them.
  const brief = props.brief === true || pages.length > 1;
  const total = directoryTotal(props.models);
  return (
    <>
      <header class="hero">
        <h1 class="display">Bags{number > 1 && ` · Page ${number}`}</h1>
        <Show when={types.length > 1}>
          <nav class="jump" aria-label="Jump to a type of bag">
            {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
            <ul role="list">
              <For each={types}>
                {({ id, name }) => (
                  <li id={here(id) ? undefined : id}>
                    <a href={`${starts.get(id) === path ? "" : starts.get(id)}#${id}`}>{name}</a>
                  </li>
                )}
              </For>
            </ul>
          </nav>
        </Show>
      </header>
      <FacetControls models={props.models} />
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
                <Show when={headingLink(section, props.typePages)} fallback={section.name}>
                  {(link) => (
                    <a href={link().href} aria-label={link().label}>
                      {section.name}
                    </a>
                  )}
                </Show>
              </h2>
              {/* biome-ignore lint/a11y/noRedundantRoles: Safari drops the list role from a list styled with list-style: none (G4). */}
              <ul role="list">
                <For each={section.models}>{(model) => <Row mixed={mixed} model={model} brief={brief} />}</For>
              </ul>
            </section>
          )}
        </For>
      </div>
      <Show when={pages.length > 1}>
        <nav aria-label="Bag pages" data-pages>
          <For each={pages.map((_, i) => i + 1)}>
            {(n) => (
              <>
                <a href={bagsPagePath(n)} aria-current={n === number ? "page" : undefined}>
                  Page {n}
                </a>{" "}
              </>
            )}
          </For>
        </nav>
      </Show>
    </>
  );
}
