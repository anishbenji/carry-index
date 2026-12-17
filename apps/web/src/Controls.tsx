/**
 * Build-time Solid 2 control markup rendered with `hidden` so pages with scripts disabled show no dead controls
 * (`contract-v29-scripts.md`). Revealed and wired at runtime by `src/scripts/controls.ts` and `src/scripts/listing.ts`.
 */

import { For, Show } from "solid-js";
import { volumeLabel } from "./scripts/listing-rules.ts";

/**
 * The header's two controls (v29): the units switch, a two-part segmented control, unless `units` is false (pages with
 * no measurement to convert), and one theme button that cycles Auto, Light and Dark. The button's text names the
 * current choice ("Theme: Auto"); the controls script changes it and says the new choice in the status line beside it,
 * so a screen reader hears each change.
 */
export function PrefsControls(props: { units?: boolean }) {
  return (
    <div class="controls prefs-controls" data-controls="prefs" hidden>
      <Show when={props.units !== false}>
        <fieldset class="control-group seg">
          <legend class="sr-only">Units</legend>
          <button type="button" data-units-set="metric" aria-pressed="true">
            Metric
          </button>
          <button type="button" data-units-set="imperial" aria-pressed="false">
            Imperial
          </button>
        </fieldset>
      </Show>
      <button type="button" class="theme" data-theme-cycle>
        Theme: <span data-theme-label>Auto</span>
      </button>
      <span class="sr-only" role="status" data-theme-status />
    </div>
  );
}

/**
 * `/bags`'s sort and filters. Volume pills are rendered at build time; the script fills the other groups from the rows. The button for a shared link shares its place, so showing it moves nothing.
 */
export function FacetControls(props: {
  types?: readonly { value: string; label: string }[] | undefined;
  makers?: Record<string, string>;
  priced?: boolean;
  fabrics?: boolean;
  volumes: readonly { value: string; count: number }[];
}) {
  return (
    <section class="controls listing-controls" data-facets aria-label="Sort and filter bags" hidden>
      <div class="facet-bar">
        <button type="button" data-facets-open aria-expanded="false" aria-controls="facets">
          Filter and sort
        </button>
        <button type="button" class="off" data-facets-apply>
          Apply shared filters and sort
        </button>
      </div>
      <div
        class="facets"
        id="facets"
        hidden
        data-combined={props.types ? "" : undefined}
        data-makers={props.makers && JSON.stringify(Object.values(props.makers))}
        data-priced={props.priced ? "" : undefined}
        data-fabrics={props.fabrics ? "" : undefined}
      >
        {props.types && props.types.length > 1 && (
          <div class="control-field">
            <label for="cj-type">Type</label>
            <select id="cj-type">
              <option value="">All</option>
              <For each={props.types}>{(type) => <option value={type.value}>{type.label}</option>}</For>
            </select>
          </div>
        )}
        <fieldset class="control-group" data-volume-group>
          <legend>Volume (L)</legend>
          <div class="volume-fields">
            <For each={["from", "to"]}>
              {(bound) => (
                <div class="control-field">
                  <label for={`volume-${bound}`}>{bound === "from" ? "From" : "To"}</label>
                  <input
                    id={`volume-${bound}`}
                    type="number"
                    inputmode="numeric"
                    autocomplete="off"
                    min="0"
                    max="999"
                    step="1"
                    aria-describedby="volume-error"
                  />
                </div>
              )}
            </For>
          </div>
          <p id="volume-error" role="status" aria-live="polite" aria-atomic="true" />
          <For each={props.volumes}>
            {(band) => (
              <button type="button" data-volume={band.value} aria-pressed="false">
                {volumeLabel(band.value)} ({band.count})
              </button>
            )}
          </For>
        </fieldset>
      </div>
    </section>
  );
}

/**
 * The sort and filter controls; the filters list `makers` and `fabrics` at build time, so they work at first open.
 * With one fabric or none, the fabric filter and the fabric sort would change nothing, so they are left out. `price`
 * adds the price sort (only when every listed price is in one currency), `gramsPerLitre` the grams-per-litre sort,
 * and `classes` one toggle chip per build class (none pressed shows every class).
 */
export function ListingControls(props: {
  makers?: readonly string[];
  fabrics?: readonly string[];
  price?: boolean;
  gramsPerLitre?: boolean;
  classes?: readonly { value: string; label: string }[];
}) {
  const byFabric = () => props.fabrics === undefined || props.fabrics.length > 1;
  return (
    <section class="controls listing-controls" data-controls="listing" aria-label="Sort and filter backpacks" hidden>
      <div class="control-field">
        <label for="cj-sort">Sort</label>
        <select id="cj-sort" data-sort-select>
          <option value="weight-asc">Weight: lightest first</option>
          <option value="weight-desc">Weight: heaviest first</option>
          <option value="capacity-asc">Volume: smallest first</option>
          <option value="capacity-desc">Volume: largest first</option>
          <Show when={props.price === true}>
            <option value="price-asc">Price: lowest first</option>
          </Show>
          <Show when={props.gramsPerLitre === true}>
            <option value="gpl-asc">Grams per litre: lowest first</option>
          </Show>
          <option value="maker-asc">Maker: A to Z</option>
          <Show when={byFabric()}>
            <option value="fabric-asc">Fabric: A to Z</option>
          </Show>
        </select>
      </div>
      <div class="control-field">
        <label for="cj-filter-maker">Maker</label>
        <select id="cj-filter-maker" data-filter-maker>
          <option value="">All makers</option>
          <For each={props.makers ?? []}>{(maker) => <option value={maker}>{maker}</option>}</For>
        </select>
      </div>
      <Show when={byFabric()}>
        <div class="control-field">
          <label for="cj-filter-fabric">Fabric</label>
          <select id="cj-filter-fabric" data-filter-fabric>
            <option value="">All fabrics</option>
            <For each={props.fabrics ?? []}>{(fabric) => <option value={fabric}>{fabric}</option>}</For>
          </select>
        </div>
      </Show>
      <Show when={(props.classes ?? []).length > 1}>
        <fieldset class="control-group class-chips">
          <legend class="sr-only">Kind of pack</legend>
          <For each={props.classes ?? []}>
            {(c) => (
              <button type="button" data-filter-class={c.value} aria-pressed="false">
                {c.label}
              </button>
            )}
          </For>
        </fieldset>
      </Show>
      <button type="button" class="control-reset" data-filter-reset hidden>
        Reset filters
      </button>
      <p class="listing-status" role="status" aria-live="polite" data-listing-status />
    </section>
  );
}
