/**
 * Build-time Solid 2 control markup rendered with `hidden` so pages with scripts disabled show no dead controls
 * (`contract-v29-scripts.md`). Wired at runtime by `controls-dom.ts` and `directory-dom.ts`.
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
  makers?: Record<string, string> | undefined;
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
